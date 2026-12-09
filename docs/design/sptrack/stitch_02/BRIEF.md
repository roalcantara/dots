# Stitch brief: the tracker's missing states

Round two of the "Rex Superpowers tracker" design. The first round (`../stitch_01/`, nine screens and
`rex_superpowers_tracker_tui_design_system.md`) is built and in daily use. This round adds the states it doesn't
cover, and uses the screen better than round one.

## What the tracker is

A narrow column beside an AI coding agent's terminal pane. It shows where one implementation plan stands: its stage
(spec → plan → tasks → review → done), its tasks, and what the agent is doing now. It runs in a terminal and draws
with images and text, so any pixel design works. Every word on screen must follow from something the tracker can
read. It never invents rate limits, times or names.

It reads two records of the same plan:

- **The plan:** a Markdown file with numbered tasks, each with checkbox steps (`- [x]` done, `- [ ]` open). The
  person or the agent ticks them.
- **The run log:** a line per event that the agent writes while it works: "Task 5: dispatched", "Task 5: review",
  "Task 5: complete", "Final review: Critical 0, Important 2, Minor 3".

## The need

Today the tracker trusts the run log alone, and decides a plan is finished only when the run log file is deleted.
In practice:

- The run log is never deleted, so no plan ever reaches **Done**. All eight run logs in this repo, dating back a month, are still open.
- Plans and run logs disagree. One plan had all 11 tasks ticked while its log stopped at "Task 11: dispatched". The
  tracker showed **Quiet · 5h, 10/11**, and nothing on screen said why or what to do next.
- Most plans are never ticked at all (25 of 31), so the ticks can't be trusted alone either.
- The tracker is read-only. You can only quit it; you can't do anything from it.

## What the design must do

1. **Show both records, and make a disagreement obvious at a glance.** The direction we're leaning: in each task
   row, the icon shows the plan's ticks (all, some, or none of the steps) and the label shows the run log's status
   (done, implementing, review, quiet, todo). A row where they disagree stands out.
2. **Always offer a way out.** Show two actions only when they apply:
   - **Close run:** marks the plan done in the tracker's own memory and never edits the repo. It asks first, and
     says what's still open, when something is.
   - **Open plan:** opens the plan at the first open task.

   Each action is a button that can be clicked, and it also has a single-key shortcut (`c`, `o`; `q` quits).
3. **Use the space better than round one.** Round one repeats itself: every row says "done" next to a done icon,
   and the stage stepper repeats the pill. Merge or drop what's repeated. Fit more meaning in the same height.

## Constraints

- **Pane size:** about 40 to 60 columns wide (300 to 450 CSS px at Stitch's scale) and as tall as the window.
  Below 300 px, a one-card compact version replaces everything.
- **Visual language:** keep round one's design system: its palette (canvas `#0A0D14`, surface `#111520`, accent
  `#56D4DD`, done `#3FB950`, waiting `#E3B341`, error `#F85149`), Inter and Cascadia Code, and Material Symbols.
- **What's dynamic:** plan names, task names, branch names and the agent's question vary in length. Design for long
  ones.
- **No hover:** a terminal can report clicks, but not hovering.

## States to design

Sample data: plan `2026-12-07-sptrack-ui`, branch `fix/lig-alias-rex`, 11 tasks.

### Already designed, to revisit for space

Running, Quiet (no change for 15 min), Needs you (the agent asks a question), Review, Rework (review findings
open), Ready (plan written, not started), Spec only, Done, and the Empty and Error cards.

### Not covered today

| # | State | Example | What the screen should tell the person |
| --- | --- | --- | --- |
| 1 | **Looks finished, run open** | All 11 tasks ticked; the run log is at 10/11, last line "Task 11: dispatched" 5 h ago; not merged | The two records disagree. What's missing ("Task 11 never logged complete, no final review"). Close run / Open plan |
| 2 | **Logged done, plan not ticked** | The run log has all 5 tasks complete; the plan has 0 of 13 steps ticked | Finished by the log. The plan was simply never ticked: say it once, don't flag every row. Close run |
| 3 | **Partial disagreement, still running** | Task 7 is logged done with 2 of 4 steps ticked; Task 8 is running | Running as usual, with one row flagged |
| 4 | **Confirm close** | Close run pressed on state 1 | What's open (unlogged task, no final review, not merged). Default **No**; `y` closes, `n` / Esc keeps it open |
| 5 | **Closed by hand** | Closed with Task 11 unlogged | Done, but marked as closed by the person with N items open. Not the same as a clean Done |
| 6 | **Done and merged** | Done, and the plan's branch is merged into `main` | Done, plus merged. Round one's "Next: open the pull request" becomes obsolete |
| 7 | **Merged, run still open** | Branch merged into `main`, run log still open | A strong hint to close. Merging alone never closes it |
| 8 | **Old run hides a new plan** | A run log quiet for 3 weeks; a new plan written today, not started | Today the old run wins the screen. Show the new plan, with the old run demoted or offered for closing |
| 9 | **Stale runs piling up** | 7 other runs, open for 1 to 4 weeks | A compact list of stale runs, each closable, without crowding the main card |
| 10 | **Plan exists, none recent** | Plans exist, but all are more than a week old | Today it says "No Superpowers plan in this repo", which is false. Say what is there |
| 11 | **No plan at all** | A fresh repo, no spec, no plan | An empty state that says how to start (write a spec, then a plan) |
| 12 | **Run log without a plan file** | The plan file was renamed or deleted; the run log names tasks 1 to 6 | Progress from the log, task names unknown ("Task 3"), and a note that the plan is missing |
| 13 | **Plan without task headings** | The run log is active, but the plan has no "Task N:" headings | Today it shows "Ready, not started" while the agent works. Show running, from the log |
| 14 | **Unreadable log lines** | 3 run-log lines the tracker couldn't parse | A small, honest "3 lines not understood" so a misread log never looks clean |
| 15 | **Several runs at once** | Two worktrees, each running a plan | The pane's own run in the main card; the other as a compact line |

## What we want back

For each state in "Not covered today", two or three options at 400 px wide. Also one option that redesigns a
Running card to use the space better, so we can compare it with round one. Show the task rows with the icon/label
split from "What the design must do", or a better idea for showing the two records side by side.
