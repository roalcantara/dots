#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Restore the private dotfile history (fetch-only, pull, then sync)"
#DOTS artifact=-
# Connects the private dots-history origin in fetch-only mode first so a fresh machine never publishes over remote
# history, pulls the tracked files, and only then switches to sync mode. Skips when already connected.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
has_profile desktop || exit 0
bootstrap_init
# mise bootstrap exports this so the mise its hooks start attach to its operation and record nothing; `mise dot pull`
# then has no recovery operation of its own and refuses to apply ("incoming application requires an active recovery
# operation", mise 2026.12.16 history/scope.rs). The outer bootstrap takes the lock only at its first write.
unset __MISE_HISTORY_OPERATION

history_url="${DOTS_HISTORY:-${DOTS_HISTORY_DEFAULT:-}}"
if [ -z "$history_url" ] && [ -r "$DOTS_DIR/config/mise/conf.d/vars.yaml" ]; then
  history_url="$(sed -nE 's/^[[:space:]]*dots_history:[[:space:]]*([^[:space:]#]+).*/\1/p' "$DOTS_DIR/config/mise/conf.d/vars.yaml" | head -n 1)"
fi
if [ -z "$history_url" ]; then
  echo "bootstrap:history: dots_history is unset (set DOTS_HISTORY or config/mise/conf.d/vars.yaml)" >&2
  exit 2
fi

# mise dot status lists the connected repository on the line after "Repository", then its mode (mise dot origin can
# report no connection on a machine whose history is connected, so it is not trusted here).
status="$(mise dot status 2> /dev/null || true)"
current_url="$(printf '%s\n' "$status" | awk '/^Repository/ { getline; print $1; exit }')"
mode="$(printf '%s\n' "$status" | sed -nE 's/.*Mode: ([a-z-]+).*/\1/p' | head -n 1)"
if [ -n "$current_url" ] && [ "${current_url%.git}" = "${history_url%.git}" ]; then
  # Connected and syncing: done. Connected but not syncing: an earlier run stopped before the pull; finish it.
  [ "$mode" = sync ] && exit 0
else
  mise dot origin set "$history_url" --sync fetch-only
fi
mise dot pull
mise dot origin set "$history_url" --sync sync
