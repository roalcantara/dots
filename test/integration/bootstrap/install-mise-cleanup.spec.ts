#!/usr/bin/env bun
// install removes what kept Homebrew's mise in play (docs/adr/0006): it uninstalls Homebrew's mise, which older
// Brewfiles installed and zsh puts ahead of ~/.local/bin, rebuilds the shims with the standalone mise, and removes the
// systemd drop-in older configs declared for the history watcher. It never touches ~/.local/bin/mise.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const INSTALL = readFileSync(join(import.meta.dir, "../../../install"), "utf8");
const SNIPPET = INSTALL.match(/# mise-cleanup: begin\n[\s\S]*?# mise-cleanup: end\n/)?.[0] ?? "";
const BREWFILE = readFileSync(join(import.meta.dir, "../../../config/homebrew/Brewfile"), "utf8");
const BOOTSTRAP_TOML = readFileSync(join(import.meta.dir, "../../../config/mise/conf.d/bootstrap.toml"), "utf8");

let t: string;
let own: string;
let log: string;
let dropin: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-mise-cleanup-"));
  own = join(t, ".local/bin/mise");
  log = join(t, "log");
  dropin = join(t, ".config/systemd/user/dev.mise.mise-history.service.d");
  mkdirSync(join(t, ".local/bin"), { recursive: true });
  mkdirSync(join(t, "brew/bin"), { recursive: true });
  mkdirSync(join(t, "stub"), { recursive: true });
  writeFileSync(own, `#!/bin/sh\necho "own $*" >> "${log}"\n`, { mode: 0o755 });
  writeFileSync(join(t, "stub/systemctl"), `#!/bin/sh\necho "systemctl $*" >> "${log}"\n`, { mode: 0o755 });
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

// A Homebrew whose `list --formula mise` answers by `installed`, and whose uninstall exits with `uninstall`.
const brew = (installed: boolean, uninstall = 0, bin = join(t, "brew/bin")) => {
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "brew"),
    `#!/bin/sh\necho "brew $*" >> "${log}"\n[ "$1" = list ] && exit ${installed ? 0 : 1}\n[ "$1" = uninstall ] && exit ${uninstall}\nexit 0\n`,
    { mode: 0o755 },
  );
};

// Point the Homebrew prefixes at the temp folder: this machine may have a real one.
// linux: the Linux prefix gets the temp Homebrew (t/lb/.linuxbrew), the macOS one a folder that does not exist.
function cleanup(linux = false) {
  const script = linux
    ? SNIPPET.replaceAll("/opt/homebrew", join(t, "none")).replaceAll("/home/linuxbrew", join(t, "lb"))
    : SNIPPET.replaceAll("/opt/homebrew", join(t, "brew")).replaceAll("/home/linuxbrew", join(t, "none"));
  const p = Bun.spawnSync(["bash", "-c", `set -euo pipefail\n${script}`], {
    env: { PATH: `${join(t, "stub")}:/usr/bin:/bin`, HOME: t, DOTS: join(t, "dots") }, stdout: "pipe", stderr: "pipe",
  });
  return { code: p.exitCode, err: p.stderr.toString() };
}
const logged = () => (existsSync(log) ? readFileSync(log, "utf8") : "");

describe("install mise-cleanup", () => {
  it("runs after the last bootstrap", () => {
    expect(SNIPPET).not.toBe("");
    const lastBootstrap = INSTALL.lastIndexOf("mise bootstrap ");
    expect(lastBootstrap).toBeGreaterThan(0);
    expect(INSTALL.indexOf("# mise-cleanup: begin")).toBeGreaterThan(lastBootstrap);
  });

  it("uninstalls Homebrew's mise and rebuilds the shims with the standalone one", () => {
    brew(true);
    expect(cleanup().code).toBe(0);
    expect(logged()).toContain("brew uninstall --formula mise");
    expect(logged()).toContain("own reshim --force");
    expect(lstatSync(own).isSymbolicLink()).toBe(false);
  });

  // `hk install --mise` writes the mise path it ran with into each hook: hooks made by Homebrew's mise call the deleted
  // /opt/homebrew/bin/mise and every commit fails.
  it("reinstalls the dots git hooks with the standalone mise and names the command for other repos", () => {
    brew(true);
    const r = cleanup();
    expect(r.code).toBe(0);
    expect(logged()).toContain(`own -C ${join(t, "dots")} run setup:hooks`);
    expect(r.err).toContain("hk install --mise");
  });

  it("does the same for Linux's Homebrew (/home/linuxbrew/.linuxbrew)", () => {
    brew(true, 0, join(t, "lb/.linuxbrew/bin"));
    const r = cleanup(true);
    expect(r.code).toBe(0);
    expect(logged()).toContain("brew uninstall --formula mise");
    expect(logged()).toContain("own reshim --force");
    expect(logged()).toContain(`own -C ${join(t, "dots")} run setup:hooks`);
    expect(r.err).toContain("hk install --mise");
  });

  it("says how to reinstall the hooks when that fails, and carries on", () => {
    brew(true);
    writeFileSync(own, `#!/bin/sh
echo "own $*" >> "${log}"
[ "$3" = run ] && exit 1
exit 0
`, { mode: 0o755 });
    const r = cleanup();
    expect(r.code).toBe(0);
    expect(r.err).toContain("mise run setup:hooks");
  });

  it("leaves the hooks alone when Homebrew had no mise", () => {
    brew(false);
    cleanup();
    expect(logged()).not.toContain("setup:hooks");
  });

  it("does nothing when Homebrew has no mise, or there is no Homebrew", () => {
    brew(false);
    expect(cleanup()).toEqual({ code: 0, err: "" });
    expect(logged()).not.toContain("uninstall");
    expect(logged()).not.toContain("reshim");
    rmSync(join(t, "brew"), { recursive: true });
    expect(cleanup()).toEqual({ code: 0, err: "" });
  });

  it("says what to run when Homebrew cannot uninstall its mise, and carries on", () => {
    brew(true, 1);
    const r = cleanup();
    expect(r.code).toBe(0);
    expect(r.err).toContain("brew uninstall mise");
    expect(logged()).toContain("own reshim --force");
  });

  it("says what to run when the shims cannot be rebuilt", () => {
    brew(true);
    writeFileSync(own, `#!/bin/sh\n[ "$1" != reshim ]\n`, { mode: 0o755 });
    const r = cleanup();
    expect(r.code).toBe(0);
    expect(r.err).toContain("mise reshim --force");
  });

  it("removes the old drop-in, reloads systemd and restarts the watcher", () => {
    mkdirSync(dropin, { recursive: true });
    writeFileSync(join(dropin, "50-dots-mise-path.conf"), "[Service]\n");
    expect(cleanup()).toEqual({ code: 0, err: "" });
    expect(existsSync(dropin)).toBe(false);
    expect(logged()).toContain("systemctl --user daemon-reload");
    expect(logged()).toContain("systemctl --user try-restart dev.mise.mise-history.service");
  });

  it("keeps the drop-in folder when it holds other files", () => {
    mkdirSync(dropin, { recursive: true });
    writeFileSync(join(dropin, "50-dots-mise-path.conf"), "[Service]\n");
    writeFileSync(join(dropin, "60-mine.conf"), "[Service]\n");
    expect(cleanup()).toEqual({ code: 0, err: "" });
    expect(existsSync(join(dropin, "50-dots-mise-path.conf"))).toBe(false);
    expect(existsSync(join(dropin, "60-mine.conf"))).toBe(true);
  });

  it("does not touch systemd without the old drop-in, nor fail without systemctl", () => {
    expect(cleanup()).toEqual({ code: 0, err: "" });
    expect(logged()).not.toContain("systemctl");
    mkdirSync(dropin, { recursive: true });
    writeFileSync(join(dropin, "50-dots-mise-path.conf"), "[Service]\n");
    rmSync(join(t, "stub/systemctl"));
    expect(cleanup().code).toBe(0);
  });

  it("leaves mise out of the Brewfile and declares no drop-in", () => {
    expect(BREWFILE).not.toMatch(/^\s*brew "mise"/m);
    expect(BOOTSTRAP_TOML).not.toContain("dev.mise.mise-history.service.d");
  });
});
