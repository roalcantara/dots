# Zsh directory navigation: zoxide, `..`, and Alt+arrow keys

Short design (small change), branch `fix/lig-alias-rex`.

## Intent

Moving between directories should take one keystroke or one word, in every new Ghostty, Rex and VS Code shell:
`..` goes up, Alt+arrows walk the directory history, and zoxide stays behind `cd`.

## Findings that shaped it

- **`..` runs a random command.** It is not zoxide. With `complete_commands = true`, Lig fuzzy-matches `..`
  against command names (`lig complete '..'` → `binhex5.34.pl`, …) and `accept_and_run = ["enter"]` runs the first one.
  zsh never sees `..`. Zim's `environment` already sets `AUTO_CD` and `AUTO_PUSHD`.
- **zoxide is already wired.** [`opt/plugins/zoxide.zsh`](../../../config/zsh/opt/plugins/zoxide.zsh) caches
  `zoxide init zsh --cmd cd`. zim-zoxide now caches as well, but it hardcodes `zoxide init zsh` (`z`/`zi`, not
  `cd`/`cdi`). The comments claiming zim-zoxide re-runs init on every start are out of date.
- **Lig hides its popup** when the last widget's name matches `*expand*` (or `*history*`, `*complete*`, …).
  `disabled_commands` does not stop the popup for `..` (tested).
- **Oh My Zsh `dirhistory`** needs nothing from OMZ. It picks its Alt+arrow sequences by `TERM_PROGRAM`. For `ghostty`
  it also binds `^[b`/`^[f` (zsh's Alt+b/Alt+f word jumps) to back/forward. Rex reports `TERM_PROGRAM=rex` and VS Code
  reports `vscode`: both get only the xterm sequences (`\e[1;3A` …).
- **Plain Alt+arrows are free**: nothing in zsh, Ghostty, Rex, VS Code or Karabiner binds them. Ghostty
  (`macos-option-as-alt`) and VS Code (`macOptionIsMeta`) send Option as Alt.

## Goals

1. `..` (and `...`) goes up the tree through `AUTO_CD`; the Lig popup never offers command names for dots-only input.
2. Alt+↑ goes to the parent, Alt+← / Alt+→ go back / forward through the directory history, and Alt+↓ goes down into a
   subdirectory.
3. Alt+z opens zoxide's interactive picker (`cdi`).
4. zoxide stays on `cd`/`cdi` through the local cached init. Only its comments are corrected.
5. A learning aid: holding Option alone for 1 s at a zsh prompt (or pressing Alt+/ anywhere zsh runs) shows a dimmed
   `⌥←↑↓→ z` hint under the prompt, gone on the next keystroke.

## Non-goals and anti-goals

- No cycling, highlighted inline subdirectory list (the post's Alt+l/n/p/Space).
- No `z`/`zi`, and no switch to zim-zoxide.
- **Anti-goal:** losing Alt+b / Alt+f word jumps, or Alt+C, or any Lig key (Tab, Ctrl-Space, Enter).
- **Anti-goal:** a change to `git diff a...b`-style input.

## Approaches considered

| | Approach | Trade-off |
|---|---|---|
| A | The post's Alt letters (u/l/n/p/Space) | Matches the post, but takes over four zsh defaults, Alt+Space is often a macOS launcher key, and needs ~60 lines of custom widget |
| **B** | **Alt+arrows through OMZ `dirhistory` (picked)** | Existing plugin, spatial keys, frees no letters; needs `^[b`/`^[f` restored in Ghostty |
| C | One fzf picker key with in-picker actions | Fewest keys, but modal and overlaps Alt+C |

The owner picked B: it is built on an existing tool, in line with "prefer existing tools over in-house".

## Design

- **`..` fix (owner's call: stop the popup for dots-only input).** Turn on Zim's `double-dot-expand`
  (`zstyle ':zim:input' double-dot-expand yes`). Each `.` is then typed by the `double-dot-expand` widget, which
  matches Lig's `*expand*` rule. The popup stays hidden until the next key, so Enter on `..` reaches zsh and
  `AUTO_CD`. Side effect (proposed, not yet agreed): typing a third dot after a leading `..` gives `../..`, and
  Backspace contracts it again. Zim expands only at the start of a word or after a separator, so `a...b` is unchanged.
  The zstyle has to be set before Zim sources `init.zsh`, so it goes in
  [`opt/rc.d/zim.zsh`](../../../config/zsh/opt/rc.d/zim.zsh), next to the dumpfile zstyle, and not in `.zimrc`.
- **dirhistory.** Load `zmodule ohmyzsh/ohmyzsh --root plugins/dirhistory` in `.zimrc`, after `input` and before the
  custom `keybindings` module.
- **Keybindings (owner's call: in `opt/keybindings/`).** Add a new file sourced from `keybindings/init.zsh`. It:
  - restores `^[b` → `backward-word` and `^[f` → `forward-word` (dirhistory takes them in Ghostty);
  - binds Alt+↓ to a widget that opens a subdirectory picker. It uses fzf `--select-1`, so it enters directly when
    there is only one subdirectory, and reuses the look of the existing Alt+C picker;
  - binds Alt+z to a widget that runs `cdi` and redraws the prompt.
- **Key hint (owner's call: A+C).** A terminal sends the shell nothing for a lone Option press. The kitty keyboard
  protocol can report one, but zsh does not speak it, and turning it on breaks line editing. So:
  - *zsh side:* one widget, for example `_dots_keys_hint`, that sets `POSTDISPLAY` to a newline plus
    an indented `⌥←↑↓→ z`, dimmed through a `region_highlight` `P` entry (the way zsh-autosuggestions draws). It shows only
    when the buffer is empty, because autosuggestions owns `POSTDISPLAY` otherwise, and it clears on the next key.
    The text is built from the bound keys in one place, so adding a key updates the hint.
  - *C:* Alt+/ (`^[/`) is bound to that widget. It works without Karabiner (in the container, too).
  - *A:* a new Karabiner rule, built by [`src/build.ts`](../../../config/karabiner/src/build.ts) next to the fn layer
    and regenerated with `mise run karabiner:build`. In Ghostty (`com.mitchellh.ghostty`), Rex
    (`com.superlogical.rex`) and VS Code (`com.microsoft.VSCode`) only, `left_option`/`right_option` stays Option
    (`to`) and, when it is held alone for 1000 ms (`to_if_held_down`, `held_down_threshold_milliseconds`), also sends
    a hidden key. zsh binds that key's sequence to the same widget. The first candidate is F19, which arrives while
    Option is still down, so probably as Alt+F19 (`\e[33;3~`). The builder confirms the exact bytes with `cat -v` in
    all three terminals, and picks another key if one terminal drops F19 (xterm.js in VS Code is the likeliest).
- **zoxide.** Rewrite the stale comments in `opt/plugins/zoxide.zsh` and `opt/aliases/util.zsh`: the file is kept
  because zim-zoxide cannot do `--cmd cd`.

### Hint approaches considered

| | Approach | Trade-off |
|---|---|---|
| **A** | **Karabiner turns "Option held 1 s" into a hidden key (picked)** | Exactly the asked-for gesture, all three terminals; macOS only, can fire during Option+mouse holds |
| B | Hint always shown on an empty prompt | Pure zsh, but always on, so soon ignored; shares the space with Lig and p10k |
| **C** | **Alt+/ shows the hint on demand (picked with A)** | Pure zsh, works in the container; one key to remember |

## Constraints

- New shells in Ghostty, Rex and VS Code load the same `.zshrc`, so nothing is set per terminal.
- Interactive test shells must use a throwaway `HISTFILE`, and must not use a temporary `HOME` without also isolating
  `ZIM_HOME` (see the session memories).
- Gates: `mise run zsh:verify`, `hk check --all`, `mise run test:specs`.

## Left to the builder

- Widget names. They must not contain `complete` (Lig would hide its popup for zsh's own menu). The Alt+z/↓ widgets
  are best named without `expand`/`history` too, so Lig behaves normally after them.
- Whether dirhistory's own Alt+↓ is good enough, or our picker widget replaces it.
- Where the new keys are documented (the doc that lists shell keys).

## Verification

- `lig complete` cannot exercise zsh widgets, so the `..` fix is checked live. Open a new Rex pane, type `..`, Enter:
  the directory changes and nothing else runs. Repeat in Ghostty and the VS Code terminal.
- Rex Option-as-Alt: in a new Rex pane, run `cat -v`, press Alt+↑ and Alt+b, and expect `^[[1;3A` and `^[b`. Same in
  Ghostty and VS Code.
- Hint: in each terminal, at an empty prompt, holding Option 1 s and pressing Alt+/ each show the dimmed hint. The next
  key clears it. Option+arrow pressed quickly still navigates and shows no hint. Holding Option outside the three apps
  sends nothing. `mise run karabiner:build --check` (or the build's `--check`) passes.
- Each Alt+arrow and Alt+z works in all three terminals. Alt+b/Alt+f still jump words, and Alt+C still opens its
  picker.
