// env::options' history settings, run alone in a clean zsh (`zsh -f`) against a temp XDG_STATE_HOME: no real shell
// starts, so the owner's history is never read or written.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ENV_ZSH = readFileSync(join(import.meta.dir, "../../../config/zsh/opt/rc.d/env.zsh"), "utf8");
const OPTIONS = ENV_ZSH.match(/^env::options\(\) \{\n[\s\S]*?^\}\n/m)?.[0] ?? "";

let t = "";
beforeEach(() => { t = mkdtempSync(join(tmpdir(), "zsh-history-options-")); });
afterEach(() => rmSync(t, { recursive: true, force: true }));

// Runs env::options after `pre`, in a zsh whose environment holds only `env`, and prints `post`.
const run = (pre: string, post: string, env: Record<string, string> = {}) => {
  const p = Bun.spawnSync(
    ["env", "-i", `HOME=${t}`, `XDG_STATE_HOME=${t}/state`, ...Object.entries(env).map(([k, v]) => `${k}=${v}`),
      Bun.which("zsh") ?? "zsh", "-f", "-c", `${OPTIONS}\n${pre}\nenv::options\n${post}\nzshexit_functions=()`],
    { stdout: "pipe", stderr: "pipe" },
  );
  expect(p.stderr.toString()).toBe("");
  return p.stdout.toString().trim();
};

describe("env::options history", () => {
  it("keeps 20000 events in memory and 10000 in the file, whatever /etc/zshrc set before it", () => {
    // /etc/zshrc's values; zim's environment module raises them later, but only when zim loads.
    expect(run("HISTSIZE=2000 SAVEHIST=1000", "print -r -- $HISTSIZE $SAVEHIST")).toBe("20000 10000");
  });

  it("puts the history in XDG state", () => {
    expect(run("", "print -r -- $HISTFILE")).toBe(`${t}/state/zsh/history`);
  });

  it("uses DOTS_HISTFILE instead, so test shells write a throwaway file", () => {
    expect(run("", "print -r -- $HISTFILE", { DOTS_HISTFILE: `${t}/throwaway` })).toBe(`${t}/throwaway`);
  });

  it("does not pass an inherited, exported HISTFILE on to child processes", () => {
    expect(run("", "env | grep '^HISTFILE=' || print -r -- none", { HISTFILE: `${t}/old` })).toBe("none");
  });
});
