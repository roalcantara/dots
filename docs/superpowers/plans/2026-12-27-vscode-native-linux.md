# Native VS Code on Linux Implementation Plan

> Steps use checkbox (`- [ ]`) syntax for tracking: tick each step (`- [x]`) when it is done, before the next task.

**Goal:** VS Code on Omarchy runs natively, so commits run the repo's hooks and the terminal is zsh.

**Spec:** `docs/superpowers/specs/2026-12-27-vscode-native-linux-design.md`

## Global Constraints

- Branch `fix/install-omarchy`; stage named paths only; no push or PR.
- Tests check behaviour, not the owner's config values.

## Task 1: Linux links target ~/.config/Code/User

- [x] `vscode_user_dir` returns `~/.config/Code/User` on Linux; `dotfiles.toml` Linux variants and comments follow
- [x] `move-aside.sh` creates the Omarchy `skip-vscode-theme-changes` toggle on Linux desktops; spec covers it
- [x] `vscode-links.spec.ts` passes

## Task 2: bootstrap:vscode:install

- [x] Spec `vscode-install.spec.ts` (stubs for `code`, `omarchy-pkg-add-curated`, `flatpak`): container no-op, macOS
  no-op, installs when missing, skips when present, no Omarchy prints a hint, argv.json written only when missing,
  Flatpak extensions moved and Flatpak uninstalled
- [x] `.mise/tasks/bootstrap/vscode/install.sh`; `vscode` part runs it before settings-sync
- [x] `settings-sync.sh` artifact becomes `.config/Code`

## Task 3: Brewfile, settings, doctor

- [x] Drop the Flatpak from the Brewfile
- [x] `terminal.integrated.profiles.linux.zsh` in `config/vscode/settings.json`
- [x] Doctor check `vscode-flatpak` (`.mise/tasks/doctor/vscode-flatpak.sh`)

## Task 4: Docs and desktop test

- [x] `docs/BOOTSTRAP.md` rows, `distros/desktop-test.sh` link paths
- [x] Gates: `mise run test:specs`, `hk check --all`, `mise doctor project`

## Task 5: Switch this machine

- [x] Run `mise run dots setup app-files`, `mise dot apply` (links), `mise run dots setup vscode`
- [x] Native `code` commits from the repo and opens a zsh terminal

## Task 6: CPU drawing in a virtual machine

- [x] Specs: a new argv.json gets the key in a VM; an owner's file gets it once, keeping the rest; an explicit
  `false` stays; a real machine gets nothing
- [x] `bootstrap:vscode:install` adds the key; spec and docs say so
- [x] This machine: the step adds the key; VS Code launched from the launcher opens the terminal

## Task 7: Login shell environment for launcher starts

- [x] Specs: a new `code-flags.conf` gets `--force-user-env`; an owner's file gets it once, keeping theirs; a
  commented-out flag does not count
- [x] `bootstrap:vscode:install` appends the flag; spec and docs say so
- [x] This machine: the step adds the flag; VS Code from the launcher commits through the hk hook
