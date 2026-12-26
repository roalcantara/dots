#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Prepare ~/.agents/commands, keep pre-clone gh login, and move conflicting dotfiles/configs aside"
# A link never replaces a real file or folder, and mise --force-dotfiles deletes conflicting targets without backups
# (Check 1, 2026-12-24). Move conflicting real files/folders aside, never delete, so the links apply safely.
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

stamp="$(date +%Y%m%d%H%M%S)"
aside="$HOME/.local/state/dots/pre-install-$stamp"

# Pre-clone GitHub login: copy ~/.config/gh/hosts.yml into config/gh (0600, never overwriting) and move the real
# ~/.config/gh folder aside so mise's dotfiles phase can link ~/.config/gh -> config/gh.
gh_cfg="$HOME/.config/gh"
if [ -d "$DOTS_DIR/config/gh" ] && [ -d "$gh_cfg" ] && [ ! -L "$gh_cfg" ]; then
  if [ -f "$gh_cfg/hosts.yml" ] && [ ! -e "$DOTS_DIR/config/gh/hosts.yml" ]; then
    (umask 077 && cp "$gh_cfg/hosts.yml" "$DOTS_DIR/config/gh/hosts.yml")
    chmod 0600 "$DOTS_DIR/config/gh/hosts.yml"
  fi
  mkdir -p "$HOME/.local/state/dots"
  mv "$gh_cfg" "$HOME/.local/state/dots/pre-install-gh-$stamp"
  echo "bootstrap: moved ~/.config/gh to ~/.local/state/dots/pre-install-gh-$stamp; dots links it to the repo" >&2
fi

# ~/.ssh is tracked in place by the history (config.toml): mise's [bootstrap.ssh] refuses a symlinked ~/.ssh. Migrate
# the old layout, ~/.ssh linking to a real ~/.config/ssh, with one rename: the new config no longer tracks
# ~/.config/ssh, so the history records no deletion, and ~/.ssh appears whole.
old_ssh_layout()
                {
  local target
  [ -L "$HOME/.ssh" ] && [ -d "$HOME/.config/ssh" ] && [ ! -L "$HOME/.config/ssh" ] || return 1
  target="$(readlink "$HOME/.ssh")"
  [ "$target" = .config/ssh ] || [ "$target" = "$HOME/.config/ssh" ]
}
if old_ssh_layout; then
  rm "$HOME/.ssh"
  mv "$HOME/.config/ssh" "$HOME/.ssh"
  chmod 700 "$HOME/.ssh"
  echo "bootstrap: moved ~/.config/ssh to ~/.ssh (tracked in place now)" >&2
fi
# A connected history means a real ~/.ssh is the tracked folder; before that (a fresh machine) it is foreign.
history_connected()
                    {
  grep -qv '^none$' < <(mise dot status 2> /dev/null | awk '/^Repository/ { getline; print $1; exit }')
}

# Home dotfiles and key dirs: a fresh home has /etc/skel files and may already have ~/.ssh or ~/.gnupg.
# Move non-empty ones aside instead of using --force-dotfiles (which deletes them without backup).
for name in .bashrc .profile .zshenv .ssh .gnupg; do
  path="$HOME/$name"
  if [ -L "$path" ] || [ ! -e "$path" ]; then continue; fi
  if [ "$name" = .ssh ] && history_connected; then continue; fi
  if [ -d "$path" ] && [ -z "$(ls -A "$path")" ]; then
    rmdir "$path"
    continue
  fi
  mkdir -p "$aside"
  mv "$path" "$aside/"
  echo "bootstrap: moved ~/$name to $aside/$name; dots links it to the repo" >&2
done

if ! is_macos; then
  for app in nvim ghostty git; do
    p="$HOME/.config/$app"
    if [ -d "$p" ] && [ ! -L "$p" ]; then
      mkdir -p "$aside"
      mv "$p" "$aside/"
      echo "bootstrap: moved ~/.config/$app to $aside/$app; dots links it to the repo" >&2
    fi
  done
  exit 0
fi

bootstrap_init

user="${DOTS_VSCODE_USER:-$HOME/Library/Application Support/Code/User}"
mkdir -p "$user"
for p in "$user/settings.json" "$user/keybindings.json" "$user/snippets" "$HOME/.config/karabiner"; do
  if [ -e "$p" ] && [ ! -L "$p" ]; then
    mv "$p" "$p.pre-dots-$stamp"
    echo "bootstrap: moved $p to $p.pre-dots-$stamp; dots links it to the repo" >&2
  fi
done
