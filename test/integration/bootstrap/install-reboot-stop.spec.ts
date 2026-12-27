#!/usr/bin/env bun
// install ends with the reboot instruction and exit 0 when a step (bootstrap:omarchy:update) stopped for a reboot,
// instead of leaving mise's failure as the last word. On a terminal with gum (Omarchy ships it) it asks to reboot now,
// as `omarchy update` does; only a yes runs omarchy-system reboot.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const INSTALL = readFileSync(join(import.meta.dir, "../../../install"), "utf8");
const SNIPPET = INSTALL.match(/# reboot-stop: begin\n[\s\S]*?# reboot-stop: end\n/)?.[0] ?? "";

let t: string;
let marker: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-reboot-stop-"));
  marker = join(t, ".local/state/dots/reboot-required");
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

function finish(status: number, env: Record<string, string> = {}) {
  const script = `set -euo pipefail\nbootstrap_status=${status}\n${SNIPPET}exit "\${bootstrap_status:-0}"\n`;
  const p = Bun.spawnSync(["bash", "-c", script], {
    env: { PATH: "/usr/bin:/bin", HOME: t, ...env }, stdout: "pipe", stderr: "pipe",
  });
  return { code: p.exitCode, err: p.stderr.toString() };
}

// A terminal stand-in (DOTS_TTY), and stubs for gum (answers STUB_GUM: 0 yes, 1 no) and omarchy-system (logs).
function prompt(answer: "yes" | "no", opts: { gum?: boolean; tty?: boolean } = {}) {
  const bin = join(t, "bin");
  rmSync(bin, { recursive: true, force: true });
  mkdirSync(bin, { recursive: true });
  if (opts.gum !== false) {
    writeFileSync(join(bin, "gum"), `#!/bin/sh\necho "gum $*" >> "${join(t, "calls")}"\nexit ${answer === "yes" ? 0 : 1}\n`, { mode: 0o755 });
  }
  writeFileSync(join(bin, "omarchy-system"), `#!/bin/sh\necho "omarchy-system $*" >> "${join(t, "calls")}"\n`, { mode: 0o755 });
  const tty = join(t, "tty");
  if (opts.tty !== false) writeFileSync(tty, "");
  mkdirSync(join(t, ".local/state/dots"), { recursive: true });
  writeFileSync(marker, "");
  const r = finish(1, { PATH: `${bin}:/usr/bin:/bin`, DOTS_TTY: opts.tty === false ? join(t, "none") : tty });
  const calls = existsSync(join(t, "calls")) ? readFileSync(join(t, "calls"), "utf8").trim().split("\n") : [];
  return { ...r, calls };
}

describe("install reboot-stop", () => {
  it("runs after the last bootstrap and before the final exit", () => {
    expect(SNIPPET).not.toBe("");
    expect(INSTALL.indexOf("# reboot-stop: begin")).toBeGreaterThan(INSTALL.lastIndexOf("mise bootstrap "));
    expect(INSTALL.indexOf("# reboot-stop: end")).toBeLessThan(INSTALL.lastIndexOf('exit "${bootstrap_status'));
  });

  it("ends with the reboot instruction, exits 0 and clears the marker", () => {
    mkdirSync(join(t, ".local/state/dots"), { recursive: true });
    writeFileSync(marker, "");
    const r = finish(1);
    expect(r.code).toBe(0);
    expect(r.err.trim().split("\n").at(-1)).toBe(
      "install: reboot needed: run omarchy-system reboot, then: bash ~/.local/share/dots/install",
    );
    expect(existsSync(marker)).toBe(false);
  });

  it("asks to reboot now and, on yes, reboots after saying how to continue", () => {
    const r = prompt("yes");
    expect(r.code).toBe(0);
    expect(r.calls).toEqual([
      "gum confirm Omarchy updated the system and needs a reboot. Reboot now?",
      "omarchy-system reboot",
    ]);
    expect(r.err).toContain("install: after the reboot, continue with: bash ~/.local/share/dots/install");
    expect(existsSync(marker)).toBe(false);
  });

  it("on no, ends with the reboot instruction and does not reboot", () => {
    const r = prompt("no");
    expect(r.code).toBe(0);
    expect(r.calls).not.toContain("omarchy-system reboot");
    expect(r.err.trim().split("\n").at(-1)).toBe(
      "install: reboot needed: run omarchy-system reboot, then: bash ~/.local/share/dots/install",
    );
  });

  it("does not ask without a terminal or without gum", () => {
    for (const opts of [{ tty: false }, { gum: false }]) {
      rmSync(join(t, "calls"), { force: true });
      const r = prompt("yes", opts);
      expect(r.code).toBe(0);
      expect(r.calls).toEqual([]);
      expect(r.err).toContain("install: reboot needed: run omarchy-system reboot");
    }
  });

  it("keeps bootstrap's failure when no reboot was asked for", () => {
    const r = finish(1);
    expect(r.code).toBe(1);
    expect(r.err).not.toContain("reboot");
  });

  it("exits 0 after a clean bootstrap", () => {
    expect(finish(0)).toEqual({ code: 0, err: "" });
  });
});
