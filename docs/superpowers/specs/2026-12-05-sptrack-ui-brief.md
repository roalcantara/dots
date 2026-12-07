# sptrack UI — screen elements brief

Working brief for the redesign of the `sptrack` column (the Superpowers tracker beside an agent's pane in Rex).
Part 1 lists what the screen could show, with the question each answers and how other tools show it. Part 2 is a
prompt for Stitch built from Part 1.

**Environments:** Rex and Ghostty on macOS, truecolor, Tokyo Night Storm, Cascadia Code NF. Not goals: tmux, 256
colours, light themes. **Width:** a 40–60 column card; wider panes keep the card at its maximum width.

**Settled so far:** no "SUPERPOWERS" title (the pane's tab already says it), no other work, no ruling marks, no commit
or test count per task. The key hint and the age do not belong hidden on the bottom row.

## Part 1 — elements

The screen answers four questions, in this order of urgency: **does it need me? · what is happening now? · how far
along is it? · what comes next?** An element that answers none of them does not get a place.

| # | Element | Answers | When | Rationale | Reference |
| --- | --- | --- | --- | --- | --- |
| 1 | **Status headline**: one sentence in the state's colour, e.g. `Running · Task 5 · fix round 1/2`, `Needs you · Task 5`, `All 8 tasks done` | does it need me · what now | always, at the top | The single most-read line; the eye lands at the top. It replaces the hidden footer as the home of state and freshness. | GitHub merge box: "All checks have passed" / "Merging is blocked" as a coloured header; OpenMed: "Plan: 4/13 complete · Current: Phase 2" |
| 2 | **Freshness**: `updated 2m ago`, turning yellow when stale (no change for a long time while running) | is it alive or stuck | always, beside the headline | Belongs with the state it qualifies, not on the bottom row. | GitHub checks: "Successful in 15m"; CI run durations |
| 3 | **Plan name** | which run is this | always | The old panel never named the plan. | GitHub PR title above its checks; Orca card title |
| 4 | **Progress**: `4 of 8 tasks` plus one visual (bar or the list's own marks) | how far along | while tasks run | Count and visual said once. | Wisp `3 of 5`; superagent: the header rule doubles as the bar |
| 5 | **Stage stepper**: spec → plan → tasks → review → done | how far along, overall | always | Puts the task phase inside the whole Superpowers flow. | Material stepper; GitHub's PR timeline |
| 6 | **Task list**: every task, mark + number + name | what landed, what is left | always | The operator wants every task visible. Marks: ✓ done, spinner running, ● waiting, ○ open. | Copilot plan checklist; GitHub checks list; AMD GAIA ✓ ▸ ○ |
| 7 | **Current step** of the running task: `fix round 1/2 → then re-review` | what now, what next inside the task | while a task runs | The ledger knows the step; it says the next one without guessing. | GitHub check "in progress"; OpenMed "Current: Phase 2 extraction" |
| 8 | **Next task**, named | what comes next | while tasks run | Makes "next" explicit rather than implied by order. | december's "next" row; Copilot plan's unchecked next item |
| 9 | **Needs you**: the agent's question, in full, wrapped | does it need me | only when blocked | The one urgent fact; must be impossible to miss and stay until answered. | GitHub "Merging is blocked" (red, top); Claude Code permission prompt |
| 10 | **Result summary** at the end: `8 of 8 done · reviewed` and the next action (open PR, merge) | did it succeed, what now | when finished | Ends the story with a verdict and the follow-up. | Ref. screenshots 4 and 5: "VERDICT", "AFTER THE FIX"; GitHub "All checks have passed" |
| 11 | **Branch / worktree** | where | only when the plan is in another worktree | The agent's prompt already shows it otherwise. | — |
| 12 | **Close key** `⌥⌘S` | how to close | open question | Rex's pane header already has a close button (×) and the action is in the palette; the hint may not be needed at all. | Rex pane chrome |
| 13 | **Elapsed time** per task and total | how long | later | Needs the tracker to remember first-seen times; the ledger has no times. | CI durations |

## Part 2 — Stitch prompt

Paste the block below into Stitch. For ten different concepts, use Stitch's variants, or run it ten times, each time
adding one line from the "directions" list at the end.

```markdown
A terminal side-panel that tracks an AI coding agent working through an implementation plan: calm, precise, dark,
and readable at a glance from the corner of the eye.

**DESIGN SYSTEM (REQUIRED):**
- Platform: Desktop, a narrow terminal side panel (TUI), not a web page
- Medium: a monospace character grid only — 52 columns × 56 rows, font Cascadia Code, every element aligned to whole
  character cells. Allowed graphics: Unicode box-drawing (─ │ ╭ ╮ ╰ ╯ ├ └), block elements (█ ▌ ▏ ░), braille
  spinners (⠋ ⠙ ⠹), and symbols (✓ ● ○ ▸ ⚠). No images, no rounded pixel corners, no drop shadows, no proportional
  fonts.
- Theme: Dark, Tokyo Night Storm, generous vertical spacing (blank rows between blocks), 3-column side padding
- Panel Background: Storm Navy (#1F2335)
- Raised Surface: Highlight Navy (#292E42) for filled rows, pills and bar tracks
- Text Primary: Lavender White (#C0CAF5)
- Text Secondary: Muted Slate (#565F89) for labels and open tasks
- Accent: Sky Cyan (#7DCFFF) for the running task and the current stage
- Headings: Soft Blue (#7AA2F7)
- Done: Fresh Green (#9ECE6A)
- Waiting / needs you: Amber (#E0AF68)
- Error: Coral Red (#F7768E)
- Key hints: Orange (#FF9E64)
- Every state has a symbol as well as a colour (✓ done, spinner running, ● waiting, ○ open)

**Screen purpose:** answer four questions, in order of urgency: does the agent need me? what is it doing now? how far
along is it? what comes next?

**Panel Structure:**
1. **Status headline:** one sentence in the state's colour — e.g. "Running · Task 5 · fix round 1/2" — with
   "updated 2m ago" beside it.
2. **Plan name:** "rex-superpowers-tracker".
3. **Stage stepper:** spec → plan → tasks → review → done; past stages green with ✓, the current one highlighted,
   later ones muted.
4. **Progress:** "4 of 8 tasks" with one visual progress indicator.
5. **Task list (all 8 tasks):** 1 Parser ✓ · 2 Text safety and width ✓ · 3 Repo model, stages and the seen memory ✓
   · 4 Agent state from Rex ✓ · 5 Theme and renderer (running, current step "fix round 1/2", next step
   "re-review") · 6 The sptrack command (next) · 7 The Rex action, and a live check · 8 Quality gate.
6. **Needs-you block (show as a second state of the same panel):** Task 5 is blocked; the agent asks: "Which width
   should the column take when Autobalance Splits is on? Rex ignores the ratio there." It must be impossible to miss.
7. **Finished state (a third state):** all 8 done, a short verdict and the next action ("final review" or "open the
   pull request").

Do not include: a product title or logo, a list of other projects, commit hashes, per-task test counts, or a footer
of keyboard shortcuts.
```

**Directions** (one per run, for ten different concepts):

1. A status card on top, the task list below, like a CI checks box.
2. A vertical timeline: a rail down the left with one node per task.
3. A large numeric hero ("4/8") with a thin task list under it.
4. A segmented bar with one segment per task, labels under the segments.
5. A stepper-first layout: the five stages as a vertical stepper, tasks nested inside "tasks".
6. A "now / next / later" layout: three blocks, done tasks folded into one line.
7. A dense table: task, state, step, right-aligned columns.
8. A minimal layout: almost no colour, hierarchy only by weight and spacing.
9. A bold layout: filled colour bands for the running row and the needs-you block.
10. A card per task, the running one expanded, others one line each.
