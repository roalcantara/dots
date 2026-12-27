#!/usr/bin/env bun
// doctor:vscode-flatpak fails while the Flathub VS Code is installed on Linux; elsewhere it does not apply.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CHECK = join(import.meta.dir, "../../../.mise/tasks/doctor/vscode-flatpak.sh");

let bin: string;
beforeEach(() => {
  bin = mkdtempSync(join(tmpdir(), "vscode-flatpak-"));
});
afterEach(() => rmSync(bin, { recursive: true, force: true }));

function flatpak(installed: boolean) {
  writeFileSync(join(bin, "flatpak"), `#!/bin/sh\n[ "$1" = info ] && exit ${installed ? 0 : 1}\n`, { mode: 0o755 });
}
function check(uname: string) {
  const p = Bun.spawnSync(["bash", CHECK], { env: { PATH: `${bin}:/usr/bin:/bin`, DOTS_UNAME: uname }, stdout: "pipe" });
  return { code: p.exitCode ?? 1, out: p.stdout.toString() };
}

describe("doctor:vscode-flatpak", () => {
  it("fails while the Flatpak is installed on Linux", () => {
    flatpak(true);
    const r = check("Linux");
    expect(r.code).toBe(1);
    expect(r.out).toContain("mise run dots setup vscode");
  });

  it("passes when the Flatpak is gone", () => {
    flatpak(false);
    expect(check("Linux").code).toBe(0);
  });

  it("does not apply on macOS", () => {
    flatpak(true);
    const r = check("Darwin");
    expect(r.code).toBe(0);
    expect(r.out).toContain("does not apply");
  });
});
