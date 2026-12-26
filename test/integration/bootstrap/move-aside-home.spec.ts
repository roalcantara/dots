#!/usr/bin/env bun
// Check 1 fallback: mise --force-dotfiles deletes conflicting real files/folders without backing them up, so
// bootstrap:dotfiles:move-aside moves real ~/.bashrc, ~/.profile, ~/.zshenv, ~/.ssh, and ~/.gnupg aside into
// ~/.local/state/dots/pre-install-<timestamp>/ (removing empty dirs, leaving symlinks untouched). ~/.ssh is tracked in
// place by the history: once the history is connected a real ~/.ssh stays, and the old layout (~/.ssh linking to a
// real ~/.config/ssh) is migrated by renaming the folder.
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
  chmodSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "dotfiles/move-aside.sh";

let t: string;
let home: string;
let bin: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "move-aside-home-"));
  home = join(t, "home");
  bin = join(t, "bin");
  mkdirSync(home, { recursive: true });
  mkdirSync(bin, { recursive: true });
  // mise dot status: "Repository" then the connected URL, or "none" (STUB_REPO unset: a fresh machine).
  writeFileSync(
    join(bin, "mise"),
    '#!/bin/sh\n[ "$1 $2" = "dot status" ] || exit 0\nprintf \'Repository\\n  %s\\n\' "${STUB_REPO:-none (not connected)}"\n',
  );
  chmodSync(join(bin, "mise"), 0o755);
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(uname: "Linux" | "Darwin" = "Linux", env: Record<string, string> = {}) {
  return runStep(STEP, {
    ...env,
    PATH: `${bin}:/usr/bin:/bin`,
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

  it("keeps a real ~/.ssh once the history is connected: it is the tracked folder", () => {
    mkdirSync(join(home, ".ssh"), { recursive: true });
    writeFileSync(join(home, ".ssh", "id_test"), "keep-key\n");

    const r = run("Linux", { STUB_REPO: "https://example.com/history.git" });
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(join(home, ".ssh", "id_test"), "utf8")).toBe("keep-key\n");
    expect(existsSync(join(home, ".local", "state", "dots"))).toBe(false);
  });

  it("migrates ~/.ssh linking to a real ~/.config/ssh into a real ~/.ssh", () => {
    mkdirSync(join(home, ".config", "ssh", "keys"), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, ".config", "ssh", "keys", "id_test.key"), "keep-key\n");
    symlinkSync("keys/id_test.key", join(home, ".config", "ssh", "id_test"));
    symlinkSync(".config/ssh", join(home, ".ssh"));

    for (const uname of ["Linux", "Darwin"] as const) {
      const r = run(uname, { STUB_REPO: "https://example.com/history.git" });
      expect(r.code, r.err).toBe(0);
    }
    expect(lstatSync(join(home, ".ssh")).isDirectory()).toBe(true);
    expect(lstatSync(join(home, ".ssh")).mode & 0o777).toBe(0o700);
    expect(readFileSync(join(home, ".ssh", "id_test"), "utf8")).toBe("keep-key\n");
    expect(existsSync(join(home, ".config", "ssh"))).toBe(false);
    expect(existsSync(join(home, ".local", "state", "dots"))).toBe(false);
  });

  it("leaves a ~/.ssh link to anywhere else alone", () => {
    mkdirSync(join(home, ".config", "ssh"), { recursive: true });
    const target = join(t, "elsewhere");
    mkdirSync(target, { recursive: true });
    symlinkSync(target, join(home, ".ssh"));

    const r = run("Linux", { STUB_REPO: "https://example.com/history.git" });
    expect(r.code, r.err).toBe(0);
    expect(lstatSync(join(home, ".ssh")).isSymbolicLink()).toBe(true);
    expect(existsSync(join(home, ".config", "ssh"))).toBe(true);
  });
});
