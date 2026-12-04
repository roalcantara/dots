#!/usr/bin/env bash
#MISE description="Stop and trash dev.mise LaunchAgents the config no longer declares"
#USAGE flag "--dry-run" help="List the leftovers without removing them"
. "${BASH_SOURCE%/*}/_lib.sh"
set -euo pipefail

launchd_is_macos || {
  echo "does not apply: not macOS"
  exit 0
}

leftovers="$(launchd_leftovers)"
if [ -z "$leftovers" ]; then
  echo "no leftover LaunchAgents"
  exit 0
fi
while IFS= read -r plist; do
  label="$(basename "$plist" .plist)"
  if [ "${usage_dry_run:-false}" = true ]; then
    echo "would remove $label ($plist)"
    continue
  fi
  # Not loaded is fine: the plist still goes.
  launchctl bootout "gui/$(id -u)/$label" 2> /dev/null || true
  gomi "$plist"
  echo "removed $label"
done <<< "$leftovers"
