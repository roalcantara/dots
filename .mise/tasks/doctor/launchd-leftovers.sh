#!/usr/bin/env bash
#MISE hide=true
#MISE description="Report LaunchAgents the config no longer declares"
. "${BASH_SOURCE%/*}/../launchd/_lib.sh"
set -euo pipefail

launchd_is_macos || {
  echo "does not apply: not macOS"
  exit 0
}

leftovers="$(launchd_leftovers)"
[ -n "$leftovers" ] || exit 0
while IFS= read -r plist; do
  echo "leftover LaunchAgent: $(basename "$plist" .plist) ($plist)"
done <<< "$leftovers"
echo "remove them with: mise run launchd:prune"
exit 1
