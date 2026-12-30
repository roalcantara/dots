#!/usr/bin/env bun
// install ends a good run with "done" and its log, not with the last step's output; a failed run and a reboot stop
// print their own last line instead. While the session's shell is not zsh yet, Omarchy is asked to log out (as the
// reboot stop asks to reboot): only on a yes, and only with a terminal.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const INSTALL = readFileSync(join(import.meta.dir, "../../../install"), "utf8");
const SNIPPET = INSTALL.match(/# done: begin\n[\s\S]*?# done: end\n/)?.[0] ?? "";

let t: string;
let stubs: string;
let calls: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-done-"));
  stubs = join(t, "stubs");
  calls = join(t, "calls");
  mkdirSync(stubs);
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

// gum answers yes (exit 0) or no (exit 1); omarchy-system records what it was asked to do.
function omarchy(answer: "yes" | "no") {
  writeFileSync(join(stubs, "gum"), `#!/bin/sh\necho "gum $*" >> "${calls}"\n${answer === "yes" ? "exit 0" : "exit 1"}\n`, { mode: 0o755 });
  writeFileSync(join(stubs, "omarchy-system"), `#!/bin/sh\necho "omarchy-system $*" >> "${calls}"\n`, { mode: 0o755 });
}
const called = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");

function run(vars: Record<string, string>) {
  const set = Object.entries(vars).map(([k, v]) => `${k}=${JSON.stringify(v)}`).join("\n");
  const p = Bun.spawnSync(["bash", "-c", `set -euo pipefail\nDOTS_LOG=/tmp/x.log\n${set}\n${SNIPPET}`], {
    // No Omarchy unless a test adds its stubs (omarchy-system is never in /usr/bin). /dev/null stands in for the terminal.
    env: { PATH: `${stubs}:/usr/bin:/bin`, HOME: t, DOTS_TTY: "/dev/null" }, stdout: "pipe", stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("install done", () => {
  it("comes after the reboot stop, right before the exit", () => {
    expect(SNIPPET).not.toBe("");
    expect(INSTALL.indexOf("# done: begin")).toBeGreaterThan(INSTALL.indexOf("# reboot-stop: end"));
    expect(INSTALL.trimEnd().endsWith('# done: end\n  exit "${bootstrap_status:-0}"\n}\n\nmain "$@"')).toBe(true);
  });

  it("says done and where the log is after a good run", () => {
    omarchy("yes");
    mkdirSync(join(t, ".local", "state", "dots"), { recursive: true });
    writeFileSync(join(t, ".local", "state", "dots", "finished"), "");
    expect(run({ PROFILE: "desktop", SHELL: "/usr/bin/zsh" })).toEqual({ code: 0, out: "\ninstall: done; log: /tmp/x.log\n", err: "" });
    expect(called()).toBe(""); // already zsh: nothing to ask
  });

  it("names the command for what this setup left out, until it has finished once", () => {
    const r = run({ PROFILE: "desktop", SHELL: "/usr/bin/zsh" });
    expect(r.out).toContain("mise run dots finish");
    expect(run({ PROFILE: "container", SHELL: "/usr/bin/zsh" }).out).not.toContain("dots finish");
  });

  it("says to log in again off Omarchy while the session's shell is not zsh yet", () => {
    expect(run({ PROFILE: "desktop", SHELL: "/bin/bash" }).out).toContain("install: log out and back in to start zsh");
  });

  it("logs out on Omarchy when the answer is yes", () => {
    omarchy("yes");
    const r = run({ PROFILE: "desktop", SHELL: "/bin/bash" });
    expect(r.code).toBe(0);
    expect(called()).toContain("gum confirm");
    expect(called()).toContain("omarchy-system logout");
    expect(r.out).not.toContain("log out and back in");
  });

  it("stays logged in on Omarchy when the answer is no, and says to log in again", () => {
    omarchy("no");
    const r = run({ PROFILE: "desktop", SHELL: "/bin/bash" });
    expect(called()).not.toContain("omarchy-system");
    expect(r.out).toContain("install: log out and back in to start zsh");
  });

  it("never asks without a terminal", () => {
    omarchy("yes");
    const r = run({ PROFILE: "desktop", SHELL: "/bin/bash", DOTS_TTY: join(t, "no-tty") });
    expect(called()).toBe("");
    expect(r.out).toContain("install: log out and back in to start zsh");
  });

  it("never asks or says it in a container, which keeps its shell", () => {
    omarchy("yes");
    expect(run({ PROFILE: "container", SHELL: "/bin/bash" }).out).not.toContain("log out");
    expect(called()).toBe("");
  });

  it("says nothing after a failed run", () => {
    omarchy("yes");
    expect(run({ PROFILE: "desktop", SHELL: "/bin/bash", bootstrap_status: "1" })).toEqual({ code: 0, out: "", err: "" });
    expect(called()).toBe("");
  });
});
