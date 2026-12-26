#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Migrate the old ~/.ssh -> ~/.config/ssh link into a real ~/.ssh"
#DOTS artifact=-
# ~/.ssh is tracked in place by the history (config.toml), and mise refuses a symlinked ~/.ssh in the system files
# phase ([bootstrap.directories."~/.ssh"], [bootstrap.ssh]), which runs before the pre-dotfiles hook: so this runs in
# the pre-packages hook. One rename keeps every file; a ~/.ssh link to anywhere else is left for its owner to decide.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail

[ -L "$HOME/.ssh" ] && [ -d "$HOME/.config/ssh" ] && [ ! -L "$HOME/.config/ssh" ] || exit 0
target="$(readlink "$HOME/.ssh")"
[ "$target" = .config/ssh ] || [ "$target" = "$HOME/.config/ssh" ] || exit 0

rm "$HOME/.ssh"
mv "$HOME/.config/ssh" "$HOME/.ssh"
chmod 700 "$HOME/.ssh"
echo "bootstrap: moved ~/.config/ssh to ~/.ssh (tracked in place now)" >&2
