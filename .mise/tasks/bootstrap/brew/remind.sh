#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Repeat the brew bundle warning, and name the command for what is left, at the end"
# Repeat the post-packages step's warning last, where it is seen (it scrolls away during the bootstrap). Always
# exits 0: a failed optional package must not fail the bootstrap here.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
bootstrap_init

state="${XDG_STATE_HOME:-$HOME/.local/state}/dots"
# `dots finish` writes this once everything the first setup leaves out is in place.
if has_profile desktop && [ ! -e "$state/finished" ]; then
  printf '\nbootstrap: development tools and agent skills are left out of the first setup: mise run dots finish\n' >&2
fi
failed_file="$state/brew-bundle.failed"
[ -s "$failed_file" ] || exit 0
printf '\nbootstrap: brew bundle could not install: %s\n  retry: HOMEBREW_DOTS_PROFILE=desktop brew bundle install (log: %s)\n' \
  "$(cat "$failed_file")" "${failed_file%.failed}.log" >&2
