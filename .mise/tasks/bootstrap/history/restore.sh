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

history_url="${DOTS_HISTORY:-${DOTS_HISTORY_DEFAULT:-}}"
if [ -z "$history_url" ] && [ -r "$DOTS_DIR/config/mise/conf.d/vars.yaml" ]; then
  history_url="$(sed -nE 's/^[[:space:]]*dots_history:[[:space:]]*([^[:space:]#]+).*/\1/p' "$DOTS_DIR/config/mise/conf.d/vars.yaml" | head -n 1)"
fi
if [ -z "$history_url" ]; then
  echo "bootstrap:history: dots_history is unset (set DOTS_HISTORY or config/mise/conf.d/vars.yaml)" >&2
  exit 2
fi

origin="$(mise dot origin 2> /dev/null || true)"
current_url="${origin%%[[:space:]]*}"
if [ -n "$current_url" ] && [ "${current_url%.git}" = "${history_url%.git}" ]; then
  exit 0
fi

mise dot origin set "$history_url" --sync fetch-only
mise dot pull
mise dot origin set "$history_url" --sync sync
