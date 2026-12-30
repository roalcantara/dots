#!/usr/bin/env bun
// bootstrap:dotfiles:move-aside adopts a pre-clone ~/.config/gh/hosts.yml into config/gh (mode 0600, never
// overwriting an existing login) and moves a real ~/.config/gh aside so mise's dotfiles phase can link it.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "dotfiles/move-aside.sh";

let t: string;
let home: string;
let dots: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "move-aside-gh-"));
  home = join(t, "home");
  dots = join(home, ".local", "share", "dots");
  mkdirSync(join(dots, "config", "gh"), { recursive: true });
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(uname: "Linux" | "Darwin" = "Linux") {
  return runStep(STEP, {
    PATH: "/usr/bin:/bin",
    HOME: home,
    DOTS_DIR: dots,
    DOTS_UNAME: uname,
    DOTS_VSCODE_USER: join(t, "Code", "User"),
  });
}

describe("bootstrap:dotfiles:move-aside gh login", () => {
  it("copies a pre-clone login into config/gh, mode 0600", () => {
    mkdirSync(join(home, ".config", "gh"), { recursive: true });
    writeFileSync(join(home, ".config", "gh", "hosts.yml"), "github.com:\n  user: alice\n", { mode: 0o644 });

    const r = run("Linux");
    expect(r.code, r.err).toBe(0);

    const dest = join(dots, "config", "gh", "hosts.yml");
    expect(readFileSync(dest, "utf8")).toBe("github.com:\n  user: alice\n");
    expect(statSync(dest).mode & 0o777).toBe(0o600);
  });

  it("never overwrites config/gh/hosts.yml", () => {
    writeFileSync(join(dots, "config", "gh", "hosts.yml"), "github.com:\n  user: existing\n", { mode: 0o600 });
    mkdirSync(join(home, ".config", "gh"), { recursive: true });
    writeFileSync(join(home, ".config", "gh", "hosts.yml"), "github.com:\n  user: pre-clone\n");

    const r = run("Darwin");
    expect(r.code, r.err).toBe(0);

    expect(readFileSync(join(dots, "config", "gh", "hosts.yml"), "utf8")).toBe("github.com:\n  user: existing\n");
  });

  it("moves the real ~/.config/gh aside so the link applies", () => {
    mkdirSync(join(home, ".config", "gh"), { recursive: true });
    writeFileSync(join(home, ".config", "gh", "config.yml"), "version: 1\n");

    const r = run("Linux");
    expect(r.code, r.err).toBe(0);

    expect(existsSync(join(home, ".config", "gh"))).toBe(false);
    const stateDir = join(home, ".local", "state", "dots");
    const moved = readdirSync(stateDir).filter((f) => f.startsWith("pre-install-gh-"));
    expect(moved).toHaveLength(1);
    expect(readFileSync(join(stateDir, moved[0]!, "config.yml"), "utf8")).toBe("version: 1\n");
  });

  it("leaves a ~/.config/gh link alone", () => {
    mkdirSync(join(home, ".config"), { recursive: true });
    symlinkSync("../.local/share/dots/config/gh", join(home, ".config", "gh"));

    const r = run("Linux");
    expect(r.code, r.err).toBe(0);

    expect(lstatSync(join(home, ".config", "gh")).isSymbolicLink()).toBe(true);
    expect(existsSync(join(home, ".local", "state", "dots"))).toBe(false);
  });
});
