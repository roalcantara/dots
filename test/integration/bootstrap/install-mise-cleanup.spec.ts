#!/usr/bin/env bun
// install points ~/.local/bin/mise at Homebrew's mise once that one works, and rebuilds the shims that linked to the
// copy it downloaded. The path is never deleted: older shells and the history watcher's unit run it.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const INSTALL = readFileSync(join(import.meta.dir, "../../../install"), "utf8");
const SNIPPET = INSTALL.match(/# mise-cleanup: begin\n[\s\S]*?# mise-cleanup: end\n/)?.[0] ?? "";

let t: string;
let copy: string;
let log: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-mise-cleanup-"));
  copy = join(t, ".local/bin/mise");
  log = join(t, "log");
  mkdirSync(join(t, ".local/bin"), { recursive: true });
  mkdirSync(join(t, "brew/bin"), { recursive: true });
  writeFileSync(copy, "#!/bin/sh\n", { mode: 0o755 });
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

const brewMise = (body: string) =>
  writeFileSync(join(t, "brew/bin/mise"), `#!/bin/sh\necho "$*" >> "${log}"\n${body}\n`, { mode: 0o755 });

// Point the Homebrew prefixes at the temp folder: this machine may have a real one.
function cleanup() {
  const script = SNIPPET.replaceAll("/opt/homebrew", join(t, "brew")).replaceAll("/home/linuxbrew", join(t, "none"));
  const p = Bun.spawnSync(["bash", "-c", `set -euo pipefail\n${script}`], {
    env: { PATH: "/usr/bin:/bin", HOME: t }, stdout: "pipe", stderr: "pipe",
  });
  return { code: p.exitCode, err: p.stderr.toString() };
}

describe("install mise-cleanup", () => {
  it("runs after the last bootstrap", () => {
    expect(SNIPPET).not.toBe("");
    const lastBootstrap = INSTALL.lastIndexOf("mise bootstrap ");
    expect(lastBootstrap).toBeGreaterThan(0);
    expect(INSTALL.indexOf("# mise-cleanup: begin")).toBeGreaterThan(lastBootstrap);
  });

  it("replaces the copy with a link to Homebrew's mise and rebuilds the shims", () => {
    brewMise("exit 0");
    const r = cleanup();
    expect(r).toEqual({ code: 0, err: "" });
    expect(lstatSync(copy).isSymbolicLink()).toBe(true);
    expect(readlinkSync(copy)).toBe(join(t, "brew/bin/mise"));
    expect(readFileSync(log, "utf8")).toContain("reshim --force");
  });

  it("creates the link when an earlier install deleted the copy", () => {
    brewMise("exit 0");
    rmSync(copy);
    expect(cleanup()).toEqual({ code: 0, err: "" });
    expect(readlinkSync(copy)).toBe(join(t, "brew/bin/mise"));
  });

  it("keeps the copy when Homebrew has no mise", () => {
    expect(cleanup()).toEqual({ code: 0, err: "" });
    expect(existsSync(copy)).toBe(true);
  });

  it("keeps the copy when Homebrew's mise does not run", () => {
    brewMise("exit 1");
    expect(cleanup().code).toBe(0);
    expect(existsSync(copy)).toBe(true);
  });

  it("does nothing on a re-run, when the link is in place", () => {
    brewMise("exit 0");
    rmSync(copy);
    symlinkSync(join(t, "brew/bin/mise"), copy);
    expect(cleanup()).toEqual({ code: 0, err: "" });
    expect(existsSync(log)).toBe(false);
  });

  it("says what to run when the shims cannot be rebuilt", () => {
    brewMise('[ "$1" != reshim ]');
    const r = cleanup();
    expect(r.code).toBe(0);
    expect(r.err).toContain("mise reshim --force");
  });
});
