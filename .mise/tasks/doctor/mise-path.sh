#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Verify mise is the standalone ~/.local/bin/mise and the history watcher runs a path updates keep"
# mise writes the resolved path of the mise that applies [bootstrap.services.mise-history] into the watcher's unit or
# LaunchAgent. Homebrew's resolves to Cellar/mise/<version>, which `brew upgrade` deletes: the watcher then stops
# starting and history sync stops without a word (docs/adr/0006). Homebrew's mise also comes first on zsh's PATH.
. "${BASH_SOURCE%/*}/../bootstrap/_lib.sh"
set -euo pipefail

has_profile desktop || {
  echo "does not apply: profile is not desktop"
  exit 0
}

failed=0
fail()
       {
  echo "mise-path: $*" >&2
  failed=1
}

own="$HOME/.local/bin/mise"
if [ -L "$own" ] || [ ! -x "$own" ]; then
  fail "$own is not the standalone mise (a link or missing); rerun: bash ~/.local/share/dots/install"
fi
for prefix in ${DOTS_BREW_PREFIXES:-/opt/homebrew /home/linuxbrew/.linuxbrew}; do
  if [ -e "$prefix/bin/mise" ]; then
    fail "Homebrew's mise ($prefix/bin/mise) shadows $own on zsh's PATH; run: brew uninstall mise"
  fi
done
if is_macos; then
  watcher="$HOME/Library/LaunchAgents/dev.mise.mise-history.plist"
else
  watcher="$HOME/.config/systemd/user/dev.mise.mise-history.service"
fi
if [ -e "$watcher" ] && grep -q '/Cellar/mise/' "$watcher"; then
  fail "$watcher runs Homebrew's versioned mise; run with $own: mise bootstrap services apply mise-history"
fi
exit "$failed"
