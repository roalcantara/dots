#!/usr/bin/env bash
# Shared container bootstrap script called by distros/debian/Dockerfile and PR CI.
# Assumes the repository checkout is already at "$HOME/.local/share/dots" and runs as the image user.
set -euo pipefail

MISE_BIN="$HOME/.local/bin/mise"
# The Dockerfile's ENV PATH, here too: bootstrap hooks call mise and brew by name, and sudo (PR CI) resets PATH.
export PATH="$HOME/.local/bin:/home/linuxbrew/.linuxbrew/bin:$PATH"

# The latest mise, so CI meets a breaking release before a new machine does; min_version in config/mise/config.toml is
# the floor.
[ -x "$MISE_BIN" ] || curl -fsSL https://mise.run | sh

mkdir -p "$HOME/.config"
ln -sfn ../.local/share/dots/config/mise "$HOME/.config/mise"
# mise 2026.12.1+ checks the global conf.d files (~/.config/mise/conf.d, through the link) against the trust of
# their config root, ~/.config, which resolves to config/: trusted_config_paths no longer covers them.
"$MISE_BIN" trust -q "$HOME/.local/share/dots/config"

# From HOME: in the caller's folder (PR CI: the root-owned checkout) mise would load and lock its mise.toml.
cd "$HOME"
DOTS_STRICT=1 "$MISE_BIN" bootstrap -E container --save-env --force-dotfiles --skip user --yes

# The container doctor checks learn their profile from the saved env; without it they all "do not apply" and pass.
grep -qF '"container"' "$HOME/.config/mise/miserc.local.toml" 2> /dev/null || {
  echo "bootstrap.sh: mise bootstrap did not save the container profile (~/.config/mise/miserc.local.toml)" >&2
  exit 1
}
