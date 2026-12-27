#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Add the user to the docker group on Linux, so docker runs without sudo from the next login"
#DOTS artifact=-
# The system packages install docker (conf.d/system.toml), whose socket only root and the docker group can open.
# Checks /etc/group, not this process's groups: a group added by an earlier run applies only at the next login.
# Until then `newgrp docker` gives it to one shell. Never prompts: install unlocks sudo before mise bootstrap.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
has_profile desktop || exit 0
is_macos && exit 0
bootstrap_init

members="$(getent group docker)" || exit 0 # no docker group: docker is not installed
user="${USER:-$(id -un)}"
case ",${members##*:}," in *",$user,"*) exit 0 ;; esac

if sudo -n usermod -aG docker "$user"; then
  echo "bootstrap: added $user to the docker group; it applies at the next login (now: newgrp docker)" >&2
else
  warn "docker group (run: sudo usermod -aG docker $user)"
fi
