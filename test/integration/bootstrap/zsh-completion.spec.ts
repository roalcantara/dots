#!/usr/bin/env bun
import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

const HOME = process.env.HOME as string;
const FZF_PLUGIN = join(import.meta.dir, "../../../config/zsh/opt/plugins/fzf.zsh");

const BEGIN = "__DOTS_BEGIN__";
const END = "__DOTS_END__";

// HISTFILE=/dev/null + SAVEHIST=0: never touch the owner's real zsh history.
// `script` allocates a PTY so `[[ -t 0 ]]` is true and Zim's fzf module loads, as in a real terminal.
// LIG_DISABLE=1 keeps the test shell out of Lig.
const styles = (script: string) => {
  const cmd = `HISTFILE=/dev/null; SAVEHIST=0; print -r -- ${BEGIN}; ${script}; print -r -- ${END}`;
  const argv =
    process.platform === "linux"
      ? ["script", "-q", "-c", `zsh -ic ${JSON.stringify(cmd)}`, "/dev/null"]
      : ["script", "-q", "/dev/null", "zsh", "-ic", cmd];
  const p = Bun.spawnSync(
    ["env", "-i", `HOME=${HOME}`, "TERM=xterm-256color", `ZDOTDIR=${HOME}/.config/zsh`, "LIG_DISABLE=1", ...argv],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const out = p.stdout.toString().replace(/\r/g, "");
  const start = out.indexOf(`${BEGIN}\n`);
  const end = out.lastIndexOf(`\n${END}`);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return out.slice(start + BEGIN.length + 1, end);
};

const pluginValue = (varName: string, editor: string) => {
  expect(existsSync(FZF_PLUGIN)).toBe(true);
  const p = Bun.spawnSync(
    ["env", "-i", `EDITOR=${editor}`, "zsh", "-fc", `source ${JSON.stringify(FZF_PLUGIN)}; print -r -- "\${${varName}}"`],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(p.exitCode).toBe(0);
  return p.stdout.toString().replace(/\n$/, "");
};

describe.skipIf(!existsSync(join(HOME, ".config/zsh/.zshrc")))("zsh completion and fzf", () => {
  it("Tab is zsh's own completion, not fzf-tab or fzf-completion", () => {
    expect(styles("print -r -- ${+widgets[fzf-tab-complete]}").trim()).toBe("0");
    const tabBinding = styles("bindkey '^I'");
    expect(tabBinding).not.toContain("fzf-tab");
    expect(tabBinding).not.toContain("fzf-completion");
    expect(tabBinding).toMatch(/\b(complete-word|expand-or-complete)\b/);
  });

  it("zsh's menu opens on the first Tab and moves with the arrow keys", () => {
    const menu = styles("zstyle -s ':completion:*' menu m; print -r -- $m").trim();
    expect(menu).toContain("yes");
    expect(menu).toContain("select");
  });

  it("fzf's ** trigger is not set", () => {
    expect(styles("print -r -- ${+FZF_COMPLETION_TRIGGER}").trim()).toBe("0");
  });

  it("the theme's colours reach fzf", () => {
    expect(styles("[[ -n $FZF_THEME_OPTS && $FZF_DEFAULT_OPTS == *$FZF_THEME_OPTS* ]] && print ok").trim()).toBe("ok");
  });

  it("our fzf settings beat Zim's fzf module", () => {
    // Confirm Zim's fzf module actually loaded in this PTY shell (otherwise load-order checks are vacuous).
    expect(styles("print -r -- ${+widgets[fzf-file-widget]}").trim()).toBe("1");
    expect(styles("bindkey '^[c'")).toContain("__fzf_alt_c_command");
    const editor = styles('print -r -- "$EDITOR"');
    for (const name of ["FZF_DEFAULT_COMMAND", "FZF_ALT_C_COMMAND", "FZF_CTRL_T_COMMAND", "FZF_ALT_C_OPTS", "FZF_CTRL_T_OPTS"]) {
      expect(styles(`print -r -- "\$${name}"`)).toBe(pluginValue(name, editor));
    }
  });

  it("fzf widget options parse cleanly and Ctrl-T keeps a preview", () => {
    expect(styles('print -r -- "$FZF_CTRL_T_OPTS"')).toContain("--preview");
    expect(
      styles('print -r -- alpha | FZF_DEFAULT_OPTS="$FZF_DEFAULT_OPTS $FZF_ALT_C_OPTS" fzf --filter=a >/dev/null 2>&1; print $?').trim(),
    ).toBe("0");
    expect(
      styles('print -r -- alpha | FZF_DEFAULT_OPTS="$FZF_DEFAULT_OPTS $FZF_CTRL_T_OPTS" fzf --filter=a >/dev/null 2>&1; print $?').trim(),
    ).toBe("0");
  });
});
