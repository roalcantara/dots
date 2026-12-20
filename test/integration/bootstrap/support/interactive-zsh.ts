// A real interactive zsh in a PTY, loading the owner's ~/.config/zsh (linked to this repo), for tests that need ZLE
// widgets and key bindings as a terminal sees them. Prints only what `script` prints.
// DOTS_ZDOTDIR points every zsh spec at another config (a worktree's config/zsh); DOTS_ZIM_HOME at a zim home under
// $HOME (zim::foreign skips one outside it), so a test run never rebuilds the live one.
import { expect } from "bun:test";

const HOME = process.env.HOME as string;

export const ZDOT: string = process.env.DOTS_ZDOTDIR ?? `${HOME}/.config/zsh`;
export const zshEnv: string[] = [
  `ZDOTDIR=${ZDOT}`,
  ...(process.env.DOTS_ZIM_HOME ? [`ZIM_HOME=${process.env.DOTS_ZIM_HOME}`] : []),
];

const BEGIN = "__DOTS_BEGIN__";
const END = "__DOTS_END__";

// HISTFILE=/dev/null + SAVEHIST=0: never touch the owner's real zsh history.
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
