---
title: "Lig against the installed zsh plugins: overlaps and fixes"
category: "User Experience"
status: "🟢 Complete"
priority: "High"
timebox: "1 day"
created: 2026-12-03
updated: 2026-12-03
owner: "roalcantara"
tags: ["technical-spike", "user-experience", "research", "zsh", "lig", "fzf-tab"]
---

# Lig against the installed zsh plugins: overlaps and fixes

## Summary

**Spike Objective:** Find where [Lig](https://github.com/KevenGoncalves/lig) and the zsh plugins in `config/zsh/.zimrc` and
`config/zsh/opt/plugins/` do the same job or get in each other's way. Decide what to change.

**Hypothesis to test:** fzf-tab should load only where Lig is not available, if Lig replaces all of fzf-tab's features.

**Why This Matters:** Two completion UIs on the same keys confuse the user and add startup time. A broken overlap fails
quietly.

**Timebox:** 1 day.

**Decision Deadline:** Before the next zsh change on this branch. The Lig startup problem (finding 1) affects every new
terminal now.

## Research Question(s)

**Primary Question:** Does Lig replace fzf-tab, so fzf-tab can load only outside Lig?

**Secondary Questions:**

- Which keys do Lig and the plugins both claim, and who wins?
- Which plugins does Lig break, or break Lig?
- Where does Lig not run, so that the plugins are the only completion UI?

## Investigation Plan

### Research Tasks

- [x] List the plugins and their keys: `.zimrc`, `opt/plugins/*.zsh`, `opt/keybindings/*.zsh`
- [x] Read Lig's zsh integration (`~/.cache/dots/lig/{pre,post}.zsh`), its defaults (`lig config`) and its README
- [x] Read fzf-tab's widget and hooks (`fzf-tab.zsh`)
- [x] Drive the owner's real zsh inside Lig on a pty, render the screen, and compare with Lig off
- [x] Prototype a fix for each broken overlap
- [x] Document findings and recommendations

### Success Criteria

**This spike is complete when:**

- [x] Each plugin is classed as overlapping, complementary or unrelated, with evidence
- [x] The hypothesis is confirmed or refuted
- [x] Clear recommendation documented
- [x] Proof of concept completed for the fzf-tab fix

## Technical Context

**Related Components:** `config/zsh/.zimrc`, `config/zsh/opt/rc.d/lig.zsh`, `config/zsh/opt/plugins/fzf-tab.zsh`,
`config/zsh/opt/keybindings/zsh-history-substring-search.zsh`, `config/lig/config.toml` (through the theme link),
`config/zsh/tasks.toml` (`zsh:lig`).

**Dependencies:** [2026-12-03-zsh-completions-spike.md](2026-12-03-zsh-completions-spike.md) (lazy completions reach Lig
through its `shell` completer).

**Constraints:**

- Lig 1.4.6 (Homebrew, upgraded 2026-12-03). zsh 5.9.2, fzf-tab from Zim.
- Lig's `[behavior]` here: `completers = ["shell"]`, `online = false`, `history = false`. Keys are the defaults.
- Tests must never write the owner's zsh history.

## Research Findings

### Investigation Results

| Plugin | Relation to Lig | Evidence | Action |
| --- | --- | --- | --- |
| **(Lig itself)** | **Does not start from Ghostty** | Finding 1 | Fix the guard |
| fzf-tab | Overlaps on `Tab`; **Lig breaks it** | Findings 2, 3 | Keep, repair |
| zsh-history-substring-search | Overlaps on `Up`, `Down`, `Ctrl-P`, `Ctrl-N` | Finding 4 | Owner's choice |
| zsh-autosuggestions | Complementary: history ghost text next to the popup | Finding 5 | None |
| fzf (Zim module) | No conflict for `Ctrl-T`, `Alt-C`, `Ctrl-R` (Lig's history is off). Its `**` trigger never runs | Finding 6 | Optional cleanup |
| zsh-patina, warn-highlight | No conflict: Lig chains onto the `line-pre-redraw` hook, and colours render | Screens | None |
| zoxide (`--cmd cd`) | Lig's `cd` spec pops up for `cd ` (Back, Previous directory, folders) | Screens | None |
| powerlevel10k, zsh-history-filter, run-help, input, environment | Unrelated | Code reading | None |

1. **Lig does not start in a new Ghostty tab.** Ghostty starts zsh through `login` with
   `PATH=/usr/bin:/bin:/usr/sbin:/sbin:/Applications/Ghostty.app/Contents/MacOS`. `lig::pre` runs first in `.zshrc`,
   before `env.zsh` adds Homebrew. Its guard, `lig::_fresh`, requires `${commands[lig]}`, which is empty there, so it
   returns without the popup and says nothing. The four open Ghostty and Herdr shells checked on 2026-12-03 have no
   `lig shell` parent. In the pty harness, Lig started only when `/opt/homebrew/bin` was on the starting `PATH`.
   `pre.zsh` itself already calls `/opt/homebrew/opt/lig/bin/lig` by absolute path. The guard dates from `2b3ea9c`
   (2026-11-17). Separately, after `brew upgrade` the cache was stale until `mise run zsh:lig`. That case prints a
   message; this one does not.

2. **Inside Lig, fzf-tab is broken.** fzf-tab installs a global `compadd` function to collect candidates (`fzf-tab.zsh`
   line 406). Each time Lig asks zsh for completions (`completers = ["shell"]`), `_lig_complete` defines its own
   `compadd()`, then runs `builtin unfunction compadd`, which also deletes fzf-tab's. Probe: with Lig off,
   `${#functions[compadd]}` is 2056. Inside Lig it is 0 before the first test key, because typing any command line
   triggers a query. From then on, `Tab` gives zsh's plain list, not fzf. Upstream `shell/post.zsh` on `main` has the
   same code (lines 163–165). No issue reports it.

3. **Lig does not replace fzf-tab.** The hypothesis is refuted:
   - Lig has no previews; [lig#59](https://github.com/KevenGoncalves/lig/issues/59) asks for them and is open.
     `opt/plugins/fzf-tab.zsh` configures previews for files, folders, `git log`, `git add`, `git checkout`, `man`,
     `brew`, `mise`, `systemctl` and `xc`.
   - Command names: Lig shows no popup there by default (`complete_commands = false`; `Ctrl-Space` opens it). `Tab` on
     `gi` went to zsh.
   - With the popup closed (`Esc`, or no popup), `Tab` goes to zsh, as Lig's README says.
   - Lig offers descriptions, live values (branches), fuzzy matching and icons as you type. fzf-tab offers the same
     candidates only on `Tab`.
   - With the popup open, `Tab` moves in Lig's list. fzf-tab never sees it.

4. **History keys: Lig takes the first press.** With a popup open (`git s`), the first `Up` or `Ctrl-P` only closes the
   popup, and the second searches history. With Lig off, the first press searches. The test history had a newer
   `echo zz git s-sub`, and the cursor moved there only after the second press. On a command name (no popup), the first
   `Up` searches. Lig's defaults: `next = ["tab", "down", "ctrl-n"]`, `prev = ["shift-tab", "up", "ctrl-p"]`.

5. **zsh-autosuggestions and Lig show at once.** The ghost text (history, `#565f89`) and the popup (completions) appear
   together. They come from different sources and take different keys (`→`/`End` and `Enter`). The config already
   avoids Lig's known hang (history strategy only, `_lig_insert` in the ignore list; lig#67).

6. **fzf's `**` trigger is dead, with or without Lig.** `FZF_COMPLETION_TRIGGER='**'` is set, but fzf-tab binds `^I`,
   so `cat **<Tab>` shows zsh's glob expansions (in fzf with Lig off, as a plain list inside Lig), never fzf's file
   walker. `Alt-C` is bound twice: once by the Zim fzf module, then by `opt/keybindings/fzf_alt_c_command.zsh`, which
   wins. Neither involves Lig.

### Prototype/Testing Notes

- **Harness** (scratchpad `proto/ligpty.py`; it disappears with the session): starts `zsh -il` on a pty with the owner's
  config and renders the screen with `pyte`, keeping colours and the cursor position. It runs in a throwaway git repo
  with a fake history.
  - **History safety:** the first typed line, space-led, points `HISTFILE` at a throwaway copy, and the harness aborts
    unless a check confirms it.
  - It never presses `Enter` on a real command, and it kills every process with `SIGKILL`, so no `zshexit` hook runs.
  - Afterwards, no harness marker was found in the owner's history file.
- **fzf-tab repair, proven** (`proto/ligfix.zsh`): wrap `_lig_complete` so it puts back whatever `compadd` existed before:

  ```zsh
  functions[_lig_complete_orig]=$functions[_lig_complete]
  _lig_complete() {
    local saved=${functions[compadd]-}
    _lig_complete_orig "$@"
    [[ -n $saved ]] && functions[compadd]=$saved
    return 0
  }
  ```

  After a Lig query (`dots `), `${#functions[compadd]}` stayed 2056, and `git checkout ` `Esc` `Tab` opened fzf-tab with
  its preview inside Lig.
- **fzf-tab's cost:** loading fzf-tab and its config adds about 4.4 ms (`zsh -f`, compinit cached: 14.2 → 18.6 ms,
  hyperfine, 20 runs).
- **Not tested:** VS Code's terminal (Lig's guards do not exclude it, and its `PATH` usually includes Homebrew), Linux,
  `Alt-R` (no visible effect with Lig's history off), and zoxide's interactive `cd foo <Space><Tab>`.

### External Resources

- [Lig README: keys and behaviour](https://github.com/KevenGoncalves/lig#readme)
- [Lig `shell/post.zsh`](https://github.com/KevenGoncalves/lig/blob/main/shell/post.zsh) (lines 163–165)
- [lig#59: previews request](https://github.com/KevenGoncalves/lig/issues/59)
- [lig#67: hang with autosuggestions' completion strategy](https://github.com/KevenGoncalves/lig/issues/67)
- [fzf-tab](https://github.com/Aloxaf/fzf-tab)

## Decision

### Recommendation

1. **Fix Lig's startup guard** (a bug, no trade-off). In `lig::_fresh`, find the binary without relying on `PATH`, as
   `pre.zsh` does: `${commands[lig]:-$HOMEBREW_PREFIX…}`, or the first executable among `/opt/homebrew/bin/lig` and
   `/home/linuxbrew/.linuxbrew/bin/lig`. Add a spec that runs the guard with Ghostty's `PATH`.
2. **Keep fzf-tab everywhere, and repair it inside Lig** with the wrapper above, in `lig::post` after sourcing the cache.
   Report the bug upstream (`_lig_complete` should restore an existing `compadd`), and drop the wrapper when a fixed Lig
   ships.
3. **History keys:** owner's choice. Either keep Lig's defaults (`Up` moves in the popup, as in an IDE), or give the
   arrows and `Ctrl-P`/`Ctrl-N` back to history with `[keys] next = ["tab"]`, `prev = ["shift-tab"]` in every theme's
   `lig.toml`. `theme.spec.ts` requires that section to match across themes.
4. **Optional cleanup:** remove the dead `FZF_COMPLETION_TRIGGER` and decide which `Alt-C` stays.

### Rationale

The hypothesis fails on features: Lig has no previews, and `Tab` on a command name or a closed popup still belongs to
zsh. Loading fzf-tab only outside Lig would match today's behaviour, since Lig already breaks it, but it would throw
away the previews the config invests in. Repairing it costs one small wrapper and keeps both: Lig while typing, and
fzf-tab with previews on `Tab`. The 4.4 ms saved by not loading fzf-tab is not worth losing them.

**Fallback:** if the wrapper becomes a burden (Lig changes `_lig_complete`), load fzf-tab with
`--if '[[ -z $LIG_TTY ]]'`. The `FZF_*` exports in `opt/plugins/fzf-tab.zsh` also feed fzf's own keys (`Ctrl-T`,
`Alt-C`), so they must stay outside that condition.

### Implementation Notes

- The wrapper must run after `lig::post` sources the cache and only when `_lig_complete` exists. It must not wrap twice.
- `LIG_TTY` is set inside Lig. Use it, not `commands[lig]`, to tell whether the popup is active.
- Test the guard with a pty and Ghostty's `PATH`, in the style of the harness. Keep the history safeguards.

### Follow-up Actions

- [ ] Owner: open a new Ghostty tab and run `echo $LIG_TTY` (empty confirms finding 1)
- [ ] Fix `lig::_fresh` and add a spec for a login shell with Ghostty's `PATH`
- [ ] Add the `_lig_complete` wrapper to `lig::post`, with a spec: after a query, `functions[compadd]` is fzf-tab's
- [ ] Open an issue on KevenGoncalves/lig: `_lig_complete` deletes an existing `compadd` function (fzf-tab)
- [ ] Owner: decide the history keys (recommendation 3)
- [ ] Optional: remove `FZF_COMPLETION_TRIGGER`; keep one `Alt-C`
- [ ] Update `docs/THEME.md` (Lig section): what `Tab` does with the popup open and closed

## Status History

| Date       | Status         | Notes                                                                   |
| ---------- | -------------- | ----------------------------------------------------------------------- |
| 2026-12-03 | 🔴 Not Started | Spike created and scoped                                                |
| 2026-12-03 | 🟡 In Progress | pty harness inside Lig; key and hook probes                             |
| 2026-12-03 | 🟢 Complete    | Hypothesis refuted; keep fzf-tab and repair it; fix Lig's startup guard |
| 2026-12-03 | 🟢 Superseded  | Design in [2026-12-03-lig-replaces-fzf-tab-design.md](../specs/2026-12-03-lig-replaces-fzf-tab-design.md): fzf-tab removed; Lig is the completion tool with zsh's menu as fallback |

---

_Last updated: 2026-12-03 by Claude, for roalcantara_
