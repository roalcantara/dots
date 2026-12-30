#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Start one SSH agent on Linux, link ~/.ssh/agent to it, and load the GitHub signing key"
#MISE raw=true
#DOTS artifact=-
# Linux counterpart of ssh/keychain.sh: git signs commits through the agent (user.signingkey is the .pub file).
# GNOME Keyring's gcr-ssh-agent is preferred: it offers every ~/.ssh key that has a .pub next to it, asks the
# passphrase in a dialog, and can unlock it at login, as Keychain does on macOS. Else OpenSSH's agent. Either runs
# from its packaged systemd user socket; ~/.ssh/agent links to that socket, and SSH_AUTH_SOCK points there from every
# login (~/.config/environment.d/50-dots-ssh-agent.conf, conf.d/dotfiles.toml). The history skips ~/.ssh/agent.
. "${BASH_SOURCE%/*}/../_lib.sh"
set -euo pipefail
has_profile desktop || exit 0
bootstrap_init
is_macos && exit 0

note()
       {
         printf 'bootstrap:ssh:agent: %s\n' "$*" >&2
}

if ! systemctl --user show-environment > /dev/null 2>&1; then
  note "no systemd user manager reachable; skipped"
  exit 0
fi

# Unit search path, overridable for tests.
read -r -a unit_dirs <<< "${DOTS_SYSTEMD_USER_DIRS:-/usr/lib/systemd/user /usr/local/lib/systemd/user /etc/systemd/user}"
has_unit()
           {
  local d
  for d in "${unit_dirs[@]}"; do [ -e "$d/$1" ] && return 0; done
  return 1
}

runtime="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
if has_unit gcr-ssh-agent.socket; then
  unit=gcr-ssh-agent.socket other=ssh-agent.socket socket="$runtime/gcr/ssh"
elif has_unit ssh-agent.socket; then
  unit=ssh-agent.socket other=gcr-ssh-agent.socket socket="$runtime/ssh-agent.socket"
else
  note "no SSH agent unit installed (gcr-ssh-agent.socket or ssh-agent.socket); skipped"
  exit 0
fi

# One agent holds the keys: start ours, stop the other.
if ! {
       systemctl --user is-enabled -q "$unit" && systemctl --user is-active -q "$unit"
}; then
  systemctl --user enable --now "$unit" || warn "systemctl --user enable --now $unit"
fi
if systemctl --user is-active -q "$other"; then
  systemctl --user disable --now "$other" || warn "systemctl --user disable --now $other"
fi

# Fresh machine: ~/.ssh comes with the history, restored after mise bootstrap (install runs this step again then).
if [ ! -d "$HOME/.ssh" ]; then
  note "$HOME/.ssh is not restored yet; the agent link and key follow with: mise run dots setup history"
  exit 0
fi

link="$HOME/.ssh/agent"
if [ -L "$link" ] || [ ! -e "$link" ]; then
  [ "$(readlink "$link" 2> /dev/null)" = "$socket" ] || ln -sfn "$socket" "$link"
else
  note "$link is not a link; left alone (SSH_AUTH_SOCK=~/.ssh/agent will not reach $unit)"
fi

key="$HOME/.ssh/id_ed25519_github"
if [ ! -r "$key.pub" ]; then
  note "$key.pub is missing; restore the SSH keys with: mise run dots setup history"
  exit 0
fi
fp="$(ssh-keygen -lf "$key.pub" 2> /dev/null | awk '{print $2}')"
if [ -n "$fp" ] && grep -qF "$fp" < <(SSH_AUTH_SOCK="$socket" ssh-add -l 2> /dev/null); then
  exit 0
fi
if (: < "${DOTS_TTY:-/dev/tty}") 2> /dev/null; then
  note "enter the passphrase for $key once"
  SSH_AUTH_SOCK="$socket" ssh-add "$key" < "${DOTS_TTY:-/dev/tty}" || warn "ssh-add $key"
else
  note "the agent does not hold $key yet; run: SSH_AUTH_SOCK=~/.ssh/agent ssh-add ~/.ssh/id_ed25519_github"
fi
