#!/usr/bin/env bash
# Shared strict container bootstrap runner called by distros/{arch,debian}/Dockerfile and PR CI.
# Runs `install` itself with DOTS_PROFILE=container and DOTS_STRICT=1 from $HOME, and checks that
# miserc.local.toml saved the container profile so `mise doctor project` cannot pass vacuously.
set -euo pipefail

# The Dockerfile's ENV PATH, here too: bootstrap hooks call mise and brew by name, and sudo (PR CI) resets PATH.
export PATH="$HOME/.local/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"
export DOTS_PROFILE=container
export DOTS_STRICT=1

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
install_script="${DOTS_INSTALL:-$script_dir/../install}"

# From HOME: in the caller's folder (PR CI: the root-owned checkout) mise would load and lock its mise.toml.
cd "$HOME"
bash "$install_script"

# The container doctor checks learn their profile from the saved env; without it they all "do not apply" and pass.
grep -qF '"container"' "$HOME/.config/mise/miserc.local.toml" 2> /dev/null || {
  echo "bootstrap.sh: install did not save the container profile (~/.config/mise/miserc.local.toml)" >&2
  exit 1
}
