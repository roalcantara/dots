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

## Results

Run on 2026-12-20, macOS, zsh 5.9 from Homebrew, against branch `exp/zsh-mainstream-startup` (worktree `ZDOTDIR`, a
copy of zim in `~/.cache/dots-zsh-experiment/zim`). The baseline is the same branch just before the layout change
(546d1528), so the comparison isolates the move itself. The live zim `init.zsh` was never rebuilt (mtime unchanged).

**Decision:** adopted ([ADR 0005](../../adr/0005-zsh-startup-global-rc-files.md)).

### Criteria

| # | Criterion | Result |
| --- | --- | --- |
| 1 | `lc`, `lic`: brew ahead of `/usr/bin`, user dirs and Android present, no duplicates | **Pass.** `zsh -lc` gained brew, the brew `opt/` dirs and the user dirs it lacked before (it had none: the core fix). |
| 2 | `ic`, `c` recorded; inherited PATH under a login parent reaches brew | **Pass.** `-c` parity identical. `-ic` under `env -i` loses brew and everything found through it (mise, fnox, nvim, the bat/eza aliases): expected, a non-login shell inherits PATH. Under a login parent it has brew (spec test). |
| 3 | `lic`/`ic` diffs only the expected ones | **Pass after one fix.** Parity found the keymap flipped from vi to emacs: `/etc/zshrc`'s `bindkey` calls load zle before `env::editor` sets `EDITOR`, so zsh's "EDITOR contains vi" inference saw nothing. Fixed with an explicit `bindkey -v` (e05eb6dc). What remains in `lic`: `noglobalrcs` and `plug::android` gone, PATH gains `/usr/sbin`, `/sbin` and the cryptex dirs from `path_helper`, and the Android SDK dirs move to the front. `/etc/zshrc`'s `PS1`, `HISTFILE`, sizes and key bindings are all overridden. |
| 4 | History variables; bash no `HISTFILE` | **Pass** (tests). The merge of the old files happens in the cutover (Task 9). |
| 5 | `zsh -lic` within ~10 ms of baseline | **Pass, faster.** See timings. |
| 6 | An installer's appended line leaves PATH unchanged | **Pass after one fix.** Homebrew's `eval "$(brew shellenv)"` assigns the `PATH` string, which skips `typeset -U path`: `/opt/homebrew/{bin,sbin}` appeared twice and jumped ahead of the `opt/` dirs. `.zlogin` now drops repeats keeping each dir's last place (6a8cf314), so PATH is identical with and without the line (spec test). `~/.zprofile` and `~/.zshrc` links are not applied on this machine yet (`dotfiles.toml` is uncommitted on `main`). |
| 7 | Layers 1 and 3 green; startup output empty | **Pass.** 59 zsh specs green; every `.startup` file empty in all six modes. |
| 8 | Gates | `hk check --all`, `mise doctor project` (7/7), BDD (1/1), domains backup 26, agents 82, hooks 4, blog 81: green. bootstrap 406/411 and bin 401/415: the failures are the known ones that also fail on `main` or only in a worktree (README quick reference, rm safety net, 3 theme paths, 14 usage completions). Debian image `dots:debian-zsh-mainstream` built and tested: doctor 4 passed, 3 skipped (macOS-only), 0 failed; `container-tools` confirms the Brewfile group resolves on PATH in a login zsh under `/etc/zsh/zprofile`. |
| 9 | Manual Ghostty and VS Code terminal | **Pass.** The owner found both normal. The history was empty, as expected: the new `HISTFILE` starts empty until the cutover merges the old files. |

### Timings (hyperfine, 25 runs, mean)

| Shell | Before | After |
| --- | --- | --- |
| `zsh -c` | 12.3 ms | 8.2 ms |
| `zsh -lc` | 16.3 ms | 20.4 ms |
| `zsh -ic` | 157.0 ms | 127.3 ms |
| `zsh -lic` (plain) | 165.2 ms | 143.4 ms |
| `zsh -lic` (Ghostty) | 175.2 ms | 144.3 ms |
| `zsh -lic` (VS Code) | 167.3 ms | 148.0 ms |

`-lc` costs ~4 ms more because it now builds the full PATH (`path_helper` plus `brew shellenv`), which it previously
skipped and got wrong. Interactive shells measured ~20–30 ms faster, but the cause is not isolated: `brew shellenv`
runs once per `-lic` shell before and after, and the two runs were minutes apart on a working machine. Read it as "no
slower". The `-ic` row is not like for like: a bare `env -i` shell no longer finds mise or fnox.
