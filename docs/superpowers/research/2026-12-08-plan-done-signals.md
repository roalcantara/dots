# When is a plan "done"? — research

How spec-driven tools and the Superpowers progress plugins decide that a plan's work is finished, and how sptrack
(`config/bin/src/sptrack/`, design in [`../specs/2026-12-05-sptrack-ui-design.md`](../specs/2026-12-05-sptrack-ui-design.md))
differs. Sources were read on 2026-12-07: each project's README or docs page, and OpenSpec's `src/core/archive.ts`. No
other source code was read.

**Status:** reference only; nothing changed in sptrack. The follow-up ideas are under
[What sptrack could take](#what-sptrack-could-take).

## The case that prompted this

The `2026-12-07-sptrack-ui` plan had all 11 tasks ticked, yet sptrack showed **QUIET · 2H, 10/11**. Its run log
(`.superpowers/sdd/2026-12-07-sptrack-ui/progress.md`) ended at `Task 11: dispatched`, with no `Task 11: complete`, no
final-review line, and no deletion of the folder. The pane was right by its rules. One tick in the plan was also
false: Task 11 Step 2, the live check in Rex and Ghostty, was ticked although a fake terminal fed through a pipe stood
in for it. Two sources disagreed (the plan said done, the log said open), and the tracker reads only one of them.

## Spec-driven tools

| Tool | Where progress comes from | What makes it done |
| --- | --- | --- |
| [Spec Kit](https://github.com/github/spec-kit/blob/main/templates/commands/implement.md) | The agent ticks `[X]` in `tasks.md` | A final step checks that every task is ticked, the work matches the spec, and the tests pass |
| [Kiro](https://kiro.dev/docs/specs/) | Checkboxes in `tasks.md`, updated live (in progress, done) | All ticked. **Update tasks** re-checks the code and corrects the ticks |
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) | Checkboxes in `tasks.md` | Someone runs `archive` explicitly. It prompts `Warning: N incomplete task(s) found. Continue?` (default No); `--yes` skips the prompt, and JSON mode fails with `archive_tasks_incomplete` |
| [Taskmaster](https://github.com/eyaltoledano/claude-task-master/blob/main/docs/task-structure.md) | A status per task: `pending`, `in-progress`, `review`, `done`, `deferred`, `cancelled` | Someone sets `done`; its docs say nothing of an automatic rollup from subtasks |

Two patterns:

- **None decides "done" from a run going quiet.** Done is either an explicit closing step (OpenSpec's archive) or a
  fully ticked list (Spec Kit, Kiro).
- **A tick alone is not proof.** Kiro [issue #11786](https://github.com/kirodotdev/Kiro/issues/11786): a sub-agent was
  killed at its iteration limit, reported success, and its task was ticked `[x]` while its tests were failing. That
  is the same kind of mistake as the false tick above. Kiro's answer is the code re-check; OpenSpec's is refusing to
  close without confirmation.

## Superpowers progress plugins (sptrack's inspiration)

All three read the SDD run log, `<worktree>/.superpowers/sdd/<plan>/progress.md`. None of their READMEs mentions
reading the plan's checkboxes.

| Plugin | Host | Progress from | Done | A run that goes quiet |
| --- | --- | --- | --- | --- |
| [orca-plugin-agent-progress-sp](https://github.com/eRom/orca-plugin-agent-progress-sp) | Orca | The run log. A task is done at a `Task N: complete` line, and "Done is final: no later line undoes it". Lines it can't read count as "not understood", never guessed | The log was seen and is now gone, meaning the final review passed, not that the work merged. If it goes early, the card says "6 of 7 tasks recorded". Done is kept in the plugin's storage | No stalled state. Work counts as "live" for 7 days after it last changed (log date, or the date in the file name), then "at rest" |
| [herdr-powertrack](https://github.com/koscoder/herdr-powertrack) | herdr | Specs, plans and the run log, plus `PostToolUse` hooks that record reads and writes under `docs/superpowers/` and `.superpowers/sdd` | **Merged:** the log is gone and the plan's commit is in the default branch, with or without a PR (no `git fetch`). **Done:** 24 hours of quiet once its plans are merged. It saves the run's progress so it survives the log's deletion | A live-brainstorm window of 12 h. The README says nothing about an unfinished run |
| [herdr-plan-progress](https://github.com/shaiu/herdr-plan-progress) | herdr | The run log for plans with `### Task N:` headings, plus Claude Code's session files to find which folder the agent works in | Not stated in the README (see `RECIPE.md` and `mods/plan-progress/`) | Not stated |

## How sptrack differs

| Concern | sptrack | Closest plugin |
| --- | --- | --- |
| Source | The run log only; plan headings give the task names | All three |
| Task done | `Task N: complete` in the log | Orca, the same rule |
| Stages | spec → plan → tasks → review → done | Orca, the same order (Orca also has an earlier stage, "intent") |
| Done | The log was seen and is now gone. Progress is kept in `seen.json` | Orca; powertrack saves progress the same way |
| Gone too early | "6 of 8 recorded before the ledger closed", in the waiting colour | Orca, the same idea |
| Verdict | PASS only when a final review was recorded and fixes cover every critical and important finding | None of the three shows a verdict |
| Stall | **Quiet** after 15 min without a change to the log | None (Orca: live or at rest at 7 days) |
| Merged | Not tracked | Powertrack: the log is gone and the commit is in the default branch |
| Host | Rex and Ghostty, a terminal column with Kitty images | Orca or herdr |

None of these tools, sptrack included, handles a plan that is fully ticked while its run log is still open. All four
would show the `2026-12-07-sptrack-ui` case as open. sptrack at least shows it as Quiet instead of "running".

## What sptrack could take

None of the plugins is worth adopting as a replacement: each runs inside its own host, and the one closest to sptrack
(Orca's) is the one it already copies. Ideas worth borrowing:

1. **Name the disagreement.** When the plan is fully ticked and the run log is still open, the Quiet card says "Plan
   ticked 11/11 · the run never closed", with the next step "finish the review, or close the run". It keeps the log as
   the source of truth (ticks are unreliable, see Kiro #11786) and says exactly what's missing. OpenSpec's refusal to
   close with tasks outstanding is the same check turned around.
2. **Merged after Done** (from powertrack): once the log is gone, check that the plan's commit is in the default branch
   and show "merged". That also answers the Done card's "Next: open the pull request".
3. **Keep the "not understood" count visible** (from Orca): sptrack already counts lines it can't read (`unknown` in
   `Work`); showing that count keeps a misread log from looking clean.

## Open questions

- Whether powertrack or plan-progress read checkboxes in code: only their READMEs were read.
- Whether the Superpowers SDD skill should refuse to delete a run's folder while the plan has unticked steps, or whether
  that belongs in sptrack's Quiet card.
