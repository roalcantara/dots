# 0005. zsh runs the system startup files; PATH is built in .zprofile

- Status: accepted
- Date: 2026-12-20

## Context

Since 2025-04 `.zshenv` set `NO_GLOBAL_RCS`, to skip macOS's `/etc/zprofile` (whose `path_helper` reorders PATH) and
`/etc/zshrc` (history settings, key bindings, a `PS1`). PATH and Homebrew were then set in `.zshrc`, so only
interactive shells had them: `zsh -lc`, which IDEs, agents and `mise` use to resolve the environment, had no
Homebrew at all. Installers that follow Homebrew's and others' instructions append to `~/.zprofile`, a file this
layout ignored, and tools kept asking for a "more robust" `.zprofile`.

The zsh docs, Homebrew, and most dotfiles repositories use the other layout: leave the system files on and build PATH
in `.zprofile`, which runs after `/etc/zprofile`. The experiment in
`docs/superpowers/specs/2026-12-20-zsh-mainstream-startup-experiment-design.md` (Results section) tested it on a
worktree against a baseline, with parity dumps of six shell kinds, new specs for PATH, history, zim and the prompt, a
startup benchmark, an installer simulation and the Debian image.

## Decision

The system startup files run. `.zprofile` owns PATH: user dirs, Homebrew (`brew shellenv`, its `opt/` dirs) and the
Android SDK, prepended after `path_helper`. `.zshrc` keeps fpath, cdpath, manpath and everything interactive.

`NO_GLOBAL_RCS` with PATH in `.zshenv` (reading `/etc/paths` by hand) lost: it keeps zsh off the documented path,
leaves installers' `.zprofile` lines dead, and puts PATH work into every `zsh -c`.

What the system files set is overridden or accepted on purpose:

- `HISTFILE` is assigned outright in `env.zsh` (`$XDG_STATE_HOME/zsh/history`); zim's `environment` module sets the
  sizes after `/etc/zshrc`.
- The line editor is chosen with `bindkey -v`: `/etc/zshrc`'s `bindkey` calls load zle before `EDITOR` is set, so
  zsh's "EDITOR contains vi" inference no longer works.
- `.zlogin` drops PATH repeats keeping each dir's last place, because an installer's appended `export PATH=...`
  skips `typeset -U path`.
- Accepted from `/etc/zshrc`: `disable log` and `COMBINING_CHARS`. p10k and zim override its `PS1` and key bindings.

## Consequences

- `zsh -lc` and `zsh -lic` have the same PATH, Homebrew first; IDEs and agents see the real environment.
- A non-login shell (`zsh -ic`, `zsh -c`) inherits PATH from its parent and builds none. `.zprofile` exports
  `DOTS_ZPROFILE=1` for that: an interactive non-login shell with no login ancestor (a Linux desktop terminal under an
  X11 session that reads only `~/.profile`, `docker exec … zsh`) sources `.zprofile` itself, once. A bare `zsh -c`
  still builds none.
- The zim-mise cache (`zim::mise_cache`) no longer keeps the PATH `mise activate` froze into its first line
  (`export PATH=` or `export __MISE_ORIG_PATH=`). Kept, it handed one shell's PATH to every later shell, so the Debian
  image, which builds the cache once, never saw `.zprofile`'s PATH.
- `zsh -lc` costs about 4 ms more (it builds PATH); interactive startup measured no slower.
- Lines appended to `~/.zprofile` (a link to `config/zsh/.zprofile`) take effect, and land in the repo for review.
- Parity dumps (`script/zsh-verify.sh parity`) and `test/integration/bootstrap/zsh-startup.spec.ts` show any later
  change in what the system files do.
