# Lig Replaces fzf-tab Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Lig the only completion tool: commit its new keys, remove fzf-tab and everything that exists only for it, and give zsh a navigable menu as the fallback.

**Architecture:** Lig's keys live in each theme's `lig.toml` (already edited). fzf-tab's Zim module and `opt/plugins/fzf-tab.zsh` go; the plain fzf settings in that file move to a new `opt/plugins/fzf.zsh` loaded at the same point. zsh's `menu no` (set for fzf-tab) becomes `menu select`.

**Tech Stack:** zsh, zimfw, Lig 1.4.6, fzf, Bun specs (`bun:test`), mise, hk.

**Spec:** `docs/superpowers/specs/2026-12-03-lig-replaces-fzf-tab-design.md`

## Global Constraints

- Git through the SOPS wrapper: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`. Stage named paths only.
- Conventional Commits, capitalised description, ending `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- No test pins the owner's chosen key or colour values; tests check behaviour.
- Any zsh a test or a check starts uses `HISTFILE=/dev/null` (the pattern in `fzf-tab-styles.spec.ts`'s `styles()`), or the throwaway-`HISTFILE` pty harness. Never an interactive zsh on the real history.
- Every section of `lig.toml` but `[ui]` and `[colors]` stays identical across the five themes (`test/integration/bin/theme.spec.ts`).
- No push, no PR.

## Review Focus

1. Inside Lig, `Esc` then `Tab`: zsh's menu opens and `Up`/`Down` move in it. Lig must not reopen its popup and take
   the arrows while the menu is up. Checked in Task 4, Step 2, because no spec can drive Lig.
2. Lig not running (`LIG_DISABLE=1`, Docker, `zsh -c`): `Tab` gives the same navigable menu. Covered by Task 2's spec,
   whose zsh never enters Lig.
3. The theme's colours still reach fzf (`FZF_DEFAULT_OPTS` built from `FZF_THEME_OPTS` after the move). Covered by
   Task 2's spec.
4. Our `Alt-C`, `Ctrl-T` settings still beat Zim's fzf module after the move (load order). Covered by Task 2's spec.
5. A machine with fzf-tab already installed: Zim's built `init.zsh` still sources the module until rebuilt. Task 2,
   Step 5 rebuilds it and removes the module.

---

### Task 1: Commit Lig's keys

**Files:**
- Modify: `config/theme/themes/{catppuccin-macchiato,catppuccin-mocha,dracula,tokyonight-storm,tokyonight-storm-custom}/lig.toml`
- Restore: `config/zsh/opt/plugins/fzf-tab.zsh` (drop the uncommitted `Ctrl-Space` widget; Task 2 deletes the file)
- Add: `docs/superpowers/specs/2026-12-03-lig-replaces-fzf-tab-design.md`, this plan

**Interfaces:** Produces the committed `[keys]` section: `accept = ["enter", "tab"]`, `next = ["down", "ctrl-n"]`,
`toggle = ["ctrl-space"]`.

- [x] **Step 1:** `g checkout -- config/zsh/opt/plugins/fzf-tab.zsh`. Expected: `g diff --stat` lists only the five `lig.toml`.
- [x] **Step 2:** In each `lig.toml`, reword the `[colors]` comment line ending "so the popup matches the Tab menu"
  so that it no longer mentions a Tab menu. Keep the theme's palette reference. Use the same wording in all five.
- [x] **Step 3:** Run `bun test test/integration/bin/theme.spec.ts`. Expected: 13 pass, 0 fail.
- [x] **Step 4:** Commit the five files, the design doc and this plan as `feat(lig): Accept with Tab and open with Ctrl-Space`.

### Task 2: Remove fzf-tab, keep fzf, zsh menu as the fallback

**Files:**
- Create: `config/zsh/opt/plugins/fzf.zsh`
- Delete: `config/zsh/opt/plugins/fzf-tab.zsh`, `test/integration/bootstrap/fzf-tab-styles.spec.ts`
- Modify: `config/zsh/opt/plugins/init.zsh:5`, `config/zsh/.zimrc:49`, `config/zsh/opt/rc.d/zim.zsh:78-80`,
  `config/theme/themes/*/env.zsh` (the `DOTS_FZF_TAB_GROUP_COLORS` block and its comment)
- Test: `test/integration/bootstrap/zsh-completion.spec.ts`

**Interfaces:**
- Consumes: Task 1's committed tree.
- Produces: `opt/plugins/fzf.zsh`, sourced where `fzf-tab.zsh` was. It exports `FZF_DEFAULT_COMMAND`, `FZF_DEFAULT_OPTS`,
  `FZF_CTRL_T_COMMAND`, `FZF_CTRL_T_OPTS`, `FZF_ALT_C_COMMAND` and `FZF_ALT_C_OPTS`, plus the commented `FZF_CTRL_R_OPTS`
  block. It does not set `FZF_COMPLETION_TRIGGER`.

- [x] **Step 1: Write the failing spec** `test/integration/bootstrap/zsh-completion.spec.ts`. Reuse `fzf-tab-styles.spec.ts`'s
  `styles()` helper (`env -i`, `zsh -ic`, `HISTFILE=/dev/null`) and its `describe.skipIf(!existsSync(~/.config/zsh/.zshrc))`.
  Tests:
  - `"Tab is zsh's own completion, not fzf-tab"`: `${+widgets[fzf-tab-complete]}` prints `0`, and `bindkey '^I'` does not contain `fzf-tab`.
  - `"zsh's menu is one the arrow keys move through"`: `zstyle -s ':completion:*' menu m; print -r -- $m` contains `select`.
  - `"fzf's ** trigger is not set"`: `${+FZF_COMPLETION_TRIGGER}` prints `0`.
  - `"the theme's colours reach fzf"`: `[[ -n $FZF_THEME_OPTS && $FZF_DEFAULT_OPTS == *$FZF_THEME_OPTS* ]] && print ok` prints `ok`.
  - `"our fzf settings beat Zim's fzf module"`: `bindkey '^[c'` contains `__fzf_alt_c_command`. Also, `FZF_ALT_C_COMMAND` and
    `FZF_CTRL_T_COMMAND` each equal the value `opt/plugins/fzf.zsh` assigns, read from that file by the spec, not written
    into it, so no value is pinned.
- [x] **Step 2:** `bun test test/integration/bootstrap/zsh-completion.spec.ts`. Expected: the first three fail (fzf-tab
  loaded, `menu` is `no`, trigger set). The last two pass or fail on the missing `fzf.zsh`.
- [x] **Step 3:** Create `fzf.zsh` from lines 1–89 of `fzf-tab.zsh` (everything above `# FZF_TAB`). Drop the
  fzf-tab-completion header links and `FZF_COMPLETION_TRIGGER`. Give it a header saying it is fzf's own widgets'
  settings (`Ctrl-T`, `Alt-C`, `Ctrl-R`), loaded after Zim's fzf module so they win. Point `init.zsh:5` at it, delete
  `fzf-tab.zsh`, and remove the `zmodule Aloxaf/fzf-tab …` line from `.zimrc`.
- [x] **Step 4:** In `zim.zsh`, set `zstyle ':completion:*' menu select`. Rewrite the comment above it: the menu is
  zsh's fallback when Lig's popup is closed or Lig isn't running, and the descriptions format names its groups. Keep
  the other styles. Remove the `DOTS_FZF_TAB_GROUP_COLORS` block and its comment from the five themes' `env.zsh`.
  Delete `fzf-tab-styles.spec.ts`.
- [x] **Step 5:** Rebuild Zim without touching history: `HISTFILE=/dev/null zsh -c 'source ${ZIM_HOME:-$HOME/.local/state/zim}/zimfw.zsh build && source ${ZIM_HOME:-$HOME/.local/state/zim}/zimfw.zsh uninstall -q'`
  (adjust to how `config/zsh/opt/rc.d/zim.zsh` locates `zimfw.zsh`). Expected: `~/.local/state/zim/modules/fzf-tab` is
  gone and `grep -c fzf-tab ~/.local/state/zim/init.zsh` prints `0`.
- [x] **Step 6:** `bun test test/integration/bootstrap/zsh-completion.spec.ts test/integration/bin/theme.spec.ts`. Expected: all pass.
  Then `zsh -n config/zsh/opt/plugins/fzf.zsh config/zsh/opt/rc.d/zim.zsh` and `rg -n 'fzf-tab|_ftb|FZF_TAB' config test/integration`.
  Expected: no hits besides `test/integration/bin/cmdhelp.spec.ts` and `config/bin/cmdhelp` (Task 3).
- [x] **Step 7:** Commit as `refactor(zsh): Replace fzf-tab with Lig and zsh's menu`.

### Task 3: Delete cmdhelp

**Files:**
- Delete: `config/bin/cmdhelp`, `test/integration/bin/cmdhelp.spec.ts`
- Modify: `config/bin/README.md:29` (its row), `README.md:331` (its Quick reference line)

- [x] **Step 1:** Delete the two files and the two lines.
- [x] **Step 2:** `bun test test/integration/bootstrap/readme-quick-reference.spec.ts` and `rg -n cmdhelp --glob '!docs/superpowers/**'`.
  Expected: pass; no hits.
- [x] **Step 3:** Commit as `chore(bin): Remove cmdhelp, fzf-tab's preview helper`.

### Task 4: Docs, gates and the live check

**Files:**
- Modify: `docs/THEME.md` (the `fzf, fzf-tab` row near line 70, and the paragraph from line 93 through the preview list
  that follows it), `README.md:88`, `config/zsh/README.md`, `docs/GLOSSARY.md`, and any other hit outside `docs/superpowers/`
- Modify: `docs/superpowers/research/2026-12-03-lig-plugin-overlap-spike.md` (status note)

- [x] **Step 1:** Rewrite the docs:
  - THEME.md's Tab-menu paragraph becomes Lig's keys: `Tab`/`Enter` accept, `Down`/`Ctrl-N` and `Shift-Tab`/`Up`/`Ctrl-P`
    move, `Esc` closes, `Ctrl-Space` opens and closes (also on command names). It then says that, with the popup
    closed or Lig not running, `Tab` is zsh's own menu, moved with the arrow keys, and that Lig has no previews.
  - THEME.md's table row becomes `fzf` only, with `FZF_THEME_OPTS`.
  - README.md:88: "Tab with the popup closed opens zsh's menu".
  - Add a line under the spike's Status History pointing to the design doc and saying fzf-tab was removed.
  - Remove fzf-tab from the other files `rg -n 'fzf-tab' --glob '!docs/superpowers/**'` lists.
- [x] **Step 2: Live check (Review Focus 1).** Add a scenario to the scratchpad pty harness (`proto/ligpty.py`):
  type `git checkout `, wait, `Esc`, `Tab`, `Down`, `Down`, rendering the screen after each step. Expected: after
  `Tab`, zsh's menu with a highlighted candidate and no Lig box; after each `Down`, the highlight moves and Lig's box
  does not come back. If Lig reopens and takes the arrows, stop and report to the owner. Do not work around it.
- [x] **Step 3:** Run the gates: `mise run test:specs`, `hk check --all`, `mise doctor project`, `mise run zsh:verify`.
  Expected: all green.
- [x] **Step 4:** Commit as `docs(theme): Describe Lig's keys and zsh's menu fallback`.
- [x] **Step 5:** Ask the owner to quit and reopen Ghostty and check the spec's "Done when" list.

## Outcome (2026-12-03)

Shipped in `8e5fc5d`..`a8f2d6c`, plus the review follow-up. Deviations from the steps above:

- `menu yes select`, not `menu select`: the first `Tab` opens the menu at once, as fzf-tab did. Plain `select`
  needed a second `Tab`.
- `fzf.zsh` ends with `bindkey '^I' "${fzf_default_completion:-expand-or-complete}"`: Zim's fzf module binds `Tab`
  to `fzf-completion` (the `**` trigger), and this puts back the widget it replaced (`complete-word`).
- `opt/aliases/ls.zsh`: `DOTS_LA_CMD` existed only for fzf-tab's folder preview and was inlined into `la`.
- Catppuccin's `lig.toml` comments never mentioned a Tab menu and were left as they were.
- Review follow-up: `FZF_CTRL_T_COMMAND` on one line (fzf runs it with `sh -c`, so the old newline-separated flags
  ran as separate commands and `Ctrl-T` listed a bare `fd`). Removed the dead `fzf-search-display` zstyle from `env.zsh`.
  `THEME.md` now describes `menu yes select` and the `Tab` rebind.
- Live check (Review Focus 1), run by the implementer in a pty with a throwaway history: Lig opened on
  `git checkout `, `Esc` closed it, the first `Tab` opened zsh's menu with no Lig box, and `Down`, `Down` moved
  through it without Lig reopening.
- Cleanups after the review: `fzf.zsh` no longer sets `FZF_DEFAULT_COMMAND`, `FZF_ALT_C_COMMAND` or `FZF_ALT_C_OPTS`.
  The first gave a bare `fzf` long eza rows. The other two only fed fzf's `Alt-C` widget, which
  `fzf_alt_c_command.zsh` replaces. Zim's fzf module's plain-path commands apply instead. `Ctrl-T`'s `Ctrl-E`
  reads `$EDITOR`, quoted, when it runs. `script/zsh-verify.sh` gives every zsh it starts `HISTFILE=/dev/null`.
