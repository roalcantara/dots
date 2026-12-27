#!/usr/bin/env bash
# Shared by doctor:launchd-leftovers and launchd:prune. Sourced, never run (not executable, so mise does not list it).
# A leftover is a ~/Library/LaunchAgents/dev.mise.*.plist that neither `mise bootstrap macos launchd-agents status`
# nor `mise bootstrap services status` (label dev.mise.<name>, e.g. the history watcher) lists: bootstrap installs and
# loads agents but never removes one dropped from the config.

# True on macOS. DOTS_UNAME overrides `uname -s` (tests).
launchd_is_macos()
                   {
  [ "${DOTS_UNAME:-$(uname -s)}" = Darwin ]
}

# Print each leftover plist path, one per line, sorted. Returns 1, printing nothing, when the configured agents
# cannot be listed: a failed status must never make every agent look like a leftover.
launchd_leftovers()
                    {
  local status services dir="$HOME/Library/LaunchAgents" plist label
  # From the repo, so mise reads the same config whatever folder the caller started in.
  if ! status="$("${DOTS_MISE:-mise}" -C "${BASH_SOURCE[0]%/*}/../../.." bootstrap macos launchd-agents status)"; then
    echo "launchd: cannot list the configured LaunchAgents (mise bootstrap macos launchd-agents status failed)" >&2
    return 1
  fi
  # mise exits 0 when it found no agents at all (a config it did not load): that is not "none configured".
  if [ -z "$status" ]; then
    echo "launchd: mise listed no configured LaunchAgents; refusing to treat every agent as a leftover" >&2
    return 1
  fi
  if ! services="$("${DOTS_MISE:-mise}" -C "${BASH_SOURCE[0]%/*}/../../.." bootstrap services status)"; then
    echo "launchd: cannot list the configured services (mise bootstrap services status failed)" >&2
    return 1
  fi
  # Each user service as a launchd-agents status line, so one lookup covers both.
  status+=$'\n'"$(awk '{ for (i = 1; i <= NF; i++) if ($i ~ /^user-service:/) { sub(/^user-service:/, "", $i); print $i, "dev.mise." $i } }' <<< "$services")"
  [ -d "$dir" ] || return 0
  for plist in "$dir"/dev.mise.*.plist; do
    [ -e "$plist" ] || continue
    label="$(basename "$plist" .plist)"
    awk -v l="$label" '$2 == l { found = 1 } END { exit !found }' <<< "$status" || echo "$plist"
  done | sort
}
