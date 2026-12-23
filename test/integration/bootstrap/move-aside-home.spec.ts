#!/usr/bin/env bun
// Check 1 fallback: mise --force-dotfiles deletes conflicting real files/folders without backing them up, so
// bootstrap:dotfiles:move-aside moves real ~/.bashrc, ~/.profile, ~/.zshenv, ~/.ssh, and ~/.gnupg aside into
// ~/.local/state/dots/pre-install-<timestamp>/ (removing empty dirs, leaving symlinks untouched).
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "dotfiles/move-aside.sh";

let t: string;
let home: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "move-aside-home-"));
  home = join(t, "home");
  mkdirSync(home, { recursive: true });
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(uname: "Linux" | "Darwin" = "Linux") {
  return runStep(STEP, {
    PATH: "/usr/bin:/bin",
    HOME: home,
    DOTS_DIR: t,
    DOTS_UNAME: uname,
    DOTS_VSCODE_USER: join(t, "Code", "User"),
  });
}

describe("bootstrap:dotfiles:move-aside home dotfiles", () => {
  it("moves non-empty ~/.ssh and real ~/.bashrc aside instead of deleting them", () => {
    mkdirSync(join(home, ".ssh"), { recursive: true });
    writeFileSync(join(home, ".ssh", "id_test"), "keep-key\n");
    writeFileSync(join(home, ".bashrc"), "# old bashrc\n");
    mkdirSync(join(home, ".gnupg"), { recursive: true }); // empty dir -> removed without backup

    const r = run("Linux");
    expect(r.code, r.err).toBe(0);

    expect(existsSync(join(home, ".ssh"))).toBe(false);
    expect(existsSync(join(home, ".bashrc"))).toBe(false);
    expect(existsSync(join(home, ".gnupg"))).toBe(false);

    const stateDir = join(home, ".local", "state", "dots");
    const backups = readdirSync(stateDir).filter((f) => /^pre-install-\d{14}$/.test(f));
    expect(backups).toHaveLength(1);
    const aside = join(stateDir, backups[0]!);
    expect(readFileSync(join(aside, ".ssh", "id_test"), "utf8")).toBe("keep-key\n");
    expect(readFileSync(join(aside, ".bashrc"), "utf8")).toBe("# old bashrc\n");
    expect(existsSync(join(aside, ".gnupg"))).toBe(false);
  });

  it("leaves symlinks alone", () => {
    const target = join(t, "target-ssh");
    mkdirSync(target, { recursive: true });
    symlinkSync(target, join(home, ".ssh"));

    const r = run("Darwin");
    expect(r.code, r.err).toBe(0);
    expect(lstatSync(join(home, ".ssh")).isSymbolicLink()).toBe(true);
    expect(existsSync(join(home, ".local", "state", "dots"))).toBe(false);
  });
});
