# Claude Code

## [Overview](https://code.claude.com/docs/en/overview)

## [How Claude Code Works](https://code.claude.com/docs/en/how-claude-code-works)

## [Tools available to Claude](https://code.claude.com/docs/en/tools-reference)

- **File operations:**
  Read files, edit code, create new files, rename and reorganize
- **Search:**
  Find files by pattern, search content with regex, explore codebases
- **Execution:**
  Run shell commands, start servers, run tests, use git
- **Web:**
  Search the web, fetch documentation, look up error messages
- **Code intelligence:**
  See type errors and warnings after edits, jump to definitions, find references (requires code intelligence plugins)

## [Extending the base capabilities](https://code.claude.com/docs/en/features-overview)

> The built-in tools are the foundation.

- You can extend what Claude knows with skills
- connect to external services with MCP
- automate workflows with hooks
- offload tasks to subagents.

## Commands & Shortcuts

- `/resume` picker shows sessions from the current worktree by default, with    keyboard shortcuts to widen the list to other worktrees or projects.
- `/fork` creates a new session based on the current one, allowing you to experiment without affecting the original session.
- `/branch` manages branches within the current Claude session.
- `/context` shows the current context of the Claude session, including relevant files, branches, and session metadata.
- `/compact` compacts the current session, preserving only the essential context based on the instructions in CLAUDE.md or the specified focus. I.E:
  - `/compact focus on the API changes`
- `/init` generates a starter CLAUDE.md for your project
- `/doctor` runs a setup checkup that diagnoses installation and configuration issues and can fix them
- `/plugin` to the panel opens and manages plugins for Claude Code.
  - on the `Discover tab`, which lists the plugins from your marketplaces,
  - and you can type to search,
  - press Enter on a plugin to open its details.
- `/plugin install` installs a plugin for Claude Code:
  - `/plugin install commit-commands@claude-plugins-official`
  - Type `/` and look for the plugin’s skills under its name, in the form `/<plugin>:<skill>`.
  - For `commit-commands`, `/commit-commands:commit` appears.
  - Scope:
    - `User scope`:
      - the plugin is enabled for you in every project on this machine.
      - The entry goes in enabledPlugins in `~/.claude/settings.json`.
    - `Project scope`:
      - the plugin is enabled for everyone who works in this repository.
      - The entry goes in `.claude/settings.json`, which you commit.
      - Committing that entry turns the plugin on for your collaborators but doesn’t download it to their machines. Each collaborator also runs `claude plugin install <name>@<marketplace> --scope project` once per clone;
      - see [Enabled](https://code.claude.com/docs/en/plugins/loading#find-where-a-plugin-is-enabled) in project settings but not installed.
    - `Local scope`:
      - the plugin is enabled for you in this repository only.
      - The entry goes in `.claude/settings.local.json`.
- `/reload-plugins [--force]` to apply changes after installing or updating plugins

## Shortcuts

- `Shift+Tab` cycle through the permission modes:
  - **Auto:** automatically decides what permissions to request and when.
  - **Manual:** asks before file edits and shell commands
  - **Accept edits:** accepts edits & runs common filesystem commands without asking for permission.
  - **Plan:** explores and proposes a plan without editing your source files
- `Esc`
  - to stop immediately.
  - The running tool call is canceled and waits for your next instruction.
  - If you have messages queued, Claude Code [sends them next](https://code.claude.com/docs/en/interactive-mode.md#queue-messages-while-claude-works).
- `Enter`
  - The message shows as queued in the conversation
  - If Claude is running tool calls, it reads the message as soon as those calls finish, within the same turn, and adjusts before its next step.
  - [Queue messages while Claude works](https://code.claude.com/docs/en/interactive-mode.md#queue-messages-while-claude-works) covers when other queued entries are sent.

## [Sessions](https://code.claude.com/docs/en/sessions)

- Claude Code saves your conversation locally as you work.
- Each message, tool use, and result is written to a plaintext JSONL file under `~/.claude/projects/`
- Claude Code also snapshots the files Claude edits.
- For paths, retention, and how to clear this data, see application data in `~/.claude`

## [Context](https://code.claude.com/docs/en/context-window)

- The context window shows the current state of the Claude session, including relevant files, branches, and session metadata.
- As you work, Claude Code adds its own context to the conversation alongside your messages:
  - Your CLAUDE.md files
  - The instructions of your output style
  - A note that a file Claude edited earlier has since changed on disk
  - The commit and pull request attribution lines

- If Claude follows a rule you didn’t write, such as adding a Co-Authored-By trailer to a commit, the rule may have come from a [system reminder](https://code.claude.com/docs/en/glossary#system-reminder).
- To change or remove the attribution lines, set [attribution](https://code.claude.com/docs/en/settings-reference#attribution).
To remove Claude Code’s built-in commit and pull request instructions, set [includeGitInstructions](https://code.claude.com/docs/en/settings-reference#includeGitInstructions) to false.
- For the other switches, see [Turn off the context your agent replaces](https://code.claude.com/docs/en/settings-reference#turn-off-the-context-your-agent-replaces).

To control what’s preserved during compaction:

- add a “Compact Instructions” section to CLAUDE.md; or
- run /compact with a focus (like `/compact focus on the API changes`).
- See [Auto-compaction stops with a thrashing error](https://code.claude.com/docs/en/auto-compaction#auto-compaction-stops-with-a-thrashing-error) for recovery steps.

## [SKILLS](https://code.claude.com/docs/en/skills)

- loaded on demand.
- Claude sees skill descriptions at session start, but the full content only loads when a skill is used.
- For skills you invoke manually, set `disable-model-invocation: true` to keep descriptions out of context until you need them.
- or skills you didn’t write, use [skillOverrides](https://code.claude.com/docs/en/skills#override-skill-visibility-from-settings) to do the same from settings.

## [SUBAGENTS](https://code.claude.com/docs/en/sub-agents)

- Subagents are specialized agents that can be invoked within a Claude session to perform specific tasks.
- Work in their own context window.
- Starts `fresh` unless it’s a [fork](https://code.claude.com/docs/en/sub-agents#fork-the-current-conversation), which starts with a copy of your conversation so far.
- Subagent’s tool calls stay out of your context, and Claude gets back a summary when the subagent finishes.
- See [context costs](https://code.claude.com/docs/en/features-overview#understand-context-costs) for what each feature costs, and [reduce token usage](https://code.claude.com/docs/en/costs#reduce-token-usage) for tips on managing context.

ckpoints and permissions

Claude has two safety mechanisms: checkpoints let you undo file changes, and permissions control what Claude can do without asking.

### Undo changes with checkpoints

Claude Code snapshots the files Claude edits so you can restore those files. See [checkpoint limitations](https://code.claude.com/docs/en/checkpointing.md#limitations). If something goes wrong, press `Esc` twice to rewind to a previous state, or ask Claude to undo.

Checkpoints are separate from git and remain available when you resume a conversation. They only cover file changes, and a restore [skips symlinked and hard-linked files](https://code.claude.com/docs/en/checkpointing.md#symlinked-and-hard-linked-paths-not-restored). Actions that affect remote systems (databases, APIs, deployments) can't be checkpointed. You control those with your permission mode and permission rules.

### Control what Claude can do

Choose a permission mode to set what Claude can do without asking you. Press `Shift+Tab` to cycle through the permission modes:

- **Auto**: a classifier reviews most actions in the background and blocks the risky ones instead of asking you. With Claude Code v2.1.283 or later, it's the [built-in starting permission mode](https://code.claude.com/docs/en/permission-modes.md#which-mode-a-session-starts-in) for interactive terminal and VS Code sessions. On earlier versions, it's the built-in starting permission mode only on Pro, Max, Ultra, and Team plans.
- **Manual**: Claude asks before file edits and shell commands
- **Accept edits**: Claude edits files and runs common filesystem commands like `mkdir` and `mv` without asking, still asks for other commands
- **Plan**: Claude explores and proposes a plan without editing your source files

You can also allow specific commands in `.claude/settings.json` so Claude doesn't ask each time. This is useful for trusted commands like `npm test` or `git status`. Settings can be scoped from organization-wide policies down to personal preferences. See [Permissions](https://code.claude.com/docs/en/permissions.md) for details.
