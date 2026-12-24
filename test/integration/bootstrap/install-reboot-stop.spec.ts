#!/usr/bin/env bun
// install ends with the reboot instruction and exit 0 when a step (bootstrap:omarchy:update) stopped for a reboot,
// instead of leaving mise's failure as the last word.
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

function finish(status: number) {
  const script = `set -euo pipefail\nbootstrap_status=${status}\n${SNIPPET}exit "\${bootstrap_status:-0}"\n`;
  const p = Bun.spawnSync(["bash", "-c", script], {
    env: { PATH: "/usr/bin:/bin", HOME: t }, stdout: "pipe", stderr: "pipe",
  });
  return { code: p.exitCode, err: p.stderr.toString() };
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

  it("keeps bootstrap's failure when no reboot was asked for", () => {
    const r = finish(1);
    expect(r.code).toBe(1);
    expect(r.err).not.toContain("reboot");
  });

  it("exits 0 after a clean bootstrap", () => {
    expect(finish(0)).toEqual({ code: 0, err: "" });
  });
});
