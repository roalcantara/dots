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

# omarchy update re-runs itself in script(1) to keep a log. That is a new terminal, where the sudo ticket install
# unlocked does not count, so it asked for the password again. OMARCHY_UPDATE_LOGGED=1 (what Omarchy's own channel
# switch sets) keeps it on this terminal; write the log here, since its last step checks it for initramfs errors.
OMARCHY_UPDATE_LOGGED=1 omarchy update -y 2>&1 | tee "${DOTS_OMARCHY_LOG:-/tmp/omarchy-update.log}"

modules_dir="${DOTS_KERNEL_MODULES:-/usr/lib/modules}"
reboot_marker="$HOME/.local/state/omarchy/reboot-required"
if [ ! -d "$modules_dir/$(uname -r)" ] || [ -e "$reboot_marker" ]; then
  # install reads this marker after mise returns and ends with the reboot line instead of an error.
  marker="${XDG_STATE_HOME:-$HOME/.local/state}/dots/reboot-required"
  mkdir -p "${marker%/*}" && : > "$marker"
  echo "Omarchy updated the system and needs a reboot. Reboot, then continue with: bash ~/.local/share/dots/install" >&2
  exit 1
fi
