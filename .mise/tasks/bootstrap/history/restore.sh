#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Restore the private dotfile history (fetch-only, pull, then sync)"
#DOTS artifact=-
# Connects the private dots-history origin in fetch-only mode first so a fresh machine never publishes over remote
# history, pulls the tracked files, and only then switches to sync mode. Skips when already connected. A history this
# machine saved before it was ever connected moves to ~/.local/state/dots/pre-install-<timestamp>/mise-history.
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

# mise dot status lists the connected repository on the line after "Repository", then its mode (mise dot origin can
# report no connection on a machine whose history is connected, so it is not trusted here).
status="$(mise dot status 2> /dev/null || true)"
current_url="$(printf '%s\n' "$status" | awk '/^Repository/ { getline; print $1; exit }')"
mode="$(printf '%s\n' "$status" | sed -nE 's/.*Mode: ([a-z-]+).*/\1/p' | head -n 1)"
if [ -n "$current_url" ] && [ "${current_url%.git}" = "${history_url%.git}" ]; then
  [ "$mode" = sync ] && exit 0 # connected and syncing: done
fi
# Inside mise bootstrap, a pull cannot apply: attached to the run's operation (__MISE_HISTORY_OPERATION) it has no
# recovery operation of its own, and detached it waits on the run's history lock (mise 2026.12.16 history/scope.rs;
# desktop test, 2026-12-24). install restores it after the run; elsewhere run `mise run dots setup history`.
if [ -n "${__MISE_HISTORY_OPERATION:-}" ]; then
  echo "bootstrap:history: deferred until mise bootstrap ends (install restores it then; or: mise run dots setup history)"
  exit 0
fi

# The mise-history service (config/mise/conf.d/bootstrap.toml) keeps the history folder open. "|| true": a container
# or a skipped services phase has none.
watcher()
          {
  local label=dev.mise.mise-history domain
  if is_macos; then
    domain="gui/$(id -u)"
    if [ "$1" = stop ]; then
      launchctl bootout "$domain/$label" 2> /dev/null || true
    elif [ -e "$HOME/Library/LaunchAgents/$label.plist" ]; then
      launchctl bootstrap "$domain" "$HOME/Library/LaunchAgents/$label.plist" \
                                                                              || echo "bootstrap:history: the watcher did not start; run: mise bootstrap services apply" >&2
    fi
  elif command -v systemctl > /dev/null; then
    systemctl --user "$1" "$label.service" 2> /dev/null || true
  fi
}

connect()
          {
  mise dot origin set "$history_url" --sync fetch-only
}

# Files in ~/.ssh before the first run make mise save checkpoints here, and it never joins them to the origin's. Its
# own way out, `mise bootstrap --adopt --replace-history`, would make the history repository the global config. Only on
# that refusal, and only on a machine never connected: move the local history aside (nothing is deleted), then retry.
connect_fresh()
                {
  local errors aside history="${MISE_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/mise}/history"
  errors="$(mktemp)"
  if connect 2> "$errors"; then
    cat "$errors" >&2
    rm -f "$errors"
    return 0
  fi
  if ! grep -q 'histories are unrelated' "$errors" || [ ! -d "$history" ]; then
    cat "$errors" >&2
    rm -f "$errors"
    return 1
  fi
  rm -f "$errors"
  aside="$HOME/.local/state/dots/pre-install-$(date +%Y%m%d%H%M%S)"
  mkdir -p "$aside"
  trap 'watcher start' EXIT
  watcher stop
  mv "$history" "$aside/mise-history"
  echo "bootstrap:history: moved this machine's own mise history to $aside/mise-history; connecting to yours" >&2
  connect
}

# Connected in fetch-only: an earlier run stopped early. Otherwise connect fetch-only first.
if [ -z "$current_url" ] || [ "$current_url" = none ]; then
  connect_fresh
elif [ "${current_url%.git}" != "${history_url%.git}" ]; then
  connect
fi
mise dot pull
mise dot origin set "$history_url" --sync sync
