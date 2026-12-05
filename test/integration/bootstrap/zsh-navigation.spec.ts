#!/usr/bin/env bun
// Moving between directories at the zsh prompt (docs/superpowers/specs/2026-12-05-zsh-dir-navigation-design.md):
// `..` with Lig's popup kept off dots, Alt+arrows through the directory history, Alt+z for zoxide.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { interactiveZsh } from "./support/interactive-zsh";

const HOME = process.env.HOME as string;

// For Alt+↓: `one` holds a single folder (with a nested one) and a file; `many` holds a hidden folder, one with a
// space, a plain one, and a file.
let root = "";
let fixture = "";
let many = "";
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "dots-nav-"));
  fixture = join(root, "one");
  mkdirSync(join(fixture, "only", "deep"), { recursive: true });
  writeFileSync(join(fixture, "file.txt"), "");
  many = join(root, "many");
  for (const d of [".hidden", "with space", "plain"]) mkdirSync(join(many, d), { recursive: true });
  writeFileSync(join(many, "file.txt"), "");
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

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

  it("dots after a slash or a quote are left alone (go test ./...)", () => {
    const dot = '${${(z)"$(bindkey .)"}[-1]}'; // the widget bound to `.`
    expect(interactiveZsh(`LBUFFER='go test ./..'; RBUFFER=''; ${dot}; print -r -- $LBUFFER`).trim()).toBe("go test ./...");
    expect(interactiveZsh(`LBUFFER='echo "..'; RBUFFER=''; ${dot}; print -r -- $LBUFFER`).trim()).toBe('echo "...');
    expect(interactiveZsh(`LBUFFER='cd ..'; RBUFFER=''; ${dot}; print -r -- $LBUFFER`).trim()).toBe("cd ../..");
  });

  it("dots inside a word are left alone (git ranges)", () => {
    expect(interactiveZsh("LBUFFER='git diff a..'; RBUFFER=''; double-dot-expand; print -r -- $LBUFFER").trim()).toBe(
      "git diff a...",
    );
  });

  it("Alt+arrows walk the directory history and Alt+z opens zoxide's picker", () => {
    const keys = interactiveZsh("for k ('^[[1;3D' '^[[1;3A' '^[[1;3B' '^[[1;3C' '^[z') bindkey $k");
    for (const w of [
      "dirhistory_zle_dirhistory_back",
      "dirhistory_zle_dirhistory_up",
      "_dots_dir_down",
      "dirhistory_zle_dirhistory_future",
      "_dots_dir_jump",
    ])
      expect(keys).toContain(w);
  });

  // Ghostty and Rex send Option+←/→ as ^[b/^[f, the same bytes as Alt+b/Alt+f: they walk the folder history.
  it("Option+←/→ as the terminals send them (^[b, ^[f) go back and forward", () => {
    for (const env of [{}, { TERM_PROGRAM: "ghostty" }]) {
      const keys = interactiveZsh("bindkey '^[b'; bindkey '^[f'", { env });
      expect(keys).toContain("dirhistory_zle_dirhistory_back");
      expect(keys).toContain("dirhistory_zle_dirhistory_future");
    }
  });

  it("Alt+↓ goes straight into the only subdirectory", () => {
    // fzf stubbed to take the first entry it is given (--select-1 does the same with one entry); zle stubbed.
    expect(interactiveZsh(`cd '${fixture}'; fzf() { head -1 }; zle() { : }; _dots_dir_down; print -r -- $PWD:t`).trim()).toBe(
      "only",
    );
  });

  it("Alt+↓ offers only the folders directly here, hidden ones too, no files and nothing nested", () => {
    const offered = interactiveZsh(
      `cd '${many}'; fzf() { command cat >| '${root}/offered' }; zle() { : }; _dots_dir_down; sed 's/\x1b\[[0-9;]*m//g' '${root}/offered'`,
    );
    for (const d of [".hidden", "with space", "plain"]) expect(offered).toContain(d);
    expect(offered).not.toContain("file.txt");
    const one = interactiveZsh(
      `cd '${fixture}'; fzf() { command cat >| '${root}/offered1' }; zle() { : }; _dots_dir_down; sed 's/\x1b\[[0-9;]*m//g' '${root}/offered1'`,
    );
    expect(one).toContain("only");
    expect(one).not.toContain("deep");
    expect(one).not.toContain("file.txt");
  });

  // The nested contents seen before came from a preview pane listing the highlighted folder.
  it("Alt+↓ shows the folders as an eza list (colours), with no preview pane", () => {
    const out = interactiveZsh(
      `cd '${many}'; fzf() { print -r -- "args: $*" >| '${root}/args'; command cat >| '${root}/raw' }; zle() { : }; _dots_dir_down; command cat '${root}/args'; grep -c $'\\x1b' '${root}/raw'`,
    );
    expect(out).toContain("--ansi");
    expect(out).toContain("--no-preview");
    expect(out).not.toMatch(/--preview[ =]/);
    expect(Number(out.trim().split("\n").pop())).toBeGreaterThanOrEqual(3); // every entry is coloured
  });

  // Inside a widget stdin is not a terminal, and eza then lists the paths it reads from stdin: none.
  it("Alt+↓ lists the folders when run as a widget (stdin not a terminal)", () => {
    const offered = interactiveZsh(
      `cd '${many}'; fzf() { command cat >| '${root}/offered2' }; zle() { : }; _dots_dir_down </dev/null; sed 's/\x1b\[[0-9;]*m//g' '${root}/offered2'`,
    );
    expect(offered).toContain("plain");
  });

  it("Alt+↓ goes into the picked folder even with a space in its name", () => {
    expect(
      interactiveZsh(`cd '${many}'; fzf() { grep 'with space' }; zle() { : }; _dots_dir_down; print -r -- $PWD:t`).trim(),
    ).toBe("with space");
  });

  it("Alt+z runs zoxide's cdi", () => {
    expect(interactiveZsh("cdi() { print -r -- picked }; zle() { : }; _dots_dir_jump")).toContain("picked");
  });

  it("no new widget is named like a completion, so Lig's popup still works around it", () => {
    const names = interactiveZsh("print -rl -- ${(M)${(k)widgets}:#_dots_dir_*}");
    expect(names).toContain("_dots_dir_down");
    expect(names).not.toMatch(/complete|expand|history/);
  });
  // The hint (Alt+/, or Option held 1 s through Karabiner): dim text under an empty prompt, built from the key table.
  const HINT = 'zle() { print -r -- "zle $*" }; BUFFER=""; POSTDISPLAY=""; region_highlight=();';

  it("the hint shows each key once as a chip with its label", () => {
    const out = interactiveZsh(`${HINT} _dots_keys_hint >/dev/null; print -r -- "$POSTDISPLAY"; print -rl -- $region_highlight`);
    // A chip is the key between Nerd Font half-circles ( ), then its label.
    for (const [k, l] of [["⌥←", "Back"], ["⌥↑", "Up"], ["⌥↓", "Into"], ["⌥→", "Forward"], ["⌥z", "Jump"]])
      expect(out).toContain(`\ue0b6${k}\ue0b4 ${l}`);
    expect(out.match(/⌥←/g)?.length).toBe(1); // two sequences, one chip
    expect(out).toMatch(/^P\d+ \d+ .*bg=/m); // chips have a background
  });

  it("while the hint is up every key first clears it, then runs as usual", () => {
    const out = interactiveZsh(
      `${HINT} _dots_keys_hint; print -r -- "km=$(bindkey -M _dots_hint '^[')";` +
        ` KEYS=$'\\e[1;3C'; _dots_keys_hint_dismiss; print -r -- "[$POSTDISPLAY][$region_highlight]"`,
    );
    expect(out).toContain("zle -K _dots_hint");
    expect(out).toMatch(/km=.*_dots_keys_hint_dismiss/);
    expect(out).toContain("zle -K main");
    expect(out).toContain("zle -U -- \x1b[1;3C"); // the whole sequence is replayed
    expect(out).toContain("[][]");
  });

  // Single bytes only: a lone ESC clears the hint at once and is pushed back, and the rest of a sequence (an arrow's
  // "[1;3C") is still unread, so the normal keymap reads the whole key.
  it("the hint's keymap binds every single byte and no longer sequence", () => {
    const km = interactiveZsh("bindkey -M _dots_hint -L");
    expect(km).toContain("_dots_keys_hint_dismiss");
    for (const line of km.trim().split("\n")) expect(line).toMatch(/^bindkey -R -M _dots_hint "[^"]*"-"[^"]*" _dots_keys_hint_dismiss$/);
    expect(interactiveZsh("bindkey -M _dots_hint '^['")).toContain("_dots_keys_hint_dismiss");
    expect(interactiveZsh("bindkey -M _dots_hint 'x'")).toContain("_dots_keys_hint_dismiss");
  });

  // Held Option: a watcher asks macOS for Option's state and clears the hint on release (osascript stubbed here: its
  // output stands in for "Option released").
  it("holding Option starts a watcher and its end clears the hint", () => {
    const out = interactiveZsh(
      `${HINT} osascript() { print up }; KEYS=$'\\e[33;3~'; _dots_keys_hint >/dev/null;` +
        ` print -r -- "fd=$_dots_keys_hint_fd"; _dots_keys_hint_released $_dots_keys_hint_fd >/dev/null;` +
        ` print -r -- "[$POSTDISPLAY][fd=$_dots_keys_hint_fd]"`,
    );
    expect(out).toMatch(/fd=\d+/);
    expect(out).toContain("[][fd=]");
  });

  it("Alt+/ starts no watcher: the next key clears it", () => {
    expect(
      interactiveZsh(`${HINT} KEYS=$'\\e/'; _dots_keys_hint >/dev/null; print -r -- "[fd=$_dots_keys_hint_fd]"`),
    ).toContain("[fd=]");
  });

  it("without osascript the held-Option hint still shows, with no watcher", () => {
    const out = interactiveZsh(
      `${HINT} path=(\${path:#/usr/bin}); hash -r; KEYS=$'\\e[33;3~'; _dots_keys_hint >/dev/null;` +
        ` print -r -- "[fd=$_dots_keys_hint_fd]"; print -r -- "$POSTDISPLAY"`,
    );
    expect(out).toContain("[fd=]");
    expect(out).toContain("Back");
  });

  it("clearing the hint another way stops the watcher", () => {
    const out = interactiveZsh(
      `${HINT} osascript() { sleep 30 }; KEYS=$'\\e[33;3~'; _dots_keys_hint >/dev/null;` +
        ` pid=$_dots_keys_hint_pid; print -r -- "pid=$pid"; _dots_keys_hint_off; sleep 0.3;` +
        ` print -r -- "[fd=$_dots_keys_hint_fd]"; kill -0 $pid 2>/dev/null && print alive || print gone`,
    );
    expect(out).toMatch(/pid=\d+/);
    expect(out).toContain("[fd=]");
    expect(out).toContain("gone");
  });

  it("the hint never replaces an autosuggestion", () => {
    expect(
      interactiveZsh(`zle() { : }; BUFFER='ls'; POSTDISPLAY=' -la'; _dots_keys_hint; print -r -- "[$POSTDISPLAY]"`).trim(),
    ).toBe("[ -la]");
  });

  // A safety net for what bypasses the hint's keymap (Ctrl-C's send-break): the next redraw clears it.
  it("a redraw after another widget clears the hint", () => {
    expect(
      interactiveZsh(
        `${HINT} KEYS=$'\\e/'; _dots_keys_hint >/dev/null; LASTWIDGET=send-break; _dots_keys_hint_clear; print -r -- "[$POSTDISPLAY][$region_highlight]"`,
      ).trim(),
    ).toBe("[][]");
  });

  it("Alt+/ and the key Karabiner sends both show the hint", () => {
    expect(interactiveZsh("bindkey '^[/'; bindkey '^[[33;3~'").match(/_dots_keys_hint/g)?.length).toBe(2);
  });
});
