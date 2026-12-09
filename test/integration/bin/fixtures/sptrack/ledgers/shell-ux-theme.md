# SDD ledger — plan: docs/superpowers/plans/2026-11-17-shell-ux-theme.md

Base: 6ccc729ad020aee5d114138f82ef66765ea2c1ad
Baseline bench (ms): -c 7.6, -ic 123.4, -lic plain 102.8, ghostty 102.9, vscode 106.9, vscode+inject 102.4, warp 94.2
Prereq: vivid 0.11.1 and gomi 1.10.1 installed with brew; zsh baseline captured.

Pre-flight interfaces: Task 2 consumes Task 1 folders + DOTS_THEMES_DIR/DOTS_THEME_LINK (ok); Task 3 consumes Task 1 env files (ok); Task 4 consumes FZF_THEME_OPTS and DOTS_FZF_TAB_GROUP_COLORS from Task 1/3 (ok); Task 5 consumes DOTS_WARN_STYLE (ok); Task 6 consumes gomi (brew) and Task 1 docs (ok).

## Task 1 — 18cd958

- Ruled: vivid goes in DEVTOOLS, not desktop+dev as the plan's test line said; the spec asserts dev only, and vivid is
  a build-time generator. Deviation recorded in the commit.
- Ruled: vendored eza themes got `---` and lost the trailing blank line so yamllint/hk passes; colour values untouched.
- Tests: `bin theme` 4 pass; `bootstrap brewfile-profiles` 6 pass.

## Task 2 — 739d44f

- Tests: `bin theme` 9 pass; `bin dots` 5 pass.

## Task 3 — 15fb5b3

- Ruled: `dots theme` restarts zsh-patina with `DOTS_THEME_DIR=<new theme>` because the calling shell still holds the
  old theme path; without it the daemon restarts on the old theme. Deviation in the commit body.
- Ruled: `MISE_COLOR_THEME=catppuccin mise settings get color_theme` prints `catppuccin`, so no `color_theme` fallback.
- Ruled: bat `--theme=Dracula` also removed from `config/zsh/opt/plugins/fzf-tab.zsh` (the "no Dracula" test scans
  `config/zsh`); that file's colour flags still move to `FZF_THEME_OPTS` in Task 4.
- Ruled: the no-`--theme=` scan skips `.md` because `config/bat/README.md` documents bat's own flag.
- Created `~/.config/theme` → `../.local/share/dots/config/theme` (what install does) so the real `dots theme` works.
- Parity: `script -q /dev/null mise run zsh:verify` reports the expected 17 changed lines per mode (new theme env
  vars, `EXA_COLORS`/`LSCOLORS`/`HOMEBREW_BAT_THEME` gone); it exits non-zero only because a diff exists.
- Tests: `bootstrap theme-env` 5 pass.

## Task 4 — 5224fe1

- Ruled: the list label is static ` matches `, not `{group}`, since fzf-tab exposes no group field to `--list-label`.
  Deviation in the commit.
- Ruled: the preview runs `DOTS_LA_CMD` through `eval`, because zsh does not word-split an unquoted variable; without
  it the child looked for one command named after the whole string.
- Tests: `bootstrap fzf-tab-styles` 11 pass; only `DOTS_LA_CMD` new in parity.

## Task 5 — 03ce9ca

- Ruled option (b): zsh-patina is this shell's highlighter and zsh-syntax-highlighting is not loaded, so option (a)'s
  pattern highlighter would need a second highlighting engine. The hook layers on top as the spec says.
- Ruled: the spec calls `_dots_warn_highlight` directly instead of typing into a pty; a pre-redraw hook needs real
  keystrokes and completing `rm x` in a pty opens a menu and hangs. Registration is asserted separately.
- Ruled: `sudo rm` marks any rm after sudo; every other shape needs its flags.
- Bench (second, quieter run, ms): -c 7.4, -ic 104.4, -lic plain 103.9, ghostty 101.0, vscode 103.7,
  vscode+inject 99.2, warp 96.9 — all within 10% of the baseline.
- Tests: `bootstrap warn-highlight` 5 pass; parity adds only the plugin's functions.

## Task 6 — 8fc0cf8

- Probed gomi 1.10.1: on macOS it uses the freedesktop trash, `~/.local/share/Trash/{files,info}`, not `~/.Trash`;
  the probe entry was removed after the check.
- Ruled: the "no gomi, no alias" case also asserts the safety file loaded, because a missing file would leave `rm`
  unaliased and pass for the wrong reason.
- Tests: `bootstrap theme-env` 8 pass; `bootstrap brewfile-profiles` 7 pass; whole `bootstrap` domain 211 pass, 1 skip.

## Task 7 — 4611bc4 (docs)

- Gates: `mise run test:specs` exit 0 (BDD 3 scenarios/16 steps; integration 257, 25, 211, 32, 4, 81 pass);
  `hk check --all` exit 0; `script -q /dev/null mise run zsh:verify` syntax OK, parity 26 changed lines in each of
  `-lic`/`-ic` (theme vars, `EXA_COLORS`/`LSCOLORS`/`HOMEBREW_BAT_THEME` gone, `_dots_warn_*` functions, `rm` alias).
- Bench (3 runs, medians, ms): -c 8.0, -ic 105.0, -lic plain 103.2, ghostty 107.1, vscode 111.2, vscode+inject 105.7,
  warp 99.4 — all within 10% of the baseline; single runs occasionally exceed it (vscode 119.3 once, σ 17.3).
- Docker: `mise run build --local --distro debian` exit 0. CST needs `DOCKER_HOST=unix://$HOME/.docker/run/docker.sock`
  here (the `default` context points at a missing `/var/run/docker.sock`); with it, 32 pass, 0 fail.
- Docs: `grep -rniE 'dracula|tokyonight storm' README.md AGENTS.md docs/*.md config/bin/README.md` finds nothing.
- Owner checkpoint: presented; artefacts opened. Owner approved with three caveats (cue covers the whole line;
  `rm <TAB>` panel looks off; a theme change does not reach another Ghostty window).

## Owner caveats — ad6e9be (Ghostty) and the narrowed cue

- Caveat 3 ruled a real bug, not a preference: `config/ghostty/auto` was a symlink whose target climbed out of the
  repo and repeated `.local` (`../../../.local/share/dots/state/dots/theme/current`). `ghostty +show-config` showed
  the fallback `theme = Catppuccin Mocha` and no `config-file`. Target corrected to
  `../../../../state/dots/theme/current`; `ghostty +show-config --no-pager` now reports `theme = Catppuccin Macchiato`
  (the theme selected at the time) and the theme-folder `config-file`. Two tests added to `bin theme` (11 pass).
- Caveat 2 provisionally attributed to caveat 3: Ghostty never reloaded `auto/theme.ghostty`, so the Tab panel was
  still drawing with the old palette. Owner asked to re-check after `dots theme catppuccin-mocha` plus a Ghostty
  reload (cmd+shift+,) or a new window; fzf-tab untouched pending that.
- Caveat 1 accepted as a deviation from the plan's "whole line" wording: the cue now covers the command and its flags,
  not operands (`rm -rf build/` cues `rm -rf`). `sudo rm` cues `rm` alone, leaving `sudo` in its own colour.
  `docs/THEME.md` updated to match. Spec Goal 3 never required the whole line, so this narrows the implementation to
  the requirement rather than changing it.
- Root cause while narrowing: `starts=( "${reply[1,$n]}" )` collapses a quoted range into one element holding every
  offset, so `${starts[i]}` returned the whole array. Fixed with `"${(@)reply[1,$n]}"` and the matching `ends` slice;
  the spec gained exact-span cases (`rm -rf x` → `0 6`, `chmod -R 777 dir` → `0 12`, `git push --force origin` → `0 16`,
  `echo hi; rm -rf x` → `9 15`, `sudo rm x` → `5 7`).
- Tests: `bootstrap warn-highlight` 8 pass.

## Gates after the caveat fixes — a30538c

- `mise run test:specs` exit 0; `hk check --all` exit 0; `script -q /dev/null mise run zsh:verify` syntax OK, parity
  28 changed lines per mode (26 before, plus `_dots_warn_offsets` and `_dots_warn_span`), no other movement.

## Owner re-check bug — dbb1dfa

- Typing `git` sprayed `_dots_warn_git:shift:3: shift count must be <= $#` on every redraw: the helper shifted its
  subcommand away without checking `$#`, and the hook runs on each redraw. The git completion was not involved; the
  early return fixes it.
- The spec's `zsh()` helper discarded stderr, which is why 8 tests were green. New `hookErrors()` merges stderr and
  keeps the plugin's lines; the case fails on a30538c (`8 pass, 1 fail`) and passes here (9 pass).
- Swept 31 partial buffers (`rm -rf "`, `echo $(`, `&&`, `for i in; do`, …) for hook stderr: clean.
- Gates: `test:specs` exit 0; `hk check --all` exit 0; parity 28 lines per mode, unchanged.

## Upstream precedents — b856a9f

- Checked the open-source implementations before finishing. The community recipe is zsh-syntax-highlighting's
  pattern highlighter, `ZSH_HIGHLIGHT_PATTERNS+=('rm -rf *' 'fg=white,bold,bg=red')`; Prezto's example is
  `'rm*-rf*'`. Both paint the whole match, operands included, so the narrow span is an improvement rather than a
  divergence.
- zsh-patina has no pattern API; its issue #95 documents that a later-registered `line-pre-redraw` hook wins on
  overlap, which is the rule this hook relies on. Zsh 5.10 adds `layer=NN` to `region_highlight` for explicit
  precedence (we run 5.9.2, so load order is the only option today).
- fzf-tab ignores `FZF_DEFAULT_OPTS` by design and documents `zstyle ':fzf-tab:*' fzf-flags`, which is what we use;
  our `FZF_THEME_OPTS` matches Catppuccin's published Mocha snippet plus the keys `--style=full` needs.
- `auto/theme.ghostty` + `config-file = ?auto/theme.ghostty` is the official Ghostty convention (issue #8903); no
  programmatic reload exists, so `dots theme` does not trigger one.
- `alias rm=gomi` is upstream's recommended setup; our interactive-only guard is an addition.
- Papercut fixed in the docs: `zsh-patina list-themes` / `check` need `DOTS_THEME_DIR`, which only an interactive
  zsh exports.

## Owner approval — 3c44007

- In a new Ghostty window the owner confirmed all five Task 7 Step 3 checks: `la` / `rm <Tab>` / `cd <Tab>` match,
  Tab menus are framed in Mocha, `rm -rf foo` cues only `rm -rf`, `gomi --restore` brings `/tmp/x` back, and
  `dots theme catppuccin-macchiato` then `catppuccin-mocha` re-themes the shell and Ghostty.
- Caveat 2 did not reproduce once Ghostty loaded the generated theme, so fzf-tab was left as it was.
- Task 7 Step 3 ticked as the record of that approval; `mise run zsh:baseline` re-captured after it (lic 2854,
  ic 2853, unchanged). `hk check --all` exit 0 after the tick.
