#!/usr/bin/env bun
// On Linux, bootstrap:dotfiles:move-aside moves real ~/.config/{nvim,ghostty,git} folders to
// ~/.local/state/dots/pre-install-<timestamp>/ so dots' symlinks can take over without deleting existing configs.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const MOVE = "dotfiles/move-aside.sh";
const APPS = ["nvim", "ghostty", "git"] as const;

let t: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "move-aside-linux-"));
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(uname: "Linux" | "Darwin" = "Linux") {
  return runStep(MOVE, {
    PATH: "/usr/bin:/bin",
    HOME: t,
    DOTS_DIR: t,
    DOTS_UNAME: uname,
    DOTS_VSCODE_USER: join(t, "Code", "User"),
  });
}

describe("bootstrap:dotfiles:move-aside on Linux", () => {
  it("moves a real config folder aside, dated", () => {
    for (const app of APPS) {
      mkdirSync(join(t, ".config", app), { recursive: true });
      writeFileSync(join(t, ".config", app, "keep.txt"), `${app}-content\n`);
    }

    const r = run("Linux");
    expect(r.code).toBe(0);

    for (const app of APPS) {
      expect(existsSync(join(t, ".config", app))).toBe(false);
    }

    const stateDir = join(t, ".local", "state", "dots");
    const backups = readdirSync(stateDir);
    expect(backups).toHaveLength(1);
    expect(backups[0]).toMatch(/^pre-install-\d{14}$/);

    const aside = join(stateDir, backups[0]!);
    for (const app of APPS) {
      expect(readFileSync(join(aside, app, "keep.txt"), "utf8")).toBe(`${app}-content\n`);
    }

    const lines = r.err.trim().split("\n").filter(Boolean);
    expect(lines).toHaveLength(APPS.length);
  });

  it("leaves a link alone", () => {
    mkdirSync(join(t, ".config"), { recursive: true });
    for (const app of APPS) {
      const target = join(t, "targets", app);
      mkdirSync(target, { recursive: true });
      symlinkSync(target, join(t, ".config", app));
    }

    const r = run("Linux");
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    for (const app of APPS) {
      expect(lstatSync(join(t, ".config", app)).isSymbolicLink()).toBe(true);
    }
    expect(existsSync(join(t, ".local", "state", "dots"))).toBe(false);
  });

  it("leaves a missing path alone", () => {
    const r = run("Linux");
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(existsSync(join(t, ".local", "state", "dots"))).toBe(false);
  });

  it("never touches them on macOS", () => {
    for (const app of APPS) {
      mkdirSync(join(t, ".config", app), { recursive: true });
      writeFileSync(join(t, ".config", app, "keep.txt"), `${app}-content\n`);
    }

    const r = run("Darwin");
    expect(r.code).toBe(0);
    for (const app of APPS) {
      expect(lstatSync(join(t, ".config", app)).isDirectory()).toBe(true);
      expect(readFileSync(join(t, ".config", app, "keep.txt"), "utf8")).toBe(`${app}-content\n`);
    }
    expect(existsSync(join(t, ".local", "state", "dots"))).toBe(false);
  });
});
