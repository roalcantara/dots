#!/usr/bin/env bun
// How each kind of zsh starts: which config it reads, the PATH it ends with, and the history settings.
// Every shell runs in a PTY (`script`) with LIG_DISABLE=1 and, unless a test reads the history settings, HISTFILE=/dev/null.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, appendFileSync, rmSync } from "node:fs";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { zshEnv } from "./support/interactive-zsh";

const HOME = process.env.HOME as string;
const REPO = join(import.meta.dir, "../../..");

type Opts = { rawHistory?: boolean };

// run(["-ic", cmd], env): a zsh started the way a terminal starts it, with only HOME, TERM and `env` inherited.
const run = (args: [string, string], env: Record<string, string> = {}, { rawHistory = false }: Opts = {}) => {
  const [flag, cmd] = args;
  // Markers keep only the command's own output: the exit hooks print after it.
  const body = `print -r -- __DOTS_BEGIN__; ${cmd}; print -r -- __DOTS_END__`;
  const script = rawHistory ? body : `HISTFILE=/dev/null; SAVEHIST=0; ${body}`;
  const p = Bun.spawnSync(
    [
      "env", "-i", `HOME=${HOME}`, "TERM=xterm-256color", "LIG_DISABLE=1", ...zshEnv,
      ...Object.entries(env).map(([k, v]) => `${k}=${v}`),
      "script", "-q", "/dev/null", Bun.which("zsh") ?? "zsh", flag, script,
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  const out = p.stdout.toString().replace(/\r/g, "");
  const start = out.indexOf("__DOTS_BEGIN__\n");
  const end = out.lastIndexOf("\n__DOTS_END__");
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return out.slice(start + "__DOTS_BEGIN__\n".length, end);
};

describe("zsh startup targets", () => {
  let tmp: string;
  let zim: string;

  beforeAll(() => {
    // A config root shaped like the repo's config/: .profile beside zsh/, plus a probe line in .zshrc.
    tmp = mkdtempSync(join(HOME, ".cache", "dots-zsh-target-"));
    cpSync(join(REPO, "config/.profile"), join(tmp, ".profile"));
    cpSync(join(REPO, "config/zsh"), join(tmp, "zsh"), { recursive: true });
    appendFileSync(join(tmp, "zsh/.zshrc"), "\ntypeset -g DOTS_PROBE=worktree\n");
    // zim::foreign skips a ZIM_HOME outside HOME, so the copy lives under it.
    zim = join(tmp, "zim");
    cpSync(process.env.DOTS_ZIM_HOME ?? join(HOME, ".local/state/zim"), zim, { recursive: true });
  });

  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("a shell started with another ZDOTDIR and ZIM_HOME keeps both", () => {
    const zdot = join(tmp, "zsh");
    const out = run(["-ic", "print -r -- $ZDOTDIR $ZIM_HOME ${DOTS_PROBE:-live}"], { ZDOTDIR: zdot, ZIM_HOME: zim });
    expect(out.trim()).toBe(`${zdot} ${zim} worktree`);
  });
});

const pathOf = (flag: string, env: Record<string, string> = {}) => run([flag, "print -l $path"], env).trim().split("\n");
const brewFirst = (p: string[]) =>
  p.indexOf("/opt/homebrew/bin") >= 0 && p.indexOf("/opt/homebrew/bin") < p.indexOf("/usr/bin");

describe.skipIf(!existsSync("/opt/homebrew/bin/brew"))("PATH per shell kind", () => {
  it("zsh -lc (how IDEs and agents resolve env) has brew ahead of /usr/bin", () => {
    expect(brewFirst(pathOf("-lc"))).toBe(true);
  });

  it("zsh -lic has brew ahead of /usr/bin", () => {
    expect(brewFirst(pathOf("-lic"))).toBe(true);
  });

  it("zsh -lc has ~/.local/bin and no duplicates", () => {
    const p = pathOf("-lc");
    expect(p).toContain(`${HOME}/.local/bin`);
    expect(new Set(p).size).toBe(p.length);
  });

  it("zsh -ic under a login parent inherits brew", () => {
    expect(brewFirst(pathOf("-ic", { PATH: pathOf("-lc").join(":") }))).toBe(true);
  });
});

// The keybindings in opt/keybindings target viins: /etc/zshrc's bindkey calls load zle before EDITOR is set, so zsh
// would pick emacs from the missing EDITOR unless the config chooses the keymap itself.
describe("line editor", () => {
  it("zsh -lic starts in vi insert mode, with no EDITOR inherited", () => {
    expect(run(["-lic", "bindkey -lL main"]).trim()).toBe("bindkey -A viins main");
  });
});

// Installers (Homebrew's among them) append `eval "$(brew shellenv)"` or `export PATH=...` to ~/.zprofile, which is
// config/zsh/.zprofile. A scalar PATH assignment slips past `typeset -U path`, so it would repeat and reorder entries.
describe("an installer's line appended to .zprofile", () => {
  let tmp = "";
  beforeAll(() => {
    tmp = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "zprofile-installer-"));
    const zdot = zshEnv.find((e) => e.startsWith("ZDOTDIR="))?.slice("ZDOTDIR=".length) ?? join(HOME, ".config/zsh");
    cpSync(join(zdot, "..", ".profile"), join(tmp, ".profile"));
    cpSync(zdot, join(tmp, "zsh"), { recursive: true });
    appendFileSync(join(tmp, "zsh", ".zprofile"), `\neval "$(${Bun.which("brew") ?? "/opt/homebrew/bin/brew"} shellenv)"\n`);
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("leaves zsh -lc's PATH unchanged: same entries, same order", () => {
    expect(pathOf("-lc", { ZDOTDIR: join(tmp, "zsh") })).toEqual(pathOf("-lc"));
  });
});

describe("history settings", () => {
  it.each(["-lic", "-ic"])("zsh %s keeps the history settings", (flag) => {
    // Reads what the config set, then points HISTFILE at /dev/null before the shell saves on exit.
    const out = run([flag, "print -r -- $HISTFILE $HISTSIZE $SAVEHIST; HISTFILE=/dev/null"], {}, { rawHistory: true });
    expect(out.trim()).toBe(`${HOME}/.local/state/zsh/history 20000 10000`);
  });
});

describe("history location", () => {
  it("bash never inherits zsh's HISTFILE from .profile", () => {
    const p = Bun.spawnSync(["env", "-i", `HOME=${HOME}`, "bash", "-c", `. ${join(REPO, "config/.profile")}; echo "\${HISTFILE:-unset}"`], {
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(p.stdout.toString().trim()).toBe("unset");
  });
});
