#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Prepare ~/.agents/commands, and move app-written VS Code and Karabiner files aside, before the dots links"
# A link never replaces a real file, and VS Code (or Settings Sync) and Karabiner-Elements write real ones on first
# launch. Move them aside, never delete, so the links apply. Also runs before mise dot apply.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail

# ~/.agents/commands is a real folder: mise links each dots command into it, and the tiling step adds kb's. It used
# to be one link to config/agents/commands, so replace that link (only the link; the repo is untouched) before anything
# writes through it into the repo. Every profile needs the folder: ~/.claude/commands links to it.
commands="$HOME/.agents/commands"
if [ -L "$commands" ]; then
  rm "$commands"
  echo "bootstrap: replaced the ~/.agents/commands link with a folder; dots links each command into it" >&2
fi
mkdir -p "$commands"

is_macos || exit 0
bootstrap_init

user="${DOTS_VSCODE_USER:-$HOME/Library/Application Support/Code/User}"
mkdir -p "$user"
stamp="$(date +%Y%m%d%H%M%S)"
for p in "$user/settings.json" "$user/keybindings.json" "$user/snippets" "$HOME/.config/karabiner"; do
  if [ -e "$p" ] && [ ! -L "$p" ]; then
    mv "$p" "$p.pre-dots-$stamp"
    echo "bootstrap: moved $p to $p.pre-dots-$stamp; dots links it to the repo" >&2
  fi
done
