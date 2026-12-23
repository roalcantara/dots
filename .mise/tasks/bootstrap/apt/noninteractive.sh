#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Configure apt for noninteractive dpkg installs when apt-get is present"
#MISE skip_if='! command -v apt-get >/dev/null'
# Linux (apt): apt runs unattended, so dpkg must never ask about a changed config file (it fails without a terminal,
# e.g. on /etc/zsh/zshenv left by the old install). Keep the existing file; take the package's when untouched.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
bootstrap_init

command -v apt-get > /dev/null || exit 0

target="/etc/apt/apt.conf.d/90dots-noninteractive"
want='Dpkg::Options { "--force-confdef"; "--force-confold"; };'

if [ -f "$target" ] && [ "$(cat "$target")" = "$want" ]; then
  exit 0
fi

sudo_cmd=()
[ "$(id -u)" -eq 0 ] || sudo_cmd=(sudo)
printf '%s\n' "$want" | ${sudo_cmd[@]+"${sudo_cmd[@]}"} tee "$target" > /dev/null
${sudo_cmd[@]+"${sudo_cmd[@]}"} chmod 0644 "$target"
${sudo_cmd[@]+"${sudo_cmd[@]}"} chown root:root "$target"
