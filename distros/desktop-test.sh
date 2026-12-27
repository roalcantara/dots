#!/usr/bin/env bash
# Runs `install` end to end with the desktop profile in a throwaway Arch container (linux/amd64), against a local
# copy of the dotfile history, so history restore and dotfile linking on a fresh home are proven before a VM run.
# Plants files an app would make at linked paths (Omarchy's ~/.config/opencode) to prove they are backed up, an
# ~/.ssh/authorized_keys to prove it stays, and an ~/.ssh/config, which makes mise save a history of its own first.
# Not covered: Omarchy (omarchy update, reboot), the login shell and user services (no systemd: DOTS_SKIP).
# Secrets: the age key and a GitHub token (rate limits) are mounted read-only into a --rm container; the history
# copy and token file are deleted on exit, and nothing reaches the real history (the container's origin is the copy).
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
key="${DOTS_AGE_KEY_FILE:-$root/config/age/keys.txt}"
history="${DOTS_HISTORY_REPO:-$HOME/.local/state/mise/history/repo.git}"
image="${DOTS_TEST_IMAGE:-dots:arch-base}"

[ -s "$key" ] || {
                   echo "desktop-test: no age key at $key" >&2; exit 2
}
[ -d "$history" ] || {
                       echo "desktop-test: no history repository at $history" >&2; exit 2
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
chmod 700 "$work"

# The checkout's committed HEAD, as a repository install can clone (secrets stay encrypted: smudge is off).
mkdir "$work/src"
git -C "$root" -c filter.sops.smudge=cat -c filter.sops.required=false archive --format=tar HEAD | tar -x -C "$work/src"
git -C "$work/src" init -q -b main
git -C "$work/src" add -A -f # -f: the host's global gitignore must not drop tracked files
git -C "$work/src" -c user.name=dots -c user.email=dots@local commit -qm local
git clone -q --mirror "$history" "$work/history.git"
# Seed main from origin as mise last fetched it, never from this machine's unpublished local commits.
ref="${DOTS_HISTORY_REF:-refs/remotes/origin/setup}"
if git -C "$work/history.git" rev-parse -q --verify "$ref" > /dev/null; then
  git -C "$work/history.git" update-ref refs/heads/main "$ref"
fi
(umask 077 && {
                gh auth token 2> /dev/null || true
}                                                     > "$work/github_token")

docker image inspect "$image" > /dev/null 2>&1 \
                                               || docker build --platform linux/amd64 --target base -t "$image" -f "$root/distros/arch/Dockerfile" "$root/distros/arch"

# Inside: a fresh home, the desktop profile, the history copy as origin; then report what a VM run would show
# (paths and states only: never `mise dot conflicts`, whose diffs can show decrypted content).
# shellcheck disable=SC2016 # expands inside the container
inside='set -uo pipefail
export GITHUB_TOKEN="$(cat /run/dots/github_token)" DOTS_AGE_KEY="$(cat /run/dots-age-key)"
cp -r /run/dots/src /tmp/dots-src && cp -r /run/dots/history.git /tmp/history.git
cd "$HOME"
# Files an app makes before the dotfiles step, as Omarchy ships them: install must back them up and link over them.
mkdir -p ~/.config/opencode ~/.agents && echo "{}" > ~/.config/opencode/opencode.json && echo app > ~/.agents/AGENTS.md
# A host reached over SSH: its authorized_keys must survive, or the owner is locked out.
install -d -m 700 ~/.ssh && echo "ssh-ed25519 AAAA desktop-test" > ~/.ssh/authorized_keys
# A tracked file before the first run: mise saves a local history, which must move aside for the restore to connect.
echo "Host desktop-test" > ~/.ssh/config
DOTS_PROFILE=desktop DOTS_SKIP=user,services DOTS_REPO=file:///tmp/dots-src DOTS_HISTORY=file:///tmp/history.git \
  bash /tmp/dots-src/install < /dev/null
status=$?
export PATH="/home/linuxbrew/.linuxbrew/bin:$HOME/.local/bin:$PATH"
echo "== desktop-test: install exited $status"
echo "== desktop-test: history"; mise dot status 2>&1 | grep -v -i "secret" | head -n 60
echo "== desktop-test: links"; for p in ~/.ssh ~/.config/git ~/.config/nvim ~/.zshrc ~/.config/opencode ~/.agents/AGENTS.md; do
  if [ -e "$p" ]; then echo "ok $p"; else echo "MISSING $p"; fi
done
for p in ~/.config/opencode ~/.agents/AGENTS.md ~/.claude/skills \
  ~/.var/app/com.visualstudio.code/config/Code/User/{settings.json,keybindings.json,snippets}; do [ -L "$p" ] || echo "NOT LINKED $p"; done
if grep -qs "desktop-test$" ~/.ssh/authorized_keys; then echo "ok authorized_keys kept"; else echo "MISSING authorized_keys"; fi
if grep -qs "^Host desktop-test$" ~/.local/state/dots/pre-install-*/.ssh/config; then echo "ok ssh config moved aside"; else echo "MISSING ssh config backup"; fi
if ls -d ~/.local/state/dots/pre-install-*/mise-history > /dev/null 2>&1; then echo "ok local history moved aside"; else echo "local history not moved"; fi
echo "== desktop-test: finish"; mise run dots finish --dry-run > /dev/null 2>&1 && echo "ok dots finish --dry-run" || echo "FAILED dots finish --dry-run"
echo "== desktop-test: mise backups"; find ~/.local/state/mise/dotfiles-backups -name opencode.json -o -name AGENTS.md 2> /dev/null
echo "== desktop-test: done $status"'

# MISE_VERSION, when set, is passed to install (the mise that runs the outer bootstrap).
# DOTS_TEST_KEEP=1 keeps the container (dots-desktop-test) for `docker exec`; remove it after: it holds the secrets.
if [ "${DOTS_TEST_KEEP:-0}" = 1 ]; then
  docker rm -f dots-desktop-test > /dev/null 2>&1 || true
  docker run -d --name dots-desktop-test --platform linux/amd64 --user vscode ${MISE_VERSION:+-e MISE_VERSION} \
    -v "$work:/run/dots:ro" -v "$key:/run/dots-age-key:ro" \
    "$image" bash -c "$inside; sleep infinity" > /dev/null
  docker logs -f dots-desktop-test 2>&1 | awk '{ print } /^== desktop-test: done/ { exit }'
  exit 0
fi
docker run --rm --platform linux/amd64 --user vscode ${MISE_VERSION:+-e MISE_VERSION} \
  -v "$work:/run/dots:ro" -v "$key:/run/dots-age-key:ro" \
  "$image" bash -c "$inside; exit \$status"
