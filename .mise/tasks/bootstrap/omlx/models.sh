#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Download the oMLX models that are missing (macOS, once oMLX is installed)"
#DOTS artifact=.omlx/models
# oMLX models (macOS, once oMLX is installed: the Brewfile formula or the .app): download only the missing ones.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
has_profile desktop || exit 0
bootstrap_init

command -v hf > /dev/null || exit 0
command -v omlx > /dev/null || [ -d /Applications/oMLX.app ] || exit 0
for model in mlx-community/parakeet-tdt-0.6b-v3 Jundot/gemma-4-E2B-it-oQ4e-mtp \
  mlx-community/Qwen3-4B-Instruct-2507-4bit; do
  dir="$HOME/.omlx/models/$model"
  [ -f "$dir/config.json" ] || hf download "$model" --local-dir "$dir" || warn "oMLX model $model"
done
