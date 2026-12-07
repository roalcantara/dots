#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Install the Bun modules config/bin's scripts need"
#DOTS artifact=-
# Bun modules for config/bin (sptrack's image renderer); desktop-only because bun is not in the container tier.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
has_profile desktop || exit 0
bootstrap_init

mise -C "$DOTS_DIR/config/bin" run deps || warn "bin:deps"
