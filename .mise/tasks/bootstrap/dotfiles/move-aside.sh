#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Prepare ~/.agents/commands, keep pre-clone gh login, and move conflicting dotfiles/configs aside"
# A link never replaces a real file or folder. install's --force-dotfiles backs up any other conflict in mise's
# state directory (mise >= 2026.12.16); the known ones go aside here, under one dated folder of ours.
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

# A real ~/.ssh is the tracked folder once the history is connected; only "none" (a fresh machine) makes it foreign.
# When mise cannot say, keep it: a tracked ~/.ssh moved by mistake would not come back by itself.
ssh_is_foreign()
                 {
  local repo
  repo="$(mise dot status 2> /dev/null | awk '/^Repository/ { getline; print $1; exit }')" || repo=""
  if [ -z "$repo" ]; then
    echo "bootstrap: kept ~/.ssh: mise dot status does not say whether the history is connected" >&2
  fi
  [ "$repo" = none ]
}

# Move ~/.ssh's content aside, except authorized_keys: without it, a host reached over SSH locks its owner out.
move_ssh_aside()
                 {
  local ssh="$HOME/.ssh"
  [ -n "$(find "$ssh" -mindepth 1 -maxdepth 1 ! -name authorized_keys -print)" ] || return 0
  mkdir -p "$aside/.ssh"
  chmod 0700 "$aside/.ssh"
  find "$ssh" -mindepth 1 -maxdepth 1 ! -name authorized_keys -exec mv {} "$aside/.ssh/" \;
  echo "bootstrap: moved ~/.ssh to $aside/.ssh, except authorized_keys; the history restores yours" >&2
}

# Home dotfiles and key dirs: a fresh home has /etc/skel files and may already have ~/.ssh or ~/.gnupg.
# Move non-empty ones aside (empty folders are just removed).
for name in .bashrc .profile .zshenv .ssh .gnupg; do
  path="$HOME/$name"
  if [ -L "$path" ] || [ ! -e "$path" ]; then continue; fi
  if [ "$name" = .ssh ] && ! ssh_is_foreign; then continue; fi
  if [ -d "$path" ] && [ -z "$(ls -A "$path")" ]; then
    rmdir "$path"
    continue
  fi
  if [ "$name" = .ssh ] && [ -e "$path/authorized_keys" ]; then
    move_ssh_aside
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
  has_profile desktop || exit 0 # the images have no VS Code
fi

bootstrap_init

user="${DOTS_VSCODE_USER:-$(vscode_user_dir)}"
mkdir -p "$user"
# Omarchy writes its colour theme into ~/.config/Code/User/settings.json on each theme change, which through the link
# would edit the repo's copy. Its own toggle turns that off; set it before the link exists.
if ! is_macos && command -v omarchy-theme-set-vscode > /dev/null; then
  mkdir -p "$HOME/.local/state/omarchy/toggles"
  : > "$HOME/.local/state/omarchy/toggles/skip-vscode-theme-changes"
fi
real=("$user/settings.json" "$user/keybindings.json" "$user/snippets")
if is_macos; then real+=("$HOME/.config/karabiner"); fi
for p in "${real[@]}"; do
  if [ -e "$p" ] && [ ! -L "$p" ]; then
    mv "$p" "$p.pre-dots-$stamp"
    echo "bootstrap: moved $p to $p.pre-dots-$stamp; dots links it to the repo" >&2
  fi
done
