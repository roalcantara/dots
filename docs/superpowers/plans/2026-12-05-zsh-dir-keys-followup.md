# Zsh directory keys follow-up Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ⌥←/⌥→ move back/forward in every terminal, ⌥↓ lists only direct folders, and the hint becomes F1 chips
that nothing can paste and that vanish when Option is released.

**Architecture:** The key table in `dir-navigation.zsh` gains a chip/label column and the `^[b`/`^[f` rows.
`keys-hint.zsh` draws F1 into `POSTDISPLAY` with `region_highlight`. While the hint is up it switches to a local
keymap whose every key clears the hint and replays itself. A `zle -F` watcher on an `osascript` poller clears it on
Option release.

**Tech Stack:** zsh ZLE (`zle -K`, `zle -U`, `zle -F`, `region_highlight`), OMZ dirhistory, eza, fzf,
`osascript -l JavaScript`, Bun tests.

**Spec:** [`docs/superpowers/specs/2026-12-05-zsh-dir-keys-followup-design.md`](../specs/2026-12-05-zsh-dir-keys-followup-design.md)

## Global Constraints

- Branch `fix/lig-alias-rex`, in place. Git through the SOPS wrapper
  `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`, named paths only, Conventional Commits with
  a capitalized description, ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No push.
- Widget names never contain `complete`, `expand` or `history` (Lig reads them), except the existing `_dots_dot_expand`.
- No terminal config changes (Ghostty/Rex/VS Code). Nothing sent to the terminal on Option release.
- Tests check behaviour, never colour values. Test shells via `interactiveZsh` (`HISTFILE=/dev/null`, no temp `HOME`).
- Gates: `mise run test:specs`, `hk check --all`, `mise run zsh:verify` (re-baseline after reviewing the diff),
  `mise doctor project`.

## Review Focus

1. **Arrow keys replayed after the hint** (`^[[1;3C` is several bytes) must still reach dirhistory whole, not as a lone
   ESC → Task 3 test replays `^[[1;3C` and checks the pushed input equals the full sequence.
2. **Karabiner's F19 auto-repeating** while Option stays held must not flicker or toggle the hint → Task 3 test: the
   hint's own sequences are bound to a keep-widget in the local keymap.
3. **A watcher left running** after the hint is cleared another way (a key, Ctrl-C), or a second hold, must not leak
   processes or fds → Task 4 test: clearing kills the watcher and unregisters the fd.
4. **No `osascript`** (container) → Task 4 test with `osascript` hidden: the hint shows, no watcher starts, and the
   next key still clears it.
5. **Folder names with spaces or leading dots** in ⌥↓ must come back exactly → Task 2 fixture includes `.hidden` and
   `with space`.

---

### Task 1: ⌥←/⌥→ go back and forward in every terminal

**Files:**

- Modify: `config/zsh/opt/keybindings/dir-navigation.zsh`
- Test: `test/integration/bootstrap/zsh-navigation.spec.ts`

**Interfaces:**

- Produces: `_dots_dir_keys` as flat **quads** `(sequence chip label widget)`, in hint order. One chip may have
  several sequences. The rows:
  `'^[[1;3D' '⌥←' Back dirhistory_zle_dirhistory_back`, `'^[b' '⌥←' Back dirhistory_zle_dirhistory_back`,
  `'^[[1;3A' '⌥↑' Up dirhistory_zle_dirhistory_up`, `'^[[1;3B' '⌥↓' Into _dots_dir_down`,
  `'^[[1;3C' '⌥→' Forward dirhistory_zle_dirhistory_future`, `'^[f' '⌥→' Forward dirhistory_zle_dirhistory_future`,
  `'^[z' '⌥z' Jump _dots_dir_jump`. The word-jump restore block is removed.

- [ ] **Step 1: Replace the test "Alt+b and Alt+f still jump words in Ghostty"** with:

```ts
// Ghostty and Rex send Option+←/→ as ^[b/^[f, the same bytes as Alt+b/Alt+f: they walk the folder history.
it("Option+←/→ as the terminals send them (^[b, ^[f) go back and forward", () => {
  for (const env of [{}, { TERM_PROGRAM: "ghostty" }]) {
    const keys = interactiveZsh("bindkey '^[b'; bindkey '^[f'", { env });
    expect(keys).toContain("dirhistory_zle_dirhistory_back");
    expect(keys).toContain("dirhistory_zle_dirhistory_future");
  }
});
```

- [ ] **Step 2: Run it to verify it fails.** Run `bun test test/integration/bootstrap/zsh-navigation.spec.ts`.
  Expected: the new test FAILS (`backward-word`).
- [ ] **Step 3: Change the table to quads, bind every row, drop the restore block.** Change the hint's loop in
  `keys-hint.zsh` to iterate quads. It keeps today's look for now: one glyph per distinct chip, the arrow from the
  chip without `⌥`. Task 3 replaces the look.
- [ ] **Step 4: Run the spec to verify it passes.** Expected: PASS, including the existing hint tests.
- [ ] **Step 5: Commit** the spec and `dir-navigation.zsh` (and `keys-hint.zsh`), with the message
  `fix(zsh): Send Option+left and Option+right through the folder history`.

### Task 2: ⌥↓ lists only the folders here, eza-style

**Files:**

- Modify: `config/zsh/opt/keybindings/dir-navigation.zsh` (`_dots_dir_down`)
- Test: `test/integration/bootstrap/zsh-navigation.spec.ts`

**Interfaces:**

- Produces: `_dots_dir_down` reads candidates from
  `eza --only-dirs -1 -a --icons=always --color=always` (fallback `print -rl -- *(N/D)` without eza), and runs
  `fzf --ansi --select-1 --exit-0 --no-preview` plus today's height/prompt. It maps the picked line back to a folder
  name by stripping ANSI codes and the icon prefix (the icon and one space), then `cd -- $name` and redraws.

- [ ] **Step 1: Write the failing tests.** Change the fixture to hold `only/` with a nested `only/deep/` and a file
  `file.txt`. Add a second fixture `many/` holding `.hidden/`, `with space/` and `plain/`, plus a file.

```ts
it("Alt+↓ offers only the folders directly here, hidden ones too, no files and nothing nested", () => {
  const offered = interactiveZsh(`cd ${many}; fzf() { cat >| ${many}/../offered; }; zle() { : }; _dots_dir_down; ` +
    `sed 's/\\x1b\\[[0-9;]*m//g' ${many}/../offered`);
  for (const d of [".hidden", "with space", "plain"]) expect(offered).toContain(d);
  expect(offered).not.toContain("file.txt");
});
it("Alt+↓ goes into the picked folder even with a space in its name", () => {
  expect(interactiveZsh(`cd ${many}; fzf() { grep 'with space' }; zle() { : }; _dots_dir_down; print -r -- $PWD:t`).trim())
    .toBe("with space");
});
```

  The existing "Alt+↓ goes straight into the only subdirectory" test stays (fixture `only` + file + `only/deep`).

- [ ] **Step 2: Run them to verify they fail.** Expected: the eza-only/space tests FAIL.
- [ ] **Step 3: Implement the `_dots_dir_down` change per the Interfaces block.**
- [ ] **Step 4: Run the spec to verify it passes.** Expected: PASS.
- [ ] **Step 5: Commit** with the message `fix(zsh): List only the folders here on Option+down`.

### Task 3: F1 chips that nothing can paste

**Files:**

- Modify: `config/zsh/opt/keybindings/keys-hint.zsh`
- Modify: `config/dots/theme/env.zsh` (after `ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE`)
- Test: `test/integration/bootstrap/zsh-navigation.spec.ts`

**Interfaces:**

- Consumes: `_dots_dir_keys` quads (Task 1).
- Produces:
  - Theme: `DOTS_HINT_KEY_STYLE="fg=#737AA2,bg=#292E42"`, `DOTS_HINT_CAP_STYLE="fg=#292E42"` (the `` and ``
    ends), and `DOTS_HINT_LABEL_STYLE="fg=#565F89"`, with a comment naming the palette entries (bg_highlight, dark5,
    comment). `keys-hint.zsh` falls back to these values when a variable is unset.
  - `_dots_keys_hint`: on an empty buffer, sets `POSTDISPLAY` to a newline, two spaces, then per distinct chip
    `` chip `` space label, with three spaces between entries. It adds `region_highlight` `P` entries
    (`memo=dots-keys-hint`) for each cap, key and label, then `zle -K _dots_hint`.
  - Keymap `_dots_hint`: `bindkey -M _dots_hint -R '\0'-'\377' _dots_keys_hint_dismiss`, plus each of
    `_dots_keys_hint_seqs` bound to `_dots_keys_hint_keep` (a no-op, so an auto-repeated F19 changes nothing).
  - `_dots_keys_hint_dismiss`: clears the hint (`_dots_keys_hint_off`), `zle -K main`, then `zle -U -- "$KEYS"`.
  - `_dots_keys_hint_off`: removes the memo'd highlights, empties `POSTDISPLAY` if it holds the hint, and resets
    `_dots_keys_hint_text`. Task 4 extends it to stop the watcher. The `line-pre-redraw` clear stays as a safety net
    (Ctrl-C / `send-break`).

- [ ] **Step 1: Write the failing tests** (replace "Alt+/ shows every navigation key…", "the hint lists a key added…"
  and "the next key clears the hint"):

```ts
const HINT = "zle() { print -r -- \"zle $*\" }; BUFFER=''; POSTDISPLAY=''; region_highlight=();";
it("the hint shows each key once as a chip with its label", () => {
  const out = interactiveZsh(`${HINT} _dots_keys_hint >/dev/null; print -r -- "$POSTDISPLAY"; print -rl -- $region_highlight`);
  for (const t of ["⌥← Back", "⌥↑ Up", "⌥↓ Into", "⌥→ Forward", "⌥z Jump"]) expect(out).toContain(t);
  expect(out.match(/⌥←/g)?.length).toBe(1); // two sequences, one chip
  expect(out).toMatch(/^P\d+ \d+ .*bg=/m); // chips have a background
});
it("while the hint is up every key first clears it, then runs as usual", () => {
  const out = interactiveZsh(`${HINT} _dots_keys_hint; print -r -- "km=$(bindkey -M _dots_hint '^[[1;3C')";` +
    ` KEYS=$'\\e[1;3C'; _dots_keys_hint_dismiss; print -r -- "[$POSTDISPLAY][$region_highlight]"`);
  expect(out).toContain("zle -K _dots_hint");
  expect(out).toMatch(/km=.*_dots_keys_hint_dismiss/);
  expect(out).toContain("zle -K main");
  expect(out).toContain("zle -U -- \x1b[1;3C"); // the whole sequence is replayed
  expect(out).toContain("[][]");
});
it("Option held longer (a repeated F19) keeps the hint as it is", () => {
  expect(interactiveZsh("bindkey -M _dots_hint '^[[33;3~'")).toContain("_dots_keys_hint_keep");
});
```

  Keep "the hint never replaces an autosuggestion" and "Alt+/ and the key Karabiner sends both show the hint".

- [ ] **Step 2: Run them to verify they fail.** Expected: the three new tests FAIL.
- [ ] **Step 3: Add the theme variables and rewrite `keys-hint.zsh` per the Interfaces block.**
- [ ] **Step 4: Run the spec to verify it passes.** Expected: PASS.
- [ ] **Step 5: Commit** `keys-hint.zsh`, `env.zsh` and the spec, with the message
  `feat(zsh): Draw the key hint as dim chips that keys cannot paste`.

### Task 4: The hint goes when Option is released

**Files:**

- Modify: `config/zsh/opt/keybindings/keys-hint.zsh`
- Test: `test/integration/bootstrap/zsh-navigation.spec.ts`

**Interfaces:**

- Consumes: `_dots_keys_hint`, `_dots_keys_hint_off` (Task 3).
- Produces:
  - `_dots_keys_hint_watch`: only when `$KEYS` is one of the Karabiner sequences (not `^[/`) and `osascript` exists.
    Opens `exec {_dots_keys_hint_fd}< <(osascript -l JavaScript -e "$_dots_keys_hint_jxa")` and
    `zle -F $_dots_keys_hint_fd _dots_keys_hint_released`. It keeps the poller's pid in `_dots_keys_hint_pid` and
    does nothing if a watcher is already running.
  - `_dots_keys_hint_jxa`: a script that loops `ObjC.import("AppKit")`; while
    `$.NSEvent.modifierFlags & (1 << 19)`, `delay(0.05)`; then prints `up`. It stops after 30 s even if Option is
    still held.
  - `_dots_keys_hint_released(fd)`: the `zle -F` handler. It unregisters the fd and closes it, calls
    `_dots_keys_hint_off`, `zle -K main`, and `zle -R`.
  - `_dots_keys_hint_off` also stops a running watcher: `zle -F` off, close the fd, `kill` the pid.

- [ ] **Step 1: Write the failing tests:**

```ts
// osascript stubbed: the stub's output stands in for "Option released".
it("holding Option starts a watcher and its end clears the hint", () => {
  const out = interactiveZsh(`${HINT} osascript() { print up }; KEYS=$'\\e[33;3~'; _dots_keys_hint >/dev/null;` +
    ` print -r -- "fd=$_dots_keys_hint_fd"; _dots_keys_hint_released $_dots_keys_hint_fd >/dev/null;` +
    ` print -r -- "[$POSTDISPLAY][fd=$_dots_keys_hint_fd]"`);
  expect(out).toMatch(/fd=\d+/);
  expect(out).toContain("[][fd=]");
});
it("Alt+/ starts no watcher: the next key clears it", () => {
  expect(interactiveZsh(`${HINT} KEYS=$'\\e/'; _dots_keys_hint >/dev/null; print -r -- "[fd=$_dots_keys_hint_fd]"`))
    .toContain("[fd=]");
});
it("without osascript the held-Option hint still shows, with no watcher", () => {
  const out = interactiveZsh(`${HINT} path=(\${path:#/usr/bin}); hash -r; KEYS=$'\\e[33;3~'; _dots_keys_hint >/dev/null;` +
    ` print -r -- "[fd=$_dots_keys_hint_fd]"; print -r -- "$POSTDISPLAY"`);
  expect(out).toContain("[fd=]");
  expect(out).toContain("Back");
});
it("clearing the hint another way stops the watcher", () => {
  const out = interactiveZsh(`${HINT} osascript() { sleep 30 }; KEYS=$'\\e[33;3~'; _dots_keys_hint >/dev/null;` +
    ` pid=$_dots_keys_hint_pid; _dots_keys_hint_off; sleep 0.2; kill -0 $pid 2>/dev/null && print alive || print gone`);
  expect(out).toContain("gone");
});
```

- [ ] **Step 2: Run them to verify they fail.** Expected: FAIL (no watcher yet).
- [ ] **Step 3: Implement per the Interfaces block**, calling `_dots_keys_hint_watch` at the end of `_dots_keys_hint`.
  Check the JXA script by hand once: `osascript -l JavaScript -e "$_dots_keys_hint_jxa"` prints `up` at once
  while Option is not held.
- [ ] **Step 4: Run the spec to verify it passes.** Expected: PASS.
- [ ] **Step 5: Commit** with the message `feat(zsh): Hide the key hint when Option is released`.

### Task 5: Docs, gates, live check

**Files:**

- Modify: `docs/THEME.md` ("Directory keys": ⌥←/→ = `^[b`/`^[f`, so Alt+b/f move through folders and word jumps
  are Ctrl/Shift+←/→; ⌥↓ folders only; the F1 hint, its theme variables and hide-on-release)

- [ ] **Step 1: Update `docs/THEME.md`.**
- [ ] **Step 2: Run the gates** (Global Constraints). Expected: specs, hk and doctor green. The parity diff shows
  only the `^[b`/`^[f` rebinding, the `_dots_hint` keymap and the new functions; re-baseline after reviewing.
- [ ] **Step 3: Live check in Rex with `rex send`/`send-key`** (a new pane, history backed up): ⌥↑ then ⌥← and ⌥→ via
  `alt+b`/`alt+f`; ⌥↓ shows only folders; Alt+/ shows chips; → after Alt+/ leaves the line empty.
- [ ] **Step 4: Commit** `docs/THEME.md` with the message `docs(zsh): Document the follow-up directory keys`.
- [ ] **Step 5: Ask the owner for the physical check** (spec, Verification: live), in Ghostty, Rex and VS Code.
