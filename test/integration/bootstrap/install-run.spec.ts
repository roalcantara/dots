#!/usr/bin/env bun
// The whole install script, run with stubbed mise, sudo and curl in a throwaway HOME. The other install-* specs run one
// marked block each; this one covers what they cannot: state an earlier run left behind, and how a run ends.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { offOmarchyPath } from "../support/system-path";

const INSTALL = readFileSync(join(import.meta.dir, "../../../install"), "utf8")
  // Never reach this machine's real Homebrew (the cleanup block uninstalls its mise).
  .replaceAll(/\/(opt\/homebrew|home\/linuxbrew\/\.linuxbrew)\/bin\/brew/g, "/nonexistent/brew");

let t: string;
let home: string;
let bin: string;
let marker: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-run-"));
  home = join(t, "home");
  bin = join(t, "bin");
  marker = join(home, ".local/state/dots/reboot-required");
  mkdirSync(join(home, ".local/bin"), { recursive: true });
  mkdirSync(join(home, ".local/state/dots"), { recursive: true });
  mkdirSync(bin);
  const stub = (path: string, body: string) => writeFileSync(path, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  stub(join(bin, "sudo"), "exit 0");
  stub(join(bin, "curl"), "exit 1");
  stub(
    join(home, ".local/bin/mise"),
    `[ "$1" = --version ] && { echo "2099.1.1 stub"; exit 0; }
echo "$*" >> "${t}/calls"
case "$*" in
  *"gh auth"*) exit "\${STUB_GH:-0}" ;;
  bootstrap*) [ -z "\${STUB_REBOOT:-}" ] || : > "${marker}"; exit "\${STUB_BOOTSTRAP:-0}" ;;
esac`,
  );
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

// detached: no controlling terminal, so nothing can open /dev/tty and prompt.
function run(env: Record<string, string> = {}, piped?: string) {
  writeFileSync(join(t, "install"), INSTALL);
  rmSync(join(t, "calls"), { force: true });
  const p = Bun.spawnSync(piped === undefined ? ["bash", join(t, "install")] : ["bash"], {
    env: { PATH: `${bin}:${offOmarchyPath()}`, HOME: home, SHELL: "/bin/zsh", DOTS_TTY: join(t, "no-tty"), ...env },
    stdin: piped === undefined ? "ignore" : Buffer.from(piped),
    detached: true,
    stdout: "pipe",
    stderr: "pipe",
  });
  const calls = existsSync(join(t, "calls")) ? readFileSync(join(t, "calls"), "utf8").trim().split("\n") : [];
  const logDir = join(home, ".local/state/dots/logs/latest.log");
  const log = existsSync(logDir) ? readFileSync(logDir, "utf8") : "";
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() + log, calls };
}
const restoredKeys = (calls: string[]) => calls.some((c) => c.startsWith("run dots setup") && c.endsWith("history secrets"));

describe("install, the whole script", () => {
  it("bootstraps, restores the keys and says it is done", () => {
    const r = run();
    expect(r.code, r.out).toBe(0);
    expect(r.calls.filter((c) => c.startsWith("bootstrap "))).toHaveLength(1);
    expect(restoredKeys(r.calls)).toBe(true);
    expect(r.out).toContain("install: done");
  });

  it("runs the same through curl | bash", () => {
    const r = run({}, INSTALL);
    expect(r.code, r.out).toBe(0);
    expect(restoredKeys(r.calls)).toBe(true);
  });

  it("keeps mise's failure and says how to continue", () => {
    const r = run({ STUB_BOOTSTRAP: "7" });
    expect(r.code).toBe(7);
    expect(r.out).toContain("install: setup failed (exit 7)");
  });

  it("ends with the reboot line when this run asks for a reboot", () => {
    const r = run({ STUB_BOOTSTRAP: "1", STUB_REBOOT: "1" });
    expect(r.code, r.out).toBe(0);
    expect(r.out).toContain("install: reboot needed");
    expect(restoredKeys(r.calls)).toBe(false);
  });

  // `mise bootstrap` or `mise run dots setup omarchy` run by hand leaves the marker: only install removes it.
  it("ignores a reboot marker left by an earlier run", () => {
    writeFileSync(marker, "");
    const ok = run();
    expect(ok.out).not.toContain("reboot needed");
    expect(ok.out).toContain("install: done");
    expect(restoredKeys(ok.calls)).toBe(true);

    writeFileSync(marker, "");
    const failed = run({ STUB_BOOTSTRAP: "7" });
    expect(failed.code).toBe(7);
    expect(failed.out).not.toContain("reboot needed");
  });

  it("says how to continue when the GitHub login fails", () => {
    const r = run({ STUB_GH: "1" });
    expect(r.code).toBe(1);
    expect(r.out).toContain("install: GitHub login failed");
    expect(r.calls.some((c) => c.startsWith("bootstrap "))).toBe(false);
  });

  it("does nothing when the download is cut short", () => {
    const lines = INSTALL.slice(0, INSTALL.lastIndexOf('main "$@"')).split("\n");
    const cuts = lines.map((_, i) => lines.slice(0, i).join("\n")).filter((_, i) => i % 6 === 0);
    cuts.push(INSTALL.slice(0, INSTALL.indexOf('--from-dir "$DOTS"')).trimEnd().replace(/\\$/, ""));
    for (const cut of cuts) {
      const r = run({}, cut);
      expect(r.calls, `cut after: ${cut.slice(-60)}`).toEqual([]);
    }
  }, 30_000);
});
