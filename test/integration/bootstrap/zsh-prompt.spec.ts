#!/usr/bin/env bun
// The prompt and zim as a terminal shows them: a real login shell at its prompt (promptSession), plus state probes.
// Assertions are about behaviour (powerlevel10k drew the prompt, git shows up), never the owner's segments or colours.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { interactiveZsh, promptSession, ZDOT } from "./support/interactive-zsh";

const HOME = process.env.HOME as string;
const USER = userInfo().username;

describe.skipIf(!existsSync(join(ZDOT, ".zshrc")))("prompt and zim", () => {
  let repo: string;

  beforeAll(() => {
    repo = mkdtempSync(join(HOME, ".cache", "dots-prompt-repo-"));
    execFileSync("git", ["init", "-q", "-b", "dots-probe-branch"], { cwd: repo });
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", "commit", "-q", "--allow-empty", "-m", "x"], { cwd: repo });
  });

  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it("powerlevel10k draws the prompt, not /etc/zshrc's", () => {
    const out = promptSession();
    expect(out.trim().length).toBeGreaterThan(0);
    // /etc/zshrc's PS1 is `%n@%m %1~ %# `: user@host dir %
    expect(out).not.toMatch(new RegExp(`(^|\\n)${USER}@[^ \\n]+ [^ \\n]+ [%#] `));
    expect(interactiveZsh("print -r -- ${+functions[p10k]}").trim()).toBe("1");
  });

  it("in a git repo the prompt shows the branch", () => {
    expect(promptSession({ cwd: repo, until: "dots-probe-branch" })).toContain("dots-probe-branch");
  });

  it("the instant-prompt cache exists after a session", () => {
    promptSession();
    const cache = join(process.env.XDG_CACHE_HOME ?? join(HOME, ".cache"), `p10k-instant-prompt-${USER}.zsh`);
    expect(existsSync(cache)).toBe(true);
  });

  it("nothing is printed during startup", () => {
    expect(promptSession()).not.toMatch(
      /console output during zsh initialization|already initialized|zim::load|command not found|no such file/i,
    );
  });

  it("compinit ran once and zim's and lazy completions are registered", () => {
    expect(interactiveZsh("print -r -- ${+_comps[git]} ${+_comps[xc]} ${+functions[compdef]}").trim()).toBe("1 1 1");
  });
});
