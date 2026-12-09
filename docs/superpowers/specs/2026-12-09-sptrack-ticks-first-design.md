# sptrack, ticks first: the plan's checkboxes drive the card

`sptrack` (`config/bin/sptrack`, `config/bin/src/sptrack/`) draws where a Superpowers plan stands, in a column beside
the agent's pane in Rex and Ghostty. This design changes what it reads as the truth: **the plan's step checkboxes**.
The SDD run log only adds detail. It also settles the card's layout for every state.

- Builds on: [`2026-12-05-sptrack-ui-design.md`](2026-12-05-sptrack-ui-design.md) (rendering, scale, fonts, Kitty
  image, chrome cache, the cell-renderer fallback: all unchanged unless this document says otherwise).
- Research: [`../research/2026-12-08-plan-done-signals.md`](../research/2026-12-08-plan-done-signals.md),
  [`../research/2026-12-09-sptrack-states-prior-art.md`](../research/2026-12-09-sptrack-states-prior-art.md).
- Look: the gallery [`../../design/sptrack/stitch_02/gallery.html`](../../design/sptrack/stitch_02/gallery.html)
  (open it in a browser; ← → step through all 18 scenarios). Where this text and the gallery disagree, this text
  wins.

## Why

The `2026-12-07-sptrack-ui` plan had all 11 tasks ticked, yet the pane showed **QUIET · 5H, 10/11**. Three facts sit
behind it:

- sptrack trusts the run log only, and calls a plan Done only when its log folder is deleted. In this repo that has
  never happened: all eight logs since 2026-11-13 are still on disk, so no plan ever reaches Done.
- Superpowers' own runners never tick the plan's boxes (`subagent-driven-development/SKILL.md:74`: "append
  completion to ledger, mark todo complete"). 25 of 31 plans here have no ticks; the 6 that do were ticked in one
  commit at the end.
- The spec tools (OpenSpec, Spec Kit, Kiro) do the opposite: the checkboxes are the record and the agent ticks them
  as it goes.

The owner chose the spec tools' way: the plan is what a person reads and edits, so the plan says where the work is.

**Purpose, restated:** sptrack shows state. It is not a management tool: nothing in it changes a file.

## Goals

- Progress, the current task, the stage and Done come from the plan's ticks.
- The log adds only what it alone knows: the phase of the current task, Quiet, the final review, and where it
  disagrees with the ticks.
- One layout for every state: no element that appears in some states and not others, except the log's figure when
  there is no log.
- A disagreement between plan and log is visible at a glance, without words.

## Non-goals

- Closing, reopening or archiving a plan. Ticking the plan is how a plan closes.
- Tracking merges as completion. A merge shows on the branch line; it never makes a plan Done ("shipped ≠ plan
  executed").
- Terminals other than Rex and Ghostty with Kitty graphics (unchanged from the UI design).
- Ticking boxes on the agent's behalf, or back-filling old plans.

## Anti-goals

- **Saying what the files don't say.** Every word follows from the plan, the log, git or Rex's agent status
  (unchanged rule).
- **The log overriding the plan.** A log line never moves the count, the stage or Done.
- **Hiding a disagreement.** If the two records differ, the count and the row marks show it.

## Approaches

| Approach | Trade-off | Outcome |
| --- | --- | --- |
| Log first, user closes from the pane (Close / Reopen / confirm) | Fits how Superpowers runs today; adds actions and a memory file, and makes sptrack a management tool | Explored in the gallery's first rounds, dropped |
| Clean final review + merged = Done (Superpowers' own deletion rule) | No new rule; but a merge is not the plan being executed | Rejected by the owner |
| **Ticks first, log supporting** | Simple and visible; depends on the agent ticking as it goes | **Chosen**, with the ticking rule below |

## The ticking rule (outside sptrack)

Ticks first only works if ticks happen during the run. Add one rule to the agent instructions, in this repo's
[`AGENTS.md`](../../../AGENTS.md) (Workflow) and in the owner's global agent instructions:

> When a plan task is complete, tick its steps (`- [x]`) in the plan before moving to the next task.

sptrack reads the working tree, so a tick shows the moment the file is saved, before any commit.

## Reading the plan

- **Tasks:** `### Task N: name` headings (levels 2–4), as today (`parse.ts`).
- **Steps:** `- [ ]` and `- [x]` (or `[X]`) list items between a task heading and the next heading of the same or a
  higher level. Boxes before the first task heading (the template's "Steps use checkbox (`- [ ]`) syntax" line) and
  outside any task are ignored.
- **Task states from ticks:** all steps ticked = **ticked** (✓); some = **partial** (◐); none = **open** (○).
- **Counts:** tasks ticked / tasks; steps ticked / steps.
- **Current task:** the first task that is not ticked.
- **Done:** every step of every task ticked.

## Reading the log (supporting)

Unchanged parser (`parse.ts`). What the card uses from it:

- **Log count:** tasks with a `Task N: complete` line.
- **Per-task log mark:** complete; active (dispatched, implementer, review, fix round); blocked; or not mentioned.
- **Phase** of the current task: implementing, review, fixing, re-review.
- **Quiet:** the log file unchanged for 15 min while the current task is active in it.
- **Final review:** running (no verdict yet), findings open (Critical + Important outnumber `Final: fixed` lines), or
  a verdict.

The parse-failure count (`unknown`) is no longer shown: a misread log can now cost only phase detail, never progress.

## The screen

Three parts, top to bottom, the same in every state: the **top panel**, the **key line**, the **Tasks** list. The
message panel from Stitch round two is not used.

### Top panel (fixed shape and height)

```text
☑ <plan name>                              <age>
<branch icon> <branch>
[icon STATE · extra]               <log n/N> ⋅ <n/N>
<title>
<supporting line>
<progress bar>
<stepper: spec · plan · tasks · review · done>
```

- **Header:** plan name and its age ("updated 2m ago"); the branch line below with a branch icon. When the branch
  is merged into the default branch, the icon becomes a green merge icon and the line reads `<branch> → main ·
  merged`. Merged means: the branch has commits of its own (not in the default branch when it was created) and its
  tip is now an ancestor of the default branch. A new branch with no commits is not merged.
- **Pill:** Material Symbol + uppercase state + an optional extra, never wrapping; the extra is dropped first when
  it does not fit. Words and extras are in [States](#states).
- **Count:** the plan's tasks ticked, large, in the state colour. Before it, when a log exists: the log's tasks
  complete, small and violet, then `⋅` (`10/11 ⋅ 11/11`). With no tasks to count: `0/0` in the disabled grey.
- **Title:** what the plan is on: `Task 8 · Kitty encoding and cached chrome`, or the state's short text (`All 11
  tasks ticked`, `Final review`, `No plan yet`). One line, cut at a grapheme.
- **Supporting line:** always present. Steps ticked (`39 of 61 steps ticked`), or the state's one fact (the agent's
  question, the review counts). One line, cut at a grapheme.
- **Progress bar:** steps ticked / steps, in the state colour wherever there is something to count; disabled grey
  only when there is nothing to count (spec, idle, empty, error).
- **Stepper:** see [Stepper](#stepper).

### Key line

Right-aligned under the top panel: `o open plan · ⌥⌘S hide`. The gallery still shows an `m select text` hint;
it is dropped (see [Input](#input)).

- `o` opens the plan in a new Rex block (`rex split`) running `$EDITOR` at the current task's heading line. Shown only
  when there is a plan and sptrack runs in Rex (it was given `--block`).
- `⌥⌘S hide` in Rex (the action in `config/rex/actions.lua`); `q quit` elsewhere. `q` and Ctrl+C always quit.

### Tasks list

- Each row: **plan mark** at the left, task number and name, **log mark** at the right. No header legend, no words,
  no well under the running row.
- Plan marks: ✓ ticked · ◐ partial · ○ open.
- Log marks: ✓ complete (green) · spinner (accent) while active · ⏸ (amber) while Quiet · the NEEDS YOU warning icon
  (amber) when blocked · a **dimmed ✓** when the plan ticked the task but the log never logged it complete and has
  stopped · blank when the log never mentioned the task or there is no log.
- The current task's row keeps its tint (accent; amber when Quiet or blocked), even when its two marks differ: the
  tint says where the plan is, not whether the records agree. Other rows where the marks differ get **no** tint: the
  two icons already show it.
- Folding: rows fold into ranges (`1–7 · seven tasks ✓`, `9–11 · three to do`) only when the list does not fit, and
  only runs of rows whose two marks agree. The current task's row never folds.

### Other plans

Below Tasks, when another plan in any worktree is partial (some steps ticked) and changed in the last 7 days: one
line each, `◐ <plan> · <branch> · n/N`. Leftover logs never create a line: a plan is in progress only by its ticks.

### Compact card (below 300 px)

The top panel without the supporting line, then the key line (`o open · ⌥⌘S hide`). No Tasks list. The pill drops
its extra first.

## Stepper

Marks are Material Symbols: **filled check** = a record says so; **outlined check** = passed with nothing recorded;
**○** = not reached; **current** = the dotted radio icon in the state colour.

| Stage | Current when | Filled check when |
| --- | --- | --- |
| spec | a spec exists and no plan names it | any plan exists, whether or not it names a spec |
| plan | never (a written plan has nothing left to do) | the plan file has its tasks |
| tasks | at least one step ticked, not all | every step ticked |
| review | all ticked and the log shows a final review running or findings open | the log recorded a verdict. **Outlined** when all ticked but no verdict is recorded, or there is no log |
| done | — | every step ticked and no review is running or open (Done is never outlined: its one piece of evidence is a record) |

Ready (no step ticked) has no current stage: `✓ spec ✓ plan ○ tasks ○ review ○ done`.

## States

Precedence: first match wins.

| # | State | When | Pill (icon · word · extra) | Colour | Title | Supporting line |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Error | not a git repository | `error` · ERROR | error | Not a git repository | sptrack reads plans from a git repo |
| 2 | Needs you | Rex agent status blocked (own worktree, plan not Done), or the log's active task is blocked (newest line, under 24 h old) | `warning` · NEEDS YOU | waiting | Task N · name | the agent's question (blocked line or Rex message) |
| 3 | Rework | all ticked; log findings open; log changed in the last 24 h | `replay` · REWORK | note (violet) | Final review findings | `Critical c · Important i · f fixed` |
| 4 | Review | all ticked; every task logged complete; no verdict; log changed in the last 24 h | `fact_check` · REVIEW | accent | Final review | `61 of 61 steps ticked` |
| 5 | Done | all ticked | `check_circle` · DONE | done | All N tasks ticked | the verdict (`Review passed · Critical 0 · Important 0 · Minor 3`); with a log but no verdict, `No final review recorded`; with no log, `n of N steps ticked` (Superpowers deletes the log after a clean review, so its absence says nothing) |
| 6 | Quiet | not all ticked; the log unchanged ≥ 15 min while it has an active task | `pause_circle` · QUIET · `5H` | waiting | Task N · name | Is the agent waiting on you? Check its pane |
| 7 | In progress | at least one step ticked, not all | `progress_activity` · IN PROGRESS · phase (`IMPLEMENTING`, `REVIEW`, `FIXING`, `RE-REVIEW`; none without a log) | accent | Task N · name | `n of N steps ticked` |
| 8 | Ready | a plan, no step ticked | `stop_circle` · READY | muted | Task 1 · name | `0 of N steps ticked` |
| 9 | Spec | a spec no plan names | `edit_note` · SPEC | accent | No plan yet | Next: write the plan |
| 10 | Idle | plans exist, none qualifies as the main card | `radio_button_unchecked` · IDLE | muted | No plan in progress | `Newest plan: <name> · done N days ago` (or `· changed N days ago`) |
| 11 | Empty | no spec or plan | `radio_button_unchecked` · EMPTY | muted | No spec or plan found | Looked in docs/superpowers/specs and plans |

A plan whose log is ahead of its ticks (the ticking rule skipped) is simply Ready or In progress by its ticks; the
count (`5/11 ⋅ 0/11`) and the row marks show the gap. Quiet and Needs you on a plan with no tick yet use the same
words.

## Which plan is the main card

1. The plan with the newest change (plan file or its log) among those in the pane's own worktree that are In
   progress, Quiet, Needs you, Review or Rework.
2. Else the same, across all worktrees.
3. Else a Done plan changed in the last 7 days, newest first.
4. Else a Ready plan written in the last 7 days (date in the name, else file time), newest first.
5. Else a spec no plan names, from the last 7 days.
6. Else Idle (plans exist) or Empty.

## Colours

Unchanged palette. Roles: **waiting (amber)** = the agent may be waiting on you (Needs you, Quiet); **note
(violet)** = the log's figure in the count and Rework; **accent** = live work; **done** = Done and filled checks;
**error** = Error; **disabled grey** = the bar and `0/0` when there is nothing to count. Violet is new to the
palette (round one had no such role); the gallery uses `#D2A8FF`.

## Input

- Keys: `o`, `q`, Ctrl+C. No key changes a file.
- **No mouse capture.** sptrack never enables mouse reporting, so drag-to-select and copy work as in any pane. The
  owner dropped it: with no buttons left, clicks would only duplicate keys, and in Rex the first click on an
  unfocused block only focuses it (tested 2026-12-09: the probe saw `FOCUS-IN` and no mouse event).

## What goes away in the code

- `seen.json` and `seen.ts`: Done no longer depends on noticing a deleted log. The "Done, partly recorded" look goes
  with it. Delete `~/.local/state/sptrack/seen.json` handling; leave a stale file alone.
- The log-driven precedence in `look.ts` (`deriveLook`) and the ledger-driven `top` choice in `repo.ts` (`loadView`),
  replaced by the rules above.
- The running row's well, the `quiet · 15m` row label, the per-row `done` label, the pill text from round one.

## Data changes

- `PlanFacts.tasks[]` gains `steps: number` and `ticked: number`.
- `Task` gains `plan: "ticked" | "partial" | "open"` and `log?: "complete" | "active" | "blocked" | "stopped"`;
  `state` and `phase` stay, derived from the log, for the pill extra and the marks.
- `Work` gains `steps`, `stepsTicked`, `logDone?` (undefined without a log), `merged` and the review status.

## Verification

- Specs (`test/integration/bin/sptrack.spec.ts`, `sptrack-ui.spec.ts`) cover, with fixture plans and logs:
  - step parsing, including boxes before the first task and a task with no boxes;
  - every state in the table and its precedence;
  - the count with and without a log, and the four row log marks (including the dimmed ✓);
  - the stepper marks (filled and outlined review);
  - the main-card rules, and that leftover logs of ticked plans never become the main card or an "other plan";
  - merged versus a fresh branch.
- Layout specs: the top panel has the same height in every state at 300, 360 and 450 px; the pill never wraps;
  the compact card below 300 px.
- A live check in Rex and in Ghostty: the gallery's scenarios 3, 6, 8 and 13 drawn from fixture repos, and `o` opening
  the plan in a new Rex block.
- The repo's quality gate (`mise run test:specs`, `hk check --all`).

## Calls made without the owner (check these)

- Quiet needs a log: a plan run by hand with no log is never Quiet.
- The main-card order in [Which plan is the main card](#which-plan-is-the-main-card), including the 7-day windows.
- `o` is offered only in Rex, as a new block running `$EDITOR`.
- A task heading with no step boxes counts as open, never ticked, so a plan with such a task never reaches Done.
- Review and Rework still come before Done when the log shows them, even though every step is ticked.
- **Two current tasks.** The plan's current task (first not ticked) sets the title, the count and the Tasks list's
  highlighted row. The log's **active task** (the last task with an active, blocked or fix-round line and no
  `complete`) carries the log marks on its own row, the pill's phase extra, Quiet and a log-side Needs you. When the
  log is ahead (gallery 7, 8), the title names the plan's task and the spinner sits on the log's row; nothing else
  moves. With no tick yet, Quiet and Needs you still fire from the log's active task.
- **Review has no start line in the log**, so "final review running" means: every step ticked, every task logged
  complete, no verdict, and the log changed in the last 24 hours. Rework likewise needs a log change in the last 24
  hours. Past that, the plan is Done, with `No final review recorded` or its last counts and an outlined review
  mark. A log-side BLOCKED that is the newest line also expires after 24 hours (the card falls back to In progress
  or Quiet). This keeps leftover logs from holding a card in Review, Rework or Needs you forever.
- **A plan in several worktrees:** plans are keyed by worktree and name. The same name in several worktrees counts
  once, as the copy with the most steps ticked (ties: the newest change); its branch line shows that copy's branch.
  The usual case (plan committed on main, run in a feature worktree) then shows the worktree's progress from a pane
  on main.
- **"Changed" for the 7-day windows** is the newer of the plan's (or log's) last commit date and, only when the file
  has uncommitted changes, its file time. A checkout or a new worktree therefore does not bring old plans back.
- **Rex "blocked" is the pane's own agent:** it makes the card NEEDS YOU only when the main card's plan is in the
  pane's own worktree and is not Done. The title stays what the state would otherwise show (`Task N · name`, or
  `Final review`); the supporting line is Rex's message. A blocked agent beside a Done plan or another worktree's
  plan leaves the card alone.
- **Dimmed ✓** means: the plan ticked the task, the log has no `complete` for it, and the log is no longer active on
  it (its active task is a later one, or it is Quiet, or it has no active task). While the log is still active on a
  ticked task (for example its review), the mark stays the spinner.

## Left to the builder

- Icon sizes, spacing and the exact grey of the dimmed ✓ within the existing design system.
- How the branch's fork point is found for the merged check.
- File names for new fixtures.

## Next steps

Approve this design, then write the implementation plan (`docs/superpowers/plans/`), including the ticking-rule
edit to the agent instructions.
