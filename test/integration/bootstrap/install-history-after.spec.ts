#!/usr/bin/env bun
// install restores the dotfile history after `mise bootstrap` returns (mise cannot pull it inside its own run), then
// reruns the parts that need its keys; never after a failed or stopped bootstrap, never in containers.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

function finish(opts: { status?: number; profile?: string; rc?: number; gh?: boolean } = {}) {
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
  return { code: p.exitCode, calls };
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

  it("does nothing after a failed or stopped bootstrap", () => {
    const r = finish({ status: 1 });
    expect(r.code).toBe(1);
    expect(r.calls).toEqual([]);
  });

  it("does nothing in the container profile", () => {
    expect(finish({ profile: "container" }).calls).toEqual([]);
  });

  it("fails install when the restore fails", () => {
    expect(finish({ rc: 3 }).code).toBe(3);
  });
});
