#!/usr/bin/env bash
# Shared by doctor:launchd-leftovers and launchd:prune. Sourced, never run (not executable, so mise does not list it).
# A leftover is a ~/Library/LaunchAgents/dev.mise.*.plist that `mise bootstrap macos launchd-agents status` does not
# list: bootstrap installs and loads agents but never removes one dropped from the config.

# True on macOS. DOTS_UNAME overrides `uname -s` (tests).
launchd_is_macos()
                   {
  [ "${DOTS_UNAME:-$(uname -s)}" = Darwin ]
}

# Print each leftover plist path, one per line, sorted. Returns 1, printing nothing, when the configured agents
# cannot be listed: a failed status must never make every agent look like a leftover.
launchd_leftovers()
                    {
  local status dir="$HOME/Library/LaunchAgents" plist label
  if ! status="$("${DOTS_MISE:-mise}" bootstrap macos launchd-agents status)"; then
    echo "launchd: cannot list the configured LaunchAgents (mise bootstrap macos launchd-agents status failed)" >&2
    return 1
  fi
  [ -d "$dir" ] || return 0
  for plist in "$dir"/dev.mise.*.plist; do
    [ -e "$plist" ] || continue
    label="$(basename "$plist" .plist)"
    awk -v l="$label" '$2 == l { found = 1 } END { exit !found }' <<< "$status" || echo "$plist"
  done | sort
}
