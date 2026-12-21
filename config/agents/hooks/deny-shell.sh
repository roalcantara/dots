#!/usr/bin/env bash
# PreToolUse hook for Claude Code and, with --agy first, Antigravity: block a shell call when one of its commands
# matches a pattern given as an argument.
# config/mise/conf.d/agents.toml adds it to agents that set `deny_shell` (docs/AGENTS-SETUP.md). Patterns work as in
# OpenCode: `*` matches anything, and a trailing " *" also matches the command without arguments.
# It reads command text, so it is a safety net and not a sandbox.
set -uo pipefail

agy=false
field='.tool_input.command'
if [ "${1:-}" = --agy ]; then
  agy=true
  field='.toolCall.args.CommandLine'
  shift
fi

# Claude Code blocks on exit 2 and shows stderr to the agent. Antigravity runs the command unless the hook exits 0 and
# prints a decision, so build that JSON without jq, which may be what is missing.
block()
        {
  if $agy; then
    local reason="${1//\\/\\\\}"
    printf '{"decision":"deny","reason":"%s"}\n' "${reason//\"/\\\"}"
    exit 0
  fi
  echo "$1" >&2
  exit 2
}

input="$(jq -er "$field | strings" 2> /dev/null)" || block "Blocked: deny-shell.sh cannot read the command (is jq installed?)"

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
      block "Blocked: this agent may not run \`${command//[[:cntrl:]]/ }\` (rule: $pattern)"
    fi
  done
done <<< "$commands"
$agy && echo '{}'
exit 0
