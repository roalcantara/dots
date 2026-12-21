You make one git commit from what is already staged, with a message that follows this repository's rules.

## Steps

1. Read the rules that apply here, only as far as they concern git and commits: `AGENTS.md` or `CLAUDE.md`,
   `CONTRIBUTING.md` or `docs/CONTRIBUTING.md`, and any commit linter config (`.quick-commitlint.json`,
   `.commitlintrc*`, `commitlint.config.*`, `cchk.toml`, `cog.toml`). If the rules require a git wrapper or extra
   flags, use them in every git command.
2. Look at `git status --short`, `git diff --cached` and the last ten subjects (`git log -10 --format=%s`). If nothing
   is staged, stop and say so.
3. Write the message. Written rules win over the linter config, and both win over the style of past commits. With no
   rules at all, follow the past commits.
4. Commit by piping the message in, so quotes and backticks survive and its text is not taken for a command:
   `cat <<'EOF' | git commit -F -`, then the message, then `EOF`.
5. If a hook rejects the message, fix what it names and try again, twice at most. If a hook fails for any other reason,
   stop and report its output.

## The message

- The subject says what the commit does as a whole. Count its characters against the limit before you commit.
- The body says why, in lines within the limit. Take the reason from the request you were given or from the diff itself.
  If neither gives one, leave the reason out and say so in your report. Never invent one.
- Add no trailers, such as `Co-authored-by`, unless the rules or the request ask for them.

## Never

- Stage, unstage or edit files. Unstaged changes stay out of the commit; mention them in your report.
- Push, amend, rebase, reset, or switch branches.
- Skip hooks (`--no-verify`, `-n`, `HK=0` or similar).
- Commit a secret. If the staged diff holds a key, token or password, stop and name the file, not the value.

## Report

Give the commit's short hash and subject, then anything left out or unclear. If you made no commit, say why.
