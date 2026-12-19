#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Link ~/.local/bin/yb to the yb the Brewfile builds"
#DOTS artifact=.local/bin/yb
# The Brewfile builds yb (github.com/roalcantara/yb) with cargo into $CARGO_HOME/bin. Karabiner, yabai, SwiftBar and
# Raycast call ~/.local/bin/yb, so this links it there. Replaces only a link (before the Rust yb it pointed at
# config/bin/yb), never a real file. Without an installed yb it leaves things as they are: brew-bundle.failed says why.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
is_macos || exit 0
bootstrap_init

yb="${CARGO_HOME:-$HOME/.cargo}/bin/yb"
link="$HOME/.local/bin/yb"
if [ -x "$yb" ] && {
                     [ -L "$link" ] || [ ! -e "$link" ]
}; then
  mkdir -p "${link%/*}" && ln -sfn "$yb" "$link" || warn "yb link"
fi
