// A real interactive zsh in a PTY, loading the owner's ~/.config/zsh (linked to this repo), for tests that need ZLE
// widgets and key bindings as a terminal sees them. Prints only what `script` prints.
// DOTS_ZDOTDIR points every zsh spec at another config (a worktree's config/zsh); DOTS_ZIM_HOME at a zim home under
// $HOME (zim::foreign skips one outside it), so a test run never rebuilds the live one.
// DOTS_HISTFILE gives every spec shell a throwaway history file, so none reads or rewrites the owner's.
import { expect } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOME = process.env.HOME as string;

export const ZDOT: string = process.env.DOTS_ZDOTDIR ?? `${HOME}/.config/zsh`;
if (ZDOT !== `${HOME}/.config/zsh` && !process.env.DOTS_ZIM_HOME) {
  throw new Error(`DOTS_ZDOTDIR=${ZDOT} needs DOTS_ZIM_HOME (a zim home under $HOME), or the run rebuilds the live zim`);
}
export const HISTORY: string = join(mkdtempSync(join(tmpdir(), "dots-zsh-history-")), "history");
// DOTS_SUGGEST: .profile defaults every shell to deja, which would load the owner's live deja (~/.local/share/deja);
// test shells use zsh-autosuggestions unless a spec passes a deja sandbox's env (dejaSandbox), which overrides this.
export const zshEnv: string[] = [
  `ZDOTDIR=${ZDOT}`,
  "DOTS_SUGGEST=autosuggestions",
  `DOTS_HISTFILE=${HISTORY}`,
  ...(process.env.DOTS_ZIM_HOME ? [`ZIM_HOME=${process.env.DOTS_ZIM_HOME}`] : []),
];

const BEGIN = "__DOTS_BEGIN__";
const END = "__DOTS_END__";

// HISTFILE=/dev/null + SAVEHIST=0 on top of DOTS_HISTFILE: the command itself saves nothing either.
// `script` allocates a PTY so `[[ -t 0 ]]` is true and Zim's fzf module loads, as in a real terminal.
// LIG_DISABLE=1 keeps the test shell out of Lig.
// stdinNull: zsh starts with stdin on /dev/null inside the terminal, as powerlevel10k's instant prompt leaves it
// while .zshrc runs, so a check on stdin (`[[ -t 0 ]]`) fails there and one on the terminal (`$TTY`) does not.
export const interactiveZsh = (
  script: string,
  // login (default): `zsh -lic`, as Ghostty starts a tab; `login: false` gives `zsh -ic`.
  { stdinNull = false, env = {}, login = true }: { stdinNull?: boolean; env?: Record<string, string>; login?: boolean } = {},
): string => {
  const cmd = `HISTFILE=/dev/null; SAVEHIST=0; print -r -- ${BEGIN}; ${script}; print -r -- ${END}`;
  const flags = login ? "-lic" : "-ic";
  const shell = `exec zsh ${flags} "$DOTS_CMD"${stdinNull ? " </dev/null" : ""}`;
  const argv =
    process.platform === "linux"
      ? ["script", "-q", "-c", `sh -c ${JSON.stringify(shell)}`, "/dev/null"]
      : ["script", "-q", "/dev/null", "sh", "-c", shell];
  const p = Bun.spawnSync(
    ["env", "-i", `HOME=${HOME}`, "TERM=xterm-256color", ...zshEnv, "LIG_DISABLE=1", ...Object.entries(env).map(([k, v]) => `${k}=${v}`), `DOTS_CMD=${cmd}`, ...argv],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const out = p.stdout.toString().replace(/\r/g, "");
  const start = out.indexOf(`${BEGIN}\n`);
  const end = out.lastIndexOf(`\n${END}`);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return out.slice(start + BEGIN.length + 1, end);
};

// A real login shell at its prompt, driven through zsh's zpty module: zle only reads input once the prompt is up, so
// input written ahead of it is lost. Collects what the terminal shows until `until` appears (or the timeout), types
// one line after 1.5 s so the prompt redraws once powerlevel10k's async segments (git) arrive, then exits.
// Returns the output with ANSI escapes and carriage returns stripped.
export const promptSession = (
  { cwd = HOME, until, timeoutMs = 8000 }: { cwd?: string; until?: string; timeoutMs?: number } = {},
): string => {
  const driver = `
    zmodload zsh/zpty
    cd -- "$1" || exit 1
    zpty -b z "env -i HOME=$HOME TERM=xterm-256color LIG_DISABLE=1 $3 zsh -il"
    typeset -F SECONDS=0
    out= sent=
    while (( SECONDS < $2 )); do
      if zpty -r -t z chunk; then out+=$chunk; [[ -n $4 && $out == *$4* ]] && break; else sleep 0.1; fi
      if (( SECONDS > 1.5 )) && [[ -z $sent ]]; then zpty -w z 'true'; sent=1; fi
      [[ -z $4 && -n $sent ]] && (( SECONDS > 3 )) && break
    done
    zpty -w z 'exit'
    sleep 0.3
    zpty -d z
    print -rn -- "$out"`;
  const p = Bun.spawnSync(
    ["zsh", "-f", "-c", driver, "drv", cwd, String(timeoutMs / 1000), zshEnv.join(" "), until ?? ""],
    { stdout: "pipe", stderr: "pipe", env: { HOME } },
  );
  return p.stdout
    .toString()
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b[=>]/g, "")
    .replace(/\r/g, "");
};

// zsh single-quoted shell word; used to keep a path or value intact in the `env -i` command line.
const shellQuote = (s: string): string => `'${s.replaceAll("'", `'\\''`)}'`;

// One byte string as a zsh `$'...'` literal: every non-printable byte becomes \xNN, so control keys, escapes and
// UTF-8 travel through zpty unchanged.
const zshLiteral = (s: string): string => {
  let out = "$'";
  for (const b of Buffer.from(s, "utf8")) {
    if (b === 0x27) out += "\\'";
    else if (b === 0x5c) out += "\\\\";
    else if (b >= 0x20 && b < 0x7f) out += String.fromCharCode(b);
    else out += `\\x${b.toString(16).padStart(2, "0")}`;
  }
  return `${out}'`;
};

// What a widget probe read at the end of a key session: the terminal before the probe and the line-editor
// variables `BUFFER` and `POSTDISPLAY` after it. `screen` has ANSI escapes and carriage returns stripped; when the
// caller passed `measure`, `latencyMs` is the time from writing that step to the terminal output showing `until`.
export interface KeySessionResult {
  screen: string;
  buffer: string;
  postdisplay: string;
  highlights: string[];
  latencyMs?: number;
}

// A login shell at its prompt seeded with `history`, driven key by key through zsh's zpty module. Each string step
// is written as raw bytes (no newline); `{ wait: ms }` pauses while draining output. A probe widget bound to an unused
// key sequence (`\e[199~`) writes BUFFER and POSTDISPLAY to a temp file between markers, so tests can read the line
// editor state, not just what happened to be painted. `screen` is the stripped terminal output produced before the
// probe key was sent. The shell gets this repo's ZDOTDIR/ZIM_HOME and a throwaway history file holding `history`;
// `env` adds the engine switch (and a deja sandbox) exactly as interactiveZsh does. With `measure`, the named step
// is timed from its write to the first terminal output containing `until` (the painted ghost, or any echoed text).
export const keySession = ({
  env = {},
  history,
  steps,
  measure,
  cwd = HOME,
  timeoutMs = 15000,
}: {
  env?: Record<string, string>;
  history: string[];
  steps: (string | { wait: number })[];
  measure?: { step: number; until: string };
  cwd?: string;
  timeoutMs?: number;
}): KeySessionResult => {
  const dir = mkdtempSync(join(tmpdir(), "dots-zsh-keys-"));
  const historyFile = join(dir, "history");
  const probeFile = join(dir, "probe");
  writeFileSync(historyFile, history.map((line) => `${line}\n`).join(""));
  const sentinel = `__DOTS_SETUP_${Math.random().toString(36).slice(2)}__`;
  const probe = "\x1b[199~";
  // Leading space: HIST_IGNORE_SPACE keeps the setup out of zsh's history and out of deja's database (and its
  // preexec clears the sequence state), so the seeded history is all either engine sees. `zle -N` + bindkey in each
  // keymap; the sentinel is split in the command line so the pty echo of the command does not match it.
  const setup =
    ` _dots_probe() { print -rn -- "$BUFFER"$'\\n'"$POSTDISPLAY"$'\\n'"\${(F)region_highlight}" >| "$DOTS_KEY_PROBE"; }; ` +
    `zle -N _dots_probe; for m in viins vicmd emacs _dots_hint; do bindkey -M $m ${zshLiteral(probe)} _dots_probe 2>/dev/null; done; ` +
    `print -r -- "${sentinel.slice(0, 12)}""${sentinel.slice(12)}"`;

  const envWords = [
    `HOME=${shellQuote(HOME)}`,
    "TERM=xterm-256color",
    "LIG_DISABLE=1",
    ...zshEnv
      .filter((entry) => !entry.startsWith("DOTS_HISTFILE="))
      .map((entry) => {
        const i = entry.indexOf("=");
        return `${entry.slice(0, i)}=${shellQuote(entry.slice(i + 1))}`;
      }),
    `DOTS_HISTFILE=${shellQuote(historyFile)}`,
    `DOTS_KEY_PROBE=${shellQuote(probeFile)}`,
    ...Object.entries(env).map(([k, v]) => `${k}=${shellQuote(v)}`),
  ].join(" ");

  const stepCode = steps
    .map((step, i) => {
      if (typeof step !== "string") return `    drain ${(step.wait / 1000).toFixed(3)}`;
      if (measure?.step === i) {
        return `    t0=$EPOCHREALTIME
    zpty -w -n z ${zshLiteral(step)}
    mend=$(( EPOCHREALTIME + 2 ))
    while (( EPOCHREALTIME < mend )); do
      if zpty -r -t z chunk 2>/dev/null; then
        out+=$chunk
        [[ $out == *${shellQuote(measure.until)}* ]] && { measured=$(( (EPOCHREALTIME - t0) * 1000 )); break; }
      else sleep 0.002; fi
    done
    drain 0.04`;
      }
      return `    zpty -w -n z ${zshLiteral(step)}\n    drain 0.04`;
    })
    .join("\n");

  const driver = `
    zmodload zsh/zpty || exit 1
    zmodload zsh/datetime || exit 1
    cd -- "$1" || exit 1
    zpty -b z "env -i $2 zsh -il"
    typeset -F SECONDS=0
    out= chunk= measured=
    drain() {
      local -F end=$(( SECONDS + $1 ))
      while (( SECONDS < end )); do
        if zpty -r -t z chunk 2>/dev/null; then out+=$chunk; else sleep 0.02; fi
      done
    }
    # Wait for startup output to settle: at least one chunk, then 0.4s of quiet (max 10s).
    typeset -F start=$SECONDS last=$SECONDS
    typeset -i got=0
    while (( SECONDS - start < 10 )); do
      if zpty -r -t z chunk 2>/dev/null; then got=1; last=$SECONDS; out+=$chunk; else
        (( got )) && (( SECONDS - last > 0.4 )) && break
        sleep 0.02
      fi
    done
    # Setup command runs at the prompt; wait for its sentinel, then let the next prompt paint.
    zpty -w z ${shellQuote(setup)}
    typeset -F end=$(( SECONDS + 5 ))
    while (( SECONDS < end )) && [[ $out != *${sentinel}* ]]; do
      if zpty -r -t z chunk 2>/dev/null; then out+=$chunk; else sleep 0.02; fi
    done
    drain 0.15
    out=
    ${stepCode}
    screen=$out
    zpty -w -n z ${zshLiteral(probe)}
    end=$(( SECONDS + 2 ))
    while (( SECONDS < end )) && [[ ! -s $3 ]]; do
      if zpty -r -t z chunk 2>/dev/null; then out+=$chunk; else sleep 0.01; fi
    done
    zpty -w -n z $'\\x03'
    drain 0.1
    zpty -w z 'exit'
    drain 0.3
    zpty -d z 2>/dev/null
    [[ -n $measured ]] && print -r -- "DOTS_LATENCY $measured"
    print -rn -- "$screen"`;

  try {
    const p = Bun.spawnSync(
      ["zsh", "-f", "-c", driver, "drv", cwd, envWords, probeFile],
      { stdout: "pipe", stderr: "pipe", env: { HOME }, timeout: timeoutMs },
    );
    let stdout = p.stdout.toString();
    let latencyMs: number | undefined;
    if (stdout.startsWith("DOTS_LATENCY ")) {
      const nl = stdout.indexOf("\n");
      latencyMs = Number(stdout.slice("DOTS_LATENCY ".length, nl));
      stdout = stdout.slice(nl + 1);
    }
    const screen = stdout
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
      .replace(/\x1b\][^\x07]*(\x07|\x1b\\)/g, "")
      .replace(/\x1b[=>]/g, "")
      .replace(/\r/g, "");
    let buffer = "";
    let postdisplay = "";
    let highlights: string[] = [];
    if (!existsSync(probeFile)) {
      throw new Error(`keySession: probe did not run (${p.stderr.toString().trim() || "timeout"})`);
    }
    const [b = "", pd = "", ...hl] = readFileSync(probeFile, "utf8").split("\n");
    buffer = b;
    postdisplay = pd;
    highlights = hl.filter((line) => line.length > 0);
    return { screen, buffer, postdisplay, highlights, ...(latencyMs !== undefined ? { latencyMs } : {}) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};
