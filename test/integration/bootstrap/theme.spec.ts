#!/usr/bin/env bun
// The fixed shell theme in config/dots/theme: zsh, bash, Ghostty and Lig all read from it.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { repoRoot } from "../bin/support/paths";
import { zshEnv } from "./support/interactive-zsh";
import { inPty } from "../support/pty";

const HOME = process.env.HOME as string;
const THEME_DIR = join(repoRoot, "config/dots/theme");

const LIG_COLORS = [
  "bg",
  "fg",
  "selected_bg",
  "selected_fg",
  "match_fg",
  "description_fg",
  "selected_description_fg",
  "border_fg",
  "scrollbar_fg",
  "info_fg",
];

let dir = "";
// A fake gomi on PATH lets the rm safety net be tested without moving real files to the trash.
let fakeBin = "";
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "dots-theme-"));
  fakeBin = join(dir, "bin");
  mkdirSync(fakeBin, { recursive: true });
  writeFileSync(join(fakeBin, "gomi"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// HISTFILE=/dev/null: the real config's zshexit hook would rewrite the owner's history file.
// `script` makes zim and fzf load, as they would in a terminal. The output carries \r and a leading ^D.
const runShell = (shell: "zsh" | "bash", script: string, extra: Record<string, string> = {}) => {
  const r = Bun.spawnSync(
    [
      "env",
      "-i",
      `HOME=${HOME}`,
      "TERM=xterm-256color",
      ...zshEnv,
      ...Object.entries(extra).map(([name, value]) => `${name}=${value}`),
      ...inPty([Bun.which(shell) ?? shell, "-ic", `HISTFILE=/dev/null; ${script}`]),
    ],
    { stdout: "pipe", stderr: "pipe" },
  );
  return {
    out: r.stdout.toString().replace(/\r/g, "").replace(/^\^D[\b\x08 ]*\n?/, ""),
    err: r.stderr.toString(),
  };
};

const envOf = (shell: "zsh" | "bash", script: string, extra?: Record<string, string>) => runShell(shell, script, extra).out;
const zsh = (script: string, extra?: Record<string, string>) => envOf("zsh", script, extra);
const bash = (script: string, extra?: Record<string, string>) => envOf("bash", script, extra);

describe("the fixed shell theme", () => {
  it("zsh loads its colours from config/dots/theme", () => {
    const out = zsh('print -r -- "THEME=${DOTS_THEME_DIR:A}|${#LS_COLORS}|$EZA_CONFIG_DIR"');
    const match = out.match(/THEME=([^\n]+)/);
    expect(match).not.toBeNull();
    const [resolved, lsLen, ezaDir] = (match as RegExpMatchArray)[1].split("|");
    expect(resolved).toBe(realpathSync(THEME_DIR));
    expect(Number(lsLen)).toBeGreaterThan(0);
    expect(ezaDir).toBeTruthy();
  });

  it("bash loads its colours from config/dots/theme", () => {
    const out = bash('printf "THEME=%s|%s|%s\\n" "$DOTS_THEME_DIR" "${#LS_COLORS}" "$EZA_CONFIG_DIR"');
    const match = out.match(/THEME=([^\n]+)/);
    expect(match).not.toBeNull();
    const [themeDir, lsLen, ezaDir] = (match as RegExpMatchArray)[1].split("|");
    expect(themeDir).toBeTruthy();
    expect(realpathSync(themeDir)).toBe(realpathSync(THEME_DIR));
    expect(Number(lsLen)).toBeGreaterThan(0);
    expect(ezaDir).toBeTruthy();
  });

  it("a stale inherited DOTS_THEME_DIR falls back to config/dots/theme", () => {
    for (const shell of ["zsh", "bash"] as const) {
      const out = envOf(shell, 'printf "THEME=%s|%s\\n" "$DOTS_THEME_DIR" "$DOTS_EZA_DIR"', {
        DOTS_THEME_DIR: join(dir, "gone"),
        DOTS_EZA_DIR: join(dir, "gone-eza"),
      });
      const [themeDir, ezaDir] = ((out.match(/THEME=([^\n]+)/) as RegExpMatchArray)[1] as string).split("|");
      expect(realpathSync(themeDir as string)).toBe(realpathSync(THEME_DIR));
      expect(ezaDir).toBe(themeDir);
    }
  });

  it("a missing theme folder leaves the shell quiet and uncoloured", () => {
    // A throwaway HOME has no ~/.config/dots/theme to fall back to (the real ~/.profile would reset XDG_CONFIG_HOME).
    const bareHome = join(dir, "bare-home");
    mkdirSync(bareHome, { recursive: true });
    const probe = 'printf "THEME=[%s|%s|%s]\\n" "${DOTS_THEME_DIR-}" "${DOTS_EZA_DIR-}" "${EZA_CONFIG_DIR-}"';
    // Only the theme loaders: the rest of a real startup in a bare HOME has its own, unrelated output.
    const bashrc = readFileSync(join(repoRoot, "config/bash/bashrc"), "utf8");
    const themeBlock = (bashrc.match(/# THEME \{\n([\s\S]*?)\n# \}/) as RegExpMatchArray)[1] as string;
    const runs = {
      zsh: ["zsh", "-f", "-c", `source ${join(repoRoot, "config/zsh/opt/rc.d/theme.zsh")}; ${probe}`],
      bash: ["bash", "--norc", "--noprofile", "-c", `${themeBlock}\n${probe}`],
    };
    for (const [shell, cmd] of Object.entries(runs)) {
      const r = Bun.spawnSync(
        ["env", "-i", `HOME=${bareHome}`, `PATH=${process.env.PATH}`, "HISTFILE=/dev/null", "TERM=dumb",
          `DOTS_THEME_DIR=${join(dir, "gone")}`, `DOTS_EZA_DIR=${join(dir, "gone-eza")}`,
          `${Bun.which(cmd[0] as string)}`, ...cmd.slice(1)],
        { stdout: "pipe", stderr: "pipe" },
      );
      expect({ shell, err: r.stderr.toString() }).toEqual({ shell, err: "" });
      expect({ shell, out: r.stdout.toString() }).toEqual({ shell, out: "THEME=[||]\n" });
    }
  });

  it("Ghostty and Lig read the fixed theme", () => {
    const themeRoot = realpathSync(THEME_DIR);
    const ghosttyFile = realpathSync(join(repoRoot, "config/ghostty/auto/theme.ghostty"));
    const ligFile = realpathSync(join(repoRoot, "config/lig/config.toml"));

    expect(ghosttyFile).toBe(join(themeRoot, "theme.ghostty"));
    expect(statSync(ghosttyFile).isFile()).toBe(true);
    expect(ligFile).toBe(join(themeRoot, "lig.toml"));
    expect(statSync(ligFile).isFile()).toBe(true);

    const config = readFileSync(join(repoRoot, "config/ghostty/config.ghostty"), "utf8");
    const fallbackIdx = config.search(/^theme\s*=/m);
    const includeIdx = config.indexOf("config-file = ?auto/theme.ghostty");
    expect(fallbackIdx).toBeGreaterThanOrEqual(0);
    expect(includeIdx).toBeGreaterThan(fallbackIdx);
  });

  it("no theme switching left", () => {
    expect(existsSync(join(repoRoot, "config/theme"))).toBe(false);
    expect(existsSync(join(repoRoot, "config/dots/config.toml"))).toBe(false);
  });

  it("colours inherited from a pre-theme palette never override the theme", () => {
    const stale = { EXA_COLORS: "di=1;38;2;122;162;247", EZA_COLORS: "di=31", LSCOLORS: "EgCeDdEeCcghhahahacac" };
    for (const shell of [zsh, bash]) {
      const out = shell('printf "[%s|%s|%s]\\n" "${EXA_COLORS-}" "${LSCOLORS-}" "${EZA_COLORS-}"', stale);
      expect(out).toContain("[||");
      expect(out).not.toContain("|di=31]");
    }
  });

  it("lig.toml sets valid hex colours for every required key", () => {
    const { ui, colors } = Bun.TOML.parse(readFileSync(join(THEME_DIR, "lig.toml"), "utf8")) as Record<string, any>;
    expect(["catppuccin", "tokyonight", "dracula", "nord", "gruvbox"]).toContain(ui.theme);
    for (const key of LIG_COLORS) {
      expect({ key, value: colors[key] }).toEqual({ key, value: expect.stringMatching(/^#[0-9a-f]{6}$/i) });
    }
  });

  it.skipIf(!Bun.which("bat"))("BAT_THEME is built into bat or vendored in config/bat/themes", () => {
    const env = { ...process.env, BAT_CACHE_PATH: join(dir, "bat-cache") };
    const builtIn = Bun.spawnSync(["bat", "--list-themes", "--color=never"], { env, stdout: "pipe" }).stdout.toString().split("\n");
    const theme = readFileSync(join(THEME_DIR, "env.zsh"), "utf8").match(/export BAT_THEME="([^"]+)"/)?.[1] as string;
    expect(theme).toBeTruthy();
    expect(builtIn.includes(theme) || existsSync(join(repoRoot, `config/bat/themes/${theme}.tmTheme`))).toBe(true);
  });
});

describe("the rm safety net", () => {
  // The system PATH, not the inherited one: a wrapper ahead of /bin/rm there (an agent's rm guard) is not the shell's doing.
  const withGomi = () => ({ PATH: `${fakeBin}:/usr/bin:/bin` });

  it("rm is gomi in an interactive shell", () => {
    const out = zsh("whence -w rm; alias rm", withGomi());
    expect(out).toContain("rm: alias");
    expect(out).toMatch(/^rm=gomi$/m);
  });

  it("rm stays rm in zsh -c and bash -c", () => {
    const realRm = (shell: "zsh" | "bash", script: string) =>
      Bun.spawnSync(
        ["env", "-i", `HOME=${HOME}`, `PATH=${withGomi().PATH}`, ...zshEnv, shell, "-c", script],
        { stdout: "pipe", stderr: "pipe" },
      )
        .stdout.toString()
        .trim();
    expect(realRm("zsh", "whence -p rm")).toMatch(/^\/(bin|usr\/bin)\/rm$/);
    expect(realRm("bash", "type -P rm")).toMatch(/^\/(bin|usr\/bin)\/rm$/);
  });

  it("no gomi, no alias", () => {
    // A missing file would also leave rm unaliased: assert the safety net file itself loaded.
    const out = zsh('unalias rm 2>/dev/null; path=(/usr/bin /bin); hash -r; source "$ZDOTDIR/opt/aliases/safety.zsh"; whence -w rm');
    expect(out).toContain("rm: command");
    expect(out).not.toContain("rm: alias");
    expect(out).not.toContain("no such file");
  });
});
