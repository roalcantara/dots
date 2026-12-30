# Bootstrap

`install` logs the run, gets its own pinned `mise`, unlocks `sudo`, signs in to GitHub (desktop), and hands over to
`mise bootstrap --from … --config-dir config/mise`; `mise bootstrap` applies everything else. Day-to-day setup and
backup go through one global front door: `mise run dots`. This page is the single source for what that run does, how
the pieces fit, and how to run or debug a single step.

## Overview

`install` sets up macOS, Debian/Ubuntu, and Arch/Omarchy in one native `mise bootstrap --from` run: it tees output to
`~/.local/state/dots/logs/latest.log`, downloads its own pinned `mise` into `~/.local/bin` (matching `min_version` in
`config/mise/config.toml`, never relying on a system `mise`), unlocks `sudo` once on the terminal and refreshes the
ticket until exit, signs `gh` in to GitHub on `desktop` with a run-scoped credential helper, and runs
`mise bootstrap --from … --from-dir ~/.local/share/dots --config-dir config/mise -E <profile> --save-env --yes`
(adding `--force-dotfiles`, `--update` except on Omarchy, and `--skip user,services` for `container`). Last, it
uninstalls a Homebrew `mise` left by older Brewfiles (then reinstalls the dots git hooks, which call mise by path, and
names `hk install --mise --legacy --force-local` for other repos), removes the old history-watcher drop-in, and ends a good run with
`install: done` and the log's path. While the session's shell is not zsh yet, it says to log in again; on Omarchy, with a terminal, it first asks
"Log out now?" with `gum`, as the reboot stop asks to reboot (yes runs `omarchy-system logout`).

mise clones/updates the repo, links `~/.config/mise` to `config/mise/`, and runs every phase below. Each
`config/mise/conf.d/` file has one job:

| File | Job |
| --- | --- |
| `vars.yaml` | Hard-coded bootstrap values (`dots_dir`, `dots_history`), loaded into `{{ vars.* }}` without exporting |
| `bootstrap.toml` | Machine setup: directories, system files, login shell, the phase hooks, and `vars.yaml` loading |
| `agents.toml` | Subagents generated for Claude Code, OpenCode, Codex and Antigravity from `config/agents/agents` ([`AGENTS-SETUP.md`](AGENTS-SETUP.md)) |
| `dotfiles.toml` | Symlinks (`[dotfile_groups.config]` for `~/.config/<name>`, plus plain `[dotfiles]` entries outside it) |
| `macos.toml` | macOS preferences, Touch ID sudo, login items, and LaunchAgents (including yabai and borders) |
| `system.toml` | Linux system packages needed before Homebrew; unprefixed keys let mise pick the distribution's package manager (apt, pacman, …) |
| `tasks.toml` | Every bootstrap task, declared once: the `mise run dots` front door (`setup`, `backup`), the parts table `dots setup` runs (`vars.dots_setup_parts`), the final `bootstrap` task, the `bootstrap_step` template, and the `mise doctor` checks |

Declarative parts (directories, files, packages, dotfiles, settings) come from those TOML files; each hook and the
global `bootstrap` task call `mise run dots setup` with the parts of their phase:

```mermaid
flowchart TD
  install[install] --> bootstrap["mise bootstrap --from"]
  bootstrap --> pre["system files<br/>(pre-packages)"]
  pre --> prePkg["pre-packages hook<br/>dots setup apt omarchy age ssh-layout"]
  prePkg --> pkgs[system packages]
  pkgs --> pp["post-packages hook<br/>dots setup brew yabai"]
  pp --> files[system files]
  files --> preD["pre-dotfiles hook<br/>dots setup app-files history"]
  preD --> dots[dotfiles]
  dots --> postD["post-dotfiles hook<br/>dots setup vscode bat lig"]
  postD --> defs[system defaults]
  defs --> login[login items]
  login --> postDef["post-defaults hook<br/>dots setup macos swiftbar"]
  postDef --> launchd[launchd agents]
  launchd --> shell[login shell]
  shell --> tools[tools]
  tools --> final["bootstrap task<br/>dots setup trust git shell bin docker secrets tiling ai nvim"]
```

The front door, the parts table, `[tasks.bootstrap]`, the step template and the doctor checks live in
[`config/mise/conf.d/tasks.toml`](../config/mise/conf.d/tasks.toml); the hooks live in
[`config/mise/conf.d/bootstrap.toml`](../config/mise/conf.d/bootstrap.toml), and the hidden step file tasks under
[`.mise/tasks/bootstrap/`](../.mise/tasks/bootstrap).

## Rationale

- **One front door.** `mise run dots --help` lists only what dots can do: `dots setup` and `dots backup`.
  Their parts and actions are positional arguments with a `complete` list, so Tab shows
  each with its help from the first keystroke (`choices` would show bare names, and flags only after `--`); the
  task's script (for backup actions, `backup.ts`) rejects an unknown name with exit 2. Every step task
  (`bootstrap:<area>:<step>`) is hidden (`hide = true`), so `mise tasks ls` stays clean while
  `mise tasks ls --hidden` lists every step.
- **One parts table.** `vars.dots_setup_parts` in `tasks.toml` lists each part once (`name|help|steps`, in run order).
  `dots setup` renders its Tab list, its name check and its run order from it, so a part is added, renamed or
  reordered in one line. mise vars hold only strings (`[vars]` rejects a list of tables, and a vars YAML file must
  hold plain strings), hence the `|`-separated lines; a help text must not contain `|`.
- **Declarative first.** Directories, system files, packages, links and macOS preferences are declared in TOML under
  `config/mise/`; `mise bootstrap` diffs and applies them. Shell only does what the schema cannot: cloning, building,
  talking to Keychain, loading a scripting addition.
- **Thin hooks that name what they set up.** Each `bootstrap.hooks.<phase>` hook is
  `run = "{{ vars.dots_setup }} --no-remind <part>..."`, which forwards the selected profiles from `mise_env` as
  `--profile <name>` flags and runs `mise run dots setup` (skipping the Brewfile reminder until `[tasks.bootstrap]`
  runs last). There is exactly one hook per phase, all in `config/mise/conf.d/bootstrap.toml`.
- **File tasks, not TOML strings.** Every step is an executable bash file with `#MISE hide=true`,
  `#MISE extends="bootstrap_step"` (shared `--profile` flag backed by `DOTS_PROFILE`), and `#MISE description`. That
  gives linting (shellcheck, shfmt), a per-step spec, direct `mise run bootstrap:<area>:<step>`, and the task features
  (`skip_if`, `sources`, `raw`). The shared preamble (paths, profile validation, guards, `warn`, logging) is
  [`.mise/tasks/bootstrap/_lib.sh`](../.mise/tasks/bootstrap/_lib.sh).
- **`skip_if` over `outputs`.** Most bootstrap state is not a file mise can stat: a Keychain item, a running yabai,
  brew's installed set. A cheap idempotent check is the honest up-to-date test; `sources`/`outputs` are used only
  where a real file is the state (JankyBorders' `.rev`, Neovim's `lazy-lock.json`).
- **Soft failures keep their meaning.** A step that only warns (a failed optional package, an unavailable theme
  cache) calls `warn` and exits 0, so later steps still run. `DOTS_STRICT` or `CI` turns the same warning into exit 1.
  Hard failures (the Brewfile's core group, a missing prerequisite) stop the phase.

Decisions live in [`docs/adr/`](adr/README.md); this page records the mechanics.

## Profiles

The profile is a validated `--profile` flag (`desktop`, `container`). `dots setup` accepts repeatable
`--profile` flags or a comma list (`DOTS_PROFILE=desktop,container`), exits 2 on unknown names, and when neither
`--profile` nor `DOTS_PROFILE` is given uses this run's filtered `mise_env` (`miserc.local.toml` / `-E`), else
`desktop`. `mise bootstrap -E <profile> --save-env` records it in `config/mise/miserc.local.toml` (through the `~/.config/mise`
link created by `--from … --config-dir config/mise`); `mise bootstrap -E <profile>` alone overrides it for one run.
Steps check `has_profile`, which validates `usage_profile` and matches whole names (`desk` does not match `desktop`).

| Profile | What runs |
| --- | --- |
| `container` | Git filters, the Brewfile's `container` tier, links, the login shell. No desktop steps, no hooks beyond the hand-overs. |
| `desktop` | The above, plus the Brewfile's `desktop` tier, git hooks, gopass, SSH, tiling, models and Neovim. |

The Brewfile's last tier (development tools, linters) and the agent skills are never installed by the bootstrap.
`mise run dots finish` installs both: `bootstrap:brew:rest` (the whole Brewfile, no `HOMEBREW_DOTS_PROFILE`), the parts
in `vars.dots_finish_parts` (steps that skip quietly while their tool is missing, or only warn), then
`mise run skills:restore`. It goes on after a failure, names what failed and exits 1. Everything only adds what is
missing, so it is safe to repeat. `install` and the reminder name it until it succeeds once
(`~/.local/state/dots/finished`).

## Steps

`mise run dots setup [part]...` runs the parts given (or all 22 when none is given) in this fixed order, whatever
order you type them in; `mise run dots setup` then Tab lists each part with its help. It ends with
`bootstrap:brew:remind` once per manual run (and once at the end of `mise bootstrap`, via
`[tasks.bootstrap]`; the five earlier hooks pass `--no-remind`). The table tells you each part, what each step
does, when it skips, and whether it can ask for input.

| Part | Task | Phase | Platform / profile | What it does | Up-to-date check | May prompt |
| --- | --- | --- | --- | --- | --- | --- |
| `apt` | `bootstrap:apt:noninteractive` | pre-packages | Linux with apt | Writes `/etc/apt/apt.conf.d/90dots-noninteractive` so unattended dpkg never prompts on changed config files | `skip_if`: `apt-get` missing | no |
| `omarchy` | `bootstrap:omarchy:update` | pre-packages | Omarchy (Linux) | Runs `omarchy update -y` only when a system package is missing, and stops with a reboot-and-continue message if a reboot is needed | `skip_if`: `omarchy` missing; skips update when no package is missing | no |
| `age` | `bootstrap:age:key` | pre-packages | desktop | Prompts once on `/dev/tty` (or reads `DOTS_AGE_KEY`) when `config/age/keys.txt` is missing, writes it `0600`, and links `~/.config/age` | `config/age/keys.txt` non-empty | yes (once, when missing) |
| `ssh-layout` | `bootstrap:ssh:layout` | pre-packages | all | Renames a real `~/.config/ssh` into `~/.ssh` when `~/.ssh` links to it (the old layout): the system files phase refuses a symlinked `~/.ssh` and runs before the pre-dotfiles hook | `~/.ssh` is not a link to `~/.config/ssh` | no |
| `brew` | `bootstrap:brew:install` | post-packages | all, when brew is missing | Installs Homebrew | `skip_if`: any brew on PATH or in a prefix | yes (sudo) |
| `brew` | `bootstrap:brew:config-link` | post-packages | all | Links `~/.config/homebrew` into the repo for brew's trust store | `skip_if`: the path exists | no |
| `brew` | `bootstrap:brew:bundle` | post-packages | all | Installs the Brewfile: the core group is fatal, the rest warns and records `brew-bundle.failed` | — (brew is idempotent) | no |
| `yabai` | `bootstrap:yabai:yb-link` | post-packages | macOS | Links `~/.local/bin/yb` to the yb the Brewfile built (`$CARGO_HOME/bin/yb`), never replacing a real file | — (idempotent) | no |
| `yabai` | `bootstrap:yabai:scripting-addition` | post-packages | macOS | `yb sa`: sudoers rule and boot argument | — | no |
| `app-files` | `bootstrap:dotfiles:move-aside` | pre-dotfiles | all | Makes `~/.agents/commands` a real folder; copies a pre-clone `~/.config/gh/hosts.yml` into `config/gh` (`0600`) and moves real `~/.config/gh` aside; moves real `~/.bashrc`, `~/.profile`, `~/.zshenv`, `~/.gnupg`, and `~/.ssh` (all but `authorized_keys`, so SSH logins keep working) until the history is connected (after that, or when `mise dot status` cannot say, `~/.ssh` is the tracked folder; a `~/.ssh` link to a real `~/.config/ssh`, the old layout, is renamed into place) (and on Linux `~/.config/{nvim,ghostty,git}`) to `~/.local/state/dots/pre-install-<timestamp>/`; on desktops, moves real VS Code settings/keybindings/snippets aside, dated, and on macOS `~/.config/karabiner`; on Omarchy, creates the `skip-vscode-theme-changes` toggle so Omarchy's theme switch never edits the linked `settings.json` | — | no |
| `history` | `bootstrap:history:restore` | pre-dotfiles | desktop | After `app-files` (the history's setup needs `~/.agents/commands`): connects `dots-history` (`fetch-only`), runs `mise dot pull`, then enables `sync`; a history this machine saved before it was ever connected moves to `~/.local/state/dots/pre-install-<timestamp>/mise-history`. Inside `mise bootstrap` it only defers: `install` runs `dots setup history secrets` after the run, also after a failed one once `~/.gnupg` is linked | `mise dot status` lists the history URL in `sync` mode | no |
| `vscode` | `bootstrap:vscode:install`, `bootstrap:vscode:settings-sync` | post-dotfiles | desktop | On Linux, installs the native VS Code (`visual-studio-code-bin` through `omarchy-pkg-add-curated`), writes `~/.vscode/argv.json` when missing, adds `--force-user-env` to `~/.config/code-flags.conf`, turns VS Code's hardware acceleration off in `argv.json` in a virtual machine, and replaces a Flathub VS Code (its extensions move over; its data stays); then turns Settings Sync off for settings, keybindings and snippets | — | no |
| `bat` | `bootstrap:bat:cache` | post-dotfiles | all with bat | Builds bat's theme cache | — | no |
| `lig` | `bootstrap:lig:zsh` | post-dotfiles | all with Lig | `mise run zsh:lig` | — | no |
| `macos` | `bootstrap:macos:activate` | post-defaults | macOS | Screenshots folder, `duti`, the Spotlight hotkey, restart Dock/Finder/SystemUIServer | — (runs every time, never fails) | no |
| `swiftbar` | `bootstrap:macos:swiftbar` | post-defaults | macOS | Points SwiftBar at `~/.config/swiftbar/plugins` | — | no |
| `trust` | `bootstrap:mise:trust` | `bootstrap` task | all | Runs `mise trust -q <DOTS_DIR>/config` so later shells trust `~/.config/mise` through the link (`--from` trusts only the run) | — (idempotent) | no |
| `git` | `bootstrap:git:filters` | `bootstrap` task | all | `mise run setup:git:filters` | — | no |
| `git` | `bootstrap:git:home-config` | `bootstrap` task | all | Warns when a real `~/.gitconfig` overrides the dots git config | — | no |
| `git` | `bootstrap:git:hooks` | `bootstrap` task | desktop | `mise run setup:hooks` | — | no |
| `shell` | `bootstrap:zsh:warm-caches` | `bootstrap` task | all | `zsh -ic 'exit'` to build the shell caches | — | no |
| `bin` | `bootstrap:bin:deps` | `bootstrap` task | desktop | Installs `config/bin`'s Bun modules (`mise run -C config/bin deps`) | — (frozen lockfile) | no |
| `docker` | `bootstrap:docker:group` | `bootstrap` task | desktop, Linux | Adds the user to the `docker` group the docker package created (`sudo -n usermod -aG docker`), so docker runs without `sudo` from the next login (until then, `newgrp docker`); warns when sudo would prompt | the user is listed in `/etc/group`'s `docker` line, or there is no `docker` group | no |
| `secrets` | `bootstrap:gopass:store` | `bootstrap` task | desktop | Clones `pass-store` once the age identity is there | `skip_if`: `password-store/.git` exists | no |
| `secrets` | `bootstrap:gopass:keyring` | `bootstrap` task | desktop | Warns when the keyring still uses a passphrase or an identity file is missing | — | no |
| `secrets` | `bootstrap:gopass:pass-link` | `bootstrap` task | desktop | Links `~/.local/bin/pass` to gopass, never replacing a real `pass` | — (idempotent) | no |
| `secrets` | `bootstrap:ssh:keychain` | `bootstrap` task | desktop, macOS | Loads the GitHub signing key from Keychain, or stores it there | — | yes (SSH passphrase, once) |
| `secrets` | `bootstrap:ssh:agent` | `bootstrap` task | desktop, Linux | Starts one SSH agent from its systemd user socket (GNOME Keyring's `gcr-ssh-agent` when installed, else OpenSSH's), stops the other, links `~/.ssh/agent` to it (every login gets `SSH_AUTH_SOCK=~/.ssh/agent` from `~/.config/environment.d/50-dots-ssh-agent.conf`, a Linux system file in `bootstrap.toml`), and loads the GitHub signing key when the agent lacks it | the socket enabled and active, the link in place, the key's fingerprint in `ssh-add -l` | yes (SSH passphrase, once; gcr asks in a dialog) |
| `tiling` | `bootstrap:tiling:checks` | `bootstrap` task | desktop, macOS | Clones the kb Raycast extension, links its commands as `~/.agents/commands/kb`, and prints SIP/yabai hints | — (idempotent) | no |
| `tiling` | `bootstrap:borders:build` | `bootstrap` task | desktop, macOS | Builds JankyBorders at the pinned commit and restarts its service | `skip_if`: `.rev` matches the pin | no |
| `ai` | `bootstrap:omlx:models` | `bootstrap` task | desktop, macOS with oMLX | Downloads only the missing models | per-model `config.json` | no |
| `nvim` | `bootstrap:nvim:providers` | `bootstrap` task | desktop | Installs the npm and gem Neovim providers when missing | per-provider check | no |
| `nvim` | `bootstrap:nvim:plugins` | `bootstrap` task | desktop | `nvim --headless "+Lazy! restore"` | `sources`: `config/nvim/lazy-lock.json` | no |
| _(always last)_ | `bootstrap:brew:remind` | `bootstrap` task | all | Repeats the `brew-bundle.failed` warning | — | no |

Tiling is covered by `bootstrap:yabai:yb-link`, `bootstrap:yabai:scripting-addition`, `bootstrap:borders:build`, and the LaunchAgents in
`config/mise/conf.d/macos.toml` (packages, links, the fn key, the SwiftBar login item); [`docs/TILING.md`](TILING.md)
has the manual steps that follow.

## Recipes

```sh
# Front door help
mise run dots --help
mise run dots setup --help
mise run dots backup --help

# Run one or more setup parts (always in fixed order, followed by brew:remind)
mise run dots setup brew yabai
mise run dots setup git shell --profile desktop
mise run dots setup --dry-run

# Run a single hidden step by hand (inherits --profile default desktop, or DOTS_PROFILE)
mise run bootstrap:brew:bundle --profile container
mise run --force bootstrap:bat:cache
mise tasks ls --hidden | grep bootstrap:

# Everything in the Brewfile, beyond the bootstrap's tiers
brew bundle install --no-upgrade

# Backups and reinstall audit (details in docs/REINSTALL.md)
mise run dots backup backup
mise run dots backup restore --include Work --dry-run
mise run dots backup audit --stdout

# Preview without changing anything
mise bootstrap status             # what differs from the config
mise bootstrap status --missing   # exit 1 when anything differs
mise bootstrap plan               # what applying would change
mise bootstrap --dry-run          # the full run, including every hook

# Finish part of a bootstrap from a terminal (interactive steps skipped earlier)
mise bootstrap --only files,macos-defaults,macos-launchd-agents,task
mise bootstrap --skip dotfiles

# Checks
mise run mise:diagnostics         # LSP diagnostics over every mise config file
mise doctor project               # project checks, including the mise diagnostics

# macOS preferences (details in docs/MACOS.md)
mise bootstrap macos defaults apply --dry-run
mise bootstrap macos defaults apply
mise bootstrap macos defaults status --missing

# Secrets history
mise run dots setup history secrets # connect dots-history fetch-only, pull, enable sync, then the key steps
mise dot status                     # the connected history origin, its mode and any conflicts
```

**Rerunning install.** If `install` stops partway through, read `~/.local/state/dots/logs/latest.log`, fix the cause,
and run `bash ~/.local/share/dots/install` (or the one-liner again). On Omarchy, if `bootstrap:omarchy:update` detects
a pending reboot, reboot and continue with `bash ~/.local/share/dots/install`. No manual cleanup is needed: a rerun
keeps the age key, the GitHub login, the connected history, and any moved-aside files
(`~/.local/state/dots/pre-install-*`). `DOTS_BRANCH` switches an existing checkout to that branch and fast-forwards
it; unset, the checkout stays on its current branch and is fast-forwarded. Mise's `--update` (`?ref=<branch>`) does
this everywhere but Omarchy, where `install`'s `# omarchy-checkout:` block does it (`--update` is omitted there). A
checkout with local changes, a detached HEAD or local commits is kept as it is.

**Add a step.** Create `.mise/tasks/bootstrap/<area>/<step>.sh` with `#!/usr/bin/env bash`, `#MISE hide=true`,
`#MISE extends="bootstrap_step"`, `#MISE description="…"`, `. "${BASH_SOURCE%/*}/../_lib.sh"`, `set -euo pipefail`,
the profile/platform guard (`has_profile desktop || exit 0`, `is_macos || exit 0`), and `bootstrap_init`. Add it to
its part's steps in `vars.dots_setup_parts` in [`config/mise/conf.d/tasks.toml`](../config/mise/conf.d/tasks.toml) (or add
a line there for a new part). Add a spec under `test/integration/bootstrap/` that calls
`runStep("<area>/<step>.sh", env)`; run `mise tasks ls --hidden | grep bootstrap:` to confirm it is registered.

## Gotchas

- **The config needs mise ≥ 2026.12.16.** `bootstrap.repeat`, `bootstrap.settings.macos.*`, and config-root trust
  behavior do not exist before 2026.12.1, and `--force-dotfiles` deletes without a backup before 2026.12.16;
  `min_version = "2026.12.16"` in `config/mise/config.toml` makes an older
  mise stop with an error instead of silently ignoring fields.
- **Why the only `mise` is `~/.local/bin/mise`.** Distro packages (such as Arch/Omarchy's `/usr/bin/mise`) can lag
  behind `min_version`, and Homebrew's resolves to `Cellar/mise/<version>`, which `brew upgrade` deletes: a service
  mise applies keeps that path ([ADR 0006](adr/0006-standalone-mise.md)). `install` downloads the standalone build to
  `~/.local/bin/mise` as a real file (it replaces a link older installs left), the Brewfile has no `mise`, and
  `install` uninstalls Homebrew's one where it is still installed (zsh puts Homebrew's `bin` first). Update it with
  `mise self-update` (or `mise bootstrap --self-update`); `mise doctor project` (`mise-path`) reports a link, a
  Homebrew `mise`, or a watcher that runs a `Cellar` path.
- **Why `install` still tees and unlocks `sudo`.** `MISE_LOG_FILE` misses task output, so `install` keeps
  `exec > >(tee -a "$DOTS_LOG") 2>&1` to log the whole run. Because mise only lets `sudo` prompt when stderr is a
  terminal, `install` runs `sudo -v </dev/tty` once before `mise bootstrap` and refreshes the ticket in the background
  until exit (without a terminal, it warns and continues). It refreshes a ticket that was already there too, and one a
  later step had to ask for again.
- **Why the Omarchy step sets `OMARCHY_UPDATE_LOGGED=1`.** `omarchy update` re-runs itself in `script` to keep a log.
  That is a new terminal, and a `sudo` ticket counts for one terminal only, so it asked for the password again right
  after `install` did. The variable (Omarchy's own channel switch sets it) keeps the update on this terminal, and the
  step writes `/tmp/omarchy-update.log` itself, because the update checks it for initramfs errors. A reboot drops every
  ticket, so the run after it asks once more.
- **Why the age key is a bootstrap step.** mise has no write-if-missing primitive for a plain file:
  `[bootstrap.secrets]` would prompt on every plain `mise bootstrap`, and `merge = "missing"` requires a structured
  file, while age and SOPS read only the plain identity file (`config/age/keys.txt`). `bootstrap:age:key` asks once
  when missing, writes it `0600`, and links `~/.config/age` before the dotfiles phase.
- **Why history connects `fetch-only` first.** On a fresh machine, `bootstrap:history:restore` runs
  `mise dot origin set <url> --sync fetch-only`, `mise dot pull`, and only after a successful pull switches to
  `--sync sync`. That guarantees a fresh machine never publishes over remote history; when `mise dot status` already
  lists the history URL, the step changes nothing (`mise dot origin` can say nothing is connected when it is).
- **Why `install` restores the history after `mise bootstrap`.** A pull cannot apply inside the run: hooks inherit
  `__MISE_HISTORY_OPERATION`, so `mise dot pull` has no recovery operation of its own ("incoming application requires
  an active recovery operation"), and without it waits on the run's history lock. The step defers there, and
  `install` runs `mise run dots setup history secrets` once the run returns (`distros/desktop-test.sh` proves it).
  It also does after a failed run once the dotfiles phase linked `~/.gnupg`, so one failed optional step does not cost
  the SSH and GPG keys (it did on Omarchy, 2026-12-26, when the Neovim step failed); it skips a reboot stop, keeps
  the first failure's exit status, and prints what to rerun.
- **Why a machine's own history moves aside.** Files in `~/.ssh` before the first run make mise save checkpoints on this
  machine, and it refuses to connect one history to another ("histories are unrelated"), on every rerun. On a machine
  that was never connected, `bootstrap:history:restore` then stops the watcher, moves mise's history folder to
  `~/.local/state/dots/pre-install-<timestamp>/mise-history`, connects, and starts the watcher again. It deletes
  nothing, and keeps the folder when another history is connected or connecting fails for another reason. mise's own
  `mise bootstrap --adopt --replace-history` would make the history repository the global config instead.
- **What keeps the history in sync.** `[bootstrap.services.mise-history]` (`builtin = "history-watch"`, in
  `config/mise/config.toml`) runs `mise dot watch` as a LaunchAgent (macOS) or systemd user unit (Linux): it saves
  tracked files as they change and, in `sync` mode, pushes after a save and fetches on an interval. Containers skip
  it (`--skip user,services`). Check it with `mise bootstrap services status`. mise writes the resolved path of the
  mise that applies it into the unit or LaunchAgent, so it must be `~/.local/bin/mise` (see "Why the only `mise`"
  above): run any `mise bootstrap` with that one. The SOPS scripts (`script/*.sops.sh`, `script/sops-guard.sh`) likewise append both Homebrew
  prefixes to `PATH`, since git runs them from apps and shells without Homebrew on `PATH`.
- **Why `install` omits `--update` on Omarchy.** Omarchy installs a pacman hook that blocks direct `pacman -Syu`.
  `install` omits `--update` whenever `omarchy` is on `PATH`, and `bootstrap:omarchy:update` runs `omarchy update -y`
  only when `mise bootstrap packages status --missing` reports a missing package — stopping with a reboot-and-continue
  message if the running kernel's modules were removed or `~/.local/state/omarchy/reboot-required` exists. The step
  leaves `~/.local/state/dots/reboot-required`; `install` removes it and, on a terminal with `gum`, asks "Reboot now?"
  as `omarchy update` does (yes runs `omarchy-system reboot`); otherwise, or on no, it prints the reboot line last.
  Either way it exits 0, so mise's `ERROR task failed` lines above it are expected.
- **Why `install` passes `--force-dotfiles`.** Apps can create files at linked paths before the dotfiles step
  (Omarchy's `~/.config/opencode` and `~/.agents/AGENTS.md`), and without it mise stops with `refusing to overwrite
  existing files`. Since mise 2026.12.16 it moves each conflict to `~/.local/state/mise/dotfiles-backups/<stamp>/`
  first (up to 2026.12.15 it deleted them, hence `min_version`). `bootstrap:dotfiles:move-aside` still moves the
  known ones (`.bashrc`, `.profile`, `.zshenv`, `.ssh`, `.gnupg`, `~/.config/gh`, and Linux
  `~/.config/{nvim,ghostty,git}`) into `~/.local/state/dots/pre-install-<timestamp>/`, and keeps the pre-clone `gh`
  login. A plain `mise bootstrap` passes no `--force-dotfiles`, so it still stops on a conflict.
- **`install` pins `MISE_VERSION` to `min_version`.** `MISE_VERSION` defaults to `v<min_version>` from
  `config/mise/config.toml` so `mise.run` never falls back to an older release inside its 24-hour minimum release age.
  A rerun downloads it again only over an older `~/.local/bin/mise`, never over a newer one.
  Override for a one-off run with `MISE_VERSION=vYYYY.M.P bash install`.
- **Settings cannot read `vars`, so `dotfiles.root` mirrors `vars.yaml`.** The checkout location lives in
  `config/mise/conf.d/vars.yaml` (`dots_dir`) for hooks and tasks, and in `config/mise/config.toml`
  (`dotfiles.root = "{{ xdg_data_home }}/dots"`) for `[dotfile_groups.config]`. `test/integration/bootstrap/vars.spec.ts`
  fails if the two disagree.
- **Only the LSP reports deprecated or unknown keys.** `mise doctor` and `bootstrap --dry-run` are silent about
  them; `mise run mise:diagnostics` (also in `hk check`) is the command that does.
- **Hooks see neither `[env]` nor `MISE_ENV`.** Tasks get both; bootstrap hooks get neither, and `-E` does not reach
  them as `MISE_ENV`. They do render templates first, and `{{ mise_env }}` holds the environments the run selected
  (`-E`, `MISE_ENV` or `miserc.local.toml`), so `vars.dots_profiles` filters `mise_env` to known profile names
  (`desktop`, `container`) and passes them as `--profile` flags to `dots setup`. A step run by hand takes
  `--profile <list>` (backed by `DOTS_PROFILE`, default `desktop`).
- **Early phases run before the dotfiles and most tools.** `post-packages` runs before `~/.local/bin` is linked and
  before Bun exists, so its steps are plain bash with no task `tools`.
- **Hooks and the `bootstrap` task run on every bootstrap.** mise does not diff them; only the declarative parts are
  diffed, and each step does its own up-to-date check.
- **One hook per phase.** mise runs every conf.d file's hook for a phase, so all hooks live in
  `config/mise/conf.d/bootstrap.toml`. Adding a hook to `macos.toml` would run the phase twice.
- **A failing step stops the phase.** Steps that may fail harmlessly call `warn` (exit 0); `DOTS_STRICT`/`CI` makes
  those failures fatal, and mise stops the run there.
- **`sources`/`outputs` resolve from the task directory** and must name real files; system state that is not a file
  uses `skip_if`.
- **The steps need the global config.** Their `bootstrap_step` template lives in `config/mise/conf.d/tasks.toml`, so
  without `~/.config/mise` linked (a bare clone, or a spec with its own `MISE_CONFIG_DIR`) mise refuses to load them
  ("extends template 'bootstrap_step' which was not found"). Every other repo task still loads; a spec that runs a step
  through mise copies the template into its own config (`step-profile.spec.ts`).
- **Write a help text in `vars.dots_setup_parts` without `|`.** The `|` separates a part's name, help and steps; an
  apostrophe is fine (the Tab list escapes it for `printf`).
- **Write a shell `$` as `$$` in `[vars]`.** mise expands `$VARS` in vars when it loads the config, before a hook
  runs. `dots_profiles` and `dots_setup` avoid shell variables altogether.
- **A real `~/.gitconfig` outranks the dots git config.** git reads it after `~/.config/git/config`, and tools write
  it unasked: `gh auth setup-git` once pinned a since-removed mise `gh` there, so every HTTPS push asked for a password.
  `install` gives its bootstrap run the gh helper through `GIT_CONFIG_*` variables instead, and `bootstrap:git:home-config`
  and `mise doctor project` (`home-gitconfig`) report a stray file. Merge what you need into `config/git/config`, then
  move it aside.
- **A LaunchAgent dropped from the config stays installed.** `mise bootstrap macos launchd-agents apply` installs and
  loads `[bootstrap.macos.launchd.agents.*]` but never removes a `dev.mise.*` agent no longer declared, so it keeps
  starting at login. `mise doctor project` (`launchd-leftovers`) names each one; `mise run launchd:prune --dry-run`
  lists them and `mise run launchd:prune` stops them and moves their plists to the Trash.

- **VS Code on Linux is the native app, never the Flatpak.** The Flathub sandbox points `XDG_CONFIG_HOME` and
  `XDG_DATA_HOME` at `~/.var/app/com.visualstudio.code`, so a commit from VS Code has no git identity ("Author identity
  unknown"), the hk hook cannot find mise's tools, and the terminal falls back to `/bin/sh`. `bootstrap:vscode:install`
  replaces it, and `mise doctor project` (`vscode-flatpak`) reports one left installed. Do not run
  `omarchy-install-editor-vscode`: it overwrites `~/.config/Code/User/settings.json`, through the link, with its own.
- **A commit from VS Code started from the launcher failed in the hk hook.** The launcher runs `code`, which VS Code
  counts as a command-line launch (`VSCODE_CLI=1`), so it skips the login shell's environment: git and its hooks got
  the bare session `PATH`, mise's shims first and no Homebrew ("No version is set for shim: hk").
  `bootstrap:vscode:install` adds `--force-user-env` to `~/.config/code-flags.conf`, which Arch's `/usr/bin/code` passes
  on every launch. Restart VS Code after a change.
- **VS Code froze when its terminal opened in a VM.** On QEMU's virtio-gpu, GPU drawing hung the window as soon as the
  terminal opened (zsh itself sat idle at its prompt). `bootstrap:vscode:install` adds
  `"disable-hardware-acceleration": true` to `~/.vscode/argv.json` when `systemd-detect-virt --vm` says so; argv.json
  is not linked, so real machines keep the GPU. Set the key to `false` there to opt out; restart VS Code after a change.

## Troubleshooting

- **A package failed.** The core group stops the bootstrap; any other Brewfile entry only warns, completes the run,
  and writes the names to `~/.local/state/dots/brew-bundle.failed` (output in `brew-bundle.log` beside it).
  `bootstrap:brew:remind` repeats the warning at the end. Fix the entry (an architecture gate such as
  `if OS.linux? && Hardware::CPU.intel?`, or remove it), then `HOMEBREW_DOTS_PROFILE=desktop brew bundle install`
  (a plain `brew bundle install` also installs the last tier).
- **The run asked for nothing.** Interactive steps (`bootstrap:brew:install`, `bootstrap:ssh:keychain`) are skipped
  with a message when there is no terminal. Finish them with
  `mise bootstrap --only files,macos-defaults,macos-launchd-agents,task` from a terminal.
- **The SSH key never reaches the agent.** Check `ssh-add -l`; the passphrase is stored once with
  `ssh-add --apple-use-keychain ~/.ssh/id_ed25519_github`. The `dev.mise.ssh-add` LaunchAgent loads it at login.
  On Linux, check `SSH_AUTH_SOCK=~/.ssh/agent ssh-add -l` and rerun `mise run bootstrap:ssh:agent`; with
  `gcr-ssh-agent`, tick "unlock whenever I'm logged in" in its passphrase dialog so it asks only once.
  `mise doctor project` (`ssh-signing`) reports a missing signing key, a key the agent lacks, and an `~/.ssh/config`
  that ssh cannot parse.
- **SIP is fully on.** yabai's scripting addition needs it partly off: in Recovery,
  `csrutil enable --without fs --without debug --without nvram`, reboot, run `mise bootstrap` again, reboot. See
  [`docs/TILING.md`](TILING.md).
- **Stale shell or theme caches.** `mise run dots setup shell lig bat` rebuilds them (or run individual hidden
  steps `bootstrap:zsh:warm-caches`, `bootstrap:bat:cache`, and `mise run zsh:lig`).
- **Find the log.** Every step appends to `~/.local/state/dots/logs/latest.log` (the ten newest runs are kept).
  `mise run dots setup --dry-run` shows the parts and steps in order without running anything.
