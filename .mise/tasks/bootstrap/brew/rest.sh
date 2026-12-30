#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Install the whole Brewfile: what the first setup left out (mise run dots finish)"
#DOTS artifact=-
# The bootstrap stops at the Brewfile's desktop tier (brew/bundle.sh). With no profile every entry counts, and
# --no-upgrade installs only what is missing.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
has_profile desktop || exit 0
bootstrap_init

export HOMEBREW_NO_AUTO_UPDATE=1 HOMEBREW_NO_ANALYTICS=1 HOMEBREW_NO_ENV_HINTS=1
export XDG_CONFIG_HOME="${XDG_CONFIG_HOME:-$HOME/.config}"
export HOMEBREW_BUNDLE_FILE="${HOMEBREW_BUNDLE_FILE:-$DOTS_DIR/config/homebrew/Brewfile}"
state="${XDG_STATE_HOME:-$HOME/.local/state}/dots"
mkdir -p "$state"
if env -u HOMEBREW_DOTS_PROFILE brew bundle install --no-upgrade 2>&1 | tee "$state/brew-bundle.log"; then
  rm -f "$state/brew-bundle.failed"
  exit 0
fi
failed="$(sed -nE 's/^(Installing|Tapping) (.+) has failed!$/\2/p' "$state/brew-bundle.log" | sort -u | paste -sd ' ' -)"
printf '%s\n' "${failed:-unknown (see the log)}" > "$state/brew-bundle.failed"
echo "brew bundle could not install: ${failed:-unknown} (log: $state/brew-bundle.log)" >&2
exit 1
