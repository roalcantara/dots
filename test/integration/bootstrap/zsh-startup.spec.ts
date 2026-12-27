#!/usr/bin/env bun
// How each kind of zsh starts: which config it reads, the PATH it ends with, and the history settings.
// Every shell runs in a PTY (`script`) with LIG_DISABLE=1 and the harness's throwaway history (DOTS_HISTFILE).
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, appendFileSync, realpathSync, rmSync } from "node:fs";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { HISTORY, zshEnv } from "./support/interactive-zsh";
import { inPty } from "../support/pty";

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
      ...inPty([Bun.which("zsh") ?? "zsh", flag, script]),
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

  // A Linux desktop terminal is a non-login shell, and a session that never ran a login shell (X11's Xsession reads only
  // ~/.profile) hands it the system PATH: the shell builds PATH itself once, as no ancestor ran .zprofile.
  it("zsh -ic with no login parent (a Linux desktop terminal) builds the PATH itself", () => {
    expect(brewFirst(pathOf("-ic", { PATH: "/usr/bin:/bin:/usr/sbin:/sbin" }))).toBe(true);
  });

  it("zsh -ic under a login parent keeps the PATH it inherited", () => {
    const inherited = ["/parent/bin", ...pathOf("-lc")];
    // mise's hook may put its tools first; rebuilding would put .zprofile's brew dirs ahead of /parent/bin.
    const p = pathOf("-ic", { PATH: inherited.join(":"), DOTS_ZPROFILE: "1" });
    expect(p.indexOf("/parent/bin")).toBeLessThan(p.findIndex((d) => d.includes("brew/")));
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
    // realpath: ~/.config/zsh is a link into the checkout, and its .profile sits next to the real folder.
    const zdot = realpathSync(zshEnv.find((e) => e.startsWith("ZDOTDIR="))?.slice("ZDOTDIR=".length) ?? join(HOME, ".config/zsh"));
    cpSync(join(zdot, "..", ".profile"), join(tmp, ".profile"));
    cpSync(zdot, join(tmp, "zsh"), { recursive: true });
    appendFileSync(join(tmp, "zsh", ".zprofile"), `\neval "$(${Bun.which("brew") ?? "/opt/homebrew/bin/brew"} shellenv)"\n`);
  });
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));

  it("leaves zsh -lc's PATH unchanged: same entries, same order", () => {
    expect(pathOf("-lc", { ZDOTDIR: join(tmp, "zsh") })).toEqual(pathOf("-lc"));
  });
});

// /etc/zshrc sources /etc/zshrc_Apple_Terminal in Terminal.app, whose session restore writes $ZDOTDIR/.zsh_sessions
// (inside the repo checkout) and moves HISTFILE to a per-tab file. The config turns it off.
describe("Terminal.app", () => {
  it("starts no shell session: no restore files, the history stays in HISTFILE", () => {
    const out = run(["-lic", "print -r -- ${SHELL_SESSION_DID_INIT:-0} $HISTFILE"], { TERM_PROGRAM: "Apple_Terminal", TERM_SESSION_ID: "dots-spec" }, { rawHistory: true });
    expect(out.trim()).toBe(`0 ${HISTORY}`);
  });
});

describe("history settings", () => {
  // The default location is env::options' (zsh-history-options.spec.ts); spec shells write the harness's throwaway file.
  it.each(["-lic", "-ic"])("zsh %s keeps the history settings, in the throwaway file", (flag) => {
    const out = run([flag, "print -r -- $HISTFILE $HISTSIZE $SAVEHIST"], {}, { rawHistory: true });
    expect(out.trim()).toBe(`${HISTORY} 20000 10000`);
  });
});

// VS Code's shell integration starts zsh with ZDOTDIR=$USER_ZDOTDIR, which is the inherited ZDOTDIR or else $HOME: from
// the Dock (launchd sets no ZDOTDIR) .profile sees ZDOTDIR=$HOME, and keeping it would load ~/.zshrc instead of the config.
describe("ZDOTDIR from .profile", () => {
  const zdotdir = (inherited: string) =>
    Bun.spawnSync(["env", "-i", `HOME=${HOME}`, `ZDOTDIR=${inherited}`, "sh", "-c", `. ${join(REPO, "config/.profile")}; echo "$ZDOTDIR"`], {
      stdout: "pipe", stderr: "pipe",
    }).stdout.toString().trim();

  it("replaces an inherited ZDOTDIR=$HOME (VS Code started from the Dock) with ~/.config/zsh", () => {
    expect(zdotdir(HOME)).toBe(`${HOME}/.config/zsh`);
  });

  it("keeps any other inherited ZDOTDIR (a worktree's test run)", () => {
    expect(zdotdir("/tmp/wt/config/zsh")).toBe("/tmp/wt/config/zsh");
  });
});

// Docker Desktop's installer appends a PATH line to ~/.profile, which is config/.profile: it lands in the repo and
// reaches every machine and container, so it must name no one's home folder and add only a folder that exists.
describe("Docker Desktop's PATH line in .profile", () => {
  const pathFrom = (home: string) =>
    Bun.spawnSync(["env", "-i", `HOME=${home}`, "PATH=/usr/bin:/bin", "sh", "-c", `. ${join(REPO, "config/.profile")} >/dev/null 2>&1; echo "$PATH"`], {
      stdout: "pipe", stderr: "pipe",
    }).stdout.toString().trim().split(":");

  it("adds $HOME/.docker/bin when it exists", () => {
    const home = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "docker-home-"));
    mkdirSync(join(home, ".docker/bin"), { recursive: true });
    try { expect(pathFrom(home)).toContain(join(home, ".docker/bin")); } finally { rmSync(home, { recursive: true, force: true }); }
  });

  it("adds no .docker/bin folder that does not exist", () => {
    const home = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "docker-home-"));
    try { expect(pathFrom(home).filter((d) => d.endsWith("/.docker/bin"))).toEqual([]); } finally { rmSync(home, { recursive: true, force: true }); }
  });
});

// z_trace=1 traces startup into tmp/ next to the .zshenv that ran, so a checkout's run (a worktree's ZDOTDIR) logs
// into its own folder, not the live ~/.config/zsh. The copy has no tmp/ yet, like a fresh worktree.
describe("z_trace", () => {
  it("writes the startup trace into tmp/ of the config that ran", () => {
    const tmp = mkdtempSync(join(process.env.TMPDIR ?? "/tmp", "z-trace-"));
    try {
      cpSync(join(REPO, "config/.profile"), join(tmp, ".profile"));
      cpSync(join(REPO, "config/zsh"), join(tmp, "zsh"), { recursive: true, filter: (src) => !src.endsWith("/config/zsh/tmp") });
      const p = Bun.spawnSync(["env", "-i", `HOME=${HOME}`, `ZDOTDIR=${join(tmp, "zsh")}`, "z_trace=1", "zsh", "-c", "print $$"], { stdout: "pipe", stderr: "pipe" });
      const pid = p.stdout.toString().trim();
      expect(existsSync(join(tmp, "zsh", "tmp", `benchmark.${pid}.start.log`))).toBe(true);
      rmSync(join(HOME, ".config/zsh/tmp", `benchmark.${pid}.start.log`), { force: true });
    } finally { rmSync(tmp, { recursive: true, force: true }); }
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
