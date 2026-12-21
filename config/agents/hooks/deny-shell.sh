#!/usr/bin/env bash
# Claude Code PreToolUse hook: block a Bash call when one of its commands matches a pattern given as an argument.
# config/mise/conf.d/agents.toml adds it to agents that set `deny_shell` (docs/AGENTS-SETUP.md). Patterns work as in
# OpenCode: `*` matches anything, and a trailing " *" also matches the command without arguments.
# It reads command text, so it is a safety net and not a sandbox. Exit 2 blocks the call and shows stderr to the agent.
set -uo pipefail

input="$(jq -er '.tool_input.command // ""')" || {
  echo "Blocked: deny-shell.sh cannot read the hook input (is jq installed?)" >&2
  exit 2
}

# The text of a commit message is not a command: drop heredoc bodies fed to `commit`, and only those. Then put each
# command of the line on its own line.
commands="$(printf '%s\n' "$input" | awk '
  end != "" { line = $0; sub(/^\t+/, "", line); if (line == end) end = ""; next }
  { print }
  /commit/ && match($0, /<<-?[ \t]*["\047\\]?[A-Za-z_][A-Za-z0-9_]*/) {
    end = substr($0, RSTART, RLENGTH); gsub(/[^A-Za-z0-9_]/, "", end)
  }' | tr ';&|(){}`' '\n')"

while IFS= read -r command; do
  read -r command <<< "$command" # trim
  [ -n "$command" ] || continue
  for pattern in "$@"; do
    # shellcheck disable=SC2053 # the pattern is a glob on purpose
    if [[ $command == $pattern || "$command " == $pattern ]]; then
      echo "Blocked: this agent may not run \`$command\` (rule: $pattern)" >&2
      exit 2
    fi
  done
done <<< "$commands"
exit 0
