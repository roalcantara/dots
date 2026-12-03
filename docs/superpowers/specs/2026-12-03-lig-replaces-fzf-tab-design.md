# Lig replaces fzf-tab — design

## Intent

One completion tool instead of two. Lig's popup already offers what `Tab` offered through fzf-tab (zsh's own
candidates via `completers = ["shell"]`, plus descriptions, values, processes, hosts and command names), and the two
fight: each Lig query deletes fzf-tab's `compadd` hook (spike `docs/superpowers/research/2026-12-03-lig-plugin-overlap-spike.md`,
finding 2). fzf-tab's one real extra is previews, which the owner does not need enough to keep a second tool.

## Goals

- Lig's keys, as the owner tried and approved them in Ghostty (already applied to the five themes, uncommitted):
  `Tab`/`Enter` accept, `Down`/`Ctrl-N` next, `Shift-Tab`/`Up`/`Ctrl-P` previous (the first `Up` on the first item
  closes the popup; that stays), `Esc` closes, `Ctrl-Space` opens and closes, including on command names.
- fzf-tab removed. With Lig's popup closed, or Lig not running (`LIG_DISABLE=1`, a stale cache after `brew upgrade`),
  `Tab` is zsh's own completion, as a menu the arrow keys move through (`menu select`).
- fzf itself stays: `Ctrl-T`, `Ctrl-R`, `Alt-C` and their settings keep working exactly as today.
- fzf's dead `**` trigger goes (spike finding 6).

## Non-goals

- Making `Tab` reopen a closed popup: Lig 1.4.6 cannot (a key has one action; zsh has no message that opens the
  popup). `Ctrl-Space` does it. An upstream feature request is a separate, owner-approved step.
- Changing how `Up` behaves with the popup open (the owner wants it as is).
- Previews in Lig (lig#59, upstream).

## Anti-goals

- Losing `FZF_DEFAULT_COMMAND`, `FZF_DEFAULT_OPTS` or the `Ctrl-T` preview, which live in `fzf-tab.zsh` today.
- Any test that pins the owner's chosen key values (memory: no tests pinning config values).
- A test that starts an interactive zsh on the owner's real `HISTFILE`.

## Approaches

1. **Keep fzf-tab on `Ctrl-Space`**, repairing its hook in a widget before opening it. Tried: `Ctrl-Space` is Lig's
   toggle, and taking it away left nothing to reopen Lig. Two tools stay.
2. **Keep fzf-tab on `Tab` with the popup closed**, repairing the hook by wrapping Lig's `_lig_complete`. Two tools,
   and a dependency on a private Lig function.
3. **Remove fzf-tab (chosen).** One tool; zsh's native menu is the fallback. Loses previews, group switching and
   fzf's search syntax, which the owner judged not worth a second tool.

## The how, as decided

- **Lig keys** — every `config/theme/themes/*/lig.toml` ends with
  `[keys] accept = ["enter", "tab"]`, `next = ["down", "ctrl-n"]`, `toggle = ["ctrl-space"]` (done).
  The `[colors]` comment "so the popup matches the Tab menu" no longer has a Tab menu to match: reword it.
- **fzf-tab out** — drop its `zmodule` line from `config/zsh/.zimrc`; delete
  `config/zsh/opt/plugins/fzf-tab.zsh` (including the `Ctrl-Space` widget added during this session) after moving
  its plain fzf part (`FZF_DEFAULT_COMMAND`, `FZF_DEFAULT_OPTS`, the `Ctrl-T` options and anything else not under
  `:fzf-tab:` or `_dots_ftb`) to a new `config/zsh/opt/plugins/fzf.zsh`, sourced from `opt/plugins/init.zsh` at the
  same spot, so it still loads after Zim's fzf module and still wins. `FZF_COMPLETION_TRIGGER='**'` is not moved.
- **zsh's menu** — in `config/zsh/opt/rc.d/zim.zsh`, `zstyle ':completion:*' menu no` becomes `menu select`, and
  the comment no longer cites fzf-tab. Keep the descriptions format and the rest.
- **Theme colours** — remove `DOTS_FZF_TAB_GROUP_COLORS` from each theme's `env.zsh`; `FZF_THEME_OPTS` stays.
- **cmdhelp** — delete `config/bin/cmdhelp`, `test/integration/bin/cmdhelp.spec.ts` and its rows (config/bin README,
  README Quick reference); nothing else uses it.
- **Tests** — delete `test/integration/bootstrap/fzf-tab-styles.spec.ts`. Any other spec that names fzf-tab or the
  deleted files is updated to match.
- **Docs** — `docs/THEME.md` (fzf-tab row and the Tab-menu paragraph become Lig's keys and the zsh menu fallback),
  `README.md` (the Lig paragraph and the `cmdhelp` line), `config/zsh/README.md`, `docs/GLOSSARY.md`, and any other
  mention the builder's grep finds outside `docs/superpowers/`. The spike gets a status note pointing here.

## Left to the builder

- `Alt-C`: Zim's fzf module always binds it and our `opt/keybindings/fzf_alt_c_command.zsh` rebinds it afterwards.
  The module offers no switch to skip its binding (it exports `FZF_ALT_C_COMMAND` itself), so the double binding is
  harmless and stays; the builder only confirms ours still wins. (Owner's earlier pick of cleanup (b) shrinks to the
  `**` trigger for this reason.)
- How to verify the keys and the fallback without touching history: the pty harness pattern (throwaway `HISTFILE`
  via a leading-space line, SIGKILL), or `zsh -n` plus `bindkey`/`zstyle` checks in a `HISTFILE=/dev/null` shell.

## Done when

- `mise run test:specs`, `hk check --all`, `mise doctor project` and `mise run zsh:verify` pass.
- In a fresh Ghostty (quit and reopen): the Lig keys above behave as listed; `Esc` then `Tab` shows zsh's menu,
  moved with the arrow keys; `LIG_DISABLE=1 zsh` does the same on `Tab`; `Ctrl-T`, `Ctrl-R`, `Alt-C` work as before.
