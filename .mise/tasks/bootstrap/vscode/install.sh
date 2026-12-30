#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Install the native VS Code on Linux and move off the Flathub app"
#DOTS artifact=.vscode/argv.json
# Linux desktops run the native VS Code, not the Flathub app: its sandbox moves XDG_CONFIG_HOME and XDG_DATA_HOME, so
# git commits without ~/.config/git/config, the hk hook cannot find mise's tools, and the terminal has no zsh.
# macOS gets the Brewfile's cask. Never omarchy-install-editor-vscode: it overwrites the linked settings.json.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
is_macos && exit 0
has_profile desktop || exit 0
bootstrap_init

flatpak_app=com.visualstudio.code

if ! command -v code > /dev/null; then
  if command -v omarchy-pkg-add-curated > /dev/null; then
    # Omarchy's signed repository; no password in the local session.
    omarchy-pkg-add-curated visual-studio-code-bin || warn "VS Code install"
  else
    echo "bootstrap: install VS Code from your distribution (the native package, not the Flatpak)" >&2
  fi
fi

# Omarchy's own launcher arguments: keep sign-ins in the desktop keyring. A file already there is the owner's.
argv="$HOME/.vscode/argv.json"
if [ ! -e "$argv" ]; then
  mkdir -p "${argv%/*}"
  printf '{\n  "password-store": "gnome-libsecret"\n}\n' > "$argv"
fi

# The launcher runs `code`, which VS Code counts as a command-line launch (VSCODE_CLI=1): it then skips the login
# shell's environment, so git and its hooks got the bare session PATH (mise's shims first, no Homebrew) and the hk hook
# failed. --force-user-env loads it anyway. Arch's /usr/bin/code adds each line of this file to every launch.
flags="${XDG_CONFIG_HOME:-$HOME/.config}/code-flags.conf"
if ! grep -Eqs '^[[:space:]]*--force-user-env([[:space:]#]|$)' "$flags"; then
  mkdir -p "${flags%/*}"
  # Start a new line when the owner's last one has no newline.
  if [ -s "$flags" ] && [ -n "$(tail -c 1 "$flags")" ]; then echo >> "$flags"; fi
  echo "--force-user-env" >> "$flags"
fi

# In a virtual machine, VS Code's GPU drawing froze the window as soon as the terminal opened (WebGL on QEMU's
# virtio-gpu), so draw with the CPU there. argv.json is this machine's file, not linked, so a real machine keeps the
# GPU. The only edit to an owner's file: add the key after the first {, unless it is already set either way.
key='"disable-hardware-acceleration"'
in_vm()
       {
  command -v systemd-detect-virt > /dev/null && systemd-detect-virt --vm --quiet
}
if in_vm && ! grep -Eq "^[[:space:]]*$key" "$argv"; then
  # awk, not sed: BSD sed (the owner's Mac runs the specs) has no 0,/re/ address. cat keeps a linked file a link.
  tmp="$(mktemp)"
  awk -v line="  $key: true," '!done && /^[[:space:]]*\{/ { sub(/\{/, "{\n" line); done = 1 } 1' "$argv" > "$tmp"
  cat "$tmp" > "$argv"
  rm -f "$tmp"
  echo "bootstrap: turned off VS Code's hardware acceleration in $argv (a virtual machine)" >&2
fi

# A machine bootstrapped with the Flathub app: carry its extensions over, then remove it. Its data under ~/.var/app
# stays. Only once the native app is there, so a failed install leaves an editor.
if command -v code > /dev/null && command -v flatpak > /dev/null && flatpak info "$flatpak_app" > /dev/null 2>&1; then
  echo "bootstrap: moving VS Code from the Flatpak to the native app" >&2
  flatpak run --command=code "$flatpak_app" --list-extensions 2> /dev/null | while IFS= read -r ext; do
    [ -n "$ext" ] || continue
    code --install-extension "$ext" > /dev/null 2>&1 || warn "VS Code extension $ext"
  done
  flatpak uninstall --noninteractive "$flatpak_app" || warn "VS Code Flatpak uninstall"
fi
