// Live terminal loop: capability probing, synced Kitty chrome + truecolor text, spinner ticks, resize, and fallback.

import type { AgentState } from "./agent";
import { fontFiles, MissingFont } from "./assets";
import type { Chrome } from "./chrome";
import { createTokenizer } from "./input";
import { deleteAll, deleteImage, place, transmit } from "./kitty";
import type { Grid, Keys, Line, layout as Layout } from "./layout";
import { deriveLook } from "./look";
import type { Measure } from "./measure";
import { render } from "./render";
import type { View } from "./repo";
import { createOutput, createReplies } from "./term";
import { colorEnabled, STITCH } from "./theme";

export type LiveDeps = {
  snapshot: () => { view: View; agent?: AgentState; ownWorktree: boolean };
  term: {
    write(s: string): void;
    onData(cb: (chunk: string) => void): void;
    size(): { cols: number; rows: number };
  };
  env: Record<string, string | undefined>;
  home: string;
  now: () => number;
  exit: (code: number) => void;
  keys?: Keys;
  onOpen?: () => void;
  stderr?: (s: string) => void;
  queryTimeoutMs?: number;
  resizeDebounceMs?: number;
  spinIntervalMs?: number;
};

export type LiveController = {
  redraw(): void;
  resize(): void;
  stop(): void;
};

const DEFAULT_QUERY_TIMEOUT_MS = 300;
const DEFAULT_RESIZE_DEBOUNCE_MS = 50;
const DEFAULT_SPIN_INTERVAL_MS = 90;
const STARTUP_QUERY = "\x1b[16t\x1b_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b[c";
const SPINNER_SCALE_DIVISOR = 13 * 0.586;

function rgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 0xff};${(n >> 8) & 0xff};${n & 0xff}`;
}

function formatLine(line: Line): string {
  let out = `\x1b[${line.row + 1};${line.col + 1}H`;
  for (const span of line.spans) {
    if (span.t === "") continue;
    const style = `\x1b[0;${span.bold ? "1;" : ""}38;2;${rgb(STITCH[span.tone])}m`;
    if (span.href !== undefined) {
      out += `${style}\x1b]8;;${span.href}\x1b\\${span.t}\x1b]8;;\x1b\\`;
    } else {
      out += `${style}${span.t}`;
    }
  }
  return `${out}\x1b[0m`;
}

function normalizeGridSize(size: { cols: number; rows: number }): { cols: number; rows: number } {
  return {
    cols: Number.isFinite(size.cols) && size.cols > 0 ? Math.floor(size.cols) : 0,
    rows: Number.isFinite(size.rows) && size.rows > 0 ? Math.floor(size.rows) : 0,
  };
}

function spinnerPlacement(
  spinner: { cx: number; cy: number; size: number },
  grid: Grid,
  s: number,
): { col: number; row: number; X: number; Y: number } {
  const xd = Math.max(0, (spinner.cx - spinner.size / 2) * s);
  const yd = Math.max(0, (spinner.cy - spinner.size / 2) * s);
  let col = Math.floor(xd / grid.cw);
  let row = Math.floor(yd / grid.ch);
  let X = Math.round(xd % grid.cw);
  let Y = Math.round(yd % grid.ch);
  if (X >= grid.cw) {
    col += 1;
    X = 0;
  }
  if (Y >= grid.ch) {
    row += 1;
    Y = 0;
  }
  return { col, row, X, Y };
}

function restoreTerminal(write: (s: string) => void): void {
  try {
    write(deleteAll());
  } catch {
    // terminal already gone
  }
  try {
    write("\x1b[?25h");
  } catch {
    // terminal already gone
  }
  try {
    write("\x1b[?1049l");
  } catch {
    // terminal already gone
  }
}

/** Runs the live tracker loop on the alternate screen, falling back to `render()` without Kitty graphics or color. */
export function runLive(deps: LiveDeps): LiveController {
  const stderr =
    deps.stderr ??
    ((s: string) => {
      process.stderr.write(s);
    });
  const queryTimeoutMs = deps.queryTimeoutMs ?? DEFAULT_QUERY_TIMEOUT_MS;
  const resizeDebounceMs = deps.resizeDebounceMs ?? DEFAULT_RESIZE_DEBOUNCE_MS;
  const spinIntervalMs = deps.spinIntervalMs ?? DEFAULT_SPIN_INTERVAL_MS;
  const keys: Keys = deps.keys ?? { open: false, hide: "quit" };
  const color = colorEnabled(deps.env);

  let mode: "probing" | "image" | "fallback" = "probing";
  let stopped = false;
  let cell = { cw: 0, ch: 0 };
  let measure: Measure | undefined;
  let chrome: Chrome | undefined;
  // chrome.ts, measure.ts and layout.ts load @resvg/resvg-js and fontkit: imported only once Kitty answers, so the
  // cell fallback (and `--once`) works without config/bin's modules installed.
  let layoutFn: typeof Layout | undefined;
  let textRows = new Set<number>();
  let transmittedFrames: Uint8Array[] | undefined;
  let placedFrameId: number | undefined;
  let spinIdx = 0;
  let spinAt: { col: number; row: number; X: number; Y: number } | undefined;
  let spinTimer: ReturnType<typeof setInterval> | undefined;
  let resizeTimer: ReturnType<typeof setTimeout> | undefined;
  let pendingResize = false;
  let resizeInFlight = false;
  let resizePendingWhileInFlight = false;
  let resolveStop: (() => void) | undefined;
  const stopSignal = new Promise<void>((resolve) => {
    resolveStop = resolve;
  });

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    if (resizeTimer !== undefined) {
      clearTimeout(resizeTimer);
      resizeTimer = undefined;
    }
    if (spinTimer !== undefined) {
      clearInterval(spinTimer);
      spinTimer = undefined;
    }
    resolveStop?.();
    restoreTerminal(deps.term.write);
  };

  const output = createOutput(deps.term.write, () => {
    stop();
    deps.exit(0);
  });
  const replies = createReplies();

  const stopSpinner = (): void => {
    if (spinTimer === undefined) return;
    clearInterval(spinTimer);
    spinTimer = undefined;
  };

  const tickSpinner = (): void => {
    if (stopped || spinAt === undefined) return;
    const prevId = placedFrameId;
    spinIdx = (spinIdx + 1) % 12;
    const curId = 100 + spinIdx;
    const { col, row, X, Y } = spinAt;
    placedFrameId = curId;
    let seq = `\x1b7\x1b[${row + 1};${col + 1}H${place(curId, X, Y, 1)}`;
    if (prevId !== undefined && prevId !== curId) {
      seq += deleteImage(prevId);
    }
    seq += "\x1b8";
    output.send(seq);
  };

  const startSpinner = (): void => {
    if (spinTimer !== undefined || stopped) return;
    spinTimer = setInterval(tickSpinner, spinIntervalMs);
  };

  const drawFallback = (clearScreen: boolean): void => {
    if (stopped) return;
    const { cols, rows } = normalizeGridSize(deps.term.size());
    const snap = deps.snapshot();
    const look = deriveLook(snap.view, {
      now: deps.now(),
      ...(snap.agent === undefined ? {} : { agent: snap.agent }),
      ownWorktree: snap.ownWorktree,
    });
    const lines = render(look, { width: cols, height: rows, color, keys });
    output.send(`${clearScreen ? "\x1b[2J" : ""}\x1b[H${lines.join("\n")}`);
  };

  const toFallback = (): void => {
    mode = "fallback";
    stopSpinner();
    spinAt = undefined;
    placedFrameId = undefined;
    transmittedFrames = undefined;
    output.send(`\x1b[?2026l${deleteAll()}`);
    drawFallback(true);
  };

  // One frame that fails to render (a bad SVG, a font error) switches to the cell renderer instead of ending the tracker.
  const drawImage = (): void => {
    try {
      drawImageFrame();
    } catch {
      if (!stopped) toFallback();
    }
  };

  const drawImageFrame = (): void => {
    if (stopped || measure === undefined || chrome === undefined || layoutFn === undefined) return;
    const { cols, rows } = normalizeGridSize(deps.term.size());
    const grid: Grid = { cols, rows, cw: cell.cw, ch: cell.ch };
    const snap = deps.snapshot();
    const look = deriveLook(snap.view, {
      now: deps.now(),
      agent: snap.agent,
      ownWorktree: snap.ownWorktree,
    });
    const screen = layoutFn(look, grid, measure, keys);
    const chromeSeq = chrome.frame(screen, grid);

    let seq = "\x1b[?2026h";
    if (chromeSeq !== undefined) {
      transmittedFrames = undefined;
      placedFrameId = undefined;
      seq += `${deleteAll()}\x1b[2J\x1b[H${chromeSeq}`;
    } else {
      // The chrome is unchanged and stays placed: ED 2 would delete its placement (Kitty, Ghostty), so erase only
      // the rows that held text.
      for (const row of textRows) seq += `\x1b[${row + 1};1H\x1b[2K`;
    }

    const rowsNow = new Set<number>();
    for (const line of screen.lines) {
      if (line.row >= 0 && line.row < grid.rows) {
        seq += formatLine(line);
        rowsNow.add(line.row);
      }
    }
    textRows = rowsNow;

    const shouldSpin = screen.spinner !== undefined;
    if (screen.spinner !== undefined) {
      const s = grid.cw / SPINNER_SCALE_DIVISOR;
      const frames = chrome.spinnerFrames(screen.spinner.size, screen.spinner.tone, s);
      if (transmittedFrames !== frames) {
        for (let f = 0; f < frames.length; f++) {
          const frame = frames[f];
          if (frame !== undefined) seq += transmit(frame, 100 + f, { display: false });
        }
        transmittedFrames = frames;
      }

      const nextAt = spinnerPlacement(screen.spinner, grid, s);
      const moved =
        spinAt === undefined ||
        spinAt.col !== nextAt.col ||
        spinAt.row !== nextAt.row ||
        spinAt.X !== nextAt.X ||
        spinAt.Y !== nextAt.Y;
      spinAt = nextAt;

      if (placedFrameId === undefined || moved) {
        const prevId = placedFrameId;
        const curId = 100 + spinIdx;
        seq += `\x1b7\x1b[${nextAt.row + 1};${nextAt.col + 1}H${place(curId, nextAt.X, nextAt.Y, 1)}`;
        if (prevId !== undefined && prevId !== curId) {
          seq += deleteImage(prevId);
        }
        seq += "\x1b8";
        placedFrameId = curId;
      }
    } else {
      stopSpinner();
      if (placedFrameId !== undefined) {
        seq += deleteImage(placedFrameId);
        placedFrameId = undefined;
      }
      spinAt = undefined;
    }

    seq += "\x1b[?2026l";
    output.send(seq);
    if (!stopped && shouldSpin) startSpinner();
  };

  const draw = (clearFallbackScreen: boolean): void => {
    if (stopped || mode === "probing") return;
    if (mode === "image") drawImage();
    else drawFallback(clearFallbackScreen);
  };

  const runResize = async (): Promise<void> => {
    if (stopped || mode === "probing") return;
    if (mode === "fallback") {
      draw(true);
      return;
    }
    if (resizeInFlight) {
      resizePendingWhileInFlight = true;
      return;
    }
    resizeInFlight = true;
    try {
      do {
        resizePendingWhileInFlight = false;
        const cellWait = replies.wait(["cell"], queryTimeoutMs);
        output.send("\x1b[16t");
        if (stopped) return;
        const cellTok = await Promise.race([cellWait, stopSignal.then(() => undefined)]);
        if (stopped) return;
        if (cellTok?.kind === "cell") {
          cell = { cw: cellTok.cw, ch: cellTok.ch };
        }
      } while (resizePendingWhileInFlight && !stopped);
      drawImage();
    } finally {
      resizeInFlight = false;
    }
  };

  const resize = (): void => {
    if (stopped) return;
    if (mode === "probing") {
      pendingResize = true;
      return;
    }
    if (resizeTimer !== undefined) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = undefined;
      void runResize();
    }, resizeDebounceMs);
  };

  const tokenize = createTokenizer();
  deps.term.onData((chunk) => {
    if (stopped) return;
    for (const token of tokenize(chunk)) {
      if (stopped) return;
      if (token.kind === "key") {
        if (token.key === "q" || token.key === "\x03") {
          stop();
          deps.exit(0);
          return;
        }
        if (token.key === "o" && mode !== "probing") {
          deps.onOpen?.();
        }
      } else {
        replies.feed(token);
      }
    }
  });

  output.send("\x1b[?1049h\x1b[?25l");
  if (stopped) return { redraw: () => draw(false), resize, stop };

  if (!color) {
    mode = "fallback";
    drawFallback(true);
    return { redraw: () => draw(false), resize, stop };
  }

  const startProbe = async (): Promise<void> => {
    const cellWait = replies.wait(["cell"], queryTimeoutMs);
    const protoWait = replies.wait(["kitty", "da1"], queryTimeoutMs);
    output.send(STARTUP_QUERY);
    if (stopped) return;

    const result = await Promise.race([Promise.all([cellWait, protoWait]), stopSignal.then(() => undefined)]);
    if (stopped || result === undefined) return;

    const [cellTok, protoTok] = result;
    if (cellTok?.kind === "cell" && protoTok?.kind === "kitty" && protoTok.ok) {
      let files: string[];
      try {
        files = fontFiles(deps.home);
      } catch (err) {
        if (err instanceof MissingFont) {
          stop();
          stderr(`${err.message}\n`);
          deps.exit(1);
          return;
        }
        throw err;
      }
      try {
        const [chromeMod, measureMod, layoutMod] = await Promise.all([
          import("./chrome"),
          import("./measure"),
          import("./layout"),
        ]);
        if (stopped) return;
        measure = measureMod.createMeasure(files);
        chrome = chromeMod.createChrome(files);
        layoutFn = layoutMod.layout;
      } catch {
        // config/bin's modules are not installed (`mise run -C config/bin deps`): draw with cells.
        if (stopped) return;
        mode = "fallback";
        pendingResize = false;
        drawFallback(true);
        return;
      }
      cell = { cw: cellTok.cw, ch: cellTok.ch };
      mode = "image";
      if (pendingResize) {
        pendingResize = false;
        await runResize();
        return;
      }
      drawImage();
      return;
    }

    mode = "fallback";
    pendingResize = false;
    drawFallback(true);
  };

  void startProbe();

  return {
    redraw: () => draw(false),
    resize,
    stop,
  };
}
