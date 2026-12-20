# deja autosuggestions experiment — design

Status: draft · 2026-12-20 · size: small change (short design)

## Intent

[deja](https://github.com/geo-fer/deja) (v0.4.2, MIT, Homebrew core) bills itself as a smarter zsh-autosuggestions:
the same ghost text from history, plus fuzzy matching (`gco` → `git checkout`), ranking by directory and frecency,
and next-command prediction (`make test` after `make build`). It is a Go binary with one daemon per user and its own
SQLite copy of the commands under `~/.local/share/deja/`; its zsh side wraps zle widgets and draws through
`POSTDISPLAY` + `region_highlight`, fetching asynchronously with `zle -F`, as zsh-autosuggestions does.

This experiment runs deja in place of zsh-autosuggestions on a branch and decides on evidence whether to switch: it
must cover what `config/zsh/opt/plugins/zsh-autosuggestions.zsh` configures today and work in Ghostty, the VS Code
terminal and the Debian image.

## Goals

- Load deja instead of zsh-autosuggestions behind a switch, with the key map below, without touching the live deja
  database or zsh history during tests.
- Prove feature parity with one set of behaviour specs that both engines must pass, plus deja-only specs for what is
  new (alternatives, `deja on|off|toggle`, secrets).
- End with a recorded decision: adopt (remove zsh-autosuggestions, ADR) or reject (findings in this spec).

## Non-goals

- deja's fuzzy presets and empty-prompt suggestions as features to tune: defaults stay (`smart`, empty prompt on).
- tmux, Terminal.app, Warp (`ZSH_MINIMAL_TERMINAL` keeps skipping both engines).
- Upstream changes to deja (an `XDG_DATA_HOME`, a `deja off` command): noted as follow-ups, not waited for.

## Anti-goals

- A secret reaching deja's database. deja skips only `HIST_IGNORE_SPACE` and `HISTORY_IGNORE` commands; this setup
  filters secrets with zsh-history-filter (`HISTORY_FILTER_EXCLUDE`), which deja does not read. Any command matching
  `HISTORY_FILTER_EXCLUDE` that lands in `deja.db` fails the experiment.
- A test run writing to the real `~/.local/share/deja` (database or socket) or the real history.
- A key the setup already uses changing meaning: Tab (Lig), `^X` prefix (`^X^E` edit-command-line, `^X^X` toma,
  zim's completion helpers), Shift+←/→ (word jumps), Alt keys (directory keys, `Alt+/` hint).
- A slower interactive start than zsh-autosuggestions by more than ~10 ms (`zsh -lic`), or keystrokes that wait on
  the daemon.

## Key map (owner's decisions)

| deja default | Here | Why |
| --- | --- | --- |
| `→` accept, `Ctrl+→` next word | kept; Shift+→ also accepts a word | Same as today (`forward-char`, `forward-word` widgets); on macOS Ctrl+→ switches Spaces and never reaches the shell, so Shift+→ (also `forward-word`) is the word key |
| `Shift+→` / `Shift+←` fuzzy preset | off (`DEJA_CYCLE_FUZZY_KEY=`, `DEJA_CYCLE_FUZZY_BACK_KEY=`) | They are the word jumps (`word-skipping.zsh`), and the preset is global |
| `Shift+↑` empty-prompt toggle | off (`DEJA_TOGGLE_EMPTY_KEY=`) | Changes a setting every shell shares |
| `Tab` alternatives | `Shift+Tab` (`DEJA_CYCLE_KEY='^[[Z'`) | Tab is Lig's |
| `Ctrl+X` session toggle | no key (`DEJA_TOGGLE_KEY=`); `deja on`, `deja off`, `deja toggle` | `^X` is a prefix here |

Lig takes Shift+Tab while its popup is open and moves up its list; deja gets it only when the popup is closed (and
always in the Debian image, where Lig never runs). That is intended: **while Lig's popup is open, deja's suggestion
is not wanted**. Lig draws its popup in its own PTY layer, outside zsh, so zsh cannot see whether it is open; whether
the two overlap is checked by hand (criterion 9).

`deja on|off|toggle` is a zsh function named `deja` that sets or unsets `_DEJA_DISABLED`, the variable deja's own
Ctrl+X widget flips, and passes every other argument to `command deja`. `_DEJA_DISABLED` is internal to deja, so a
spec pins it: an upgrade that renames it fails that spec.

## The change under test

- **Switch:** `DOTS_SUGGEST=deja` picks deja; anything else keeps zsh-autosuggestions. `.zimrc` loads
  zsh-autosuggestions only when `DOTS_SUGGEST != deja` (deja stands down when zsh-autosuggestions' functions exist).
  The switch goes away with the decision.
- **Loading**, as deja documents for plugin managers: `.zimrc` declares `zmodule geo-fer/deja`, whose `--cmd` sources
  `opt/plugins/deja.zsh keys` (the key variables above and `DEJA_BUFFER_MAX_SIZE`, today's 20) and then deja's
  `deja.plugin.zsh`, which sources `~/.local/share/deja/init.zsh` (or runs `deja init zsh` on first use). deja binds its
  defaults to any key variable unset at that moment, so the keys phase must come first. The module skips itself when
  `DOTS_DEJA_INIT` is set (tests): the plugin cannot be pointed at a sandbox, so `deja.zsh` then sources the sandbox's
  init file itself, after the same keys. `DEJA_HIGHLIGHT_STYLE` comes from the theme.
- **After deja loads**, `deja.zsh` (no argument, sourced last from `opt/plugins/init.zsh`, before `lig::post`) returns
  unless the switch is on, `deja` is installed and the terminal is not minimal; then appends this setup's widgets to
  deja's lists, which deja assigns when it loads, and resets deja's bound-widget count so the first prompt rebinds:
  - clear: `bracketed-paste`, `push-line-or-edit`, `up-line-or-search`, `down-line-or-search`
  - partial accept: `vi-find-next-char`, `vi-find-next-char-skip`
  - `expand-or-complete` stays ignored (deja's choice): Tab never reaches it here.
- **Secrets:** the loader sets `HISTORY_IGNORE` to a pattern built from `HISTORY_FILTER_EXCLUDE` (each entry quoted,
  `*entry*`, joined with `|`), so deja skips the same commands zsh-history-filter keeps out of `HISTFILE`.
- **Theme:** `config/dots/theme/env.zsh` exports `DEJA_HIGHLIGHT_STYLE` beside `ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE`.
- **Install:** `brew "deja"` in `config/homebrew/Brewfile` (bottles exist for macOS arm64 and Linux arm64/x86_64).

## Test isolation

deja's data folder is fixed at `$HOME/.local/share/deja` (no environment override), and the init file it writes
holds absolute `DEJA_BIN` and `DEJA_SOCK` paths. Test shells therefore use a sandbox:

- A temporary deja home: `HOME=<tmp> deja import --file <seed history>`, `HOME=<tmp> deja daemon` started before
  the shell, `HOME=<tmp> deja init zsh` writing `<tmp>/.local/share/deja/init.zsh`, which the test shell loads through
  `DOTS_DEJA_INIT`. The test shell keeps the real `HOME` (zim home and config), as today's harness does.
- A guard spec records the real `~/.local/share/deja` (each file's size and mtime) before the deja specs and fails if
  anything changed after them. If deja's fallbacks (auto-spawned daemon, `deja record` when the socket fails) run with
  the real `HOME`, the guard catches it, and the harness moves the whole test shell to a temporary `HOME` with its own
  zim home (memory rule: a temp-`HOME` shell must not share the zim-mise cache).
- History stays the throwaway file the harness already uses (`DOTS_HISTFILE`).

## Validation

### Layer 1: shared behaviour specs (both engines)

A new spec drives a real login shell through `zsh/zpty`, seeded with known history, sends key sequences and reads the
screen and `$BUFFER`. Each case runs with `DOTS_SUGGEST=deja` and without it; both must pass:

- typing a history prefix shows the rest as ghost text in the theme's style;
- `→`, `End`, vi `l`, `$`, `A` accept all of it; Shift+→, `Ctrl+→`, vi `w`, `e`, `f<char>` accept part;
- Enter, `↑`/`↓` history search, paste and `push-line-or-edit` clear it;
- a buffer over 20 characters gets no suggestion;
- the `Alt+/` keys hint and a suggestion never replace each other (today's `zsh-navigation` case).

### Layer 2: deja-only specs

- Shift+Tab with two matching history lines changes the suggestion; Tab is still `_dots_tab_noop`.
- `deja off` hides suggestions, `deja on` brings them back, `deja toggle` flips and prints the new state;
  `deja --version` still reaches the binary.
- A command matching `HISTORY_FILTER_EXCLUDE` (`export GITHUB_TOKEN=x`) is run and never appears in the sandbox
  `deja.db`; a leading-space command neither.
- Key map: `^[[1;2C`/`^[[1;2D` still `forward-word`/`backward-word`, `^X^E` still `edit-command-line`, `^[[1;2A`
  unbound by deja.
- The isolation guard above.

### Layer 3: speed, startup, image

- `mise run zsh:bench` with each engine; per-keystroke latency (key sent until the ghost text shows) with a warm
  daemon and on the first shell after the daemon stops.
- `script/zsh-verify.sh parity` startup output empty with deja on.
- Debian image built and tested; in a container shell (`docker exec … zsh -l`) the daemon starts without systemd,
  its socket lands under the container's `HOME`, and a suggestion appears.

### Pass criteria

1. Layer 1 green for both engines.
2. Layer 2 green; the real `~/.local/share/deja` and history unchanged by the test run.
3. No `HISTORY_FILTER_EXCLUDE` match in `deja.db` (anti-goal).
4. `zsh -lic` within ~10 ms of zsh-autosuggestions; typing never waits on the daemon (latency recorded, first shell
   included).
5. Startup output empty in every `zsh-verify` mode.
6. Debian image: build, `mise run test` and the container check pass.
7. Gates green: `mise run test:specs`, `hk check --all`, `mise doctor project`, `mise run zsh:verify`.
8. Manual, Ghostty and VS Code terminal: ghost text visible in the theme, `→`/Shift+→ accept, Shift+Tab cycles with
   Lig's popup closed, `deja off`/`on` work, no garbled redraw after accept, paste or resize.
9. Manual, Lig: with Lig's popup open, Shift+Tab moves Lig's list (expected), and deja's ghost text is not shown or
   does not get in the way. If both show and clash, record it: adopt anyway, look for a Lig or deja setting, or
   reject.

## Outcome

- **Adopt:** remove zsh-autosuggestions (`.zimrc`, `opt/plugins/zsh-autosuggestions.zsh`, the Brewfile line, the theme
  variable, the keys-hint comment), drop the switch, record ADR 0006, document the keys in `docs/THEME.md`, decide
  whether restic backs up `~/.local/share/deja`, and run `deja import` once after install (`mise bootstrap`).
- **Reject:** revert the loader and switch, keep the findings in a Results section here.

## Left to the builder

Exact helper names and the screen-reading approach in the zpty spec, how latency is measured, and the wording of the
ADR or rejection note.

## Results

Run on 2026-12-20, macOS arm64, zsh 5.9, deja 0.4.2, branch `exp/deja-autosuggestions` (worktree `ZDOTDIR`, a copy
of zim in `~/.cache/dots-deja-experiment/zim`). deja benches and parity ran inside the `dejaSandbox` (temp `HOME`,
`DOTS_DEJA_INIT`, its own daemon); the real `~/.local/share/deja` stayed absent throughout.

### Speed

`mise run zsh:bench` (hyperfine, 25 runs, mean ± σ, min in parentheses):

| Shell | zsh-autosuggestions | deja | Δ mean |
| --- | --- | --- | --- |
| `zsh -c` | 9.0 ± 0.2 (8.4) | 8.7 ± 0.3 (8.3) | −0.3 |
| `zsh -lc` | 22.5 ± 0.3 (22.0) | 21.7 ± 0.4 (20.7) | −0.8 |
| `zsh -ic` | 135.3 ± 0.9 (133.1) | 138.3 ± 0.7 (136.8) | +3.0 |
| `zsh -lic` plain | 150.7 ± 1.8 (149.0) | 154.1 ± 2.0 (151.3) | +3.4 |
| `zsh -lic` Ghostty | 152.6 ± 1.2 (150.8) | 156.5 ± 3.1 (153.0) | +3.9 |
| `zsh -lic` VS Code | 149.3 ± 1.5 (147.6) | 159.6 ± 1.5 (155.7) | +10.3 |
| `zsh -lic` VS Code + inject | 144.7 ± 0.8 (143.2) | 154.8 ± 2.2 (151.2) | +10.1 |
| `zsh -lic` Warp | 122.0 ± 1.1 (120.7) | 131.7 ± 1.0 (130.0) | +9.7 |

Three earlier pairs on the same machine gave interactive deltas mostly +8–10 ms (a couple of noise spikes); this pair
puts deja ~4–10 ms over zsh-autosuggestions, at the edge of the ~10 ms budget. Non-interactive shells are unchanged
within noise.

Keystroke latency (from writing `git sta` to the pty chunk showing the ghost `sh list`, including echo and paint;
20 runs each, warm sandbox daemon): zsh-autosuggestions mean 16.9 ms, median 17.0, p95 17.7, range 15.8–17.7;
deja mean 16.6 ms, median 16.8, p95 17.4, range 15.2–17.4. With the sandbox daemon killed and its socket gone before
the shell started (temp `HOME`, own zim home), the shell spawned a fresh daemon, the prompt appeared, keys echoed and
the suggestion painted in 15.9 ms after `git sta`.

### Startup output

With the worktree `ZDOTDIR` and a sandboxed `DOTS_DEJA_INIT`, `DOTS_SUGGEST=deja script/zsh-verify.sh`
baseline+parity is `PARITY OK` in all six modes (`lic ic lc c lc-inherit c-inherit`) with every `.startup` file
empty; default (zsh-autosuggestions) parity is also `PARITY OK` with empty `.startup`. The cross-engine diff (auto
baseline vs deja run) is limited to deja's additions (env `DEJA_*`, `HISTORY_IGNORE`, `DOTS_SUGGEST`,
`DOTS_DEJA_INIT`; functions/widgets/hooks) and zsh-autosuggestions' removals, with Shift+Tab `deja-cycle` replacing
`reverse-menu-complete`.

Deviation: `script/zsh-verify.sh` now forwards `DOTS_SUGGEST` and `DOTS_DEJA_INIT` through `env -i` (only when set),
because parity captures would otherwise drop the switch and sandbox init; `keySession` gained an optional `measure`
step for the latency numbers.

### Debian image

Rebuilt after the review fixes (`dots:debian-deja`, from 7284d073): `mise run build --local --distro debian --tag deja`
and `mise run test --image dots:debian-deja` pass (4 passed, 0 failed, 3 skipped, the macOS-only checks). The first
build had no deja: the Brewfile's container tier returned before its line (fixed in a185287d). The image's entrypoint
is `zsh -il`, so the check container runs with `--entrypoint sleep`.

Container check (`docker exec`, `DOTS_SUGGEST=deja`, no Lig there): `deja` 0.4.2 is on the login PATH
(`/home/linuxbrew/.linuxbrew/bin`); with `git stash list` imported, typing `git sta` showed `sh list` as ghost text in
the theme colour and `→` accepted it; the shell started the daemon itself (parent PID 1, no systemd), `deja ping`
answered and the socket is `/home/vscode/.local/share/deja/sock`. The next prompt showed the last command as an
empty-prompt suggestion, the Enter finding below.

### Findings

- **Enter on deja's empty prompt:** zsh-autosuggestions clears `POSTDISPLAY` on Enter; deja clears the typed line but
  immediately paints its empty-prompt prediction on the new prompt, so `POSTDISPLAY` is non-empty. The deja Enter case
  is marked `it.failing` in `autosuggest-behaviour.spec.ts`; empty-prompt suggestions are on by default and tuning them
  is a non-goal.
- **Alt+→ for a word:** not usable. It is the folder-forward key (`dir-navigation.zsh`: `^[f` in Ghostty,
  `^[[1;3C` in VS Code); `DEJA_ACCEPT_KEY='^[[1;3C'` accepted in VS Code only, and `DEJA_WORD_ACCEPT_KEY` binds
  `deja-partial_accept` directly, which did nothing in 0.4.2. Shift+→ needs no change.

### Review follow-ups (2026-12-20)

A code review of Tasks 1–5 found five defects, fixed with a spec that fails without each fix:

- **Neither engine:** with `DOTS_SUGGEST=deja` and no deja binary, `.zimrc` skipped zsh-autosuggestions and
  `deja.zsh` returned early. zsh-autosuggestions now also loads when the binary is missing.
- **Warp:** `deja.zsh` loaded in a minimal terminal; it now returns there too (`deja-config`: neither engine).
- **Widget lists applied late:** deja wraps widgets when its init loads and rebinds at a prompt only when the widget
  table changed, so this setup's clear and partial-accept widgets kept deja's `modify` role until something else
  added a widget (Lig does, which hid it in Ghostty; a container or `LIG_DISABLE=1` shell kept it). `deja.zsh`
  resets `_DEJA_BOUND_WIDGET_COUNT` so the first prompt rebinds (`deja-config`: roles at the first prompt). The
  behaviour spec missed it because `keySession`'s probe widget forced a rebind.
- **Isolation guard scope:** it bracketed its own file only, after the other deja specs had run. The sandbox now
  points `DEJA_BIN` at a wrapper that runs deja with the sandbox `HOME` and empties the binary stamp (no init
  refresh), so deja's fallbacks (daemon spawn, `record`, `query`) cannot reach the real home; every sandbox's
  `stop()` checks the real folder against the suite's start (`deja-isolation`: a downed daemon restarts in the
  sandbox; fails without the wrapper).
- **Bench writing the real home:** `zsh-verify.sh` refuses `DOTS_SUGGEST=deja` without `DOTS_DEJA_INIT`.

Note: the real `~/.local/share/deja` now exists, from the owner's manual Ghostty check (daemon started 17:06 from a
Ghostty tab). The suite-wide guard therefore checks that no file was added or removed there; size and time changes
are the owner's live daemon.
