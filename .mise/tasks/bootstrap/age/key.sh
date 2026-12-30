#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Ensure the age secret key is present and link ~/.config/age"
#DOTS artifact=.local/share/dots/config/age/keys.txt
# Prompts once on the terminal (or reads DOTS_AGE_KEY) when config/age/keys.txt is missing or empty, writes it
# mode 0600, and links ~/.config/age so [settings.age] identity_files resolves before the dotfiles phase.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
has_profile desktop || exit 0
bootstrap_init

key_file="$DOTS_DIR/config/age/keys.txt"
tty_path="${DOTS_TTY:-/dev/tty}"

if [ ! -s "$key_file" ]; then
  key="${DOTS_AGE_KEY:-}"
  if [ -z "$key" ]; then
    if ! (: < "$tty_path") 2> /dev/null; then
      echo "bootstrap:age: no terminal available; set DOTS_AGE_KEY to continue" >&2
      exit 2
    fi
    if [ -c "$tty_path" ]; then
      printf 'Paste the age key (AGE-SECRET-KEY-1...) and press Enter: ' > "$tty_path"
      IFS= read -rs key < "$tty_path" || true
      printf '\n' > "$tty_path"
    else
      IFS= read -r key < "$tty_path" || true
    fi
  fi
  case "$key" in
    AGE-SECRET-KEY-1*) ;;
    *)
      echo "bootstrap:age: that is not an age secret key" >&2
      exit 2
      ;;
  esac
  mkdir -p "$(dirname "$key_file")"
  (umask 077 && printf '%s\n' "$key" > "$key_file")
  chmod 0600 "$key_file"
fi

# Link ~/.config/age -> config/age before the dotfiles phase so [settings.age] identity_files resolves.
mkdir -p "$HOME/.config"
if [ -L "$HOME/.config/age" ] || [ ! -e "$HOME/.config/age" ]; then
  ln -sfn ../.local/share/dots/config/age "$HOME/.config/age"
fi
