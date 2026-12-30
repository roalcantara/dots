#!/usr/bin/env bun
// bootstrap:omarchy:update refreshes Omarchy via `omarchy update -y` only when a system package is missing,
// and stops with the reboot-and-continue message if the running kernel's modules were removed or Omarchy
// wrote its reboot-required marker.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { offOmarchyPath } from "../support/system-path";
import { runStep } from "./step";

const STEP = "omarchy/update.sh";
const STOP_MSG =
  "Omarchy updated the system and needs a reboot. Reboot, then continue with: bash ~/.local/share/dots/install";
const KERNEL = "6.12.1-arch1-1";

let t: string;
let home: string;
let bin: string;
let modules: string;
let log: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "omarchy-update-"));
  home = join(t, "home");
  bin = join(t, "bin");
  modules = join(t, "modules");
  log = join(t, "calls.log");
  mkdirSync(home, { recursive: true });
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(modules, KERNEL), { recursive: true });

  // bootstrap_init's brew shellenv would otherwise put /opt/homebrew/bin (and real mise) ahead of stubs.
  writeFileSync(join(bin, "brew"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "brew"), 0o755);

  writeFileSync(
    join(bin, "uname"),
    `#!/bin/sh\nif [ "$1" = "-r" ]; then printf '%s\\n' "${KERNEL}"; exit 0; fi\nexec /usr/bin/uname "$@"\n`,
  );
  chmodSync(join(bin, "uname"), 0o755);

  writeFileSync(
    join(bin, "mise"),
    [
      "#!/bin/sh",
      `printf 'mise %s\\n' "$*" >> "${log}"`,
      'if [ "$1" = "bootstrap" ] && [ "$2" = "packages" ] && [ "$3" = "status" ] && [ "$4" = "--missing" ]; then',
      '  exit "${STUB_PACKAGES_RC:-1}"',
      "fi",
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "mise"), 0o755);

  writeFileSync(
    join(bin, "omarchy"),
    [
      "#!/bin/sh",
      `printf 'omarchy %s\\n' "$*" >> "${log}"`,
      `printf 'logged=%s\\n' "\${OMARCHY_UPDATE_LOGGED:-}" > "${join(t, "logged")}"`,
      'echo "stub: omarchy output"',
      'if [ "${STUB_OMARCHY_FAIL:-0}" = "1" ]; then',
      '  echo "stub: omarchy update failed" >&2',
      "  exit 1",
      "fi",
      'if [ "${STUB_REMOVE_KERNEL:-0}" = "1" ]; then',
      `  rm -rf "${join(modules, KERNEL)}"`,
      "fi",
      'if [ "${STUB_MARK_REBOOT:-0}" = "1" ]; then',
      `  mkdir -p "${join(home, ".local", "state", "omarchy")}"`,
      `  : > "${join(home, ".local", "state", "omarchy", "reboot-required")}"`,
      "fi",
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "omarchy"), 0o755);
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(extra: Record<string, string> = {}) {
  return runStep(STEP, {
    PATH: `${bin}:${offOmarchyPath()}`,
    HOME: home,
    DOTS_DIR: t,
    DOTS_KERNEL_MODULES: modules,
    DOTS_OMARCHY_LOG: join(t, "omarchy-update.log"),
    usage_profile: "desktop",
    ...extra,
  });
}

function calls(): string[] {
  try {
    return readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

describe("bootstrap:omarchy:update", () => {
  // Unless told its output is logged already, omarchy update re-runs itself in script(1): a new terminal, where the
  // sudo ticket install unlocked does not count, so it asks for the password again.
  it("keeps omarchy update on install's terminal and writes the log it reads", () => {
    const r = run();
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(join(t, "logged"), "utf8")).toBe("logged=1\n");
    expect(readFileSync(join(t, "omarchy-update.log"), "utf8")).toContain("stub: omarchy output");
    expect(r.out).toContain("stub: omarchy output");
  });

  it("skips when omarchy is not installed", () => {
    rmSync(join(bin, "omarchy"));
    const r = run();
    expect(r.code, r.err).toBe(0);
    expect(calls()).toEqual([]);
  });

  it("skips the update when no system package is missing", () => {
    const r = run({ STUB_PACKAGES_RC: "0" });
    expect(r.code, r.err).toBe(0);
    expect(calls()).toEqual(["mise bootstrap packages status --missing"]);
  });

  it("runs omarchy update -y when a package is missing", () => {
    const r = run({ STUB_PACKAGES_RC: "1" });
    expect(r.code, r.err).toBe(0);
    expect(calls()).toEqual([
      "mise bootstrap packages status --missing",
      "omarchy update -y",
    ]);
  });

  it("stops with the reboot message when the running kernel's modules are gone", () => {
    const r = run({ STUB_PACKAGES_RC: "1", STUB_REMOVE_KERNEL: "1" });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(STOP_MSG);
  });

  it("leaves install's reboot marker when it stops", () => {
    const r = run({ STUB_PACKAGES_RC: "1", STUB_REMOVE_KERNEL: "1" });
    expect(r.code).not.toBe(0);
    expect(existsSync(join(home, ".local", "state", "dots", "reboot-required"))).toBe(true);
  });

  it("leaves no reboot marker when it continues", () => {
    const r = run({ STUB_PACKAGES_RC: "1" });
    expect(r.code, r.err).toBe(0);
    expect(existsSync(join(home, ".local", "state", "dots", "reboot-required"))).toBe(false);
  });

  it("stops with the reboot message when Omarchy marked a reboot", () => {
    const r = run({ STUB_PACKAGES_RC: "1", STUB_MARK_REBOOT: "1" });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain(STOP_MSG);
  });

  it("continues when no reboot is needed", () => {
    const r = run({ STUB_PACKAGES_RC: "1" });
    expect(r.code, r.err).toBe(0);
    expect(r.out).not.toContain("needs a reboot");
    expect(r.err).not.toContain("needs a reboot");
  });

  it("fails when omarchy update fails", () => {
    const r = run({ STUB_PACKAGES_RC: "1", STUB_OMARCHY_FAIL: "1" });
    expect(r.code).not.toBe(0);
    expect(calls()).toEqual([
      "mise bootstrap packages status --missing",
      "omarchy update -y",
    ]);
  });
});
