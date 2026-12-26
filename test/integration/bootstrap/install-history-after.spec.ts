#!/usr/bin/env bun
// install restores the dotfile history after `mise bootstrap` returns (mise cannot pull it inside its own run), then
// reruns the parts that need its keys: after a clean bootstrap, and after a failed one once the dotfiles phase linked
// ~/.gnupg; never before that phase, never when a step stopped for a reboot, never in containers.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const INSTALL = readFileSync(join(import.meta.dir, "../../../install"), "utf8");
const SNIPPET = INSTALL.match(/# history-after: begin\n[\s\S]*?# history-after: end\n/)?.[0] ?? "";

let t: string;
let log: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-history-after-"));
  log = join(t, "calls");
  mkdirSync(join(t, "bin"));
  writeFileSync(
    join(t, "bin", "mise"),
    `#!/bin/sh\necho "$PWD|$*|\${GIT_CONFIG_COUNT:-}" >> "${log}"\nexit "\${STUB_RC:-0}"\n`,
    { mode: 0o755 },
  );
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

function finish(opts: { status?: number; profile?: string; rc?: number; gh?: boolean; linked?: boolean; reboot?: boolean } = {}) {
  if (opts.linked) symlinkSync(".config/gnupg", join(t, ".gnupg"));
  if (opts.reboot) {
    mkdirSync(join(t, ".local", "state", "dots"), { recursive: true });
    writeFileSync(join(t, ".local", "state", "dots", "reboot-required"), "");
  }
  const pre = [
    "set -euo pipefail",
    `PROFILE=${opts.profile ?? "desktop"}`,
    "tty_in=/dev/null",
    opts.gh ? "gh_git_env=(GIT_CONFIG_COUNT=2)" : "gh_git_env=()",
    opts.status === undefined ? "" : `bootstrap_status=${opts.status}`,
  ].join("\n");
  const p = Bun.spawnSync(["bash", "-c", `${pre}\n${SNIPPET}exit "\${bootstrap_status:-0}"\n`], {
    env: { PATH: `${join(t, "bin")}:/usr/bin:/bin`, HOME: t, STUB_RC: String(opts.rc ?? 0) },
    stdout: "pipe", stderr: "pipe",
  });
  let calls: string[] = [];
  try { calls = readFileSync(log, "utf8").trim().split("\n").filter(Boolean); } catch {}
  return { code: p.exitCode, calls, err: p.stderr.toString() };
}

describe("install history-after", () => {
  it("runs after the hand-over and before the mise cleanup", () => {
    expect(SNIPPET).not.toBe("");
    expect(INSTALL.indexOf("# history-after: begin")).toBeGreaterThan(INSTALL.indexOf("# handover: end"));
    expect(INSTALL.indexOf("# history-after: end")).toBeLessThan(INSTALL.indexOf("# mise-cleanup: begin"));
  });

  it("restores the history, then secrets, from HOME after a clean bootstrap", () => {
    const r = finish({ gh: true });
    expect(r.code).toBe(0);
    expect(r.calls).toEqual([`${t}|run dots setup --profile desktop --no-remind history secrets|2`]);
  });

  it("does nothing after a failure before the dotfiles phase (no ~/.gnupg link)", () => {
    const r = finish({ status: 1 });
    expect(r.code).toBe(1);
    expect(r.calls).toEqual([]);
    expect(r.err).toContain("mise run dots setup history secrets");
  });

  it("restores after a failed bootstrap once ~/.gnupg links to ~/.config/gnupg, keeping its status", () => {
    const r = finish({ status: 1, linked: true });
    expect(r.code).toBe(1);
    expect(r.calls).toEqual([`${t}|run dots setup --profile desktop --no-remind history secrets|`]);
    expect(r.err).toContain("bash ~/.local/share/dots/install");
    expect(r.err).not.toContain("mise run dots setup history secrets");
  });

  it("keeps the bootstrap's status when the restore also fails", () => {
    expect(finish({ status: 1, linked: true, rc: 3 }).code).toBe(1);
  });

  it("does nothing and prints nothing when a step stopped for a reboot", () => {
    const r = finish({ status: 1, linked: true, reboot: true });
    expect(r.calls).toEqual([]);
    expect(r.err).toBe("");
  });

  it("prints nothing after a clean run", () => {
    expect(finish().err).toBe("");
  });

  it("does nothing in the container profile", () => {
    expect(finish({ profile: "container" }).calls).toEqual([]);
  });

  it("fails install when the restore fails", () => {
    expect(finish({ rc: 3 }).code).toBe(3);
  });
});
