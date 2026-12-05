# Zsh directory navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `..` goes up without Lig running a command; Alt+arrows walk the directory history; Alt+z opens zoxide's
picker; holding Option 1 s (or Alt+/) shows a dimmed `⌥←↑↓→ z` hint, in new Ghostty, Rex and VS Code shells.

**Architecture:** Zim's own `double-dot-expand` widget types every `.`, and its name makes Lig hide the popup.
OMZ's `dirhistory` plugin (loaded by `zmodule`) provides back/forward/up. One new keybindings file holds a key table
that both binds our widgets and builds the hint. A Karabiner rule turns "Option held alone" into Alt+F19, which zsh
binds to the hint widget.

**Tech Stack:** zsh + Zim (zimfw), OMZ `dirhistory`, fzf, zoxide, Karabiner-Elements via `karabiner.ts`, Bun tests.

**Spec:** [`docs/superpowers/specs/2026-12-05-zsh-dir-navigation-design.md`](../specs/2026-12-05-zsh-dir-navigation-design.md)

## Global Constraints

- Branch `fix/lig-alias-rex`, in place (no worktree: the owner asked for this branch).
- Git through the SOPS wrapper: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`. Stage named
  paths only. Conventional Commits with a capitalized description, ending
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. No push.
- Leave the owner's unrelated changes alone: `config/nvim/lazy-lock.json`, `config/nvim/lua/plugins/ui.lua`.
- Our widget names never contain `complete` (Lig would hide its popup for zsh's menu) and, apart from the `..` fix,
  never contain `expand` or `history`.
- zoxide stays on `cd`/`cdi` (`opt/plugins/zoxide.zsh` is kept).
- Test shells: `HISTFILE=/dev/null`, `SAVEHIST=0`, `LIG_DISABLE=1`, and never a temporary `HOME` (it poisons the
  zim-mise cache). Tests check behaviour, not the owner's chosen values (no threshold, colour or glyph pinning).
- Gates before "done": `mise run test:specs`, `hk check --all`, `mise run zsh:verify`, `mise doctor project`.

## Review Focus

1. **`git diff a...b` and `./script`** must stay as typed: double-dot-expand only expands a leading `..` → Task 1
   tests `a..` + `.` → `a...`.
2. **Alt+b / Alt+f in Ghostty**: dirhistory takes `^[b`/`^[f` when `TERM_PROGRAM=ghostty` → Task 2 test runs the
   shell with `TERM_PROGRAM=ghostty` and expects `backward-word`/`forward-word`.
3. **Hint on a non-empty line** must not overwrite an autosuggestion in `POSTDISPLAY` → Task 3 test with
   `BUFFER=ls`.
4. **Hint left behind** after the next key, including keys autosuggestions does not wrap (Enter, arrows) → Task 3
   test of the pre-redraw clear.
5. **Option used normally** (Option+arrow fast, Option held outside the three terminals) → Task 4 test that the rule
   keeps Option as `to` and has a frontmost-app condition; manual check in Task 5.

---

### Task 1: `..` reaches AUTO_CD (Zim double-dot-expand)

**Files:**

- Create: `test/integration/bootstrap/support/interactive-zsh.ts`
- Modify: `test/integration/bootstrap/zsh-completion.spec.ts` (import the helper instead of its local `styles`)
- Modify: `config/zsh/opt/rc.d/zim.zsh` (new `zim::input`, called next to `zim::dumpfile` near line 200)
- Test: `test/integration/bootstrap/zsh-navigation.spec.ts`

**Interfaces:**

- Produces: `interactiveZsh(script: string, opts?: { stdinNull?: boolean; env?: Record<string, string> }): string`.
  This is the existing `styles()` moved verbatim, plus `env` entries appended to the `env -i` list. Tasks 2–4 use it.

- [ ] **Step 1: Capture the zsh parity baseline before any change.** Run `./script/zsh-verify.sh baseline`.
  Expected: it writes `baseline/` without error.
- [ ] **Step 2: Move `styles` into `support/interactive-zsh.ts` as `interactiveZsh`, with the `env` option.** Run
  `bun test test/integration/bootstrap/zsh-completion.spec.ts`. Expected: PASS, unchanged.
- [ ] **Step 3: Write the failing tests** in `zsh-navigation.spec.ts`, under the same `describe.skipIf` as
  zsh-completion:

```ts
it("each dot is typed by a widget Lig treats as an expansion, so `..` + Enter reaches AUTO_CD", () => {
  expect(interactiveZsh("bindkey .")).toMatch(/expand/);
  expect(interactiveZsh("setopt | grep -x autocd")).toContain("autocd");
});
it("a third dot after a leading .. goes up one more level", () => {
  expect(interactiveZsh(`LBUFFER='..'; RBUFFER=''; double-dot-expand; print -r -- $LBUFFER`).trim()).toBe("../..");
});
it("dots inside a word are left alone (git ranges)", () => {
  expect(interactiveZsh(`LBUFFER='git diff a..'; RBUFFER=''; double-dot-expand; print -r -- $LBUFFER`).trim())
    .toBe("git diff a...");
});
```

- [ ] **Step 4: Run them to verify they fail.** Run `bun test test/integration/bootstrap/zsh-navigation.spec.ts`.
  Expected: FAIL (`bindkey .` is `self-insert`).
- [ ] **Step 5: Add `zim::input()` to `opt/rc.d/zim.zsh`.** Use `#ABOUT`/`#ORDER` comments like its neighbours
  (`#ORDER Before zim::load`), add it to `#DECLARES`, and call it after `zim::dumpfile`. Body:
  `zstyle ':zim:input' double-dot-expand yes`. Its comment says why: Lig hides its popup after a widget named
  `*expand*`, so `..` is not fuzzy-matched against command names.
- [ ] **Step 6: Run the tests to verify they pass.** Same command. Expected: PASS.
- [ ] **Step 7: Commit** `test/integration/bootstrap/support/interactive-zsh.ts`,
  `test/integration/bootstrap/zsh-completion.spec.ts`, `test/integration/bootstrap/zsh-navigation.spec.ts`,
  `config/zsh/opt/rc.d/zim.zsh`, with the message `fix(zsh): Keep Lig's popup off dots so .. changes directory`.

### Task 2: Alt+arrows and Alt+z

**Files:**

- Modify: `config/zsh/.zimrc` (add `zmodule ohmyzsh/ohmyzsh --root plugins/dirhistory` after `input`, before the
  custom-plugin loop, with a one-line comment that it picks keys by `TERM_PROGRAM` and that `keybindings/` takes
  `^[b`/`^[f` back)
- Create: `config/zsh/opt/keybindings/dir-navigation.zsh`
- Modify: `config/zsh/opt/keybindings/init.zsh` (add `dir-navigation` to the `for file (…)` list)
- Test: `test/integration/bootstrap/zsh-navigation.spec.ts`

**Interfaces:**

- Consumes: `interactiveZsh` (Task 1).
- Produces, in `dir-navigation.zsh`:
  - `typeset -ga _dots_dir_keys`: flat triples `(sequence glyph widget)` in hint order:
    `'^[[1;3D' '←' dirhistory_zle_dirhistory_back`, `'^[[1;3A' '↑' dirhistory_zle_dirhistory_up`,
    `'^[[1;3B' '↓' _dots_dir_down`, `'^[[1;3C' '→' dirhistory_zle_dirhistory_future`, `'^[z' 'z' _dots_dir_jump`.
    The file binds each triple; Task 3 builds the hint from it.
  - `_dots_dir_down()`: a ZLE widget. It picks a subdirectory of `$PWD` (hidden ones included) with
    `fzf --select-1 --exit-0`, in the Alt+C picker's look (eza listing, preview), and `cd`s into it then
    `zle reset-prompt`. With no subdirectory it does nothing.
  - `_dots_dir_jump()`: a ZLE widget. It runs `cdi` (zoxide's picker) with the line saved, then `zle reset-prompt`.
  - After the table is bound: `bindkey '^[b' backward-word` and `bindkey '^[f' forward-word` in `emacs` and `viins`.

- [ ] **Step 1: Write the failing tests:**

```ts
it("Alt+arrows walk the directory history and Alt+z opens zoxide's picker", () => {
  const keys = interactiveZsh(`bindkey '^[[1;3D' '^[[1;3A' '^[[1;3B' '^[[1;3C' '^[z'`);
  for (const w of ["dirhistory_zle_dirhistory_back", "dirhistory_zle_dirhistory_up", "_dots_dir_down",
    "dirhistory_zle_dirhistory_future", "_dots_dir_jump"]) expect(keys).toContain(w);
});
it("Alt+b and Alt+f still jump words in Ghostty", () => {
  const keys = interactiveZsh(`bindkey '^[b' '^[f'`, { env: { TERM_PROGRAM: "ghostty" } });
  expect(keys).toContain("backward-word");
  expect(keys).toContain("forward-word");
});
it("Alt+↓ goes straight into the only subdirectory", () => {
  // a fixture dir with exactly one subdirectory `only`; fzf stubbed to pick the first line; zle stubbed
  expect(interactiveZsh(`cd ${fixture}; fzf() { head -1 }; zle() { : }; _dots_dir_down; print -r -- $PWD:t`).trim())
    .toBe("only");
});
it("Alt+z runs zoxide's cdi", () => {
  expect(interactiveZsh(`cdi() { print -r -- picked }; zle() { : }; _dots_dir_jump`)).toContain("picked");
});
it("no new widget is named like a completion, so Lig's popup still works around it", () => {
  expect(interactiveZsh(`print -rl -- \${(M)\${(k)widgets}:#_dots_dir_*}`)).not.toMatch(/complete|expand|history/);
});
```

  `fixture` is a `mkdtempSync` dir with one subdirectory `only`, made in `beforeAll` and removed in `afterAll`. If
  the eza listing makes `head -1` pick the header, the stub picks the first line that names a directory. The
  assertion is unchanged.

- [ ] **Step 2: Run them to verify they fail.** Run `bun test test/integration/bootstrap/zsh-navigation.spec.ts`.
  Expected: the new tests FAIL.
- [ ] **Step 3: Add the `.zimrc` line, then run `zsh -ic 'zimfw install' </dev/null` with `HISTFILE=/dev/null`.**
  Expected: `ohmyzsh` installed, no error.
- [ ] **Step 4: Write `dir-navigation.zsh` per the Interfaces block and add it to `keybindings/init.zsh`.**
- [ ] **Step 5: Run the tests to verify they pass.** Same command. Expected: PASS.
- [ ] **Step 6: Commit** the spec, `.zimrc`, `dir-navigation.zsh` and `keybindings/init.zsh`, with the message
  `feat(zsh): Walk directories with Alt+arrows and jump with Alt+z`.

### Task 3: The key hint (Alt+/)

**Files:**

- Create: `config/zsh/opt/keybindings/keys-hint.zsh`
- Modify: `config/zsh/opt/keybindings/init.zsh` (add `keys-hint` after `dir-navigation`)
- Test: `test/integration/bootstrap/zsh-navigation.spec.ts`

**Interfaces:**

- Consumes: `_dots_dir_keys` (Task 2).
- Produces:
  - `_dots_keys_hint()`: a ZLE widget. On an empty `BUFFER` it sets `POSTDISPLAY=$'\n'"  ⌥${glyphs}"`. The glyphs
    come from `_dots_dir_keys` in order, with arrows joined and `z` after a space, giving `⌥←↑↓→ z`. It appends a
    `P`-prefixed `region_highlight` entry spanning `POSTDISPLAY`, styled dim (`fg=8`, as autosuggestions' default
    looks), and remembers that entry. On a non-empty buffer it does nothing.
  - `_dots_keys_hint_clear()`: registered with `add-zle-hook-widget line-pre-redraw`. When `$LASTWIDGET` is not
    `_dots_keys_hint` and the remembered entry is in `region_highlight`, it removes that entry and empties
    `POSTDISPLAY` if it still holds the hint.
  - Bindings: `^[/` → `_dots_keys_hint`, plus `'^[[33;3~'` and `'^[[33~'` (Alt+F19 and F19, sent by Task 4's rule).
    Keep these sequences in one array so Task 5 can change them in one place.

- [ ] **Step 1: Write the failing tests:**

```ts
const HINT = `zle() { : }; BUFFER=''; POSTDISPLAY=''; region_highlight=();`;
it("Alt+/ shows every navigation key, dimmed, under an empty prompt", () => {
  const out = interactiveZsh(`${HINT} _dots_keys_hint; print -r -- "$POSTDISPLAY"; print -r -- $region_highlight`);
  for (const g of ["⌥", "←", "↑", "↓", "→", "z"]) expect(out).toContain(g);
  expect(out).toMatch(/^P\d+ \d+ /m);
});
it("the hint lists a key added to the table", () => {
  expect(interactiveZsh(`${HINT} _dots_dir_keys+=('^[q' 'q' self-insert); _dots_keys_hint; print -r -- "$POSTDISPLAY"`))
    .toContain("q");
});
it("the hint never replaces an autosuggestion", () => {
  expect(interactiveZsh(`zle() { : }; BUFFER='ls'; POSTDISPLAY=' -la'; _dots_keys_hint; print -r -- "[$POSTDISPLAY]"`).trim())
    .toBe("[ -la]");
});
it("the next key clears the hint", () => {
  expect(interactiveZsh(`${HINT} _dots_keys_hint; LASTWIDGET=self-insert; _dots_keys_hint_clear; print -r -- "[$POSTDISPLAY][$region_highlight]"`).trim())
    .toBe("[][]");
});
it("Alt+/ and the key Karabiner sends both show the hint", () => {
  expect(interactiveZsh(`bindkey '^[/'; bindkey '^[[33;3~'`).match(/_dots_keys_hint/g)?.length).toBe(2);
});
```

- [ ] **Step 2: Run them to verify they fail.** Run `bun test test/integration/bootstrap/zsh-navigation.spec.ts`.
  Expected: the new tests FAIL.
- [ ] **Step 3: Write `keys-hint.zsh` per the Interfaces block and add it to `keybindings/init.zsh`.**
- [ ] **Step 4: Run the tests to verify they pass.** Expected: PASS.
- [ ] **Step 5: Commit** the spec, `keys-hint.zsh` and `keybindings/init.zsh`, with the message
  `feat(zsh): Show the navigation keys on Alt+/`.

### Task 4: Option held 1 s shows the hint (Karabiner)

**Files:**

- Modify: `config/karabiner/src/build.ts` (a second rule next to the fn layer)
- Regenerate: `config/karabiner/karabiner.json` (`mise run karabiner:build`; `config/dots/hotkeys.json` must not
  change)
- Modify: `test/integration/bootstrap/karabiner.spec.ts`

**Interfaces:**

- Consumes: the key Task 3 binds (F19 with Option held → `^[[33;3~`).
- Produces: a rule described `Option held: shell key hint`, built by `optionHoldRule()` in `build.ts` and appended to
  `rules()`. It has one manipulator for each of `left_option` and `right_option`: `from` that key with
  `modifiers.optional: ['any']`, `to` the same key (Option keeps working), `toIfHeldDown('f19')`,
  `parameters({ 'basic.to_if_held_down_threshold_milliseconds': 1000 })`, and condition
  `ifApp(['^com\\.mitchellh\\.ghostty$', '^com\\.superlogical\\.rex$', '^com\\.microsoft\\.VSCode$'])`.

- [ ] **Step 1: Scope the fn-layer tests and write the failing ones.** In `karabiner.spec.ts`, build `manipulators`
  only from rules whose `description` starts with `fn layer:`, so "every binding needs fn" still holds. Add:

```ts
const hold = profile.complex_modifications.rules.find((r: { description: string }) => r.description === "Option held: shell key hint");
it("holding Option alone shows the shell's key hint, only in the three terminals", () => {
  expect(hold.manipulators.map((m: any) => m.from.key_code).sort()).toEqual(["left_option", "right_option"]);
  for (const m of hold.manipulators) {
    expect(m.to[0].key_code).toBe(m.from.key_code);          // Option still works as Option
    expect(m.to_if_held_down[0].key_code).toBe("f19");
    const apps = m.conditions.find((c: any) => c.type === "frontmost_application_if").bundle_identifiers.join(" ");
    for (const id of ["ghostty", "superlogical", "VSCode"]) expect(apps).toContain(id);
  }
});
```

- [ ] **Step 2: Run them to verify they fail.** Run `bun test test/integration/bootstrap/karabiner.spec.ts`.
  Expected: the new test FAILS (no such rule) and the scoped fn tests PASS.
- [ ] **Step 3: Add `optionHoldRule()` to `build.ts`, append it in `rules()`, and run `mise run karabiner:build`.**
  Expected: `karabiner.json` changes, `hotkeys.json` does not (`g diff --stat config/dots/hotkeys.json` is empty).
- [ ] **Step 4: Run the tests to verify they pass.** Run the Karabiner spec and
  `bun config/karabiner/src/build.ts --check`. Expected: PASS, exit 0.
- [ ] **Step 5: Commit** `build.ts`, `karabiner.json` and `karabiner.spec.ts`, with the message
  `feat(karabiner): Show the shell key hint when Option is held`.

### Task 5: Live check in the three terminals, docs, gates

**Files:**

- Modify: `config/zsh/opt/plugins/zoxide.zsh:4-6` and `config/zsh/opt/aliases/util.zsh:76-78` (fix the comments: the
  local file stays because zim-zoxide hardcodes `zoxide init zsh` and cannot give `cd`/`cdi`; `util.zsh` no longer
  says zim-zoxide initialises zoxide)
- Modify: `docs/THEME.md` (a short "Directory keys" part after the Lig/tab-menu section: `..`/`...`, the Alt+arrows,
  Alt+z, Alt+/ and holding Option, and the `cat -v` check) and `README.md:88` (one clause pointing to it)
- Modify, only if the live check requires it: the hint sequences in `keys-hint.zsh` and the key in `build.ts`

- [ ] **Step 1: Ask the owner for the live check** (needs physical keys) in a **new** pane of Rex, Ghostty and VS
  Code's terminal each:
  1. `cat -v`, then press Alt+↑, Alt+b, and hold Option 1 s. Expected: `^[[1;3A`, `^[b`, and an F19 sequence (likely
     `^[[33;3~`).
  2. At the prompt: `..` + Enter changes directory and runs nothing. Alt+↑/←/→/↓ and Alt+z work. Alt+b/f jump words.
     Alt+C still opens its picker. Alt+/ and holding Option show the dim hint, and the next key clears it.
  If a terminal sends a different hint sequence or none, add its sequence to the Task 3 array, or swap F19 for a key
  all three send (and update Task 4's test). Rerun both specs.
- [ ] **Step 2: Fix the two zoxide comments and write the docs.**
- [ ] **Step 3: Run the gates.**
  - `mise run test:specs`: all domains pass.
  - `hk check --all`: clean.
  - `mise doctor project`: no failures.
  - `mise run zsh:verify`: syntax OK. The parity diff for bindkeys lists only the new bindings (`.`, `^[/`, `^[z`,
    the Alt+arrow and F19 sequences, dirhistory's sequences) and nothing else. After reviewing it, re-capture with
    `./script/zsh-verify.sh baseline`.
- [ ] **Step 4: Commit** the comment and doc files (plus any sequence fix), with the message
  `docs(zsh): Document the directory keys and why zoxide init stays local`.
