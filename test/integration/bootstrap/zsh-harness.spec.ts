// The zsh test harnesses refuse a run that would rebuild the live zim: another config (DOTS_ZDOTDIR) with no zim home
// of its own (DOTS_ZIM_HOME) falls back to ~/.local/state/zim, and a newer .zimrc makes zim::load run `zimfw init` there.
import { describe, expect, it } from "bun:test";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const HOME = process.env.HOME as string;
const env = { HOME, PATH: process.env.PATH ?? "", DOTS_ZDOTDIR: "/tmp/another/config/zsh" };

describe("a run against another config without its own zim home", () => {
  it("the Bun harness refuses to load", () => {
    const p = Bun.spawnSync(["bun", "-e", `await import(${JSON.stringify(join(import.meta.dir, "support/interactive-zsh.ts"))})`], { env, stdout: "pipe", stderr: "pipe" });
    expect(p.exitCode).not.toBe(0);
    expect(p.stderr.toString()).toContain("DOTS_ZIM_HOME");
  });

  it("zsh-verify.sh refuses to run", () => {
    const p = Bun.spawnSync([join(REPO, "script/zsh-verify.sh"), "syntax"], { env, stdout: "pipe", stderr: "pipe" });
    expect(p.exitCode).not.toBe(0);
    expect(p.stderr.toString()).toContain("DOTS_ZIM_HOME");
  });
});
