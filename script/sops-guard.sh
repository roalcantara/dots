#!/usr/bin/env bash
# SOPS GUARD (hk pre-commit, check, fix)
#   Rejects a staged filter=sops file (.gitattributes) whose staged blob is not SOPS-encrypted. Staging through
#   `git -c filter.sops.clean=cat` skips the clean filter and would commit the plaintext secret.
# USAGE
#   script/sops-guard.sh [path]...   # no paths: every staged path
set -euo pipefail

# brew-path: begin
# Git runs this from whatever started it: a terminal opened before install, or a GUI app, has no Homebrew on PATH.
# Append both Homebrew prefixes so Homebrew's age and sops are found, after anything PATH already chose.
for brew_bin in /opt/homebrew/bin /home/linuxbrew/.linuxbrew/bin; do
  if [ -d "$brew_bin" ]; then
    case ":$PATH:" in *":$brew_bin:"*) ;; *) PATH="$PATH:$brew_bin" ;; esac
  fi
done
export PATH
# brew-path: end

paths=("$@")
if [ "${#paths[@]}" -eq 0 ]; then
  while IFS= read -r -d '' path; do paths+=("$path"); done < <(git diff --cached --name-only -z --diff-filter=d)
fi

tmpdir="$(mktemp -d)"
trap 'rm -rf "$tmpdir"' EXIT

failed=0
for path in ${paths[@]+"${paths[@]}"}; do
  case "$(git check-attr filter -- "$path")" in *": filter: sops") ;; *) continue ;; esac
  git cat-file -e ":$path" 2> /dev/null || continue # deleted: nothing staged to check
  # Keep the file name: sops picks the format from the extension, as clean.sops.sh's --filename-override does
  # (dotenv for *.env, yaml, json, else binary stored as JSON).
  tmp="$tmpdir/${path##*/}"
  git show ":$path" > "$tmp"
  status="$(sops filestatus "$tmp" 2> /dev/null || true)"
  if [[ $status != *'"encrypted":true'* ]]; then
    echo "sops-guard: $path is staged unencrypted; stage it with plain git (the sops filter) and the age key" >&2
    failed=1
  fi
done
exit "$failed"
