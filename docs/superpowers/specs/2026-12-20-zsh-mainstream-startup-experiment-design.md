# Zsh mainstream startup experiment — design

Status: approved · 2026-12-20 · size: small change (short design)

## Intent

Apps keep asking for a "more robust" `.zprofile`. Today `.zshenv` sets `NO_GLOBAL_RCS` (since e5211fd6, to keep
macOS's `/etc/zprofile` `path_helper` from reordering PATH and `/etc` files from calling compinit), and PATH plus
Homebrew are built only in `.zshrc` (`env::paths`, `env::homebrew`). Measured on 2026-12-20, a login non-interactive
shell (`env -i HOME=$HOME zsh -lc`) has no `/opt/homebrew/bin`, `/usr/sbin` or `/sbin`: `path_helper` is skipped and
nothing replaces it. That is the likely root of the apps' complaints.

The research split into two camps (see the conversation sources: Homebrew installer and discussion #1127, Mac Install
Guide, prezto, thoughtbot vs chancez/dotfiles, jimeh, Serubin #136). This experiment applies the **mainstream** one —
global rc files on, PATH and Homebrew in `.zprofile` — and decides on evidence whether to adopt it.

## Goals

- Apply the mainstream layout on a branch in an isolated worktree, without touching live shells or history.
- Validate it against a baseline from `main` with `script/zsh-verify.sh`, extended to the shells apps start.
- End with a recorded decision: adopt (merge + ADR) or reject (findings in this spec, fall back to "keep
  `NO_GLOBAL_RCS` and replicate `path_helper` in `.zshenv`").
- Move the history to the XDG state location the Arch wiki's XDG guide gives, `$XDG_STATE_HOME/zsh/history`
  (`~/.local/state/zsh/history`), merging the three existing history files into it. Kept whether or not the layout is
  adopted.
- Rewrite every comment in the zsh startup files so each setting says what it does and why, for future reference.
  Kept whether or not the layout is adopted.

## Non-goals

- `.zprofile.local` or any other override file: installers append to `.zprofile` itself (owner's decision).
- Removing the `fc -R`/`fc -W` history hooks, deleting `.zlogin`/`.zlogout`.
- Terminals other than Ghostty and the VS Code terminal.

## Anti-goals

- Losing history: no event from the three existing files may be missing after the move; `HISTSIZE`/`SAVEHIST`
  keep today's values (20000/10000, set by zim's `environment` module); `HISTFILE` is `$XDG_STATE_HOME/zsh/history` in every interactive shell.
- A comment rewrite that changes behaviour: the comment-only commit must leave `zsh-verify.sh parity` identical.
- Brew losing to system binaries (`/usr/bin/git` ahead of `/opt/homebrew/bin/git`) in any shell kind.
- A slower interactive start than the baseline by more than ~10 ms (`zsh -lic`).

## Constraints

- `~/.zprofile` and `~/.zshrc` are linked into `config/zsh/` by `mise bootstrap`
  (`config/mise/conf.d/dotfiles.toml`, the owner's uncommitted change), so installers writing to `$HOME` land in the
  repo file. zsh itself reads `$ZDOTDIR/.zprofile` (`ZDOTDIR=~/.config/zsh` from `~/.profile`); both are the same file.
- Test shells must not touch the real history (`HISTFILE=/dev/null`, as the harness already does).
- Quality gate per `AGENTS.md`, including the Debian image (`mise run build` + `mise run test`), since `/etc/zsh/*`
  files on Debian start running too.

## History location

Today `~/.profile` exports `HISTFILE=$HOME/.local/share/zsh/.zsh_history`. Being exported, it reaches bash too, and
nothing in `config/bash/` sets bash's own, so a login bash writes plain lines into zsh's extended-history file. Other
history files: `config/zsh/.zsh_history` (25 KB, last written 2026-12-03, from when `/etc/zshrc`'s
`${ZDOTDIR:-$HOME}/.zsh_history` applied; gitignored but inside the repo) and `~/.zsh_history` (244 B, 2026-11-06).
The live file is 1.9 KB, so most history sits in the stray file.

- `HISTFILE="$XDG_STATE_HOME/zsh/history"` is set in `.zshrc` (`env::options`), not exported, and after `/etc/zshrc`.
  Remove the `HISTFILE` and `ZSH_DATA_DIR` exports from `.profile`.
- `mise bootstrap` creates `~/.local/state/zsh` (`config/mise/conf.d/bootstrap.toml`, replacing
  `~/.local/share/zsh`); `.profile` drops its per-shell `mkdir -p` of that folder.
- Restic backs up `~/.local/state/zsh` (`config/restic/backup.toml`, replacing `~/.local/share/zsh`).
- Migration, once at cutover: back up all three files, merge them oldest first into the new file with zsh itself
  (`fc -R` each, `fc -W`, with `extended_history` and `hist_ignore_all_dups`), check the event count, then remove the
  stray `config/zsh/.zsh_history` and `~/.zsh_history`. Terminals still open keep writing to the old file until
  restarted, so the merge is run once more after every terminal has restarted (dedupe makes it repeatable); the old
  file is kept as a backup for a week.

## Comment rewrite

Covers `config/zsh/.zshenv`, `.zprofile`, `.zshrc`, `.zimrc`, `.zlogin`, `.zlogout`, `opt/rc.d/*.zsh` and the zsh
part of `config/.profile`.

- Each file opens with when zsh reads it, as `zsh(1)` STARTUP/SHUTDOWN FILES states, and what belongs in it.
- Each setting (option, export, zstyle, zmodule) gets one comment: what it does and why it is set here, linking the
  zsh manual section or upstream doc where one exists.
- Wrong comments are corrected, not kept. Examples found: the `hist_*` options all claim "`history -c` will remove…";
  `auto_resume` is described as resuming jobs after the shell closes; `sh_file_expansion` shows a ksh glob;
  `.zshenv` still says "PREVENT COMPIINIT" and has stray `# }` closers.
- Comments never restate the owner's chosen values; they say what the setting controls.

## Approaches

1. **Worktree + `zsh-verify.sh` baseline/parity (picked).** Baseline from `main`, change on a branch in a worktree,
   point the harness's `ZDOTDIR` at the worktree. Live shells untouched; one manual test window via
   `ZDOTDIR=<worktree>/config/zsh zsh -l`. Merge only if it passes.
2. Runtime switch in `.zshenv` (`DOTS_GLOBAL_RCS=1`) for a multi-day A/B: real usage, but two startup paths to keep
   and remove later.
3. Change `main` directly, revert if worse: cheapest, exposes every terminal and the history at once.

The owner picked 1: evidence without risk.

## The change under test

- `.zshenv`: drop `setopt NO_GLOBAL_RCS` (keep `skip_global_compinit=1`). Everything else unchanged.
- `.zprofile`: owns PATH and Homebrew, run after `/etc/zprofile`'s `path_helper`:
  `typeset -U path`, `eval "$(/opt/homebrew/bin/brew shellenv)"` (mainstream form, guarded by `-x`), the
  `HOMEBREW_*` exports and extra brew `opt` dirs from `env::homebrew`, the user dirs from `env::paths`
  (`~/.local/bin`, npm, pnpm, go, cargo, turso), and Android SDK.
- `.zshrc` / `opt/rc.d`: `env::paths` keeps only `fpath`/`cdpath`/`manpath`; `env::homebrew` and `plug::android` go.
- Re-assert what `/etc/zshrc` now overrides: `HISTFILE` (it sets `${ZDOTDIR:-$HOME}/.zsh_history`; the new value comes
  from the history change above, assigned outright). `HISTSIZE`/`SAVEHIST`: zim's `environment` module assigns
  20000/10000 after both `/etc/zshrc` (2000/1000) and `env::options`, so it wins; `env.zsh`'s `${VAR:-10000}` lines
  are dead and go.
- Accepted from `/etc/zshrc`: `disable log` (fixes `log` shadowing `/usr/bin/log`), `COMBINING_CHARS`. Its `PS1` and
  key bindings are expected to be overridden by p10k and zim; parity shows whether they are.

## Validation

Three layers, all required before any merge. Tests assert behaviour (p10k drew the prompt, a git segment appears),
never the owner's chosen segments, colours or theme values.

### Layer 1: the existing Bun zsh specs run against the worktree

`test/integration/bootstrap/support/interactive-zsh.ts` hardcodes `ZDOTDIR=$HOME/.config/zsh` and starts `zsh -ic`
(non-login). Under the mainstream layout a bare non-login shell never reads `.zprofile`, so the fzf/eza/zoxide specs
would fail for the wrong reason, and the helper cannot target the worktree.

- The helper takes its `ZDOTDIR` from an env var (default unchanged) and gains a `login` option; specs that model a
  terminal tab use it, matching Ghostty, which starts login shells.
- The zsh specs (`zsh-completion`, `zsh-navigation`, `theme`, `warn-highlight`, `zim-mise-cache`, `xc-completion`)
  pass against `main` and against the worktree.

### Layer 2: `script/zsh-verify.sh` compares more

- New modes `lc` (login, non-interactive: how IDEs and agents resolve env) and `c`, each run twice: bare (`env -i`)
  and with a launchd-like inherited `PATH=/usr/bin:/bin:/usr/sbin:/sbin`.
- Startup stderr/stdout captured per mode into its own file instead of `/dev/null`; it must be empty (catches zim's
  "completion was already initialized", p10k's console-output warning, `/etc/zshrc` errors).
- Dump adds: `zstyle -L`; `HISTFILE HISTSIZE SAVEHIST`; loaded zim modules; compinit ran once and `_comps` is non-empty
  with `git`, `mise` and `xc` present; p10k active (`p10k` function and its hooks, `PROMPT` is not `/etc/zshrc`'s
  `PS1="%n@%m %1~ %# "`).

### Layer 3: new permanent spec `test/integration/bootstrap/zsh-prompt.spec.ts`

A login interactive zsh in a PTY, waiting for the first prompt, colour codes stripped:

- p10k drew the prompt, not `/etc/zshrc`'s `PS1`; inside a git repo it shows the branch.
- The instant-prompt cache file exists and is used; nothing was printed during startup.
- compinit ran once and a zim-provided (`git`) and a lazy-completion (`xc`) completion are registered; real Tab is
  Lig's (`zsh-completion.spec.ts`), so it is not pressed.

### Pass criteria

1. `lc`, `lic`: `/opt/homebrew/bin` ahead of `/usr/bin`; user dirs and Android present; no duplicates.
2. `ic`, `c`: recorded, not gated (mainstream accepts that non-login shells inherit PATH); the inherited-PATH run
   must still reach brew when the parent was a login shell.
3. `lic`/`ic` parity diffs are limited to the expected ones above; any other diff is explained or fixed.
4. History variables match the anti-goals in every interactive mode; bash no longer inherits `HISTFILE`; after the
   migration the new file holds every distinct event from the three old ones.
5. `mise run zsh:bench`: `zsh -lic` within ~10 ms of baseline; `zsh -c` cost recorded.
6. Installer simulation: appending Homebrew's line to `~/.zprofile` lands in `config/zsh/.zprofile` and leaves PATH
   unchanged (no duplicates).
7. Layers 1 and 3 green on the worktree; layer 2 startup-output files empty in every mode.
8. Gates green: `mise run test:specs`, `hk check --all`, `mise run zsh:verify`, Debian image build + test.
9. Manual: one Ghostty window and one VS Code terminal on the worktree `ZDOTDIR` behave normally.

## Left to the builder

Exact harness flags and output layout, ordering inside `.zprofile`, whether the `opt/` brew dirs stay in `.zprofile`
or move to `.zshrc`, and the wording of the ADR or rejection note.
