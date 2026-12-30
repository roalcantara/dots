# dots

[![Preview](https://github.com/roalcantara/dots/actions/workflows/preview.yml/badge.svg)](https://github.com/roalcantara/dots/actions/workflows/preview.yml)

Sets up a machine — shell, editor, packages, secrets and agent skills — from one declarative
[mise](https://mise.jdx.dev) config, on macOS, Debian/Ubuntu, Arch/Omarchy and containers.

> Last reviewed: 2026-12-24

## Install

On a fresh macOS, Debian/Ubuntu or Arch/Omarchy machine (macOS: run `xcode-select --install` first, for `git`):

```sh
curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/main/install | bash
```

**If install stops:** read `~/.local/state/dots/logs/latest.log`, fix the cause, and run `bash ~/.local/share/dots/install`
(or the one-liner again). On Omarchy, if a system update needs a reboot, the run stops and asks to reboot now (or tells you to), then:
`continue with: bash ~/.local/share/dots/install`. No cleanup is needed: a rerun keeps your age key, GitHub login,
and moved-aside files (`~/.local/state/dots/pre-install-*`). Once mise works on the machine, `mise run dots install`
runs the same script from any folder under your home, wherever the repo lives; a change only `install` makes (such as
moving off Homebrew's mise) needs it too.

[`install`](install) has five parts, then hands over to mise:

1. logs the whole run to `~/.local/state/dots/logs/latest.log` (`tee`);
2. downloads its own pinned `mise` into `~/.local/bin` (`MISE_VERSION`, matching `min_version` in `config/mise/config.toml`; never relying on a system `mise`);
3. unlocks `sudo` once on the terminal and refreshes the ticket until `install` exits;
4. signs `gh` in to GitHub (desktop only, browser device flow) and passes a run-scoped credential helper via the environment;
5. runs `mise bootstrap --from … --from-dir ~/.local/share/dots --config-dir config/mise -E <profile> --save-env --yes`
   `--force-dotfiles` (with `--update` everywhere except Omarchy, and `--skip user,services` for `container`), then
   uninstalls a Homebrew `mise` left by older Brewfiles (`~/.local/bin/mise` is the only one; update it with
   `mise self-update`) and reinstalls the git hooks, which call mise by path.

Everything else runs inside `mise bootstrap` (so a plain `mise bootstrap` on a clone behaves the same): cloning or
updating `~/.local/share/dots` and linking `~/.config/mise`, refreshing Omarchy (`omarchy update -y`) when a package is
missing, asking once for the age key when missing (hidden input; keep it in your password manager), restoring the
encrypted `dots-history` (`fetch-only`, `pull`, then `sync`), moving conflicting files aside into
`~/.local/state/dots/pre-install-<timestamp>/` (and `pre-install-gh-<timestamp>` for `~/.config/gh`; any other
conflict goes to mise's `~/.local/state/mise/dotfiles-backups/`), and applying packages, dotfiles, tools
and `mise trust`. See [docs/BOOTSTRAP.md](docs/BOOTSTRAP.md).

It creates no user and sets no timezone. A second run changes nothing.

| Variable       | Default                                           |                                                                                                              |
| -------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `DOTS_PROFILE` | `desktop`                                         | Which profile to apply (below)                                                                               |
| `DOTS_BRANCH`  | unset (keeps checkout's branch, else default)     | Switches an existing checkout to it and fast-forwards it (`?ref=` with `--update`; on Omarchy, `install`)    |
| `DOTS_REPO`    | checkout's `origin`, else `…/roalcantara/dots.git` | Repository passed to `--from`                                                                               |
| `DOTS_HISTORY` | `https://github.com/roalcantara/dots-history.git` | Encrypted history URL read by `bootstrap:history:restore`                                                    |
| `DOTS_AGE_KEY` | —                                                 | The age key itself, for non-interactive runs; otherwise prompted once on `/dev/tty`                          |
| `MISE_VERSION` | `v<min_version>` from `config/mise/config.toml`   | Pinned mise version downloaded into `~/.local/bin/mise` when it is missing or older                          |

| Profile     | For            | Skips                                                                                                                        |
| ----------- | -------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `desktop`   | A real machine | The Brewfile's last tier (below); moves an existing `~/.bashrc`, `~/.profile`, `~/.zshenv`, `~/.ssh`, `~/.gnupg` aside first |
| `container` | Docker images  | The login shell; replaces the image's dotfiles                                                                               |

`install` sets up **desktop**: the shell, secrets, browsers, terminal, fonts and everyday apps. The rest of the
Brewfile (development tools, language servers, linters) and the agent skills come from one command, from any folder:

```sh
mise run dots finish
```

It runs the whole Brewfile (`brew bundle install --no-upgrade`), then the setup parts that wait for those tools, then
`mise run skills:restore`. It installs only what is missing, so run it again after a failure or a Brewfile change.
`install` names it at the end until it has succeeded once.

| Profile     | Brewfile                                | Bootstrap task adds                               |
| ----------- | --------------------------------------- | ------------------------------------------------- |
| `container` | the minimal group                       | git filters only                                  |
| `desktop`   | minimal + everything above `# DEVTOOLS` | hooks, gopass store, Neovim providers and plugins |
| (none)      | the whole file (plain `brew bundle`)    | —                                                 |

`install` records the profile in `config/mise/miserc.local.toml`. Later, to apply config changes: `mise bootstrap`
(it uses the recorded profile).

## How it works

`install` prepares the machine and hands over to `mise bootstrap`. mise reads `~/.config/mise`, which links to
`config/mise/` in this repo, so editing a file there and re-running `mise bootstrap` applies it.

| File                                                                     | Holds                                                                                                                                                            |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`config/mise/config.toml`](config/mise/config.toml)                     | Settings (`dotfiles.root`) and the encrypted history (`[dotfiles]` track entries)                                                                                |
| [`config/homebrew/Brewfile`](config/homebrew/Brewfile)                   | Every user package: formulae, casks, taps, `uv` tools, Flatpak apps. `HOMEBREW_DOTS_PROFILE=container`/`desktop` cut it for the bootstrap; unset is everything   |
| [`config/mise/conf.d/vars.yaml`](config/mise/conf.d/vars.yaml)           | Shared bootstrap values (`dots_dir`, `dots_history`), loaded into `{{ vars.* }}` without exporting                                                               |
| [`config/mise/conf.d/system.toml`](config/mise/conf.d/system.toml)       | Linux system packages Homebrew needs (mise picks the distribution's manager: apt, pacman, …)                                                                     |
| [`config/mise/conf.d/bootstrap.toml`](config/mise/conf.d/bootstrap.toml) | Directories, system files, the login shell, and the five bootstrap hooks; the steps are in `.mise/tasks/bootstrap/` (see [docs/BOOTSTRAP.md](docs/BOOTSTRAP.md)) |
| [`config/mise/conf.d/dotfiles.toml`](config/mise/conf.d/dotfiles.toml)   | Links from `~/.config/*` into this repo (`[dotfile_groups.config]` plus plain entries outside it)                                                                |
| [`config/mise/conf.d/macos.toml`](config/mise/conf.d/macos.toml)         | macOS preferences, Touch ID sudo, login items, and LaunchAgents (including yabai and borders)                                                                    |
| [`config/mise/conf.d/tasks.toml`](config/mise/conf.d/tasks.toml)         | The `mise run dots` front door (`setup`, `finish`, `backup`)                                                                                                               |
| [`config/agents/`](config/agents)                                        | The agent skills lock, `review.csv`, and agent commands                                                                                                          |
| [`script/bootstrap-log.sh`](script/bootstrap-log.sh)                     | Logging wrapper sourced by `install` and `mise bootstrap` tasks; writes to `~/.local/state/dots/logs/`                                                           |
| [`test/`](test)                                                          | Verification suite: BDD features (`test/features/`) and Bun integration specs (`test/integration/`)                                                              |
| [`mise.toml`](mise.toml)                                                 | Includes the repo tasks, each in `tasks.toml` next to what it manages (`config/zsh`, `distros`, …; CONTRIBUTING §4)                                              |

## Day to day

Every command is in the [Quick reference](#quick-reference). This section explains the parts that need more than a
line.

### Theme, completion and deleting

Every shell-side tool takes its colours from the fixed theme in `config/dots/theme`. Completions pop up under the cursor as you type
([Lig](https://github.com/KevenGoncalves/lig)); Tab accepts, Ctrl-Space reopens a closed popup. `..` goes up,
Alt-arrows walk the folders visited, Alt-z jumps with zoxide, and Alt-/ shows these keys. `rm` in an
interactive shell moves files to gomi's trash instead of deleting them; `\rm` and `command rm` still delete. See the
[theme guide](docs/THEME.md).

### Find, add and remove packages

`brew bundle add` appends to the end of the file, below `return unless desktop`, so a new package is
desktop-only; move its line up only if containers need it. Or edit
[`config/homebrew/Brewfile`](config/homebrew/Brewfile) by hand:

```ruby
brew "ripgrep"                       # above `return unless desktop`: containers too
brew "gnu-sed" if OS.mac?            # macOS only
cask "ghostty" if OS.mac?            # an app
tap "oven-sh/bun", "https://github.com/oven-sh/homebrew-bun.git"
uv "pynvim"                          # a Python tool
flatpak "dev.zed.Zed" if OS.linux?   # a Linux app (Flathub)
```

### Secrets

`~/.ssh` (in place) and `~/.config/gnupg` are tracked, encrypted, in the private `dots-history` repo. Other secrets
live in this repo, SOPS-encrypted on commit (`.sops.yaml`, `.gitattributes`): `config/ssh/keys`,
`config/gopass/age`, `config/wakatime/.wakatime.cfg`; commit them like any file. The rest stay in gopass; fnox reads
the ones a config lists (`config/fnox/config.toml` for every shell, `fnox.toml` for this repo). After changing ssh or
gnupg, `mise dot save` records a checkpoint and `mise dot sync` pushes it; on another machine, `mise dot sync && mise
dot pull` brings it in.

### Back up

The policy is [`config/restic/backup.toml`](config/restic/backup.toml); the full playbook is
[`docs/REINSTALL.md`](docs/REINSTALL.md).

### Agent skills

Skills come from [`config/agents/skill-lock.json`](config/agents/skill-lock.json), the `skills` CLI's own lock
(both paths it reads link there), so `skills add <repo> -g` and `skills update` show up as a git diff: commit it.
`mise run skills:restore` installs the missing ones in parallel (`-- --background` to detach, logging to
`~/.local/state/dots/skills-restore.log` and sending an OS notification upon completion). `mise run dots finish` runs it
too. A skill its source no longer has is named (`gone upstream`), not a failure.
`mise run skills:audit` checks the whole lock for such skills, the installed ones included.

## Configurations

| Area                                | Config                                                         |
| ----------------------------------- | -------------------------------------------------------------- |
| Zsh (shell, functions, plugins)     | [`config/zsh`](config/zsh/README.md)                           |
| Neovim                              | [`config/nvim`](config/nvim/README.md)                         |
| Git                                 | [`config/git`](config/git/README.md)                           |
| Git hooks (hk)                      | [`config/hk`](config/hk/README.md)                             |
| SSH                                 | [`config/ssh`](config/ssh/README.md)                           |
| SOPS (encrypted files in this repo) | [`config/sops`](config/sops/README.md)                         |
| Terminal helpers (`~/.local/bin`)   | [`config/bin`](config/bin/README.md)                           |
| Helix                               | [`config/helix`](config/helix/README.md)                       |
| bat                                 | [`config/bat`](config/bat/README.md)                           |
| Ghostty                             | [`config/ghostty`](config/ghostty)                             |
| Window management (macOS)           | [`config/dinky`](config/dinky), [`config/yabai`](config/yabai) |
| mise                                | [`config/mise`](config/mise)                                   |
| Agent skills and commands           | [`config/agents`](config/agents)                               |

## Playbooks

| Playbook                                            | Where                                                         |
| --------------------------------------------------- | ------------------------------------------------------------- |
| Test `install` in a container                       | [Docker guide](docs/DOCKER.md#testing-install-in-a-container) |
| Build, run and doctor-check the Debian and Arch Docker images | [Docker guide](docs/DOCKER.md) |
| Run the tests (BDD and integration specs)           | [Testing guide](docs/TESTING.md#verification-gates)           |
| Verify and benchmark zsh startup                    | [Testing guide](docs/TESTING.md#zsh-startup)                  |
| Prepare a reinstall (backups, new-Mac runbook)      | [Reinstall guide](docs/REINSTALL.md)                          |
| Reinstall a Mac                                     | [Reinstall guide](docs/REINSTALL.md)                          |
| Set or check macOS preferences                      | [macOS guide](docs/MACOS.md)                                  |
| Tile windows with the fn keys                       | [Tiling guide](docs/TILING.md)                                |
| Work on this repo with an agent                     | [AGENTS.md](AGENTS.md)                                        |

## Gotchas

- **`mise x` tries to install every missing global tool** and fails: prefix it with
  `MISE_AUTO_INSTALL=0 MISE_EXEC_AUTO_INSTALL=0`.
- **`mise dot sync` hangs:** GitHub HTTPS signs in through `gh`; check `gh auth status`.
- **A new shell lacks the profile's tools:** they load through `config/mise/miserc.local.toml`, which `install`
  writes; re-run `install` or create it with `env = ["<profile>"]`.
- **`brew bundle cleanup` only lists** what it would remove; add `--force` to remove it.
- **A package failed during `mise bootstrap`:** the names are in `~/.local/state/dots/brew-bundle.failed`; see
  [docs/BOOTSTRAP.md](docs/BOOTSTRAP.md#troubleshooting).
- **`skills add` and `skills update` write the committed lock** through its link: review the diff.
- **A skill deleted upstream cannot be restored:** the lock records no commit; keep a backup.
- **Encrypted files (`config/ssh/keys`) look like gibberish in git:** run `mise run setup:git:filters`.
- **A bootstrap failed:** read `~/.local/state/dots/logs/latest.log`.

## Repository layout

| Path                                         | Holds                                                                  |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| [`install`](install)                         | The one-liner's bootstrap script                                       |
| [`config/`](config)                          | Everything linked into `~/.config`, plus the mise config               |
| [`distros/`](distros)                        | Debian Dockerfile and shared container bootstrap script                |
| [`docs/`](docs)                              | Canonical documentation, agent specs/plans, and the blog (`docs/blog`) |
| [`.mise/tasks/`](.mise/tasks)                | Bun file tasks run by mise (the blog's `blog:*` tasks)                 |
| [`.agents/`](.agents)                        | Project agent commands (`/blog:*`); `.claude/commands` links to them   |
| [`script/`](script)                          | Repo scripts: SOPS filters, zsh checks, backup, logging, skills        |
| [`test/`](test)                              | BDD living documentation and Bun integration specs                     |
| [`mise.toml`](mise.toml), [`hk.pkl`](hk.pkl) | Repo settings (tasks: `<folder>/tasks.toml`) and git hooks             |
| [`fnox.toml`](fnox.toml)                     | Secret references for repo tasks (values stay in gopass)               |
| [`TODO.yaml`](TODO.yaml)                     | The repo's next tasks (`xc` CLI)                                       |

## Docs

- [`README.md`](README.md) — What dots is, installation, day-to-day usage, playbooks, gotchas, layout, docs index, and a quick reference of every command.
- [`AGENTS.md`](AGENTS.md) — Agent entry point: repository layout, workflow, quality gates, hard rules, and companion skills.
- [`docs/TESTING.md`](docs/TESTING.md) — Verification gates, Bun integration spec architecture, BDD and Gherkin rules, and Definition of Done.
- [`docs/CONTRIBUTING.md`](docs/CONTRIBUTING.md) — Commit conventions, code style standards, and mise task conventions.
- [`docs/AGENTS-SETUP.md`](docs/AGENTS-SETUP.md) — Subagents for Claude Code, OpenCode, Codex and Antigravity: one source each, how to add one, and limits per tool.
- [`docs/BOOTSTRAP.md`](docs/BOOTSTRAP.md) — What `mise bootstrap` runs: phases, file tasks, recipes, gotchas and troubleshooting.
- [`docs/DOCKER.md`](docs/DOCKER.md) — Debian container image, `mise doctor project` checks, and GitHub Actions CI pipelines.
- [`docs/REINSTALL.md`](docs/REINSTALL.md) — Backup runbook and clean-machine reinstall procedure.
- [`docs/MACOS.md`](docs/MACOS.md) — macOS preferences applied by the bootstrap, drift checks, undo, and the manual checklist.
- [`docs/TILING.md`](docs/TILING.md) — yabai tiling, the ten spaces, the fn keys (Karabiner), setup and troubleshooting.
- [`docs/THEME.md`](docs/THEME.md) — The shell theme (`config/dots/theme/`), tab menus, risky-command highlighting, and the gomi `rm`.
- [`docs/GLOSSARY.md`](docs/GLOSSARY.md) — Common terms and domain glossary.
- [`docs/blog/PLAYBOOK.md`](docs/blog/PLAYBOOK.md) — The blog series: goals, how a post moves from draft to dev.to and LinkedIn, and its metadata.

## Quick reference

Every dots command in one place: setting up, keeping up to date and checking this machine first, then the outside
tools and the `config/bin` helpers. Run `mise run` tasks from any folder in your home; `mise run dots <command>
--help` and Lig's popup list each command's arguments.

```sh
# ── Install ───────────────────────────────────────────────────────────────────────────────────────
curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/main/install | bash   # a new machine

# ── mise bootstrap: apply the config ──────────────────────────────────────────────────────────────
mise bootstrap status                         # every part: packages, files, dotfiles, tools, login shell
mise bootstrap plan                           # what applying would change
mise bootstrap                                # apply, with the profile recorded in miserc.local.toml
mise bootstrap -E container                   # apply with this profile instead
mise bootstrap --only <part> | --skip <part>  # some parts only (packages, dotfiles, tools, …)

# ── mise dot: the encrypted history of ~/.ssh and ~/.config/gnupg ────────────────────────────────
mise dot status                               # tracked files, unsaved changes, last push
mise dot diff                                 # what `mise dot apply` would change
mise dot apply                                # link, copy and render the [dotfiles] entries
mise dot save                                 # record a checkpoint
mise dot sync                                 # push checkpoints, fetch other machines'
mise dot pull                                 # write the fetched changes to the tracked files
mise dot history | rollback | undo            # browse, return to a checkpoint, reverse an operation

# ── mise: health checks ───────────────────────────────────────────────────────────────────────────
mise doctor                                   # mise's own setup
mise doctor project                           # this repo's checks: pins, git config, container

# ── mise: tools and updates ───────────────────────────────────────────────────────────────────────
mise outdated                                 # mise tools with a newer version
mise upgrade                                  # upgrade mise itself and the repo's task tools
brew update && brew upgrade                   # upgrade every Homebrew package
mise tasks ls                                 # every task below, with its description

# ── mise run dots: setup ──────────────────────────────────────────────────────────────────────────
mise run dots install                         # run install again (after a failure, the reboot, an install-only change)
mise run dots finish [--dry-run]              # what the first setup leaves out: the whole Brewfile, agent skills
mise run dots setup [--dry-run]               # every setup part, in order
mise run dots setup <part>…                   # apt omarchy age ssh-layout brew yabai app-files history vscode
                                              # bat lig macos swiftbar trust git shell bin docker secrets tiling ai nvim
mise run bootstrap                            # the final parts (trust through nvim), then the Brewfile reminder

# ── mise run dots: back up ────────────────────────────────────────────────────────────────────────
mise run dots backup init                     # create this machine's restic repository on the backup drive
mise run dots backup backup                   # the allowlist in config/restic/backup.toml → restic, then check
mise run dots backup snapshots                # list this machine's snapshots
mise run dots backup restore --include Work --dry-run   # restore folders from a snapshot (--snapshot <id>)
mise run dots backup forget                   # apply the retention policy and prune
mise run dots backup audit [--stdout]         # before a wipe: what a reinstall would lose

# ── Shell: completion ─────────────────────────────────────────────────────────────────────────────
mise run zsh:completions:usage [script]       # regenerate config/bin completions from their #USAGE specs
mise run zsh:lig                              # refresh Lig's cached integration (the shell also does it after `brew upgrade lig`)

# ── Repo setup and generated files ────────────────────────────────────────────────────────────────
mise run setup:git:filters                    # SOPS git filters: decrypt config/ssh/keys and friends
mise run setup:hooks                          # link the global hk config, install this repo's git hooks
mise run setup:age                            # set up the age key from Bitwarden
mise run skills:restore                       # install every locked agent skill that is missing
mise run skills:audit                         # check the lock: skills gone upstream, installed ones that differ
mise run karabiner:build                      # the Karabiner fn layer, from config/karabiner/src/bindings.ts
mise run tuis:build [--check]                 # the Raycast commands for config/tuis.toml
mise run mise:diagnostics                     # deprecated or unknown keys in the mise config

# ── Quality gates ─────────────────────────────────────────────────────────────────────────────────
hk check --all                                # every linter (hk fix --all fixes what it can)
mise run test:specs                           # BDD scenarios and every Bun integration spec
mise run zsh:verify                           # zsh syntax and parity (mise run zsh:baseline first)
mise run zsh:bench                            # zsh startup across terminal contexts
mise run build --local --distro debian --tag <tag>   # build the Debian image from this checkout
mise run test --image dots:debian-<tag>       # mise doctor project inside it
mise run start --distro debian --tag <tag>    # a shell in a container from it

# ── Blog (docs/blog/PLAYBOOK.md) ──────────────────────────────────────────────────────────────────
mise run blog:status [post]                   # where each post stands and the next command
mise run blog:new <slug>                      # start a post: branch, templates, roadmap task
mise run blog:check <post>                    # shape, RECIPE and voice
mise run blog:cover [post]                    # cover and wink card (needs Chrome)
mise run blog:stamp [post]                    # fingerprint what was reviewed (run by /blog:gate)
mise run blog:push [--draft] <post>           # push to dev.to: a draft, or published from main
mise run blog:push-branch                     # push the current branch (never main)
mise run blog:publish [post]                  # mark published, commit and push; then merge the PR
mise run blog:done [post]                     # record URLs and numbers, close its task
mise run blog:stats | blog:record <args>…     # dev.to and repo numbers; numbers read by hand
mise run blog:report [--write]                # every post's metadata; --write refreshes the README index
mise run blog:todo                            # the blog's own roadmap (docs/blog/TODO.yaml)

# ── Homebrew: packages (config/homebrew/Brewfile) ─────────────────────────────────────────────────
brew search <text> | brew info <name>                           # find a formula or cask, show one
brew bundle add <name> [--cask]                                 # declare it in the Brewfile, then: brew bundle install
brew bundle remove <name> [--cask]                              # drop it from the Brewfile, then: brew bundle cleanup --force
brew bundle install                                             # install what the Brewfile declares and is missing
brew bundle upgrade --upgrade --zap --force --force-cleanup     # upgrade all packages, with cleanup
brew bundle check --verbose                                     # what the Brewfile wants but is missing
brew bundle cleanup [--force]                                   # list (--force: remove) packages the Brewfile does not declare

# ── Next tasks (xc, TODO.yaml; run from the repo root) ────────────────────────────────────────────
xc list | xc next                             # all tasks, or open ones by urgency
xc add | xc show <id> | xc done <id>          # add, read, close a task

# ── Miscellaneous terminal commands ───────────────────────────────────────────────────────────────
LIG_DISABLE=1 zsh                             # a shell without Lig's popup
gomi --restore                                # bring back a file deleted by mistake
yb --help                                     # yabai actions for the fn layer (roalcantara/yb)

# ── Terminal helpers (config/bin, on PATH as ~/.local/bin) ────────────────────────────────────────
dots env | path | fpath | cdpath | xdg        # environment diagnostics (not `mise run dots`)
dots palette | zsh | git <args>               # 256-colour palette, zsh profiling, xc-git
zsys --help                                   # PATH, command, file and setup diagnostics
xcg                                           # fzf git branch manager
gitx fzl                                      # git workflow dispatcher, interactive rebase
xc-git fixup-suggest --dry-run .              # branch preview, fixup suggestions, fzf log
xc-fabric ls --raw                            # Fabric AI patterns, with an fzf picker
psc <key> | pss <key>                         # copy or reveal a gopass secret
toast "<message>" [seconds]                   # terminal toast (xc-toast: the same)
xc-puts --green "<message>"                   # formatted console output for scripts
xc-sec --help                                 # redact sensitive information in files
recase <file> --kebab                         # rename to a naming convention
barrel ./src -r                               # generate barrel (index.ts) exports
gen <command>                                 # a zsh completion from a command's --help
helpers --help                                # general helper utilities
```

## License

[MIT](LICENSE)
