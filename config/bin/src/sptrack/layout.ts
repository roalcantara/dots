// Cell-grid layout: converts a Look into the fixed-shape Stitch chrome SVG, tracked boxes/texts, and terminal Lines.

import { iconPath } from "./assets";
import type { Look, Row, Span } from "./look";
import { fitPx, T, type Font, type Measure } from "./measure";
import { fitSpans, width } from "./text";
import { STITCH, type Tone } from "./theme";

// Minimum card width (css px) for the full layout; below it, compactCard replaces the cards.
// Keep config/rex/actions.lua's pane floor above MIN_W + 32 css px in columns (~44 cols).
export const MIN_W = 300;

export type Keys = { open: boolean; hide: "rex" | "quit" };
export type Grid = { cols: number; rows: number; cw: number; ch: number }; // cells, and cell px
export type Box = { x: number; y: number; w: number; h: number }; // css px, every shape drawn
export type ImageText = { x: number; cy: number; text: string; font: Font; maxW: number; anchor: "start" | "end" };
export type Line = { row: number; col: number; spans: Span[]; maxCols: number };
export type Screen = {
  svg: string;
  boxes: Box[];
  texts: ImageText[];
  lines: Line[];
  spinner?: { cx: number; cy: number; size: number; tone: Tone };
  height: number;
  compact: boolean;
};

const STAGE_NAMES = ["spec", "plan", "tasks", "review", "done"] as const;
const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];

type Ctx = {
  grid: Grid;
  measure: Measure;
  rowH: number;
  colW: number;
  x0: number;
  x1: number;
  inner: number;
  boxes: Box[];
  texts: ImageText[];
  lines: Line[];
  rowOf: (y: number) => number;
  rowTop: (r: number) => number;
  colOf: (x: number) => number;
  colX: (c: number) => number;
  padRow: (y: number, minPad: number) => { row: number; pad: number };
  text: (x: number, cy: number, raw: string, font: Font, tone: Tone, anchor: "start" | "end", maxW: number) => void;
  icon: (name: string, fill: 0 | 1 | undefined, x: number, cy: number, size: number, tone: Tone) => void;
  rect: (x: number, y: number, w: number, h: number, r: number, fill: Tone | "none", stroke?: Tone) => void;
  fillRect: (x: number, y: number, w: number, h: number, r: number, fill: Tone) => void;
  band: (y: number, h: number, fill: Tone) => void;
  hline: (y: number) => void;
  termLine: (
    row: number,
    x: number,
    spans0: Span[],
    maxRight?: number,
    right?: boolean,
  ) => { col: number; cy: number; bottom: number };
  card: (top: number, body: () => number, fill: Tone, stroke: Tone) => number;
  setSpinner: (sp: Screen["spinner"]) => void;
  buildSvg: (wd: number, hd: number, s: number) => string;
  getSpinner: () => Screen["spinner"];
};

const XML_FORBIDDEN =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function escapeXml(text: string): string {
  return text
    .replace(XML_FORBIDDEN, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fontAttrs(font: Font): string {
  const family = escapeXml(font.family);
  const ls = font.ls ? ` letter-spacing="${font.ls}"` : "";
  return `font-family="${family}" font-size="${font.size}" font-weight="${font.weight}"${ls}`;
}

function paneBounds(paneW: number): { x0: number; x1: number } {
  const margin = paneW < MIN_W + 32 ? 8 : 16;
  return { x0: margin, x1: paneW - margin };
}

function createContext(grid: Grid, measure: Measure, rowH: number, colW: number): Ctx {
  const paneW = grid.cols * colW;
  const { x0, x1 } = paneBounds(paneW);
  const inner = Math.max(0, x1 - 16 - (x0 + 16));

  const svgParts: string[] = [];
  const boxes: Box[] = [];
  const texts: ImageText[] = [];
  const lines: Line[] = [];
  let spinner: Screen["spinner"];

  const add = (fragment: string) => {
    svgParts.push(fragment);
  };

  const rowOf = (y: number) => Math.ceil(y / rowH - 1e-6);
  const rowTop = (r: number) => r * rowH;
  const colOf = (x: number) => Math.round(x / colW);
  const colX = (c: number) => c * colW;

  const padRow = (y: number, minPad: number) => {
    const row = rowOf(y + minPad);
    return { row, pad: rowTop(row) - y };
  };

  const text: Ctx["text"] = (x, cy, raw, font, tone, anchor, maxW) => {
    const clampedMaxW = Math.max(0, maxW);
    const fitted = fitPx(measure, raw, font, clampedMaxW);
    texts.push({ x, cy, text: fitted, font, maxW: clampedMaxW, anchor });
    add(
      `<text x="${x}" y="${cy + font.size * 0.36}" ${fontAttrs(font)} fill="${escapeXml(STITCH[tone])}" text-anchor="${anchor}">${escapeXml(fitted)}</text>`,
    );
  };

  const icon: Ctx["icon"] = (name, fill, x, cy, size, tone) => {
    const d = escapeXml(iconPath(name, fill ?? 0));
    const color = escapeXml(STITCH[tone]);
    if (name.startsWith("mdi_")) {
      add(`<g transform="translate(${x} ${cy - size / 2}) scale(${size / 24})"><path d="${d}" fill="${color}"/></g>`);
    } else {
      add(`<g transform="translate(${x} ${cy + size / 2}) scale(${size / 960})"><path d="${d}" fill="${color}"/></g>`);
    }
  };

  const rect: Ctx["rect"] = (x, y, w, h, r, fill, stroke) => {
    if (w <= 0 || h <= 0) return;
    boxes.push({ x, y, w, h });
    const rw = Math.max(0, w - 1);
    const rh = Math.max(0, h - 1);
    const fillHex = fill === "none" ? "none" : escapeXml(STITCH[fill]);
    const strokeAttr = stroke ? ` stroke="${escapeXml(STITCH[stroke])}" stroke-width="1"` : "";
    add(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${rw}" height="${rh}" rx="${r}" fill="${fillHex}"${strokeAttr}/>`);
  };

  const fillRect: Ctx["fillRect"] = (x, y, w, h, r, fill) => {
    if (w <= 0 || h <= 0) return;
    boxes.push({ x, y, w, h });
    add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${escapeXml(STITCH[fill])}"/>`);
  };

  const band: Ctx["band"] = (y, h, fill) => {
    const w = x1 - x0;
    if (w <= 0 || h <= 0) return;
    boxes.push({ x: x0, y, w, h });
    add(`<rect x="${x0}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(STITCH[fill])}"/>`);
  };

  const hline: Ctx["hline"] = (y) => {
    const w = x1 - x0;
    if (w <= 0) return;
    boxes.push({ x: x0, y: y - 0.5, w, h: 1 });
    add(`<rect x="${x0}" y="${y - 0.5}" width="${w}" height="1" fill="${escapeXml(STITCH.border)}"/>`);
  };

  const drawCodeSpans = (row: number, startCol: number, spans: Span[]) => {
    let c = startCol;
    let codeStart: number | undefined;
    let codeLen = 0;
    const flush = () => {
      if (codeStart !== undefined && codeLen > 0) {
        fillRect(colX(codeStart), rowTop(row), codeLen * colW, rowH, 3, "raised");
      }
      codeStart = undefined;
      codeLen = 0;
    };
    for (const sp of spans) {
      const w = width(sp.t);
      if (sp.code && w > 0) {
        if (codeStart === undefined) {
          codeStart = c;
          codeLen = w;
        } else {
          codeLen += w;
        }
      } else {
        flush();
      }
      c += w;
    }
    flush();
  };

  const termLine: Ctx["termLine"] = (row, x, spans0, maxRight = x1 - 16, right = false) => {
    const col0 = colOf(x);
    const rightLimitCol = Math.min(grid.cols, Math.floor(maxRight / colW + 1e-9));
    let spans: Span[];
    let col: number;
    let maxCols: number;

    if (right) {
      spans = spans0.filter((sp) => sp.t !== "");
      const len = width(spans.map((sp) => sp.t).join(""));
      col = Math.min(col0, rightLimitCol) - len;
      maxCols = rightLimitCol - col;
    } else {
      maxCols = rightLimitCol - col0;
      spans = maxCols > 0 ? fitSpans(spans0, maxCols) : [];
      col = col0;
    }

    const spanW = width(spans.map((sp) => sp.t).join(""));
    if (
      spans.length > 0 &&
      spanW > 0 &&
      Number.isInteger(row) &&
      row >= 0 &&
      row < grid.rows &&
      col >= 0 &&
      maxCols > 0 &&
      spanW <= maxCols &&
      col + spanW <= grid.cols
    ) {
      lines.push({ row, col, spans, maxCols });
      drawCodeSpans(row, col, spans);
    }

    return { col, cy: rowTop(row) + rowH / 2, bottom: rowTop(row) + rowH };
  };

  const card: Ctx["card"] = (top, body, fill, stroke) => {
    const svgMark = svgParts.length;
    const textMark = texts.length;
    const lineMark = lines.length;
    const boxMark = boxes.length;
    const bottom = body();
    const drawn = svgParts.splice(svgMark);
    const w = x1 - x0;
    const h = bottom - top;
    if (w <= 0 || h <= 0) {
      texts.splice(textMark);
      lines.splice(lineMark);
      boxes.splice(boxMark);
      return bottom;
    }
    const id = `c${svgParts.length}`;
    add(`<clipPath id="${escapeXml(id)}"><rect x="${x0}" y="${top}" width="${w}" height="${h}" rx="12"/></clipPath>`);
    add(`<g clip-path="url(#${escapeXml(id)})">`);
    band(top, h, fill);
    svgParts.push(...drawn);
    add(`</g>`);
    rect(x0, top, w, h, 12, "none", stroke);
    return bottom;
  };

  add(`<rect width="100%" height="100%" fill="${escapeXml(STITCH.canvas)}"/>`);

  return {
    grid,
    measure,
    rowH,
    colW,
    x0,
    x1,
    inner,
    boxes,
    texts,
    lines,
    rowOf,
    rowTop,
    colOf,
    colX,
    padRow,
    text,
    icon,
    rect,
    fillRect,
    band,
    hline,
    termLine,
    card,
    setSpinner: (sp) => {
      spinner = sp;
    },
    getSpinner: () => spinner,
    buildSvg: (wd, hd, s) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="${wd}" height="${hd}" viewBox="0 0 ${wd / s} ${hd / s}">${svgParts.join("")}</svg>`,
  };
}

/** Fixed 2-row header so the top panel keeps identical height across every Look. */
function header(ctx: Ctx, top: number, look: Look): number {
  const hp = ctx.padRow(top, 10);
  const nameX = ctx.x0 + 16 + 16 + 8;
  const ageCols = width(look.age);
  const room = Math.floor((ctx.x1 - 16) / ctx.colW + 1e-9) - ctx.colOf(nameX);
  const showAge = look.age !== "" && room - ageCols - 2 >= 12;
  const age = showAge ? ctx.termLine(hp.row, ctx.x1 - 16, [{ t: look.age, tone: "muted" }], ctx.x1, true) : undefined;
  const plan = ctx.termLine(
    hp.row,
    nameX,
    [{ t: look.plan, tone: "heading" }],
    age ? ctx.colX(age.col) - 2 * ctx.colW : ctx.x1 - 16,
  );

  const branchRow = hp.row + 1;
  const branchCy = ctx.rowTop(branchRow) + ctx.rowH / 2;
  const hasBranch = look.branch !== "";
  if (hasBranch) {
    const branchText = look.merged
      ? `${look.branch} → ${look.defaultBranch ?? "main"} · merged`
      : look.branch;
    const branchTone: Tone = look.merged ? "done" : "muted";
    ctx.termLine(branchRow, nameX, [{ t: branchText, tone: branchTone }]);
  }

  const hb = ctx.rowTop(hp.row + 2) + hp.pad;
  ctx.band(top, hb - top, "raised");
  ctx.icon("checklist", 0, ctx.x0 + 16, plan.cy, 16, "heading");
  if (hasBranch) {
    ctx.icon(look.merged ? "mdi_source_merge" : "mdi_source_branch", 0, ctx.x0 + 16, branchCy, 16, look.merged ? "done" : "muted");
  }
  ctx.hline(hb);
  return hb;
}

function pillRow(ctx: Ctx, y: number, look: Look, compact: boolean): number {
  const ph = 24;
  const cy = y + ph / 2;

  const mainStr = look.count === undefined ? "0/0" : `${look.count.done}/${look.count.total}`;
  const mainTone: Tone = look.count === undefined ? "disabled" : look.count.tone;
  const mainText = fitPx(ctx.measure, mainStr, T.display, ctx.inner);
  const mainW = ctx.measure(mainText, T.display);

  const hasLogCount = look.count !== undefined && look.logCount !== undefined;
  const logStr = hasLogCount ? `${look.logCount}/${look.count!.total}` : "";
  const dotW = hasLogCount ? ctx.measure("⋅", T.monoSm) : 0;
  const logW = hasLogCount ? ctx.measure(logStr, T.monoSm) : 0;
  const rightW = hasLogCount ? logW + 4 + dotW + 4 + mainW : mainW;

  const p = look.pill;
  const availBoxW = Math.max(0, ctx.inner - rightW - 12);
  const chromeW = 8 + 12 + 4 + 8;
  const textMaxW = Math.max(0, availBoxW - chromeW);

  const fullWord = !compact && p.extra ? `${p.word} · ${p.extra}` : p.word;
  const chosen =
    !compact && p.extra && ctx.measure(fullWord, T.label) <= textMaxW ? fullWord : p.word;
  const pt = fitPx(ctx.measure, chosen, T.label, textMaxW);
  const ptW = ctx.measure(pt, T.label);
  const pw = Math.min(availBoxW, chromeW + ptW);

  if (pw > 0) {
    ctx.rect(ctx.x0 + 16, y, pw, ph, ph / 2, p.bg, p.stroke);
    if (pw >= 20) ctx.icon(p.icon.name, p.icon.fill, ctx.x0 + 16 + 8, cy, 12, p.tone);
    ctx.text(ctx.x0 + 16 + 8 + 12 + 4, cy, pt, T.label, p.tone, "start", textMaxW);
  }

  if (hasLogCount) {
    const dotX = ctx.x1 - 16 - mainW - 4;
    const logX = dotX - dotW - 4;
    const logAvail = Math.max(0, logX - (ctx.x0 + 16));
    if (logAvail >= logW) {
      ctx.text(logX, cy + 2, logStr, T.monoSm, "note", "end", logAvail);
      ctx.text(dotX, cy + 2, "⋅", T.monoSm, "muted", "end", Math.max(0, dotX - (ctx.x0 + 16)));
    }
  }
  ctx.text(ctx.x1 - 16, cy + 2, mainStr, T.display, mainTone, "end", ctx.inner);
  return y + ph;
}

function stepper(ctx: Ctx, top: number, look: Look): number {
  const sx = ctx.x0 + 12;
  const totalW = Math.max(0, ctx.x1 - 12 - sx - 16);
  const sw = totalW / 5;
  const sy = top + 8;
  const sh = 24;
  const curIdx = look.stages.indexOf("current");
  const allLabels = sw >= 12 + 4 + Math.max(...STAGE_NAMES.map((n) => ctx.measure(n, T.monoSm))) + 12;
  const curName = curIdx >= 0 ? STAGE_NAMES[curIdx]! : "";
  const curW = curIdx >= 0 ? Math.min(totalW, 12 + 4 + ctx.measure(curName, T.monoSm) + 16) : sw;
  const otherW = allLabels || curIdx < 0 ? sw : Math.max(0, (totalW - Math.max(sw, curW)) / 4);
  const widthOf = (k: number) => (allLabels || curIdx < 0 ? sw : k === curIdx ? Math.max(sw, curW) : otherW);

  ctx.band(top, 8 + sh + 8, "well");
  ctx.hline(top);

  STAGE_NAMES.forEach((name, i) => {
    const mark = look.stages[i]!;
    const isCur = mark === "current";
    const tone: Tone = isCur ? look.stageTone : mark === "filled" || mark === "outlined" ? "done" : "muted";
    const iconName = isCur
      ? "radio_button_checked"
      : mark === "filled" || mark === "outlined"
        ? "check_circle"
        : "radio_button_unchecked";
    const iconFill: 0 | 1 = mark === "filled" || isCur ? 1 : 0;
    const showLabel = allLabels || isCur;
    let cx = sx;
    for (let k = 0; k < i; k++) cx += widthOf(k) + 4;
    const w = widthOf(i);
    if (isCur && w > 0) ctx.rect(cx, sy, w, sh, 8, "raised", "border");
    const labelW = showLabel ? ctx.measure(name, T.monoSm) : 0;
    const gw = showLabel ? 12 + 4 + labelW : 12;
    const gx = cx + Math.max(0, (w - gw) / 2);
    if (w >= 12) ctx.icon(iconName, iconFill, gx, sy + sh / 2, 12, tone);
    if (showLabel && w > 16) {
      ctx.text(gx + 16, sy + sh / 2, name, T.monoSm, tone, "start", Math.max(0, cx + w - (gx + 16)));
    }
  });

  return top + 8 + sh + 8;
}

function drawProgressBar(ctx: Ctx, y: number, look: Look): number {
  const trackFill: Tone = look.barTone === "disabled" ? "disabled" : "well";
  ctx.rect(ctx.x0 + 16, y, ctx.inner, 6, 3, trackFill, "border");
  if (look.bar > 0 && look.barTone !== "disabled" && ctx.inner > 0) {
    ctx.fillRect(ctx.x0 + 16, y, Math.min(ctx.inner, Math.max(6, ctx.inner * look.bar)), 6, 3, look.barTone);
  }
  return y + 6;
}

function statusCard(ctx: Ctx, look: Look): number {
  return ctx.card(
    16,
    () => {
      let y = header(ctx, 16, look) + 14;
      y = pillRow(ctx, y, look, false) + 14;
      ctx.text(ctx.x0 + 16, y + 12, look.title, T.headline, "text", "start", ctx.inner);
      y += 24 + 4;
      ctx.text(ctx.x0 + 16, y + 8, look.sub, T.bodySm, "muted", "start", ctx.inner);
      y += 16 + 14;
      y = drawProgressBar(ctx, y, look) + 14;
      return stepper(ctx, y, look);
    },
    "surface",
    look.stroke,
  );
}

function compactCard(ctx: Ctx, look: Look): number {
  return ctx.card(
    16,
    () => {
      let y = header(ctx, 16, look) + 12;
      y = pillRow(ctx, y, look, true) + 12;
      ctx.text(ctx.x0 + 16, y + 12, look.title, T.headline, "text", "start", ctx.inner);
      y += 24 + 12;
      y = drawProgressBar(ctx, y, look) + 12;
      return stepper(ctx, y, look);
    },
    "surface",
    look.stroke,
  );
}

function keyLine(ctx: Ctx, top: number, look: Look, keys: Keys, compact: boolean): number {
  const hasPlan = look.key !== "spec" && look.key !== "idle" && look.key !== "empty" && look.key !== "error";
  const showOpen = keys.open && hasPlan;
  const hideText = keys.hide === "rex" ? "⌥⌘S hide" : "q quit";
  const openText = compact ? "o open" : "o open plan";
  const text = showOpen ? `${openText} · ${hideText}` : hideText;
  const r = ctx.rowOf(top);
  ctx.termLine(r, ctx.x1, [{ t: text, tone: "muted" }], ctx.x1, true);
  return ctx.rowTop(r + 1);
}

function planIconOf(row: Row): { name: string; fill: 0 | 1; tone: Tone } {
  if (row.fold !== undefined) {
    return row.plan === "ticked"
      ? { name: "check_circle", fill: 1, tone: "muted" }
      : { name: "radio_button_unchecked", fill: 0, tone: "muted" };
  }
  switch (row.plan) {
    case "ticked":
      return { name: "check_circle", fill: 1, tone: "done" };
    case "partial":
      return { name: "contrast", fill: 1, tone: row.tint === "tintWaiting" ? "waiting" : "accent" };
    case "open":
      return { name: "radio_button_unchecked", fill: 0, tone: "muted" };
  }
}

function tasksCard(ctx: Ctx, tTop: number, rows: Row[]): number {
  const P = Math.max(2, Math.ceil((ctx.rowH + 16) / ctx.rowH));
  const pad = ((P - 1) * ctx.rowH) / 2;
  return ctx.card(
    tTop,
    () => {
      let r = ctx.rowOf(tTop + 36 + pad);
      const hb = ctx.rowTop(r) - pad;
      const hcy = (tTop + hb) / 2;
      ctx.band(tTop, hb - tTop, "raised");
      ctx.text(ctx.x0 + 16, hcy, "Tasks", T.title, "text", "start", ctx.inner);
      ctx.hline(hb);
      if (rows.length === 0) return hb;

      let yy = hb;
      const nameX = ctx.x0 + 16 + 18 + 8;
      const logX = ctx.x1 - 16 - 16;
      const maxNameRight = logX - 8;

      rows.forEach((row, i) => {
        const end = ctx.rowTop(r + 1) + pad;
        if (row.tint) ctx.band(yy, end - yy, row.tint);

        const t = ctx.termLine(r, nameX, row.name, maxNameRight);
        const pIcon = planIconOf(row);
        ctx.icon(pIcon.name, pIcon.fill, ctx.x0 + 16, t.cy, 16, pIcon.tone);

        if (row.fold === undefined && row.log !== undefined) {
          switch (row.log) {
            case "complete":
              ctx.icon("check_circle", 1, logX, t.cy, 16, "done");
              break;
            case "active":
              if (ctx.getSpinner() === undefined) {
                ctx.setSpinner({ cx: logX + 8, cy: t.cy, size: 16, tone: "accent" });
              } else {
                ctx.icon("progress_activity", 0, logX, t.cy, 16, "accent");
              }
              break;
            case "quiet":
              ctx.icon("pause_circle", 1, logX, t.cy, 16, "waiting");
              break;
            case "blocked":
              ctx.icon("warning", 1, logX, t.cy, 16, "waiting");
              break;
            case "stopped":
              ctx.icon("check_circle", 1, logX, t.cy, 16, "dim");
              break;
          }
        }

        yy = end;
        r += P;
        if (i < rows.length - 1) ctx.hline(yy);
      });
      return yy;
    },
    "surface",
    "border",
  );
}

function othersCard(ctx: Ctx, oTop: number, others: Look["others"]): number {
  const P = Math.max(2, Math.ceil((ctx.rowH + 16) / ctx.rowH));
  const pad = ((P - 1) * ctx.rowH) / 2;
  return ctx.card(
    oTop,
    () => {
      let r = ctx.rowOf(oTop + 36 + pad);
      const hb = ctx.rowTop(r) - pad;
      const hcy = (oTop + hb) / 2;
      ctx.band(oTop, hb - oTop, "raised");
      ctx.text(ctx.x0 + 16, hcy, "Other plans", T.title, "text", "start", ctx.inner);
      ctx.hline(hb);

      let yy = hb;
      const nameX = ctx.x0 + 16 + 18 + 8;
      others.forEach((o, i) => {
        const end = ctx.rowTop(r + 1) + pad;
        const t = ctx.termLine(r, nameX, [{ t: `${o.name} · ${o.branch} · ${o.done}/${o.total}`, tone: "text" }]);
        ctx.icon("contrast", 1, ctx.x0 + 16, t.cy, 16, "accent");
        yy = end;
        r += P;
        if (i < others.length - 1) ctx.hline(yy);
      });
      return yy;
    },
    "surface",
    "border",
  );
}

function countWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

function collapseRuns(rows: Row[], match: (row: Row) => boolean, build: (run: Row[]) => Row): Row[] {
  const out: Row[] = [];
  let changed = false;
  let i = 0;
  while (i < rows.length) {
    if (!match(rows[i]!)) {
      out.push(rows[i]!);
      i++;
      continue;
    }
    let j = i + 1;
    while (j < rows.length && match(rows[j]!)) j++;
    const run = rows.slice(i, j);
    if (run.length >= 2) {
      out.push(build(run));
      changed = true;
    } else {
      out.push(rows[i]!);
    }
    i = j;
  }
  return changed ? out : rows;
}

function agreesTicked(row: Row): boolean {
  return !row.current && row.fold === undefined && row.plan === "ticked" && (row.log === undefined || row.log === "complete");
}

function agreesOpen(row: Row): boolean {
  return !row.current && row.fold === undefined && row.plan === "open" && row.log === undefined;
}

function makeTickedFold(run: Row[]): Row {
  const text = `${run[0]!.id}–${run[run.length - 1]!.id} · ${countWord(run.length)} tasks ✓`;
  return {
    id: `${run[0]!.id}–${run[run.length - 1]!.id}`,
    plan: "ticked",
    current: false,
    name: [{ t: text, tone: "muted" }],
    fold: { text },
  };
}

function makeOpenFold(run: Row[]): Row {
  const text = `${run[0]!.id}–${run[run.length - 1]!.id} · ${countWord(run.length)} to do`;
  return {
    id: `${run[0]!.id}–${run[run.length - 1]!.id}`,
    plan: "open",
    current: false,
    name: [{ t: text, tone: "muted" }],
    fold: { text },
  };
}

/** Lays out a Look onto the terminal cell grid, returning SVG chrome, boxes, texts, and lines. */
export function layout(
  look: Look,
  grid: Grid,
  measure: Measure,
  keys: Keys = { open: false, hide: "quit" },
): Screen {
  if (grid.cols <= 0 || grid.rows <= 0 || grid.cw <= 0 || grid.ch <= 0) {
    return { svg: "", boxes: [], texts: [], lines: [], height: 0, compact: true };
  }

  const s = grid.cw / (13 * 0.586);
  const rowH = grid.ch / s;
  const colW = grid.cw / s;
  const wd = grid.cols * grid.cw;
  const hd = grid.rows * grid.ch;

  const finish = (ctx: Ctx, height: number, compact: boolean): Screen => {
    const spinner = ctx.getSpinner();
    return {
      svg: ctx.buildSvg(wd, hd, s),
      boxes: ctx.boxes,
      texts: ctx.texts,
      lines: ctx.lines,
      ...(spinner === undefined ? {} : { spinner }),
      height,
      compact,
    };
  };

  const { x0, x1 } = paneBounds(grid.cols * colW);
  const narrow = x1 - x0 < MIN_W;

  const renderCompact = (): Screen => {
    const ctx = createContext(grid, measure, rowH, colW);
    const cardBottom = compactCard(ctx, look);
    const bottom = keyLine(ctx, cardBottom + 4, look, keys, true);
    return finish(ctx, bottom + 8, true);
  };

  if (narrow) {
    return renderCompact();
  }

  const renderFull = (rows: Row[], gap: number): Screen => {
    const ctx = createContext(grid, measure, rowH, colW);
    const topBottom = statusCard(ctx, look);
    let y = keyLine(ctx, topBottom + 4, look, keys, false);
    if (rows.length > 0) {
      y = tasksCard(ctx, y + gap, rows);
    }
    if (look.others.length > 0) {
      y = othersCard(ctx, y + gap, look.others);
    }
    return finish(ctx, y + 12, false);
  };

  const fits = (screen: Screen) => Math.ceil(screen.height / rowH) <= grid.rows;

  let rows = look.rows;
  let screen = renderFull(rows, 12);
  if (fits(screen)) return screen;

  // Step 1: shrink gaps to 4 px.
  screen = renderFull(rows, 4);
  if (fits(screen)) return screen;

  // Step 2: fold agreeing ticked runs.
  const tickedFolded = collapseRuns(rows, agreesTicked, makeTickedFold);
  if (tickedFolded !== rows) {
    rows = tickedFolded;
    screen = renderFull(rows, 4);
    if (fits(screen)) return screen;
  }

  // Step 3: fold agreeing open runs.
  const openFolded = collapseRuns(rows, agreesOpen, makeOpenFold);
  if (openFolded !== rows) {
    rows = openFolded;
    screen = renderFull(rows, 4);
    if (fits(screen)) return screen;
  }

  // Step 4: still too tall -> compact card replaces everything.
  return renderCompact();
}
