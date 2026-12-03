#!/usr/bin/env bun
import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

const HOME = process.env.HOME as string;
const FZF_PLUGIN = join(import.meta.dir, "../../../config/zsh/opt/plugins/fzf.zsh");

// HISTFILE=/dev/null: the real config's zshexit hook would rewrite the owner's history file.
const styles = (script: string) => {
  const p = Bun.spawnSync(
    ["env", "-i", `HOME=${HOME}`, "TERM=xterm-256color", `ZDOTDIR=${HOME}/.config/zsh`, "zsh", "-ic", `HISTFILE=/dev/null; ${script}`],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  return p.stdout.toString();
};

const pluginValue = (varName: string) => {
  expect(existsSync(FZF_PLUGIN)).toBe(true);
  const p = Bun.spawnSync(
    ["env", "-i", "zsh", "-fc", `source ${JSON.stringify(FZF_PLUGIN)}; print -r -- "\${${varName}}"`],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(p.exitCode).toBe(0);
  return p.stdout.toString();
};

describe.skipIf(!existsSync(join(HOME, ".config/zsh/.zshrc")))("zsh completion and fzf", () => {
  it("Tab is zsh's own completion, not fzf-tab", () => {
    expect(styles("print -r -- ${+widgets[fzf-tab-complete]}").trim()).toBe("0");
    expect(styles("bindkey '^I'")).not.toContain("fzf-tab");
  });

  it("zsh's menu is one the arrow keys move through", () => {
    expect(styles("zstyle -s ':completion:*' menu m; print -r -- $m").trim()).toContain("select");
  });

  it("fzf's ** trigger is not set", () => {
    expect(styles("print -r -- ${+FZF_COMPLETION_TRIGGER}").trim()).toBe("0");
  });

  it("the theme's colours reach fzf", () => {
    expect(styles("[[ -n $FZF_THEME_OPTS && $FZF_DEFAULT_OPTS == *$FZF_THEME_OPTS* ]] && print ok").trim()).toBe("ok");
  });

  it("our fzf settings beat Zim's fzf module", () => {
    expect(styles("bindkey '^[c'")).toContain("__fzf_alt_c_command");
    expect(styles('print -r -- "$FZF_ALT_C_COMMAND"')).toBe(pluginValue("FZF_ALT_C_COMMAND"));
    expect(styles('print -r -- "$FZF_CTRL_T_COMMAND"')).toBe(pluginValue("FZF_CTRL_T_COMMAND"));
  });
});
