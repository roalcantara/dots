#!/usr/bin/env bash
#MISE hide=true
#MISE extends="bootstrap_step"
#MISE description="Verify git's SSH signing key is on disk and in the agent, and ssh parses its config"
# Commits are signed (config/git/config): without the key on disk and in the agent every commit fails. On Omarchy
# (2026-12-26) a failed bootstrap left ~/.ssh empty and said nothing; an Apple-only option in ~/.ssh/config breaks
# every ssh command on Linux.
. "${BASH_SOURCE%/*}/../bootstrap/_lib.sh"
set -euo pipefail

has_profile desktop || {
  echo "does not apply: profile is not desktop"
  exit 0
}

failed=0
fail()
       {
  echo "ssh-signing: $*" >&2
  failed=1
}

if ! ssh -G github.com > /dev/null 2>&1; then
  fail "ssh cannot parse its config (ssh -G github.com); an Apple-only option needs IgnoreUnknown on Linux"
fi

if [ "$(git config --get gpg.format || true)" != ssh ]; then
  echo "ssh-signing: git does not sign with SSH; nothing more to check"
  exit "$failed"
fi

key="$(git config --get user.signingkey || true)"
key="${key/#\~/$HOME}"
if [ -z "$key" ] || [ ! -r "$key" ]; then
  fail "signing key ${key:-(user.signingkey unset)} is missing; restore it with: mise run dots setup history secrets"
  exit 1
fi

# Linux: the agent bootstrap:ssh:agent links; environment.d sets SSH_AUTH_SOCK only for sessions started after it.
sock="${SSH_AUTH_SOCK:-}"
if [ -z "$sock" ] && ! is_macos; then sock="$HOME/.ssh/agent"; fi
fp="$(ssh-keygen -lf "$key" 2> /dev/null | awk '{print $2}')"
if [ -z "$fp" ] || ! grep -qF "$fp" < <(SSH_AUTH_SOCK="$sock" ssh-add -l 2> /dev/null); then
  if is_macos; then
    fail "the agent does not hold $key; run: mise run bootstrap:ssh:keychain"
  else
    fail "the agent does not hold $key; run: mise run bootstrap:ssh:agent"
  fi
fi
exit "$failed"
