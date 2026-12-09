#!/usr/bin/env bun
import { describe, expect, it } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { interactiveZsh as styles } from "./support/interactive-zsh";

const HOME = process.env.HOME as string;
const FZF_PLUGIN = join(import.meta.dir, "../../../config/zsh/opt/plugins/fzf.zsh");

// laCmd: `la`'s command from opt/aliases/ls.zsh, which Ctrl-T's preview inlines and which loads before fzf.zsh.
const pluginValue = (varName: string, editor: string, laCmd: string) => {
  expect(existsSync(FZF_PLUGIN)).toBe(true);
  const p = Bun.spawnSync(
    [
      "env",
      "-i",
      `EDITOR=${editor}`,
      `DOTS_LA_CMD=${laCmd}`,
      "zsh",
      "-fc",
      `source ${JSON.stringify(FZF_PLUGIN)}; print -r -- "\${${varName}}"`,
    ],
    {
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  expect(p.exitCode).toBe(0);
  return p.stdout.toString().replace(/\n$/, "");
};

describe.skipIf(!existsSync(join(HOME, ".config/zsh/.zshrc")))("zsh completion and fzf", () => {
  it("Tab offers no zsh completion: it is Lig's, which takes it before zsh while its popup is open", () => {
    expect(styles("print -r -- ${+widgets[fzf-tab-complete]}").trim()).toBe("0");
    const tabBinding = styles("bindkey '^I'");
    expect(tabBinding).not.toMatch(/complete|expand|fzf/);
    const widget = tabBinding.trim().split(/\s+/).pop() as string;
    expect(styles(`BUFFER='ls '; zle() { print -r -- "zle $*" }; ${widget}; print -r -- "rc=$?"`).trim()).toBe("rc=0");
  });

  it("Esc leaves zsh's menu", () => {
    expect(styles("bindkey -M menuselect '^['")).toContain("send-break");
  });

  it("zsh's menu opens on the first Tab and moves with the arrow keys", () => {
    const menu = styles("zstyle -s ':completion:*' menu m; print -r -- $m").trim();
    expect(menu).toContain("yes");
    expect(menu).toContain("select");
  });

  it("fzf's widgets load with stdin redirected, as under p10k's instant prompt", () => {
    expect(styles("bindkey '^R'; bindkey '^T'", { stdinNull: true })).toBe(
      styles("bindkey '^R'; bindkey '^T'"),
    );
    expect(styles("bindkey '^R'", { stdinNull: true })).toContain("fzf-history-widget");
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
    const laCmd = styles('print -r -- "$DOTS_LA_CMD"');
    for (const name of ["FZF_CTRL_T_COMMAND", "FZF_CTRL_T_OPTS", "FZF_CTRL_R_OPTS"]) {
      expect(styles(`print -r -- "\$${name}"`)).toBe(pluginValue(name, editor, laCmd));
    }
  });

  it("fzf widget options parse cleanly and Ctrl-T and Ctrl-R keep a preview", () => {
    expect(styles('print -r -- "$FZF_CTRL_T_OPTS"')).toContain("--preview");
    expect(styles('print -r -- "$FZF_CTRL_R_OPTS"')).toContain("--preview");
    expect(
      styles('print -r -- "1  alpha" | FZF_DEFAULT_OPTS="$FZF_DEFAULT_OPTS $FZF_CTRL_R_OPTS" fzf --filter=a >/dev/null 2>&1; print $?').trim(),
    ).toBe("0");
    expect(
      styles('print -r -- alpha | FZF_DEFAULT_OPTS="$FZF_DEFAULT_OPTS $FZF_CTRL_T_OPTS" fzf --filter=a >/dev/null 2>&1; print $?').trim(),
    ).toBe("0");
  });
});
