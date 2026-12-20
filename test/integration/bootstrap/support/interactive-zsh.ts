// A real interactive zsh in a PTY, loading the owner's ~/.config/zsh (linked to this repo), for tests that need ZLE
// widgets and key bindings as a terminal sees them. Prints only what `script` prints.
// DOTS_ZDOTDIR points every zsh spec at another config (a worktree's config/zsh); DOTS_ZIM_HOME at a zim home under
// $HOME (zim::foreign skips one outside it), so a test run never rebuilds the live one.
// DOTS_HISTFILE gives every spec shell a throwaway history file, so none reads or rewrites the owner's.
import { expect } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOME = process.env.HOME as string;

export const ZDOT: string = process.env.DOTS_ZDOTDIR ?? `${HOME}/.config/zsh`;
if (ZDOT !== `${HOME}/.config/zsh` && !process.env.DOTS_ZIM_HOME) {
  throw new Error(`DOTS_ZDOTDIR=${ZDOT} needs DOTS_ZIM_HOME (a zim home under $HOME), or the run rebuilds the live zim`);
}
export const HISTORY: string = join(mkdtempSync(join(tmpdir(), "dots-zsh-history-")), "history");
export const zshEnv: string[] = [
  `ZDOTDIR=${ZDOT}`,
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
