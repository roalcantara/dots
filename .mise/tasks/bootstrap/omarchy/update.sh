#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Refresh Omarchy before installing packages and stop if a reboot is required"
#MISE skip_if='! command -v omarchy >/dev/null'
# Omarchy blocks a direct `pacman -Syu` through a hook, so refresh through `omarchy update -y` instead, and only
# when at least one system package is missing (avoiding an extra snapshot on reruns where everything is installed).
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
bootstrap_init

command -v omarchy > /dev/null || exit 0

if mise bootstrap packages status --missing > /dev/null 2>&1; then
  exit 0
fi

omarchy update -y

modules_dir="${DOTS_KERNEL_MODULES:-/usr/lib/modules}"
reboot_marker="$HOME/.local/state/omarchy/reboot-required"
if [ ! -d "$modules_dir/$(uname -r)" ] || [ -e "$reboot_marker" ]; then
  # install reads this marker after mise returns and ends with the reboot line instead of an error.
  marker="${XDG_STATE_HOME:-$HOME/.local/state}/dots/reboot-required"
  mkdir -p "${marker%/*}" && : > "$marker"
  echo "Omarchy updated the system and needs a reboot. Reboot, then continue with: bash ~/.local/share/dots/install" >&2
  exit 1
fi
