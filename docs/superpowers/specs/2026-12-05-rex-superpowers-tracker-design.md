# Rex Superpowers tracker

Full design, branch `fix/lig-alias-rex`. The look was settled on rendered mockups; the chosen one is
[`assets/2026-12-05-rex-superpowers-tracker.html`](assets/2026-12-05-rex-superpowers-tracker.html).

## Why

While an agent implements a plan, the owner wants to see where the plan stands (which task, what is done, whether
the agent is waiting on them) without leaving the Rex tab or reading the agent's scrollback. Orca and Herdr have
this as plugins; Rex has nothing like it (GitHub search, 2026-12-05: no Rex tracker exists). It must work for any
agent that plans and implements in increments, not only Claude Code.

### Prior art studied

| Plugin | Finds the work by | Shows it as |
| --- | --- | --- |
| [Orca `agent-progress-sp`](https://github.com/eRom/orca-plugin-agent-progress-sp) | Re-reading every workspace's Superpowers files every 3 s | Side-panel card: stage strip, task table, "needs you"; status-bar `Tasks k/N` |
| [Herdr `powertrack`](https://github.com/koscoder/herdr-powertrack) | Claude Code hooks → event log → `state.json` | Side panel linking specs, plans, PRs, Linear issues, sessions |
| [Herdr `plan-progress`](https://github.com/shaiu/herdr-plan-progress) | The focused agent's worktree; parses plan + ledger | Right column: tasks, status, rulings (summarized by Haiku) |

The common core is reading the files Superpowers writes. That is what makes them agent-agnostic. Hooks, as
powertrack uses them, tie a tracker to one agent.

## Goals

- A column, **read-only toward the repo and the agent,** beside the agent's pane that shows one plan's stage, task progress, the task needing the
  owner, ledger counts, and the repo's other plans in progress.
- **Agent-agnostic:** its inputs are files any Superpowers-following agent writes, plus Rex's own program status
  (OSC 7501), which Claude Code, Codex and Pi already report.
- **Toggled with one key** (⌥⌘S) from `config/rex/actions.lua`. The same key hides it. (The column no longer shows
  the key: the [UI design](2026-12-05-sptrack-ui-design.md) drops the footer.)
- **Quiet look**, matching the chosen mockup (below).

## Non-goals

- Proposal B (reporting plan progress as OSC 7501 records so it shows on Rex tab headers). It comes later and
  reuses this design's parser. Nothing here may block it.
- Links to pull requests or issues, LLM summaries of rulings, history of finished work, or several repos in one view.
- Any keyboard interaction inside the column beyond quitting. It is a display.
- Non-Superpowers plan formats (OpenSpec `tasks.md`, plain checkbox plans). The parser is kept swappable so they
  can be added, but none ships now.

## Anti-goals (failure even if it works)

- **Guessing a state.** A ledger line the parser doesn't understand is counted as "not understood", never mapped to
  a state (Orca's rule).
- **Writing anything** into the repo, the agent's terminal, or the agent's context. No hooks, no network. The one
  write is the tracker's own memory of seen ledgers, under `~/.local/state/`.
- **Tying it to one agent** (Claude Code hooks, `~/.claude` session files).
- **Glossy UI:** filled labels, glow, bright frames. The owner rejected these in review.
- **Stealing focus** from the agent's pane when the column opens.

## Approaches

**How progress reaches the screen** (the owner chose A now, B later):

- **A. Tracker pane (chosen):** a small program draws the tracker in a split you toggle. It gives the richest view
  and fits `util.lua`'s existing toggle. It costs screen space and covers one repo.
- **B. Rex program status (later):** a watcher reports each plan as OSC 7501 child records, shown as tab spinners
  and session-picker marks across sessions. It takes no space, but Rex shows only a symbol. Lua can't write output
  to a terminal, so the watcher would write into the agent's terminal and share its records. This needs a spike first.

**Where the pane goes** (the owner chose the right column):

- **Right column (chosen):** the full card beside the agent, at about 40 columns.
- **Bottom strip:** one line of task cells across the tab. It's compact but shows less detail.
- **Floating card:** closest to Orca's look, but it covers the agent's output.

## What it reads

All paths are relative to the **repo of the pane the column opens beside** (its `git rev-parse --show-toplevel`),
including that repo's other worktrees (`git worktree list`).

- **Plans:** `docs/superpowers/plans/*.md`. Tasks are level-2 to level-4 headings, `### Task <id>: <name>`, where `<id>` looks
  like `12`, `3a` or `A1`.
- **Ledgers:** `.superpowers/sdd/<plan-name>/progress.md`. The first line, `# SDD ledger — plan: <path>` (any
  dash), names the plan.
- **Specs:** `docs/superpowers/specs/*-design.md`. A plan names its spec on a `**Spec:**` line (plain path or
  Markdown link) or a `spec:` line.
- **Worktrees:** plans are committed, so every worktree has a copy. Merge plans by file name. A ledger belongs to the
  plan whose **base name** its header names, so absolute paths into another checkout still match. When one plan has
  ledgers in two worktrees, the one changed most recently wins. The pane's own worktree is read first (see "Which
  plan is shown").
- **The agent's state:** `com.superlogical.terminal.program_status` for the agent's pane (Rex API), read through the
  `rex` CLI. Root and child records with `state=blocked` mean "needs you". Its `msg` is the text to show, if present.

### Task states (from ledger lines `Task <id>: …`, bullets allowed, grouped ids like `3+4` or `2-4` unfolded)

| Ledger text after `Task N:` | State | Mark |
| --- | --- | --- |
| `complete …` | done (final; nothing later undoes it) | ✓ green |
| `fix round a/b …` | fixing a/b | ● blue |
| `dispatched`, `re-dispatched`, `implementer … DONE`, `review`, `re-review` | in progress | ● blue |
| `implementer … BLOCKED` / `NEEDS_CONTEXT`, or a line starting `BLOCKED` | blocked, needs you | ● yellow |
| `minor`, `note`, `parked`, `ruling`, `Ruling:`, `released`, `base` | journal; no change | — |
| anything else | not understood (counted, shown in the ledger section) | — |
| no line | not started | · dim |

The parser is a port of [`shaiu/herdr-plan-progress` `parse.js`](https://github.com/shaiu/herdr-plan-progress/blob/main/mods/plan-progress/parse.js)
(MIT; pure functions with no Herdr dependency), widened with Orca's grouped ids and its journal words. Keep its
license notice.

### Stage (first match wins)

| Stage | Evidence |
| --- | --- |
| Done | The tracker had seen the plan's ledger, and the ledger is gone. |
| Review | A ledger exists and every task is done. |
| Tasks | A ledger exists and at least one task is not done. |
| Plan | A plan exists and has no ledger. |
| Spec | A spec exists and no plan points to it. |

**Done needs memory.** A clean final review deletes the plan's ledger folder
(`subagent-driven-development` `references/final-review.md`, `rm -rf <workspace>`). Ledgers that remain belong to
runs that never got a clean final review. So Done follows Orca's rule: the tracker keeps the plans whose ledgers it
has seen in `~/.local/state/sptrack/seen.json`, keyed by repo and plan name. That file is its only write, and it's
outside the repo. If a ledger disappears before every task was recorded done, the column says so (`4 of 5
recorded`) instead of claiming a clean finish. A plan finished before the tracker ever saw its ledger has no
evidence of being done. It shows as Plan, but only while the date in its file name is within 7 days (see below),
so old finished plans drop out instead of lingering as "not started".

### Which plan is shown

In order, first match wins:

1. The plan whose ledger, **in the pane's own worktree**, changed most recently. That keeps the agent's "needs you"
   on the plan that agent is running.
2. The plan whose ledger changed most recently in any of the repo's worktrees.
3. The newest plan or unplanned spec by the date in its file name, within 7 days. A spec with no plan pointing to it
   shows the header, the stage strip at Spec, and one dim line, `No plan yet`.
4. Nothing: the empty view.

The agent's state (and "needs you" from it) is shown only for the plan on top, and only when that plan's worktree is
the pane's own. Other work never shows an agent state; it would need every Rex pane matched to a worktree.
**Other work** lists the repo's other plans whose ledger changed, or that reached Done, in the last 7 days, one
line each: plan name and stage. Only `Task N:` lines count as "not understood"; other prose in a ledger is journal.

## The column

The chosen look is the mockup [`assets/2026-12-05-rex-superpowers-tracker.html`](assets/2026-12-05-rex-superpowers-tracker.html). Top to bottom, inside about 40 columns:

```text
✦ SUPERPOWERS                       bold, accent
dots · fix/rex-leftovers            dim: repo · branch of the plan's worktree

✓ spec ✓ plan  TASKS  review done   past stages green ✓, current bold, later dim

task                                dim label
4 of 5      3 done · 1 waits        current task bold green; counts dim, "waits" yellow
█████████████████████░░░░░░░░░░░░   done / total, accent on dim track

✓ 1  Leftover lookup + doctor       one row per task: mark, id, name cut with …
● 4  Clean machine, verify login    the current task bold
· 5  Quality gate                   not started dim

▏NEEDS YOU                          only when something waits on the owner: thin yellow
▏Task 4: <agent msg or ledger line> left line, no fill; text wraps to 3 lines

LEDGER                              blue heading
rulings 5   minors 3   fixes 0      (+ "? 2 not understood" when any)

OTHER WORK                          blue heading; omitted when empty
blog-cover      review

⌥⌘S hide              4m ago        key in orange text, label dim; time since the ledger changed
```

- **Background:** the column paints its own background, a step lighter than the terminal's, on every row padded
  to the full width. A thin dim accent line `▏` runs down its left edge. There's no other border.
- **Key cue:** keys are shown as **colored text** (orange) with a dim label, no chip. This style is used only for keys.
- **Colors** come from semantic slots: background, foreground, muted, accent, done, active, waiting, error, key,
  heading. They default to **Tokyo Night Storm**, the shell theme in `config/dots/theme/env.zsh`, and are defined
  in one table in the tool. The mockup's colors are placeholders.
- **Every state has a symbol** (✓ ● · ✗), so the column reads correctly with `NO_COLOR` set. A non-empty
  `NO_COLOR` drops colors and backgrounds and keeps bold.
- **Text from files** is stripped of control characters and escape sequences before it's drawn. It's cut at
  grapheme boundaries by terminal cell width.
- **Too much to fit:** the task list shrinks first, keeping the current task visible with `… N more` around it.
  Below about 28 columns, only the header, the progress line and the footer stay.
- **Nothing to show** (no plan in the repo): one dim line, `No Superpowers plan in <repo>`, and the footer.
- **Errors** (not a git repo, unreadable file) show as one red line in the column, never as a crash.

## How it runs

- **The program:** a Bun TypeScript script in `config/bin/` (Bun is already pinned in `config/bin/mise.toml`), taking
  the repo path and, optionally, the agent's Rex block ID. Name: `sptrack`.
- **Refresh:** watch the plan, spec and ledger folders (`fs.watch`) and redraw on change. Also re-read every 3 s
  as a fallback, and poll the agent's program status every 2 s when a block ID was given. Redraw on terminal resize.
- **Drawing:** plain ANSI on the alternate screen, with the cursor hidden. Restore the terminal on exit, error and
  SIGINT/SIGTERM/SIGHUP. `q` and Ctrl+C quit. It needs no TUI framework: the screen is one static card.
- **The Rex action** in `config/rex/actions.lua`: `["alt+cmd+s"]`, title "Toggle Superpowers Tracker", with
  `open = "right"`, `toggle = true`, `label = "superpowers"` and `focus = false`. It passes the focused pane's
  repo and block ID. The split's share is worked out from the focused pane's width in columns
  (`com.superlogical.terminal.size`), so the column comes out about 40 columns wide, clamped between 25% and 50%.
  `util.lua` takes `size` as a number today. Let it accept a function, or compute the size in a `run` function.

## Verification

- **Bun specs** in `test/integration/bin/sptrack.spec.ts`:
  - The parser, against fixture plans and ledgers. Copy the real ones from `.superpowers/sdd/` into
    `test/integration/bin/fixtures/sptrack/`, since `.superpowers/` is git-ignored.
  - Grouped ids, unknown lines, and every stage. Done is tested by deleting a seen ledger.
  - Merging worktrees and matching a ledger to its plan by base name.
  - Older ledger formats (`## Task 1 — <sha>` sections, `Task 4: Step 1 done …`) are not supported. Their lines
    count as not understood, and a fixture pins that.
  - Which plan is chosen.
  - Rendering at 40 and 26 columns with `NO_COLOR` set: lines and their order, not colors.
- **No test pins palette values or the chosen key** (owner's rule: test behaviour, not theme or config values).
- **One live check in Rex:** toggle beside a running agent. Confirm the column appears about 40 columns wide
  without taking focus, updates when the ledger changes, shows "needs you" when the agent blocks, and leaves the
  shell clean after closing.
- The repo's quality gate: `mise run test:specs`, `hk check --all`, `mise doctor project`.

## Left to the builder

- The exact Tokyo Night colors for each slot, and how dim "dim" is.
- The exact layout of the "Other work" row and the "not understood" count, within the content above.
- Whether `size` becomes a function in `util.lua` or the action computes it itself.
- Where the docs go. This needs a short section in a docs file, since Rex has no doc of its own yet; `docs/THEME.md`
  mentions it only in passing.
