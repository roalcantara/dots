#!/usr/bin/env bun
// bootstrap:ssh:layout migrates the old layout (~/.ssh linking to a real ~/.config/ssh) into a real ~/.ssh by renaming
// the folder. It runs in the pre-packages hook: the system files phase ([bootstrap.directories."~/.ssh"],
// [bootstrap.ssh]) refuses a symlinked ~/.ssh and runs before the pre-dotfiles hook.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "ssh/layout.sh";

let t: string;
let home: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "ssh-layout-"));
  home = join(t, "home");
  mkdirSync(home, { recursive: true });
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

const run = () => runStep(STEP, { PATH: "/usr/bin:/bin", HOME: home, DOTS_DIR: t });

function oldLayout(link = ".config/ssh") {
  mkdirSync(join(home, ".config", "ssh", "keys"), { recursive: true, mode: 0o700 });
  writeFileSync(join(home, ".config", "ssh", "keys", "id_test.key"), "keep-key\n");
  symlinkSync("keys/id_test.key", join(home, ".config", "ssh", "id_test"));
  symlinkSync(link, join(home, ".ssh"));
}

describe("bootstrap:ssh:layout", () => {
  it("renames a real ~/.config/ssh into ~/.ssh, keeping every file and link", () => {
    oldLayout();
    const r = run();
    expect(r.code, r.err).toBe(0);
    expect(lstatSync(join(home, ".ssh")).isDirectory()).toBe(true);
    expect(lstatSync(join(home, ".ssh")).mode & 0o777).toBe(0o700);
    expect(readFileSync(join(home, ".ssh", "id_test"), "utf8")).toBe("keep-key\n");
    expect(lstatSync(join(home, ".ssh", "id_test")).isSymbolicLink()).toBe(true);
    expect(existsSync(join(home, ".config", "ssh"))).toBe(false);
    expect(r.err).toContain("moved ~/.config/ssh to ~/.ssh");
  });

  it("accepts the link written as an absolute path", () => {
    oldLayout(join(home, ".config", "ssh"));
    expect(run().code).toBe(0);
    expect(lstatSync(join(home, ".ssh")).isDirectory()).toBe(true);
  });

  it("changes nothing on a second run or with the new layout", () => {
    oldLayout();
    run();
    const before = readdirSync(join(home, ".ssh")).sort();
    const r = run();
    expect(r.code, r.err).toBe(0);
    expect(r.err).toBe("");
    expect(readdirSync(join(home, ".ssh")).sort()).toEqual(before);
  });

  it("does nothing on a fresh home", () => {
    const r = run();
    expect(r.code, r.err).toBe(0);
    expect(existsSync(join(home, ".ssh"))).toBe(false);
  });

  it("leaves a ~/.ssh link to anywhere else alone", () => {
    mkdirSync(join(home, ".config", "ssh"), { recursive: true });
    const target = join(t, "elsewhere");
    mkdirSync(target, { recursive: true });
    symlinkSync(target, join(home, ".ssh"));
    expect(run().code).toBe(0);
    expect(lstatSync(join(home, ".ssh")).isSymbolicLink()).toBe(true);
    expect(existsSync(join(home, ".config", "ssh"))).toBe(true);
  });
});
