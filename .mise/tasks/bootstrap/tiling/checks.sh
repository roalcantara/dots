#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Clone the kb Raycast extension, link its agent commands, and say what bootstrap cannot do for tiling"
#DOTS artifact=Work/kb
# Tiling (docs/TILING.md): clone the kb Raycast extension (its yabai strip and Hotkeys command), and say what
# bootstrap cannot do itself. [bootstrap.repos] has no os key, so the clone lives here.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
has_profile desktop || exit 0
bootstrap_init
is_macos || exit 0

kb="$HOME/Work/kb"
if [ ! -d "$kb" ]; then
  # HTTPS through the gh login, as gopass/store.sh: on a fresh machine the SSH keys arrive only after mise bootstrap.
  git -c credential.helper= -c 'credential.https://github.com.helper=!gh auth git-credential' \
    clone https://github.com/roalcantara/kb-raycast.git "$kb" || warn "clone kb-raycast"
fi

# kb-raycast owns the /kb:* agent commands; add them to the ~/.agents/commands folder (docs/BOOTSTRAP.md). Link only
# into a real folder: a legacy ~/.agents/commands link points into the dots repo, which must not hold this link.
commands="$HOME/.agents/commands"
if [ -d "$kb/docs/doctrine/kb/commands" ] && [ -d "$commands" ]; then
  if [ -L "$commands" ]; then
    echo "bootstrap: ~/.agents/commands is still a link; run mise bootstrap (or dots setup app-files) to make it a folder, then rerun" >&2
  elif [ -e "$commands/kb" ] && [ ! -L "$commands/kb" ]; then
    echo "bootstrap: ~/.agents/commands/kb is not a link; move it aside to link kb-raycast's commands" >&2
  else
    ln -sfn "$kb/docs/doctrine/kb/commands" "$commands/kb"
  fi
fi
tiling_hint=false
case "$("${DOTS_CSRUTIL:-csrutil}" status 2> /dev/null)" in
  *"status: enabled"*)
    echo "bootstrap: SIP is fully on; yabai's scripting addition needs it partly off. In Recovery: csrutil enable --without fs --without debug --without nvram" >&2
    tiling_hint=true
    ;;
esac
if ! "${DOTS_YABAI:-/opt/homebrew/bin/yabai}" -m query --spaces > /dev/null 2>&1; then
  echo "bootstrap: yabai is not answering; grant it Accessibility (System Settings > Privacy & Security)" >&2
  tiling_hint=true
fi
if $tiling_hint; then
  echo "bootstrap: tiling setup steps: docs/TILING.md" >&2
fi
