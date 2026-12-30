#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Trust the checkout's config directory for later shells"
# `mise bootstrap --from` trusts the fetched config only for that run; later shells read ~/.config/mise/conf.d
# through the symlink and require the resolved config root (<DOTS_DIR>/config) to be trusted.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
bootstrap_init

mise trust -q "$DOTS_DIR/config"
