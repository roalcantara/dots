#!/usr/bin/env bash
#MISE hide=true
#MISE description="Report a VS Code Flatpak left installed on Linux"
# The Flathub VS Code runs git, its hooks and the terminal in a sandbox without ~/.config/git, mise's tools or zsh.
# bootstrap:vscode:install replaces it with the native app; this reports a machine where that did not happen.
set -euo pipefail

if [ "${DOTS_UNAME:-$(uname -s)}" != Linux ] || ! command -v flatpak > /dev/null; then
  echo "does not apply: no Flatpak"
  exit 0
fi
flatpak info com.visualstudio.code > /dev/null 2>&1 || exit 0
echo "VS Code is installed as a Flatpak (com.visualstudio.code): commits and the terminal break in its sandbox"
echo "replace it with the native app: mise run dots setup vscode"
exit 1
