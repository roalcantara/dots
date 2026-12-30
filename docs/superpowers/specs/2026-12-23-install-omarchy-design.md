# Install on Omarchy (Arch) — design

Date: 2026-12-23 · Branch: `fix/install-omarchy` (from `feat/yb-standalone`)

## Intent

`curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/main/install | bash` must set up an Omarchy VM (Arch
Linux, arm64) end to end, as it does macOS and Debian. The VM is first a test box that proves dots works on Linux,
and later possibly a daily driver, so the result must be a complete desktop-profile setup that is safe to rerun.

A first run on the VM failed in two ways (log of 2026-12-23):

1. `mise WARN unknown field … agents.toml:13:12: bootstrap.repeat`. Omarchy ships mise 2026.11.14 in `/usr/bin`;
   `install` keeps any mise already on `PATH` (`command -v mise || curl https://mise.run | sh`), and
   `[bootstrap.repeat]` needs mise 2026.11.16 (jdx/mise#16260). `min_version = "2026.11.8"` in
   `config/mise/config.toml` did not catch it. `install` itself already assumes 2026.12.1+ (the `mise trust` comment).
2. `mise ERROR sudo requires a password but no TTY is available` in `system files (pre-packages)`. mise lets sudo
   prompt only when **stderr** is a terminal (`attended()` → `console::user_attended_stderr()` in
   `crates/mise-ui/src/sudo.rs`); otherwise it requires `sudo -n true` to succeed. `install` sends stdout and stderr
   through `tee` for its log (`exec > >(tee -a "$DOTS_LOG") 2>&1`), so mise never sees a terminal, whatever stdin is.
   Debian only passes by accident: `install`'s `sudo apt-get install git flatpak` leaves a sudo ticket, and
   `.mise/tasks/bootstrap/brew/install.sh` says it relies on that ticket. Omarchy has git and no apt, so no ticket.

## Goals

- `install` works on Omarchy/Arch with the `desktop` profile, and still on macOS and Debian.
- `install` never depends on the mise the machine already has.
- sudo stays usable for every bootstrap step that needs it, for the whole run, prompted once on the terminal.
- One package list for every Linux distribution.
- dots takes over nvim, ghostty and git on Omarchy; Omarchy's copies are kept, moved aside.
- An Arch container is built and bootstrapped locally and in PR CI, and is green before the VM is tried again.
- `install`'s new blocks have Bun specs that fail before the fix.

## Non-goals

- Omarchy-specific integration: Hyprland keybindings for dots' tools, Waybar, Omarchy menus. Hyprland and Waybar
  stay Omarchy's, untouched.
- Publishing an Arch image (`publish.yml` stays Debian-only).
- Other distributions (Fedora, openSUSE) — the package list should not rule them out, but they are not tested.
- An arm64 Arch container: the official `archlinux` image is amd64-only. arm64-only gaps surface on the VM.

## Anti-goals

- Deleting or merging Omarchy's files. Moved-aside copies stay until the owner removes them.
- Teaching dots Omarchy's internal file layout (breaks on each Omarchy update).
- Losing half of the install log (stderr) to make mise see a terminal.
- Tests that pin config values (theme names, package versions) rather than behaviour.

## Approaches (picked by the owner)

1. **sudo.** Picked: `install` unlocks sudo on the terminal before the first `mise bootstrap` and keeps the ticket
   fresh in the background until it exits. Rejected: running the bootstraps under `script(1)` (different flags on
   macOS and Linux, prompts echoed twice in the log); a `SUDO_ASKPASS` helper (handles the password, more parts).
2. **mise.** Picked: `install` always uses its own mise in `~/.local/bin`, never a system one; `min_version` is
   raised to what the config needs. Rejected: comparing versions in bash and downloading only when older (more code
   to save one download).
3. **Packages.** Picked: unprefixed keys in `config/mise/conf.d/system.toml`, `os = "linux"`, with `names` where
   Arch differs. mise picks the distribution's manager (apt, dnf, pacman, zypper, apk, then brew); `os = "linux"`
   stops macOS from picking brew. Rejected: `apt:` plus `pacman:` duplicates (two lists to keep in step); per-distro
   files (need a selector, drift).
4. **CI.** Picked: `distros/arch/Dockerfile` beside Debian, buildable with `mise run build --local --distro arch`,
   and the PR `bootstrap` job running both distributions. Rejected: a CI-only `archlinux` job without a Dockerfile
   (no local run before the VM).

## Design

### `install`

- **Own mise** (marked block `# mise-own: begin/end`). Replace `command -v mise >/dev/null || curl … | sh` with:
  use `~/.local/bin/mise` when it is executable, else download it there (`MISE_INSTALL_PATH`, or the installer's
  default, which is `~/.local/bin/mise`). `PATH` already starts with `~/.local/bin`, so every later `mise` call in
  `install` uses it. `MISE_VERSION` keeps working. The existing `mise-cleanup` block still deletes it once Homebrew's
  mise works; a rerun then downloads it again (accepted).
- **sudo** (marked block `# sudo-unlock: begin/end`), placed before the first `mise bootstrap`, after the GitHub
  login:
  - skip when root, or when `sudo -n true` already succeeds (passwordless sudo, as in the CI containers);
  - with a terminal (`/dev/tty` readable): `sudo -v </dev/tty`; on failure, exit 2 with a clear message;
  - then a background loop refreshing the ticket (`sudo -n -v` every 60 s) that stops when `install` exits (trap on
    `EXIT`, and the loop also ends when its parent PID is gone);
  - without a terminal: print a warning and continue (mise then fails on the steps that need root, as today, with
    its own message).
- **Rerun is the recovery** (marked block `# checkout-update: begin/end`). Today a rerun skips the clone and keeps an
  old checkout, so the fixed `install` would run against the old config. When `~/.local/share/dots` exists:
  fetch, and fast-forward to `origin/<branch>` when the work tree is clean and on that branch; otherwise warn
  (dirty, other branch, detached, or not a fast-forward) and use the checkout as it is. `<branch>` is
  `DOTS_BRANCH` when set, else the branch the checkout is on (owner's decision, 2026-12-23: under `curl | bash`
  `install` cannot tell which branch it was fetched from, and a rerun should keep the branch the owner chose). Never reset, stash or discard.
  Every other step is already safe to repeat (key kept, links re-made, `.bashrc`/`.ssh` moved aside once); the
  builder confirms on the VM that rerunning the one-liner over the failed 2026-12-23 state completes with no
  manual cleanup. If some state does need cleaning, `install` handles it itself, rather than the docs listing
  commands to run.
- The apt-only `apt_install git` / `flatpak` pre-steps stay as they are. On Arch, git is part of `base`; flatpak
  comes from the package list. Confirm in the Arch container that the flatpak apps still install on the first run
  (the reason the apt pre-step exists); if not, add the pacman equivalent next to the apt one.

### mise config

- `config/mise/config.toml`: `min_version` raised to at least 2026.12.1, or the repo's current pin if the pin-sync
  task requires it. Old mises then stop with mise's own version error instead of silently ignoring fields.
- `config/mise/conf.d/system.toml`: drop the `apt:` prefixes:

  ```toml
  build-essential = { os = "linux", names = { pacman = "base-devel" } }
  procps = { os = "linux", names = { pacman = "procps-ng" } }
  curl = { os = "linux" }   # likewise file, git, ca-certificates, zsh, xclip
  flatpak = { os = "linux", env = "desktop" }
  docker = { os = "linux", env = "desktop", names = { apt = "docker.io" } }
  ```

- `config/mise/conf.d/bootstrap.toml`: the `/etc/apt/apt.conf.d/90dots-noninteractive` file applies only where apt
  exists. Use whichever condition mise offers for `[bootstrap.files]` (an `os`/distro field, or a `when`-style
  check); if none fits, write it from a bootstrap step that skips without `apt-get`.
- Debian comments that say "apt" where they now mean "the system package manager" are updated.

### Omarchy's copies

- Extend `bootstrap:dotfiles:move-aside` (`app-files` part, pre-dotfiles) to Linux for `~/.config/nvim`,
  `~/.config/ghostty` and `~/.config/git`: when one is a real folder (not a link), move it to
  `~/.local/state/dots/pre-install-<timestamp>/`, the folder `install` already uses for `~/.bashrc`. A link or a
  missing path is left alone. Generic: it does not check for Omarchy.
- `docs/BOOTSTRAP.md` step table updated for the new moves.

### Portable configs

- **ghostty** (`config/ghostty/config.ghostty`): `macos-*` keys stay (ignored on Linux; confirm Ghostty on Linux
  does not warn). On Linux, load Omarchy's current theme only as an optional fallback (`config-file =
  ?<omarchy theme path>`), placed so that dots' own theme settings win. Builder's call whether this is worth it or
  dropped; dots' theme must win either way.
- **nvim** (`config/nvim/lua/core/vi/paths.lua`): the `/opt/homebrew` fallback for `homebrew_prefix` becomes
  OS-aware (`/home/linuxbrew/.linuxbrew` on Linux). Normally `HOMEBREW_PREFIX` is set by `.zprofile`.
- **git** (`config/git/config`): nothing macOS-only found; verify on the VM.
- zsh already puts Homebrew's `bin` before `/usr/bin` (`config/zsh/.zprofile`), so Homebrew's mise wins over
  Omarchy's in shells.

### Arch container and CI

- `distros/arch/Dockerfile`: from `archlinux:latest` (amd64), a non-root user with passwordless sudo, matching the
  Debian image's layout (user, `HOME`, `PATH` with `~/.local/bin` and `/home/linuxbrew/.linuxbrew/bin`), runs
  `distros/bootstrap.sh`. It installs Arch's own `mise` package first, so the old-system-mise case is reproduced.
- `distros/bootstrap.sh`: keep it distribution-neutral; adjust only what assumes apt.
- `distros/tasks.toml`: `--distro` accepts `arch` for `build`, `run` and `test`; `arch` forces `linux/amd64`.
- `.github/workflows/preview.yml`: the `bootstrap` job becomes a matrix over the Debian and Arch base containers.
- The quality gate adds `mise run build --local --distro arch --tag <tag>` and `mise run test --image
  dots:arch-<tag>`.
- Container checks (`mise doctor project` in a container) must pass on Arch.

### Tests (written first, failing)

- `test/integration/bootstrap/install-mise-own.spec.ts`: with a fake old `mise` first on `PATH`, the block uses or
  downloads `~/.local/bin/mise` (download stubbed), never the fake.
- `test/integration/bootstrap/install-sudo-unlock.spec.ts`, with a fake `sudo` on `PATH`: root skips; passwordless
  skips; password-required with a terminal calls `sudo -v` and starts the refresher, which stops on exit; failed
  unlock exits 2; no terminal warns and continues. The block runs before `mise bootstrap --adopt`.
- `test/integration/bootstrap/install-checkout-update.spec.ts`, on temp git repos: a clean checkout behind origin
  is fast-forwarded; a dirty one, one on another branch, or one that diverged is left as is with a warning.
- Spec for `system.toml`: every package entry is limited to Linux and none has an `apt:` prefix (behaviour: macOS
  never installs these; not the package names).
- Spec for the move-aside step on Linux: real folder moved with a timestamp, link and missing path untouched.

### Docs (owner's requirement: every relevant doc updated)

- `README.md` (Install): name Omarchy/Arch next to macOS and Debian/Ubuntu; a short, prominent **"If install
  stops"** note: fix the cause shown in the log (`~/.local/state/dots/logs/latest.log`), then run the same one-liner
  again; no cleanup is needed; what a rerun keeps (age key, GitHub login, moved-aside files) and updates (the
  checkout, when clean). Also the `DOTS_BRANCH` row: a rerun fast-forwards to it.
- `docs/BOOTSTRAP.md`: Overview (own mise, sudo unlock, checkout update, Arch); Linux packages come from the
  distribution's manager; the `app-files` row in the step table covers the Linux moves; a **Rerunning install**
  recipe; Gotchas: why `install` unlocks sudo (stderr goes to the log, so mise sees no terminal) and why a system
  mise is never used.
- `docs/REINSTALL.md`: the runbook and Phase 4 point at the rerun note; Linux (Debian, Arch) named where the
  runbook says Mac only by habit, not where it is genuinely macOS-only. Make both one-liners the same form
  (`curl … | bash`).
- `docs/DOCKER.md`: the Arch image, its `--distro arch` commands, amd64-only, the CI matrix.
- `AGENTS.md`: the quality gate's container line also covers `--distro arch`.
- An ADR in `docs/adr/` for "install uses its own mise and unlocks sudo itself", if `docs/adr/README.md`'s criteria
  call for one (builder's call).

## Order of work

1. `install` specs, then the own-mise, sudo-unlock and checkout-update blocks; `min_version`.
2. Package list and the apt-only file.
3. Move-aside on Linux; nvim and ghostty portability.
4. Arch Dockerfile, tasks, CI matrix; Arch container green locally (`build` + `test`), then the Debian image still
   green, and every gate in `AGENTS.md`.
5. Docs (section above).
6. Only then: rerun the one-liner on the Omarchy VM over its failed state, with `DOTS_BRANCH=fix/install-omarchy`
   (fetching `install` from that branch too), and fix what only arm64/Omarchy shows.

## Left to the builder

- Exact mise condition for the apt-only file; exact refresher mechanics; whether the Omarchy theme fallback for
  ghostty is kept.
- Wording of messages and docs (`docs/BOOTSTRAP.md`, `docs/DOCKER.md`, `docs/REINSTALL.md` mention of Arch).
