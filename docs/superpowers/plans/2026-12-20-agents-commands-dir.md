# Agent commands folder from several repos

**Goal:** Make `~/.agents/commands` a real folder that collects commands from more than one repo, so the kb commands
(owned by kb-raycast at `~/Work/kb/docs/doctrine/kb/commands`) no longer enter dots through a symlink inside the repo.

**Why:** `config/agents/commands/kb` links outside the repo. Git cannot stage paths beyond a symlink, so OpenCode's
snapshots of dots sessions fail (`pathspec '…/kb/remember.md' is beyond a symbolic link`).

**Design:**

```text
~/.agents/commands/            real folder: mise symlink-each from config/agents/commands
└── kb                         → ~/Work/kb/docs/doctrine/kb/commands (bootstrap:tiling:checks, after the clone)
~/.claude/commands             → ~/.agents/commands
config/opencode/commands       → ../../../../../.agents/commands (OpenCode reads only ~/.config/opencode/commands)
```

- `symlink-each` keeps new commands in dots linked automatically and removes links of deleted ones.
- The kb clone happens in the final `bootstrap` task, after the dotfiles step, so the step that clones kb links it.
  It links only when `~/.agents/commands` is a real folder, so it never writes into the repo.
- A machine with the old layout has `~/.agents/commands` as a symlink into the repo. The pre-dotfiles hook replaces it
  with a real folder before anything writes through it. (`mise dot apply` would also replace it by itself.)

## Tasks

### 1. Tests first

- [x] `tiling-checks.spec.ts`: links `~/.agents/commands/kb` after the clone; leaves it alone when
  `~/.agents/commands` is a symlink or missing; skips when kb has no commands folder; repoints a stale link.
- [x] `agents-commands.spec.ts`: no symlink under `config/agents/commands` points outside the repo.
- [x] `agents-commands.spec.ts`: the pre-dotfiles hook removes a legacy `~/.agents/commands`
  symlink and leaves a real folder alone.
- [x] `vars.spec.ts`: `~/.claude/commands` no longer sources the checkout.

### 2. Implement

- [x] `config/mise/conf.d/dotfiles.toml`: `~/.agents/commands` → `mode = "symlink-each"`; `~/.claude/commands` →
  `~/.agents/commands`.
- [x] `.mise/tasks/bootstrap/dotfiles/move-aside.sh`: replace a legacy `~/.agents/commands` symlink with a real folder,
  and create the folder on every profile, so `~/.claude/commands` has a source. (Not `[bootstrap.directories]`: the
  files step runs before this hook and refuses a symlink where a directory is declared.)
- [x] `.mise/tasks/bootstrap/tiling/checks.sh`: link the kb commands after the clone.
- [x] Remove the `config/agents/commands/kb` symlink; repoint `config/opencode/commands`.

### 3. Docs

- [x] `AGENTS.md` (`.agents` over `.claude` rule), `docs/BOOTSTRAP.md` (move-aside and tiling rows), the
  `app-files` hook and part descriptions.
- [x] kb-raycast `docs/doctrine/kb/README.md`: replace the manual `ln -s` into dots (left uncommitted in that repo).

### 4. Verify

- [x] `mise run test:specs`, `hk check --all`. (In a worktree, theme.spec and usage-completions.spec fail on the
  checkout path they embed; both pass on main.)
- [x] On this Mac, from the branch: `mise run bootstrap:dotfiles:move-aside`, `mise dot apply`,
  `mise run bootstrap:tiling:checks`; check `/kb:remember` resolves in Claude Code and OpenCode, and the OpenCode log
  has no new `beyond a symbolic link` warnings.
