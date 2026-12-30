#!/usr/bin/env bun
// git runs the SOPS scripts from whatever started it. A terminal opened before install (or a GUI app) has no Homebrew
// on PATH, and the filters failed with "age command not found": each script appends both Homebrew prefixes.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const SCRIPTS = ["smudge.sops.sh", "clean.sops.sh", "textconv.sops.sh", "sops-guard.sh"];
const block = (name: string) =>
  readFileSync(join(REPO, "script", name), "utf8").match(/# brew-path: begin\n[\s\S]*?# brew-path: end\n/)?.[0] ?? "";

let t: string;
beforeEach(() => (t = mkdtempSync(join(tmpdir(), "sops-brew-path-"))));
afterEach(() => rmSync(t, { recursive: true, force: true }));

describe("SOPS scripts' Homebrew PATH", () => {
  it("is the same block in every script git runs", () => {
    const first = block(SCRIPTS[0]);
    expect(first).toContain("/home/linuxbrew/.linuxbrew/bin");
    expect(first).toContain("/opt/homebrew/bin");
    for (const name of SCRIPTS) expect(block(name)).toBe(first);
  });

  it("lets smudge find age and sops in Homebrew when PATH lacks them", () => {
    // PATH holds only what the script needs besides age and sops; the fake Homebrew prefix holds those two.
    const sys = join(t, "sys");
    const brew = join(t, "brew", "bin");
    const repo = join(t, "repo");
    mkdirSync(sys, { recursive: true });
    mkdirSync(brew, { recursive: true });
    mkdirSync(join(repo, "script"), { recursive: true });
    for (const c of ["dirname"]) symlinkSync(Bun.which(c)!, join(sys, c));
    writeFileSync(join(brew, "age"), "#!/bin/sh\n", { mode: 0o755 });
    writeFileSync(join(brew, "sops"), "#!/bin/sh\necho decrypted\n", { mode: 0o755 });
    const src = readFileSync(join(REPO, "script", "smudge.sops.sh"), "utf8")
      .replaceAll("/home/linuxbrew/.linuxbrew/bin", brew).replaceAll("/opt/homebrew/bin", join(t, "none"));
    writeFileSync(join(repo, "script", "smudge.sops.sh"), src);
    writeFileSync(join(repo, ".sops.yaml"), "creation_rules: []\n");
    const home = join(t, "home");
    mkdirSync(join(home, ".config", "sops", "age"), { recursive: true });
    writeFileSync(join(home, ".config", "sops", "age", "keys.txt"), "AGE-SECRET-KEY-TEST\n");
    const p = Bun.spawnSync([Bun.which("bash")!, "script/smudge.sops.sh", "a.env"], {
      cwd: repo, env: { PATH: sys, HOME: home }, stdin: new TextEncoder().encode("x"), stdout: "pipe", stderr: "pipe",
    });
    expect(p.stderr.toString()).toBe("");
    expect(p.exitCode).toBe(0);
    expect(p.stdout.toString()).toBe("decrypted\n");
  });
});
