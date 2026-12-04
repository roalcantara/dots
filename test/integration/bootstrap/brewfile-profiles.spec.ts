#!/usr/bin/env bun
// The Brewfile's tiers: HOMEBREW_DOTS_PROFILE=container | desktop cuts the file; unset (plain `brew bundle`) is everything.
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const BREWFILE = join(import.meta.dir, "../../../config/homebrew/Brewfile");
const brew = Bun.which("brew");
const list = (profile?: string) => {
  const env: Record<string, string | undefined> = { ...process.env, HOMEBREW_NO_AUTO_UPDATE: "1" };
  if (profile === undefined) delete env.HOMEBREW_DOTS_PROFILE;
  else env.HOMEBREW_DOTS_PROFILE = profile;
  const p = Bun.spawnSync([brew as string, "bundle", "list", "--all", "--file", BREWFILE], {
    env, stdout: "pipe", stderr: "pipe",
  });
  return p.stdout.toString().split("\n");
};

describe.skipIf(!brew)("Brewfile profiles", () => {
  const container = list("container");
  const desktop = list("desktop");
  const all = list();
  it("minimal group everywhere", () => {
    for (const l of [container, desktop, all]) expect(l).toContain("fzf");
  });
  it("desktop entries for desktop and unset only", () => {
    expect(container).not.toContain("gopass");
    expect(desktop).toContain("gopass");
    expect(all).toContain("gopass");
  });
  it("last tier only when unset", () => {
    expect(desktop).not.toContain("shellcheck");
    expect(all).toContain("shellcheck");
  });
  it("empty or unknown values mean everything", () => {
    expect(list("")).toContain("shellcheck");
    expect(list("desktop,dev")).toContain("shellcheck");
  });
  it("xc (cargo) is declared after rust", () => {
    const text = readFileSync(BREWFILE, "utf8"); // install order is file order: cargo needs rust first
    expect(text.indexOf('cargo "xc"')).toBeGreaterThan(text.indexOf('brew "rust"'));
  });
});
