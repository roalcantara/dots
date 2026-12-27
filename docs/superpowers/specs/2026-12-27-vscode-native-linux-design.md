# Native VS Code on Linux desktops

## Intent

VS Code on Omarchy must commit with the repo's git hooks and open a zsh terminal, as it does on macOS.

## Problem

The Brewfile installs VS Code on Linux as the Flathub app `com.visualstudio.code`. Everything VS Code runs (the git
extension, git hooks, the integrated terminal, linters, language servers) runs inside the Flatpak sandbox, where:

- `XDG_CONFIG_HOME` is `~/.var/app/com.visualstudio.code/config`, so git does not read `~/.config/git/config`: a
  commit fails with "Author identity unknown".
- `XDG_DATA_HOME` is redirected, so `mise x -- hk run pre-commit` (the pre-commit hook) cannot find `hk`.
- There is no zsh: the `zsh` default profile does not exist and the terminal falls back to `/bin/sh` (observed in
  `ptyhost.log`), which froze.

Running zsh on the host (`host-spawn zsh -il`) gives the normal XDG paths, the git identity and hk: the host
toolchain is fine, the sandbox is the problem.

The Flatpak was chosen so that Omarchy's `omarchy-theme-set-vscode`, which edits `workbench.colorTheme` in
`~/.config/Code/User/settings.json` on each theme change, would not write through the link into the repo. That script
skips VS Code when the toggle file `~/.local/state/omarchy/toggles/skip-vscode-theme-changes` exists.

## Goals

- Linux desktops run VS Code from the native package: `visual-studio-code-bin` from Omarchy's signed `[omarchy]`
  repository (it ships `aarch64` and `x86_64`), installed with `omarchy-pkg-add-curated` (no password in the local
  session).
- The settings, keybindings and snippets links target `~/.config/Code/User` on Linux.
- The Omarchy theme toggle exists before the links do, so Omarchy never edits the repo's `settings.json`.
- A machine that has the Flatpak moves to the native app in one bootstrap run: its extensions are installed in the
  native app, then the Flatpak is uninstalled (its data under `~/.var/app` stays).
- Linux has its own `zsh -il` terminal profile.
- `mise doctor project` reports a VS Code Flatpak left installed on a Linux desktop.
- VS Code started from the launcher gets the login shell's environment: the launcher runs `code`, which VS Code
  counts as a command-line launch (`VSCODE_CLI=1`) and so skips it, leaving git hooks the bare session `PATH` (mise's
  shims first, no Homebrew). A commit failed with "No version is set for shim: hk".
- In a virtual machine, VS Code draws with the CPU: on QEMU's virtio-gpu the native app froze the moment the terminal
  opened (zsh was idle at its prompt; the window's renderer hung), and `code --disable-gpu` fixed it.

## Non-goals

- Linux distributions without Omarchy: the step says to install VS Code by hand and carries on.
- Moving Flatpak state (sign-ins, window state) to the native app.
- Omarchy theming of VS Code: the colour theme stays whatever `config/vscode/settings.json` says.

## Anti-goals

- Never run `omarchy-install-editor-vscode`: it overwrites `~/.config/Code/User/settings.json` with `>`, through the
  link, and launches VS Code.
- Never edit an existing `~/.vscode/argv.json`, except to add `"disable-hardware-acceleration": true` in a VM when the
  key is not set either way.
- Never edit an existing `~/.config/code-flags.conf` beyond appending `--force-user-env` when no active line has it.
- Never turn the GPU off in the linked `settings.json` (`terminal.integrated.gpuAcceleration` has no per-OS form): a
  real machine keeps GPU drawing.
- Never delete `~/.var/app/com.visualstudio.code` (no `--delete-data`).

## Design

- `config/homebrew/Brewfile`: drop `flatpak "com.visualstudio.code"`. The `flatpak` system package and Flathub remote
  stay (other Flatpak apps use them).
- `.mise/tasks/bootstrap/_lib.sh` `vscode_user_dir`: Linux returns `~/.config/Code/User`;
  `config/mise/conf.d/dotfiles.toml` Linux variants point there.
- `bootstrap:dotfiles:move-aside` (pre-dotfiles): on a Linux desktop where `omarchy-theme-set-vscode` exists, create
  the `skip-vscode-theme-changes` toggle.
- New step `bootstrap:vscode:install`, first in the `vscode` part (post-dotfiles, and `dots finish`), Linux desktops
  only:
  1. `code` missing: `omarchy-pkg-add-curated visual-studio-code-bin`; without that command, print how to install VS
     Code and exit 0. A failed install warns (`warn`).
  2. `~/.vscode/argv.json` missing: write Omarchy's (`"password-store": "gnome-libsecret"`). When
     `systemd-detect-virt --vm` says this is a VM and no uncommented `"disable-hardware-acceleration"` line exists,
     add `"disable-hardware-acceleration": true,` after the first line that starts with `{` (awk, so the specs pass
     with BSD tools).
  3. `~/.config/code-flags.conf` (Arch's `/usr/bin/code` adds each line to every launch) has no active
     `--force-user-env` line: append one, on a new line.
  4. `flatpak info com.visualstudio.code` succeeds: install each extension from
     `flatpak run --command=code com.visualstudio.code --list-extensions` with `code --install-extension`, then
     `flatpak uninstall --noninteractive com.visualstudio.code`. Failures warn.
- `config/vscode/settings.json`: `terminal.integrated.profiles.linux.zsh` = `zsh -il`.
- New doctor check `vscode-flatpak` (Linux): fails while `com.visualstudio.code` is installed as a Flatpak.

## Left to the builder

- The test seams (stub commands on `PATH`, `DOTS_UNAME`) and the messages' wording.
