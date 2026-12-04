# Lig: alias completion and the Rex popup

Two Lig bugs, fixed first with workarounds in dots. Upstream reports (KevenGoncalves/lig) come later, once the
workarounds have proven correct and stable here.

## Bug 1: `gca --no-<TAB>` inserts `--no-verify\`

**Cause.** `gca` is `g commit --amend` and `g` is a global alias (`alias -g g=git`,
`config/zsh/opt/aliases/git.zsh:6`). Lig follows alias chains
(`lig complete --alias 'gca=g commit --amend' --alias 'g=git' "gca --no-"` gives the 6 `--no-*` options), but its
zsh integration (`post.zsh`, `_lig_precmd`) sends only `$aliases`, never `$galiases`. Lig cannot resolve `g`, finds
no spec, and falls back to zsh's own completion (`completers = ["shell"]`), whose insertion adds the stray `\`.

**Fix.** Make `g` a regular alias: `alias g=git`. Nothing in the repo uses `g` other than as a command's first word.
The only loss is a global use such as `sudo g status`.

**Approaches considered.**

- A. Regular alias `g` (picked): fixes the break in the chain for every `g…` alias, one line.
- B. `config/lig/specs/g.json` with `"loadSpec": "git"` (tested: `lig specs check` ok, completions return): keeps the
  global alias, but adds a spec to maintain and hides the cause.

**Verify.** In a Lig-wrapped shell: `gca --no-<TAB>` inserts `--no-verify` with no `\`; `git commit --amend --no-<TAB>`
is unchanged; a few other `g…` aliases (`gst`, `gcan`) still run and complete.

**Left for upstream (record, do not fix here).**

- Lig ignores global aliases (`$galiases`).
- The `shell` completer's insertion adds a trailing `\`; still reachable for any command with no Lig spec. Record a
  minimal reproduction (the line typed, what zsh's completion returned, what Lig inserted).

## Bug 2: no popup in Rex

**Known.** Rex (1.0.0) renders with libghostty, runs terminals in its own server, and loads its zsh integration
through `ZDOTDIR`, as Ghostty does. Lig's popup works in Ghostty; in Rex none appears.

**Diagnose first, in a Rex tab** (no fix is chosen before this):

1. Is Lig running? Compare `$LIG_TTY` with `$TTY`; check the parent process, `$TERM`, `$TERM_PROGRAM`, `$ZDOTDIR`,
   `$LIG_DISABLE`.
2. If not, find which condition of the `pre.zsh` guard fails (`-t 0`/`-t 1`, `TERM`, `lig shell-path`), or whether
   Rex's `ZDOTDIR` integration runs `.zshrc` so that `lig::pre` never runs or its `exec` is lost.
3. If it is running, find whether its output reaches the screen (Rex's own block rendering, cursor position replies).

**Cause (found by the owner).** Not Rex: Rex's server keeps its sessions across `Cmd-Q`, so new windows returned
shells started before a Lig upgrade. Fresh shells then hit the stale cache and started without the popup
(``lig: upgraded; run `mise run zsh:lig` ``); after the task, the popup showed in Rex too.

**Fix (owner's choice).** `lig.zsh` rebuilds a stale cache itself (`lig::_rebuild`: `lig init zsh pre|post` from the
binary it found, each file written then renamed) and sources it; the warning stays only for a failed rebuild. This
covers every upgrade path. Rejected: a Brewfile `postinstall:` (runs only under `brew bundle`, never `brew upgrade`;
Homebrew has no post-upgrade hook). Shells already open keep the old blocks; `rex server stop` ends Rex's sessions.

**Fix shape (original).** Decided with the owner after diagnosis; expected to be a small change in
`config/zsh/opt/rc.d/lig.zsh`, like the existing Ghostty handling (`LIG_GHOSTTY`).

## Constraints

- Interactive test shells must not touch the real zsh history (throwaway `HISTFILE`), nor the zim cache.
- No tests pinning config values; test behaviour.
- Quality gate: `mise run test:specs`, `hk check --all`, `mise run zsh:verify`.

## Non-goals

- Patching Lig's generated `post.zsh`/`pre.zsh`.
- Filing upstream now.
