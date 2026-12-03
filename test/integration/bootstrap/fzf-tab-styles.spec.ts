#!/usr/bin/env bun
import { describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOME = process.env.HOME as string;

// fzf-tab looks its zstyles up while the menu's candidates are in $_ftb_compcap ("display\2…\0word\0word"); these
// set one up, as a file (realdir), a described subcommand, or a bare value from a choices list.
const menu = {
  file: `_ftb_curcontext=complete:vim:argument-rest; _ftb_compcap=( $'notes.txt\\2\\0realdir\\0./\\0word\\0notes.txt' );`,
  subcommand: `_ftb_curcontext=complete:dots:; _ftb_compcap=( $'theme  -- Show or switch\\2\\0word\\0theme' );`,
  values: `_ftb_curcontext=complete:dots:; _ftb_compcap=( $'catppuccin-mocha\\2\\0word\\0catppuccin-mocha' );`,
};

// An empty bat cache, so a stale one on this machine cannot fail the previews.
const BAT_CACHE = mkdtempSync(join(tmpdir(), "bat-cache-"));

// HISTFILE=/dev/null: the real config's zshexit hook would rewrite the owner's history file.
const styles = (script: string) => {
  const p = Bun.spawnSync(
    ["env", "-i", `HOME=${HOME}`, "TERM=xterm-256color", `ZDOTDIR=${HOME}/.config/zsh`, `BAT_CACHE_PATH=${BAT_CACHE}`, "zsh", "-ic", `HISTFILE=/dev/null; ${script}`],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  return p.stdout.toString();
};

describe.skipIf(!existsSync(join(HOME, ".config/zsh/.zshrc")))("fzf-tab effective styles", () => {
  it("zsh's own menu is off, per fzf-tab", () =>
    expect(styles(`zstyle -s ':completion:*' menu m; print -r -- $m`).trim()).toBe("no"));
  it("descriptions carry no escape sequences, so fzf-tab can group", () =>
    expect(styles(`zstyle -s ':completion:*:descriptions' format f; print -r -- $f`).trim()).toBe("[%d]"));
  it("list-colors is split into entries", () =>
    expect(Number(styles(`zstyle -a ':completion:*' list-colors c; print $#c`).trim())).toBeGreaterThan(1));
  it("Tab keeps continuing; the dead tab:accept bind is gone", () => {
    expect(styles(`zstyle -s ':fzf-tab:*' continuous-trigger t; print -r -- $t`).trim()).toBe("tab");
    expect(styles(`zstyle -a ':fzf-tab:*' fzf-flags f; print -rl -- $f`)).not.toContain("--bind=tab:accept");
  });
  it("no zstyles fzf-tab never reads", () => {
    expect(styles(`zstyle -L ':fzf-tab:complete:*' menu; zstyle -L ':fzf-tab:*' list-colors`).trim()).toBe("");
  });
  it("previews: xc task details and mise tool info", () => {
    expect(styles(`zstyle -L ':fzf-tab:complete:xc:*' fzf-preview`)).toContain("xc list --tasks");
    expect(styles(`zstyle -L ':fzf-tab:complete:mise:argument-rest' fzf-preview`)).toContain("mise tool");
  });
  it("any other command previews files, else coloured --help via cmdhelp; specific previews still win", () => {
    const generic = styles(`${menu.file} zstyle -s ':fzf-tab:complete:vim:argument-rest' fzf-preview p; print -r -- $p`);
    expect(generic).toContain("cmdhelp");
    expect(generic).toContain("DOTS_LA_CMD");
    expect(generic).toContain("bat --style=numbers,changes");
    expect(styles(`zstyle -s ':fzf-tab:complete:git-log:argument-1' fzf-preview p; print -r -- $p`)).toContain("git show");
  });
  it("the list is bare in every menu; the preview keeps the theme's background", () => {
    for (const setup of [menu.file, menu.values]) {
      const flags = styles(`${setup} zstyle -a ':fzf-tab:*' fzf-flags f; print -rl -- $f`);
      expect(flags).not.toContain("--style=full");
      expect(flags).toContain("--color=bg:-1,list-bg:-1,input-bg:-1");
      const theme = styles(`print -r -- $FZF_THEME_OPTS`);
      const previewBg = theme.split(/\s+/).find((flag) => flag.startsWith("--color=preview-bg:"));
      expect(previewBg).toBeString();
      expect(flags).toContain(previewBg as string);
    }
  });
  it("a described subcommand keeps its --help preview", () => {
    expect(styles(`${menu.subcommand} zstyle -s ':fzf-tab:complete:dots:' fzf-preview p; print -r -- $p`)).toContain("cmdhelp");
  });
  it("a plain list of values has no preview", () => {
    expect(styles(`${menu.values} zstyle -s ':fzf-tab:complete:dots:' fzf-preview p; print -r -- "[$p]"`)).toContain("[]");
  });
  it("no ls -l rows", () => {
    const value = styles(`zstyle -s ':completion:*' file-list v && print -r -- $v || print unset`).trim();
    expect(value).not.toBe("all");
  });
  it("la and the directory preview share one command", () => {
    const command = styles("print -r -- $DOTS_LA_CMD").trim();
    expect(command).toContain("eza");
    expect(command).toContain("--color=always");
    expect(styles("alias la").trim()).toContain(command);
    expect(styles(`zstyle -s ':fzf-tab:complete:cd:*' fzf-preview p; print -r -- $p`)).toContain("DOTS_LA_CMD");
  });
  it("a directory preview never runs code from the directory's name", () => {
    const dir = mkdtempSync(join(tmpdir(), "ftb-preview-"));
    const hostile = join(dir, "a$(touch PWNED)");
    mkdirSync(hostile);
    styles(
      `zstyle -s ':fzf-tab:complete:cd:*' fzf-preview p; cd ${JSON.stringify(dir)}; realpath=${JSON.stringify(hostile).replace(/\$/g, "\\$")}; eval "$p" >/dev/null 2>&1`,
    );
    expect(existsSync(join(dir, "PWNED"))).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
  it("a JSON file previews its contents, a binary only its type", () => {
    const dir = mkdtempSync(join(tmpdir(), "ftb-preview-"));
    const preview = (path: string) =>
      styles(`${menu.file} zstyle -s ':fzf-tab:complete:vim:argument-rest' fzf-preview p; realpath=${JSON.stringify(path)}; eval "$p"`);
    writeFileSync(join(dir, "package.json"), '{ "name": "probe-name" }\n');
    expect(preview(join(dir, "package.json"))).toContain("probe-name");
    expect(preview("/bin/ls")).not.toContain("\u0000");
    rmSync(dir, { recursive: true, force: true });
  });
  it("group colours follow the theme", () => {
    const theme = styles(`print -r -- \${(j:|:)DOTS_FZF_TAB_GROUP_COLORS}`).trim();
    const groups = styles(`zstyle -a ':fzf-tab:*' group-colors c; print -r -- \${(j:|:)c}`).trim();
    expect(theme.length).toBeGreaterThan(0);
    expect(groups).toBe(theme);
  });
});
