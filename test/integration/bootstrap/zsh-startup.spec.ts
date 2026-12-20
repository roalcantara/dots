#!/usr/bin/env bun
// How each kind of zsh starts: which config it reads, the PATH it ends with, and the history settings.
// Every shell runs in a PTY (`script`) with LIG_DISABLE=1 and, unless a test reads the history settings, HISTFILE=/dev/null.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cpSync, mkdtempSync, appendFileSync, rmSync } from "node:fs";
import { join } from "node:path";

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
      "env", "-i", `HOME=${HOME}`, "TERM=xterm-256color", "LIG_DISABLE=1",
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
