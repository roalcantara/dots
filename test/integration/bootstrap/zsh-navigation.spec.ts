#!/usr/bin/env bun
// Moving between directories at the zsh prompt (docs/superpowers/specs/2026-12-05-zsh-dir-navigation-design.md):
// `..` with Lig's popup kept off dots.
import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { interactiveZsh } from "./support/interactive-zsh";

const HOME = process.env.HOME as string;

describe.skipIf(!existsSync(join(HOME, ".config/zsh/.zshrc")))("zsh directory navigation", () => {
  // Lig hides its popup after a widget named *expand*, so `..` is never fuzzy-matched against command names
  // (binhex5.34.pl, …) and Enter reaches zsh, where AUTO_CD changes directory.
  it("each dot is typed by a widget Lig treats as an expansion, so `..` + Enter reaches AUTO_CD", () => {
    expect(interactiveZsh("bindkey .")).toMatch(/expand/);
    expect(interactiveZsh("setopt | grep -x autocd")).toContain("autocd");
  });

  it("a third dot after a leading .. goes up one more level", () => {
    expect(interactiveZsh("LBUFFER='..'; RBUFFER=''; double-dot-expand; print -r -- $LBUFFER").trim()).toBe("../..");
  });

  it("dots inside a word are left alone (git ranges)", () => {
    expect(interactiveZsh("LBUFFER='git diff a..'; RBUFFER=''; double-dot-expand; print -r -- $LBUFFER").trim()).toBe(
      "git diff a...",
    );
  });
});
