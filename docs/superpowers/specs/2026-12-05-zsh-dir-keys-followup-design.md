# Zsh directory keys: follow-up from real-key testing

Short design (small change), branch `fix/lig-alias-rex`. Follows
[`2026-12-05-zsh-dir-navigation-design.md`](2026-12-05-zsh-dir-navigation-design.md).

## Why

The owner tested the shipped keys with a physical keyboard:

1. The Option hint stayed up after Option was released. The intent was a hint shown only while Option is held.
2. With the hint up, ⌥→ pasted part of it (`z`) into the command line.
3. ⌥← and ⌥→ seemed to do nothing, and ⌥↓ looked confusing (files, nested folders).
4. The hint's look (`⌥←↑↓→ z`) was unclear.

## Root causes found

- **Ghostty (by default: `alt+arrow_left=esc:b`) and, by every sign, Rex send Option+←/→ as `^[b`/`^[f`, the same
  bytes as Alt+b/Alt+f.** The first round bound those back to `backward-word`/`forward-word`, so ⌥← jumped a word
  on an empty line (nothing visible) and ⌥→ ran `forward-word`. zsh-autosuggestions treats `forward-word` as
  "partially accept the suggestion", and the hint lived in `POSTDISPLAY`, so it accepted the hint text. Rex was only
  tested with synthesized keys (`rex send-key`), which send `^[[1;3D`, so the live test missed this.
- **The hint lives in `POSTDISPLAY`**, which every autosuggestions accept widget (`forward-char`, `end-of-line`,
  `forward-word`, …) copies into the buffer.
- **⌥↓'s "nested folders" came from the fzf preview pane**, which listed the highlighted folder's contents.

## Goals

1. The hint appears when Option is held alone for 1 s (unchanged) or on Alt+/, and **disappears when Option is
   released**. For Alt+/ it also goes on the next key.
2. **The hint is unreachable**: no key can move any of it into the command line.
3. ⌥← / ⌥→ go back / forward through the visited folders at once, in every terminal; ⌥↑ is unchanged.
4. ⌥↓ shows an `eza`-style list (icons, colours) of only the folders directly in the current one, with no preview.
   It goes straight in when there is only one.
5. The hint looks like F1 (below).

## Non-goals and anti-goals

- No per-terminal keybinding changes (Ghostty/Rex/VS Code configs stay as they are).
- No destinations in the hint (options C/G were not picked).
- **Anti-goal:** Option's release sends anything to the terminal (no extra keystroke on every Option release).
- **Anti-goal:** pinning colour values in tests.

## Approaches considered

**Option+←/→ vs Alt+b/f (owner's call: A).**

| | Approach | Trade-off |
|---|---|---|
| **A** | **`^[b`/`^[f` go to dirhistory back/forward (picked)** | One-line change, matches dirhistory's own Ghostty setup; Alt+b/f word jumps are lost (Ctrl/Shift+←/→ remain) |
| B | Each terminal sends a distinct code for Option+arrows | Keeps Alt+b/f, but three terminal configs to keep and test |

**Hint look (owner's call: F, dimmed as F1).**

| | Approach | Trade-off |
|---|---|---|
| A–D | Labelled line / arrow cluster / destinations / cluster + destinations | Text-only or multi-row; less clear than chips |
| **F1** | **Rounded key chips with action labels, dimmed (picked)** | Simple and fixed; rounded ends need a Nerd Font (all three terminals use Cascadia Code NF) |
| E | Square chips | Works without a Nerd Font, looks less like the reference |
| G | Rounded chips with destinations | More informative, but changes with context; owner preferred fixed |

**Hiding on release (my call, proposed earlier, not objected to).**

| | Approach | Trade-off |
|---|---|---|
| **1** | **While the hint is up, a watcher asks macOS whether Option is still held, and clears the hint when it is not (picked)** | Nothing sent on release; ~0.1 s to start (`osascript -l JavaScript`, `NSEvent.modifierFlags`); macOS only |
| 2 | Karabiner `to_after_key_up` sends a "hide" key | Simple, but sends a keystroke to every program on every Option release (anti-goal) |
| 3 | Karabiner runs a shell command on release that tells every zsh to clear its hint (FIFO + `zle -F`) | No keystroke, but a FIFO per shell, cleanup, and stuck writers to dead shells |

## Design

- **⌥←/⌥→ (A).** In `config/zsh/opt/keybindings/dir-navigation.zsh`, drop the `^[b`/`^[f` → word-jump restore and
  add `'^[b' dirhistory_zle_dirhistory_back` and `'^[f' dirhistory_zle_dirhistory_future` to `_dots_dir_keys` (emacs,
  viins). These join the `^[[1;3D/C` rows, which VS Code sends. The hint shows each key once (⌥← Back), not one entry
  per sequence.
- **⌥↓.** Candidates come from `eza` listing only the folders directly in `$PWD`, hidden ones included, one per line,
  with icons and colours (`--only-dirs`, `-1`, `-a`, `--icons=always`, `--color=always`); fzf runs with `--ansi`, no
  preview, `--select-1 --exit-0`. The picked line's name is taken back without its icon and colour codes. If `eza` is
  missing, fall back to plain names (`*(N/D)`).
- **The hint (F1).** One row under the prompt, two spaces in:
  `⌥← Back   ⌥↑ Up   ⌥↓ Into   ⌥→ Forward   ⌥z Jump`, each key a rounded chip (`` + key + `` in the chip
  colour). Colours come from three new theme variables in `config/dots/theme/env.zsh`, next to
  `ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE`: chip background `#292E42` (bg_highlight), key `#737AA2` (dark5), label
  `#565F89` (comment, the autosuggestion colour). Labels come from the key table, which gains a label column.
- **Unreachable.** While the hint is shown, zsh switches to a local keymap in which every key first clears the hint,
  returns to the normal keymap, and is then replayed (`zle -U`, or pushed back with its widget), so no widget ever
  runs with the hint in `POSTDISPLAY`. Rendering (POSTDISPLAY + `region_highlight`, or another way) is left to the
  builder, as long as this holds.
- **Hide on release.** When the hint is shown by the Karabiner key (Alt+F19), zsh starts a watcher. It is one
  `osascript -l JavaScript` process that polls `NSEvent.modifierFlags` (Option bit) about every 50 ms and exits when
  Option is up. zsh listens with `zle -F` on its output and clears the hint when it ends. When the hint is shown by
  Alt+/, there is no watcher: the next key clears it. A second show while a watcher runs reuses it, and a clear kills
  it.

## Constraints

- New Ghostty, Rex and VS Code shells, as before. In the Debian container (no osascript, no Karabiner), Alt+/ still
  works and clears on the next key.
- Tests check behaviour, never the colour values. Test shells use `HISTFILE=/dev/null` and no temporary `HOME`.
- Gates: `mise run test:specs`, `hk check --all`, `mise run zsh:verify` (then re-baseline), `mise doctor project`.

## Left to the builder

- How the hint is drawn, within "unreachable" and F1.
- The watcher's exact script, and a fallback (no watcher) when `osascript` is missing.
- How the replayed key in the local keymap keeps multi-byte sequences (arrows) intact.

## Verification

- Tests: `^[b`/`^[f` → dirhistory back/forward; ⌥↓ lists folders only (a fixture with a file and a nested folder);
  after the hint, `forward-char`, `end-of-line` and `forward-word` leave `BUFFER` empty; the hint text has every
  label from the table; the release watcher's end clears the hint (with osascript stubbed).
- Live, owner, in a new Ghostty, Rex and VS Code pane:
  - ⌥←/⌥→ move back and forward after a ⌥↑.
  - ⌥↓ shows only the folders directly here.
  - Holding Option for 1 s shows the chips, and letting go hides them.
  - Holding Option and pressing → moves forward and pastes nothing.
