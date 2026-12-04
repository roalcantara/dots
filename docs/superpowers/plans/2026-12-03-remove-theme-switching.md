# Remove Theme Switching Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep the one theme in use as fixed files in `config/dots/theme/` and remove `config/theme`'s switching, tasks and docs.

**Architecture:** `git mv` the eight files in use into `config/dots/theme/`; `theme.zsh` and `bashrc` source that folder directly; the repo's Ghostty and Lig links point into it; everything else under `config/theme` and the switching code goes.

**Tech Stack:** zsh, bash, mise, Bun specs (`bun:test`), hk (taplo, shellcheck, markdownlint).

**Spec:** `docs/superpowers/specs/2026-12-03-remove-theme-switching-design.md`

## Global Constraints

- Git through `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`; stage named paths only; no push.
- Conventional Commits, capitalised, ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Keep the names `DOTS_THEME_DIR`, `DOTS_EZA_DIR`, `rc.d/theme.zsh`, `theme::palette`; default folder
  `${XDG_CONFIG_HOME:-$HOME/.config}/dots/theme`.
- No test pins a colour value. Every zsh a test or check starts uses `HISTFILE=/dev/null` (or the throwaway-history
  pty harness); never the owner's real history.
- `config/claude/settings.json` has an unrelated uncommitted change: never stage it.

## Review Focus

1. A bare machine or container without `~/.config/dots/theme`: shells start silently with each tool's own colours
   (Task 1 spec: a missing folder exports no `DOTS_THEME_DIR` and prints nothing).
2. bash, not only zsh, gets the colours (Task 1 spec covers both).
3. Ghostty and Lig still find their files through the repo links after `~/.local/state/dots/theme` is deleted
   (Task 1 spec resolves both links; Task 3 deletes the state folder and re-checks).
4. `zsh-patina` keeps the theme: its config expands `$DOTS_THEME_DIR` (Task 3 live check after a restart).
5. No stale reference: a renamed path left in a comment or doc (Task 2's `rg` gate).

---

### Task 1: Fixed theme folder, loaders and links

**Files:**
- Move (`g mv`): `config/theme/themes/tokyonight-storm/{env.zsh,env.bash,theme.ghostty,zsh-patina.toml,lig.toml}` and
  `config/theme/themes/tokyonight-storm-custom/{eza.sh,eza,ls_colors}` → `config/dots/theme/`
- Delete: the rest of `config/theme/` (incl. `config.zsh`, `tasks.toml`, `README.md`), `config/dots/config.toml`,
  `test/integration/bin/theme.spec.ts`, `test/integration/bootstrap/theme-env.spec.ts`
- Modify: `config/zsh/opt/rc.d/theme.zsh`, `config/bash/bashrc` (THEME block), `config/mise/conf.d/dotfiles.toml`
  (drop `"~/.config/theme"`), `config/zsh-patina/config.toml` (comment), `test/integration/bootstrap/lig.spec.ts`
  (drop the unused `THEMES`), `test/integration/bootstrap/warn-highlight.spec.ts`
- Relink: `config/ghostty/auto` → `../dots/theme`; `config/lig/config.toml` → `../dots/theme/lig.toml`
- Test: `test/integration/bootstrap/theme.spec.ts` (new)

**Interfaces:** Produces `config/dots/theme/` and `DOTS_THEME_DIR` (= `DOTS_EZA_DIR`) exported by both shells.

- [ ] **Step 1: Write the failing spec** `test/integration/bootstrap/theme.spec.ts`. Reuse `theme-env.spec.ts`'s
  `envOf(shell, script, extra)` runner (`env -i HOME TERM ZDOTDIR … script -q /dev/null <shell> -ic
  'HISTFILE=/dev/null; …'`), minus `configFor`/`DOTS_THEMES_DIR`.
  - `"zsh loads its colours from config/dots/theme"`: `DOTS_THEME_DIR` resolves (`:A`) to `<repo>/config/dots/theme`,
    `LS_COLORS` non-empty, `EZA_CONFIG_DIR` set.
  - `"bash loads its colours from config/dots/theme"`: same three, from bash.
  - `"a missing theme folder leaves the shell quiet and uncoloured"`: with `DOTS_THEME_DIR=/nonexistent`, zsh and bash
    print nothing on stderr and `EZA_CONFIG_DIR` is unset.
  - `"Ghostty and Lig read the fixed theme"`: `realpath config/ghostty/auto/theme.ghostty` and
    `realpath config/lig/config.toml` are files under `<repo>/config/dots/theme/`; `config.ghostty` includes
    `?auto/theme.ghostty` after its fallback `theme =` line (ported from `bin/theme.spec.ts`). Only `theme.ghostty`
    is read through `auto` (checked: `config.ghostty:288` is the sole use).
  - `"no theme switching left"`: `config/theme` does not exist; `config/dots/config.toml` does not exist.
  - Port, as behaviour checks on the one theme: colours inherited from a pre-theme palette never override it
    (`theme-env.spec.ts:83`); `lig.toml` sets a valid hex colour for every required key (`bin/theme.spec.ts:129`);
    the `BAT_THEME` it exports is one bat knows (`bin/theme.spec.ts:74`).
  - Move `describe("the rm safety net")` (`theme-env.spec.ts:156-187`) over unchanged: it is not about the theme.
- [ ] **Step 2:** `bun test test/integration/bootstrap/theme.spec.ts`. Expected: the new checks fail (folder missing,
  links into state); the rm safety net passes.
- [ ] **Step 3: Move and rewrite.**
  - Copy the owner's uncommitted `tokyonight-storm/lig.toml` edit with it (it is in the working tree; `g mv` keeps it),
    then `hk fix -S taplo`.
  - `theme::palette` (`theme.zsh`): keep the generic exports and the `unset EZA_COLORS EXA_COLORS LSCOLORS`; then
    `DOTS_THEME_DIR=${DOTS_THEME_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/dots/theme}`; if `$DOTS_THEME_DIR/env.zsh` is
    readable, export it and `DOTS_EZA_DIR=$DOTS_THEME_DIR`, source `env.zsh`, then `eza.sh` if readable; otherwise
    unset `DOTS_THEME_DIR` and return 0. Remove the config reader, unknown-theme warning, link update and
    `zsh-patina restart`. Header comments say where the files live.
  - `bashrc` THEME block: the same with `env.bash`, no reader, no link.
  - Update the moved files' own comments that name `config/theme` or `config/dots/config.toml` (`eza.sh`, `env.*`).
  - Relink and delete as listed; `warn-highlight.spec.ts` uses `config/dots/theme/env.zsh` and passes
    `DOTS_THEME_DIR=<repo>/config/dots/theme` instead of `DOTS_CONFIG`/`DOTS_THEME_LINK`/`DOTS_THEMES_DIR`.
- [ ] **Step 4:** `bun test test/integration/bootstrap/theme.spec.ts test/integration/bootstrap/warn-highlight.spec.ts test/integration/bootstrap/lig.spec.ts`
  and `zsh -n config/zsh/opt/rc.d/theme.zsh && bash -n config/bash/bashrc`. Expected: all pass.
- [ ] **Step 5:** Commit as `ref(theme): Keep the one theme in use in config/dots/theme`.

### Task 2: Tasks and docs

**Files:**
- Delete: `.mise/tasks/theme/icons.ts` (and its folder)
- Modify: `config/homebrew/Brewfile` (drop `vivid`), `docs/THEME.md`, `README.md`, `docs/GLOSSARY.md`, `AGENTS.md`,
  `config/lig/README.md`, `config/bat/bat.conf`, `config/zsh/tasks.toml`, `config/zsh/.zshrc`, `config/zsh/.p10k.zsh`
  (comments), plus anything Step 2's grep lists

- [ ] **Step 1:** Edit the docs:
  - `THEME.md`: title and intro describe the fixed colours in `config/dots/theme/`; drop the themes list,
    `config/dots/config.toml`, switching, adding a theme, `theme:build`/`theme:icons`; the per-tool file table points
    at `config/dots/theme/`; Lig, Tab, fzf, highlighting and gomi sections stay.
  - README: intro line 87 ("takes its colours from the active theme" → the fixed theme in `config/dots/theme`), the
    docs-list line, and the Quick reference block drops `$EDITOR ~/.config/dots/config.toml`, `theme:build`,
    `theme:icons` (heading becomes "Shell: completion" if nothing theme-related remains).
  - GLOSSARY: Theme → `config/dots/theme/`; remove Current theme and Dots config. AGENTS.md: the THEME.md line.
  - `config/lig/README.md`: `config.toml` links to `config/dots/theme/lig.toml`.
- [ ] **Step 2:** `rg -n 'config/theme|theme/current|DOTS_THEMES_DIR|DOTS_THEME_LINK|DOTS_CONFIG|theme:build|theme:icons|vivid|dots/config\.toml|active theme|switchable' --hidden -g '!.git' -g '!docs/superpowers/**' -g '!docs/blog/**' -g '!test/node_modules/**'`.
  Expected: no hits.
- [ ] **Step 3:** `bun test test/integration/bootstrap/readme-quick-reference.spec.ts` and `hk check --all`. Expected: pass.
- [ ] **Step 4:** Commit as `docs(theme): Describe the fixed theme and drop the theme tasks`.

### Task 3: This machine and the gates

- [ ] **Step 1:** Remove the old links: `rm ~/.config/theme` (a symlink: check with `test -L` first) and
  `rm -r ~/.local/state/dots/theme` (holds only the `current` link: check first). Then `zsh-patina restart`.
- [ ] **Step 2: Live check** with the scratchpad pty harness (throwaway `HISTFILE`, SIGKILL), a real Lig login shell
  with Ghostty's PATH: print `DOTS_THEME_DIR`, `${#LS_COLORS}`, `EZA_CONFIG_DIR`, `BAT_THEME`, `FZF_THEME_OPTS` (non-empty),
  `${DOTS_P10K_*}` count, and that Lig started (`LIG_TTY`). Expected: all set, `DOTS_THEME_DIR` = `~/.config/dots/theme`.
- [ ] **Step 3:** `mise run test:specs`, `hk check --all`, `mise doctor project`, `./script/zsh-verify.sh syntax`.
  Expected: all green.
- [ ] **Step 4:** Ask the owner to open a new Ghostty tab and compare the look (prompt, `la`, bat, fzf, Lig popup,
  zsh-patina highlighting).
