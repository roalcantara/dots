# sptrack states: what existing tools do — research

The round-two gallery ([`../../design/sptrack/stitch_02/BRIEF.md`](../../design/sptrack/stitch_02/BRIEF.md)) grew to
about 26 states. This note checks each one against existing trackers, by reading their code, to see which states have
a solution to adopt, which have none, and which could go. It follows
[`2026-12-08-plan-done-signals.md`](2026-12-08-plan-done-signals.md), which read only READMEs.

**Sources** (cloned on 2026-12-09, read only, nothing run):

| Short name | Repository @ commit | Paths below are relative to |
| --- | --- | --- |
| Orca | [eRom/orca-plugin-agent-progress-sp](https://github.com/eRom/orca-plugin-agent-progress-sp) @ `c63ea60` | repo root |
| PT | [koscoder/herdr-powertrack](https://github.com/koscoder/herdr-powertrack) @ `1d4087b` | `mods/powertrack/` |
| PP | [shaiu/herdr-plan-progress](https://github.com/shaiu/herdr-plan-progress) @ `37ed784` | `mods/plan-progress/` (or repo root for `RECIPE.md`) |
| OpenSpec | [Fission-AI/OpenSpec](https://github.com/Fission-AI/OpenSpec) @ `4c2da48` | repo root |
| Spec Kit | [github/spec-kit](https://github.com/github/spec-kit) @ `80556f5` | repo root |
| Taskmaster | [eyaltoledano/claude-task-master](https://github.com/eyaltoledano/claude-task-master) @ `c0c98d3` | repo root |
| SP | [obra/superpowers](https://github.com/obra/superpowers) @ `22f0b46` | repo root |
| Kiro | [kiro.dev/docs/specs/best-practices](https://kiro.dev/docs/specs/best-practices/) | docs page |
| ASK | [MarkBovee/agent-skills-kit PR #171](https://github.com/MarkBovee/agent-skills-kit/pull/171), a plan status line and pane | PR description only |

A web search for other trackers of the SDD ledger found none beyond the three plugins. Claude Code status lines (for
example [aururn/claude-statusline-progress](https://github.com/aururn/claude-statusline-progress),
[erwint/claude-code-statusline](https://github.com/erwint/claude-code-statusline)) read the agent's todo list, not a
plan or ledger, so they only inform the compact card. [markshust/hcf PR #22](https://github.com/markshust/hcf/pull/22)
shows `Plan: N%` only while a plan is in progress, and says nothing of done or stale.

## Summary

- **Adopt:** confirm before closing (4, OpenSpec's archive prompt); reopen by itself when the log moves (5, Orca and PT); merged (6, 7, PT); a live window plus an at-rest list (8, 9, 10, Orca); the empty copy (11); log-only rows with a "plan not found" note (12, 13, Orca and PP); "N lines not understood" (14, Orca); a Work menu and an "other work" line (15, Orca).
- **Nothing to adopt:** 1 and 3. No tracker reads the plan's checkboxes (grep of all three plugins), so none sees a disagreement. Final-review counts (Critical, Important) are parsed by nobody either, so Rework-by-findings and PASS stay sptrack's own.
- **Unnecessary as states.** 2 is Review: every tracker trusts the log (Orca `workstream.ts:402`); a one-line note is enough (Taskmaster suggests, never forces). 3, 12, 13 and 14 are notes or row flags on Running. 4 is a dialog. 7 folds into 6 (PT shows merged whatever the log says). 8, 9 and 10 are one rule: a live window, with the rest folded into an at-rest list. 11 is round one's Empty card.
- **Quiet** (15 min) has no precedent. Trackers use days (Orca 7, PT 14) or 24 h (PP). Keep it, but it is not "stale".

## State by tool

"—" = not handled (searched the code named in the intro).

| State | Orca | PT | PP | OpenSpec | Spec Kit / Kiro | Taskmaster | Others |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 Plan ticked, log open | — reads headings only (`src/model/docs.ts:8`) | — `parse/plan.mjs:8` headings only | — | Ticks are the only record | Kiro **Sync Files** re-marks ticks from code | — | — |
| 2 Log done, plan unticked | Review stage: ledger present, all tasks done (`workstream.ts:402`) | Stage `final_review` (`link/works.mjs:89-90`) | "N of N done" from log (`parse.js:150`) | — | — | Suggests "set-status … done", never forces (`update-single-task-status.js:60-86`) | — |
| 3 Partial disagreement | — | — | — | — | — | — | — |
| 4 Confirm close | — | — | — | `Warning: N incomplete task(s) found. Continue?` default No (`src/core/archive.ts:1633-1647`) | Spec Kit asks yes/no on unchecked checklists (`templates/commands/implement.md:79-83`) | — | — |
| 5 Closed by hand / reopen | Ledger back → entry rewritten, Done undone (`workstream.ts:494-496`) | Ledger back → `gone_at: null` (`powertrack/snapshots.mjs:89`) | — | Moves to `archive/YYYY-MM-DD-<name>/`; no unarchive (`docs/commands.md:531`) | — | `cancelled`, `deferred` statuses (`src/constants/task-status.js:13-14`) | ASK: **Archive** = `mv -n` to `plans/archive/` |
| 6 Done and merged | Says Done ≠ merged (`README.md:48`) | Ledger gone + commit in base ref → merged (`powertrack/snapshots.mjs:96-99`) | — | — | — | — | SP deletes ledger once fixes "are merged" (`references/final-review.md:44-45`) |
| 7 Merged, run open | — | Merged PR → `merged`, ledger ignored (`powertrack/link/plans.mjs:15-16`) | — | — | — | — | — |
| 8 Old run hides new plan | Not live after 7 days, drops out (`workstream.ts:48,431`; `src/snapshot.ts:73`) | Hidden after 14 days idle (`link/works.mjs:300-301`) | Ledger >24 h → column hides (`main.js:18,120`) | — | — | — | — |
| 9 Stale runs piling up | "At rest" fold, no close (`src/panel/others.tsx:39-49`) | Hidden silently (`link/works.mjs:301`) | — | `/opsx:bulk-archive` lists completed ones (`docs/commands.md:565-600`) | — | — | ASK: **Show all**, then **Archive** |
| 10 Plans exist, none recent | "N workspaces, nothing moved in 7 days" + last doc, age (`others.tsx:42-45`) | — hidden | "No active SDD plan in this worktree" + "newest: name · age" (`main.js:120`) | `No active changes found.` (`src/core/list.ts:155`) | — | — | — |
| 11 No plan at all | "No Superpowers work in progress" + how to start (`src/panel.tsx:72-76`) | "Rows appear when a session starts brainstorming…" (`main.js:427-428`) | "No SDD plan in this worktree", column hidden (`main.js:116,86`) | Same as 10 | — | — | — |
| 12 Log without plan file | Rows from ledger numbers, note `plan not found`, never Review (`workstream.ts:352-361,401-404`) | Plan rebuilt from snapshot, untitled tasks (`link/works.mjs:31-40`) | Red "Plan file not found: <path>" (`main.js:411`) | — | — | — | — |
| 13 Plan without headings | Falls back to ledger numbers (`workstream.ts:356-361`) | Extra ledger tasks still count (`link/plans.mjs:33-35`) | — tasks only from headings (`parse.js:137`) | — | — | — | — |
| 14 Unreadable log lines | Footer "N lines not understood" (`src/panel/sheet.tsx:65`) | — dropped silently (`parse/ledger.mjs:33`) | "Other lines (n)" section (`parse.js:116,121`) | — | — | — | — |
| 15 Several runs | **Work** menu; open ledger, newest first (`sheet.tsx:85-91`; `snapshot.ts:19-31`) | All works listed, newest first; repo filter (`powertrack/link/works.mjs:337`) | Follows focused agent; pinned copy (`RECIPE.md:26,33`) | — | — | Tags per branch (`docs/command-reference.md:266-267`) | ASK: "(+n)" other active plans |
| Running | Stage Tasks, `Tasks k/N` (`src/status-bar.ts:21`) | `Plan i of n · d/t tasks` (`view-model.js:123`) | "8 of 12 done", "Now Task 9" (`RECIPE.md:11`) | Progress bar (`src/core/view.ts:46`) | Kiro in-progress / completed | `in-progress` | — |
| Quiet / stalled | — (live vs rest, 7 days) | — (session live 12 h, `link/sessions.mjs:3`) | — (hide at 24 h) | — | — | — | — |
| Needs you | Agent `blocked`/`waiting`, warning tone (`snapshot.ts:10`; `status-bar.ts:36`) | Herdr agent `blocked` (`view-model.js:86-88`); ledger `BLOCKED` (`parse/ledger.mjs:51`) | Ledger `BLOCKED`/`NEEDS_CONTEXT` → ■ (`parse.js:72,76`) | — | — | `blocked` glyph (`scripts/modules/ui.js:367`) | — |
| Review | All tasks done, ledger open (`workstream.ts:402`) | `final review` (`view-model.js:148-149`) | "Final review — not started" (`main.js:467-468`) | — | — | `review` | — |
| Rework | `Fix a/b` per task (`src/panel/format.ts:37`) | `review · round N` (`view-model.js:140`) | "fixing 2/5" (`RECIPE.md:14`) | — | — | — | — |
| Ready | `Plan · N tasks` (`status-bar.ts:14`) | `Planning` (`view-model.js:134`) | — hidden | Draft (no tasks) (`view.ts:112-114`) | — | `pending` | — |
| Spec only | Spec stage (`README.md:45`) | "Writing spec" / "Spec approved" (`view-model.js:128`) | — | — | — | — | — |
| Done / partly recorded | `6 of 7 tasks recorded` (`workstream.ts:409`) | Gone ledger → all complete (`link/plans.mjs:38-39`) | — | `✓ Complete` (`src/utils/task-progress.ts:307`) | Spec Kit: all `[X]` + tests | `done` | — |
| Empty | See 11 | See 11 | See 11 | See 10 | — | — | — |
| Error (not git) | — Orca workspaces only | — git repos only | "Not in a git worktree" (`main.js:114`) | — | — | — | — |
| Compact card | Status bar text, warning tone, hidden without live work (`status-bar.ts:11-36`) | — | — | — | — | — | ASK `▰▰▰▱▱ 5/10 · Slice 2 · <next>`; aururn `● ● ◉ ○ 3/6 <task> 23m` |

Interaction choices:

| Concern | What exists |
| --- | --- |
| Close / archive | Only the spec tools close anything, and they move files: OpenSpec `archive`, ASK **Archive** (`mv -n`). None of the three ledger plugins has a close; Done comes from the ledger going away. A close that lives only in the tracker's memory has no precedent. |
| Undo | No unarchive in OpenSpec (searched `src/commands/`). Orca and PT "undo" Done automatically when the ledger reappears. |
| Dismiss | PT dismisses only its conventions banner (`main.js:333-343`). |
| Selection | Orca's **Work** menu, remembered per project (`src/panel/state.ts:8`); PP follows the focused agent; PT filters by repo (`view-model.js:385-389`). |
| Keys and mouse | No tracker has single-key shortcuts. PP: "Nothing else is clickable; there are no keys" (`RECIPE.md:32`). Orca: buttons open a document or focus a terminal (`sheet.tsx:49-56,113-120`). PT: a `powertrack.refresh` command for key bindings (`README.md:96-98`). |
| Stale | Orca: live while moved <7 days, dates from file names, not disk times (`README.md:55`). PT: active if a live session, an open PR, or activity <14 days; docs already on the default branch don't count as activity (`link/works.mjs:102-105,300`). PP: 24 h. sptrack: Quiet after 15 min (`config/bin/src/sptrack/look.ts:73`). |

## What to copy

- **4 Confirm close** (OpenSpec `src/core/archive.ts:1615-1651`). Show the status first (`Task status: 10/11 tasks`), then
  `Warning: N incomplete task(s) found. Continue?` with **No** as the default. On No, print `Archive cancelled.` In
  non-interactive mode, refuse unless the person passed `--yes`. Spec Kit asks the same way with a table of what's
  unchecked (`implement.md:66-83`).
- **5 Reopen.** No undo button anywhere. When the log changes after a close, the work is open again (Orca
  `workstream.ts:494-496`; PT `snapshots.mjs:73-93`). Taskmaster's `cancelled` vs `done` shows a hand-closed run stays
  distinct from a clean one.
- **6, 7 Merged** (PT). Record the HEAD commit while the log is open. Once the log is gone and that commit is in
  `origin/<default>` (else the local default branch; never fetch), show merged (`snapshots.mjs:96-99`; `git.mjs:62-76`). A
  merged PR wins over an open log (`link/plans.mjs:15-16`). Done waits for 24 h of quiet after the merge
  (`link/works.mjs:287-292`).
- **8, 9, 10 Live window** (Orca). Live = the log changed, or a plan or spec file name is dated, within 7 days. Only live
  work competes for the main card; the newest open log first, then the newest file (`snapshot.ts:19-31`). The rest go into
  one fold: "N workspaces, nothing moved in 7 days", each with its last document and age (`others.tsx:42-45`). PP's
  one-liner for 10 is shorter: "No active SDD plan in this worktree" + "newest: <name> · 3 d ago" (`main.js:120`).
- **11 Empty** (Orca `panel.tsx:72-76`). The title "No Superpowers work in progress", then how to start: "start a
  brainstorm, and the work shows up here".
- **12, 13 Log only** (Orca). Rows come from the task numbers in the log, untitled. Add the note "plan not found". Never
  show Review when the plan is missing, because the total is unknown (`workstream.ts:401`).
- **14** (Orca `sheet.tsx:65`): "3 lines not understood" in the footer.
- **15** (Orca). A **Work** picker only when there are two or more. A line "N in progress · M need you" for other work
  (`others.tsx:29-36`). An agent outside the shown worktree reads "· in <branch>" (`sheet.tsx:47`).
- **Compact.** Orca's status bar: `Tasks k/N` (k = first task not done), `· fix a/b` while fixing, warning tone when
  someone needs you, hidden with no live work (`status-bar.ts:11-36`; `README.md:27`).

## Merge or drop candidates

- **2 → Review.** All three plugins trust the log alone, so a fully logged run is Review (Orca `workstream.ts:402`; PT
  `works.mjs:90`). The unticked plan is one note, as Taskmaster's suggestion is (`update-single-task-status.js:69-86`).
- **1 → Quiet + note.** No tool sees it. It needs no state of its own: a note naming what's missing, as the 2026-12-08
  note proposed.
- **3 → a row flag on Running.** No precedent for a whole state.
- **4 → a dialog, not a card.**
- **5 → Done + note** ("closed by hand, N open"), like Orca's "6 of 7 tasks recorded" Done (`workstream.ts:409`).
- **7 → 6.** PT shows merged whatever the log says (`plans.mjs:15-16`); add "run log still open" as a note.
- **8, 9, 10 → one rule** (live window) and one fold (at rest). Orca handles all three with `LIVE_WINDOW_MS` and the
  At-rest list.
- **11 → Empty.** Same card as round one, with copy that says how to start.
- **12, 13, 14 → notes or footers** on Running (Orca's footer `notes` and `unparsedLines`).
- **Error (not a git repo)** stays. Only PP shows it, and it is one line (`main.js:114`).

That leaves about five additions to round one: the disagreement note, the confirm dialog, merged, the at-rest fold,
and the Work picker.

## Open questions

- **Read-only close.** No tool closes a run in its own memory without touching files. OpenSpec and ASK move files. Is
  sptrack's `seen.json` close new ground, or should it move `.superpowers/sdd/<plan>/` (git-ignored) to an archive
  folder instead?
- **Done when the log is gone early.** PT counts every task complete (`plans.mjs:38-39`). Orca shows "6 of 7 recorded". The
  two disagree. sptrack follows Orca today.
- **The SP rule is "fixes are merged" before the ledger is deleted** (`final-review.md:44-45`). The owner's logs are never
  deleted, so "merged, log open" may be the normal finish here, not an edge case. Should merge (with 24 h quiet, as PT
  does) be what closes a run?
- **Quiet at 15 min vs live at 7 days.** Should Quiet stay as a running sub-look and "stale" mean the 7-day window?
- **Keys.** No tracker has shortcuts, so `c`, `o` and `q` have no precedent to copy. Is there one in another TUI that
  should be checked?
- ASK and the status-line tools were read from PR or README text only.
