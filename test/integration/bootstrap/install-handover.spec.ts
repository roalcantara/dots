#!/usr/bin/env bun
// install hands over once to `mise bootstrap --from ... --config-dir config/mise`, pinned to config.toml's
// min_version, skipping GitHub login and user phase for containers, omitting --update on Omarchy, and passing
// --force-dotfiles everywhere (since mise 2026.12.16 it backs conflicting dotfiles up in its state directory).
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { offOmarchyPath } from "../support/system-path";

const REPO = join(import.meta.dir, "../../..");
const INSTALL = readFileSync(join(REPO, "install"), "utf8");
const CONFIG = Bun.TOML.parse(readFileSync(join(REPO, "config/mise/config.toml"), "utf8")) as {
  min_version?: string;
};
const HANDOVER = INSTALL.match(/# handover: begin\n[\s\S]*?# handover: end\n/)?.[0] ?? "";

let t: string;
let home: string;
let bin: string;
let log: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-handover-"));
  home = join(t, "home");
  bin = join(t, "bin");
  log = join(t, "mise.log");
  mkdirSync(home, { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "mise"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexit 0\n`);
  chmodSync(join(bin, "mise"), 0o755);
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function runHandover(extraEnv: Record<string, string> = {}) {
  expect(HANDOVER).not.toBe("");
  const preamble = [
    "set -euo pipefail",
    'DOTS="$HOME/.local/share/dots"',
    'REPO="${DOTS_REPO:-https://github.com/roalcantara/dots.git}"',
    'HISTORY="${DOTS_HISTORY:-https://github.com/roalcantara/dots-history.git}"',
    'PROFILE="${DOTS_PROFILE:-desktop}"',
    "",
  ].join("\n");
  const p = Bun.spawnSync(["bash", "-c", `${preamble}${HANDOVER}`], {
    env: {
      PATH: `${bin}:${offOmarchyPath()}`,
      HOME: home,
      ...extraEnv,
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const calls = (() => {
    try {
      return readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
    } catch {
      return [];
    }
  })();
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString(), calls };
}

describe("install handover", () => {
  it("hands over once to mise bootstrap --from with the config dir", () => {
    const r = runHandover({ DOTS_PROFILE: "desktop" });
    expect(r.code, r.err).toBe(0);
    const bootstraps = r.calls.filter((c) => c.startsWith("bootstrap "));
    expect(bootstraps).toHaveLength(1);
    const args = bootstraps[0]!.split(" ");
    expect(args).toContain("--from");
    expect(args).toContain("https://github.com/roalcantara/dots.git");
    expect(args).toContain("--from-dir");
    expect(args).toContain(join(home, ".local/share/dots"));
    expect(args).toContain("--config-dir");
    expect(args).toContain("config/mise");
    expect(args).toContain("-E");
    expect(args).toContain("desktop");
    expect(args).toContain("--save-env");
    expect(args).toContain("--yes");
    // Files an app created before the dotfiles step (Omarchy's ~/.config/opencode) must not stop the run.
    expect(args).toContain("--force-dotfiles");
  });

  it("adds --update except on Omarchy", () => {
    const plain = runHandover({ DOTS_PROFILE: "desktop" });
    expect(plain.code, plain.err).toBe(0);
    const plainBoot = plain.calls.find((c) => c.startsWith("bootstrap ")) ?? "";
    expect(plainBoot.split(" ")).toContain("--update");

    rmSync(log, { force: true });
    writeFileSync(join(bin, "omarchy"), "#!/bin/sh\nexit 0\n");
    chmodSync(join(bin, "omarchy"), 0o755);

    const omarchy = runHandover({ DOTS_PROFILE: "desktop" });
    expect(omarchy.code, omarchy.err).toBe(0);
    const omarchyBoot = omarchy.calls.find((c) => c.startsWith("bootstrap ")) ?? "";
    expect(omarchyBoot.split(" ")).not.toContain("--update");
  });

  it("turns DOTS_BRANCH into ?ref=", () => {
    const r = runHandover({ DOTS_PROFILE: "desktop", DOTS_BRANCH: "fix/install-omarchy" });
    expect(r.code, r.err).toBe(0);
    const boot = r.calls.find((c) => c.startsWith("bootstrap ")) ?? "";
    expect(boot).toContain("--from https://github.com/roalcantara/dots.git?ref=fix/install-omarchy");
  });

  it("passes no ?ref= without DOTS_BRANCH", () => {
    const r = runHandover({ DOTS_PROFILE: "desktop" });
    expect(r.code, r.err).toBe(0);
    const boot = r.calls.find((c) => c.startsWith("bootstrap ")) ?? "";
    expect(boot).not.toContain("?ref=");
  });

  it("skips the GitHub login for the container profile", () => {
    const r = runHandover({ DOTS_PROFILE: "container" });
    expect(r.code, r.err).toBe(0);
    expect(r.calls.some((c) => c.includes("gh@latest"))).toBe(false);
  });

  it("adds --skip user,services for the container profile", () => {
    const r = runHandover({ DOTS_PROFILE: "container" });
    expect(r.code, r.err).toBe(0);
    const boot = r.calls.find((c) => c.startsWith("bootstrap ")) ?? "";
    expect(boot).toContain("--skip user,services");
    expect(boot).toContain("--force-dotfiles");
  });

  it("passes DOTS_SKIP as --skip on a host, with --force-dotfiles", () => {
    const r = runHandover({ DOTS_PROFILE: "desktop", DOTS_SKIP: "user,services" });
    expect(r.code, r.err).toBe(0);
    const boot = r.calls.find((c) => c.startsWith("bootstrap ")) ?? "";
    expect(boot).toContain("--skip user,services");
    expect(boot).toContain("--force-dotfiles");
  });

  it("skips nothing on a host without DOTS_SKIP", () => {
    const r = runHandover({ DOTS_PROFILE: "desktop" });
    expect(r.code, r.err).toBe(0);
    const boot = r.calls.find((c) => c.startsWith("bootstrap ")) ?? "";
    expect(boot).not.toContain("--skip");
  });

  it("pins MISE_VERSION to min_version", () => {
    expect(CONFIG.min_version).toBeTruthy();
    const match = INSTALL.match(/MISE_VERSION="\$\{MISE_VERSION:-(v[^}]+)\}"/);
    expect(match?.[1]).toBe(`v${CONFIG.min_version}`);
  });

  it("no longer clones, adopts, prompts for the key or writes miserc by hand", () => {
    expect(INSTALL).not.toContain("git clone");
    expect(INSTALL).not.toContain("--adopt");
    expect(INSTALL).not.toContain("AGE-SECRET-KEY");
    expect(INSTALL).not.toContain("miserc.local.toml");
    // 120 in the plan; the Omarchy checkout block (review, 2026-12-24) adds about 18, the reboot stop about 9, DOTS_SKIP 3, the history restore 9, the reboot prompt 7, the done message 7, its logout prompt 8, the standalone mise cleanup (Homebrew uninstall, old drop-in) 7, its hook reinstall 4, replacing an older mise 6, the marker 2, the login failure 5, main() 6.
    expect(INSTALL.split("\n").length).toBeLessThanOrEqual(220);
  });
});
