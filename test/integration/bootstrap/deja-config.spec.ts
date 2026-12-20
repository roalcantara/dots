#!/usr/bin/env bun
// The deja switch (plan 2026-12-20-deja-autosuggestions-experiment, Task 2): DOTS_SUGGEST=deja loads deja instead of
// zsh-autosuggestions; this setup's key map, widgets, secret filter and theme still apply, and the deja function only
// intercepts on|off|toggle. Every shell runs against a dejaSandbox, never the real ~/.local/share/deja.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dejaSandbox, hasDeja } from "./support/deja-sandbox";
import { interactiveZsh, ZDOT } from "./support/interactive-zsh";

const ZSH = Bun.which("zsh") ?? "zsh";

describe.skipIf(!hasDeja)("deja loader", () => {
  let sb: ReturnType<typeof dejaSandbox>;
  beforeAll(() => {
    sb = dejaSandbox(["git status"]);
  });
  afterAll(() => sb.stop());

  const deja = (script: string) => interactiveZsh(script, { env: sb.env });

  it("deja loads, zsh-autosuggestions does not", () => {
    expect(deja("print -r -- $(( $+functions[_deja_toggle] )) $(( $+functions[_zsh_autosuggest_start] ))").trim()).toBe("1 0");
  });

  it("without the switch, zsh-autosuggestions loads and deja does not", () => {
    expect(
      interactiveZsh("print -r -- $(( $+functions[_deja_toggle] )) $(( $+functions[_zsh_autosuggest_start] ))").trim(),
    ).toBe("0 1");
  });

  // deja binds its defaults to any key variable still unset when its plugin loads, so the zmodule must source the
  // keys phase first; tests use a sandbox, so they read zim's generated init instead of loading the live deja.
  it("the deja zmodule sets this setup's keys before deja's plugin, and skips itself under a sandbox", () => {
    const zimHome = interactiveZsh("print -r -- $ZIM_HOME").trim();
    const line = readFileSync(join(zimHome, "init.zsh"), "utf8")
      .split("\n")
      .find((l) => l.includes("deja.plugin.zsh"));
    expect(line).toBeDefined();
    const keys = (line as string).indexOf("opt/plugins/deja.zsh keys");
    expect(keys).toBeGreaterThanOrEqual(0);
    expect(keys).toBeLessThan((line as string).indexOf("deja.plugin.zsh"));
    const guard = readFileSync(join(zimHome, "init.zsh"), "utf8").split("\n");
    expect(guard[guard.indexOf(line as string) - 1]).toContain("-z $DOTS_DEJA_INIT");
  });

  it("the keys phase sets every key variable and leaves nothing else behind", () => {
    const vars = ["DEJA_CYCLE_KEY", "DEJA_TOGGLE_KEY", "DEJA_CYCLE_FUZZY_KEY", "DEJA_CYCLE_FUZZY_BACK_KEY", "DEJA_TOGGLE_EMPTY_KEY"];
    const p = Bun.spawnSync(
      [ZSH, "-f", "-c", `source "$1" keys; print -r -- ${vars.map((v) => `\${+${v}}`).join(" ")} \${+functions[deja]} \${+functions[_deja_keys]}`, "zsh", join(ZDOT, "opt/plugins/deja.zsh")],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(p.stderr.toString()).toBe("");
    expect(p.stdout.toString().trim()).toBe("1 1 1 1 1 0 0");
  });

  it("a minimal terminal (Warp) gets neither engine, switch or not", () => {
    const probe = "print -r -- $(( $+functions[_deja_toggle] )) $(( $+functions[_zsh_autosuggest_start] ))";
    expect(interactiveZsh(probe, { env: { ...sb.env, ZSH_MINIMAL_TERMINAL: "1" } }).trim()).toBe("0 0");
  });

  it("Shift+Tab cycles", () => {
    expect(deja("bindkey -M viins '^[[Z'")).toContain("deja-cycle");
  });

  it("Tab, the ^X prefix and the word jumps keep their widgets", () => {
    expect(deja("bindkey -M viins '^I'")).toContain("_dots_tab_noop");
    expect(deja("bindkey -M viins '^X^E'")).toContain("edit-command-line");
    expect(deja("bindkey -M viins '^[[1;2C'")).toContain("forward-word");
    expect(deja("bindkey -M viins '^[[1;2D'")).toContain("backward-word");
    expect(deja("bindkey -M viins '^[[1;2A'")).not.toContain("deja");
  });

  it("this setup's widgets are in deja's lists", () => {
    const out = deja(
      'print -r -- "CLEAR: ${(j: :)DEJA_CLEAR_WIDGETS}"; print -r -- "PARTIAL: ${(j: :)DEJA_PARTIAL_ACCEPT_WIDGETS}"',
    );
    const list = (name: string) =>
      (out.split("\n").find((l) => l.startsWith(`${name}:`)) ?? "").slice(name.length + 1).trim().split(/\s+/);
    for (const w of ["bracketed-paste", "push-line-or-edit", "up-line-or-search", "down-line-or-search"])
      expect(list("CLEAR")).toContain(w);
    for (const w of ["vi-find-next-char", "vi-find-next-char-skip"]) expect(list("PARTIAL")).toContain(w);
  });

  // deja wraps widgets when its init loads and rebinds at a prompt only when the widget table changed; the loader's
  // appends come after that first bind. With nothing else adding a widget (no Lig, a container), the first prompt
  // must still pick them up. `_deja_precmd` stands in for that prompt: `zsh -c` never reaches one.
  it("this setup's widgets get their role at the first prompt, with no other widget added", () => {
    const role = (w: string) => `\${\${(M)\${functions[\${widgets[${w}]#user:}]}:#*_deja_widget_*}//(#b)*_deja_widget_([a-z_]##)*/\$match[1]}`;
    const out = deja(`setopt extended_glob; _deja_precmd; print -r -- ${role("vi-find-next-char")} ${role("bracketed-paste")}`);
    expect(out.trim()).toBe("partial_accept clear");
  });

  it("deja off/on/toggle", () => {
    const out = deja("deja off; print -r -- ${+_DEJA_DISABLED}; deja on; print -r -- ${+_DEJA_DISABLED}; deja toggle; deja toggle");
    expect(out.trim().split("\n")).toEqual(["1", "0", "deja: off", "deja: on"]);
  });

  it("other arguments reach the binary", () => {
    expect(deja("deja --version")).toMatch(/\d+\.\d+\.\d+/);
    const p = Bun.spawnSync([ZSH, "-c", "deja --version"], { env: { ...process.env, ...sb.env }, stdout: "pipe", stderr: "pipe" });
    expect(p.stdout.toString()).toMatch(/\d+\.\d+\.\d+/);
  });

  it("HISTORY_IGNORE covers every HISTORY_FILTER_EXCLUDE entry", () => {
    const out = deja(
      'miss=0; for e in $HISTORY_FILTER_EXCLUDE; do [[ "x${e}y" == ${~HISTORY_IGNORE} ]] || { print -r -- "miss: $e"; miss=1; }; done; ' +
        '[[ "git status" == ${~HISTORY_IGNORE} ]] && { print -r -- "false positive: git status"; miss=1; }; ' +
        'print -r -- "miss=$miss checked=$#HISTORY_FILTER_EXCLUDE"',
    );
    expect(out).toMatch(/miss=0 checked=\d+/);
    expect(out).not.toContain("false positive");
  });

  it("the highlight style comes from the theme", () => {
    expect(deja('[[ -n $DEJA_HIGHLIGHT_STYLE ]] && print set').trim()).toBe("set");
  });
});
