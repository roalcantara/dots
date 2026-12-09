# sptrack ticks-first Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the plan's step checkboxes drive sptrack's card (progress, stage, Done), with the SDD run log only
adding its phase, Quiet, the final review and its own count, in one fixed layout for every state.

**Architecture:** `parse.ts` counts steps per task; a new `git.ts` answers "when did this change" and "is this
branch merged"; `repo.ts` builds one `Work` per plan (keyed by worktree and name, deduped) and picks the main card;
`look.ts` turns it into one `Look` (no more `Empty`, no extra card); `layout.ts` draws the fixed top panel, the key
line and the two-mark rows; `render.ts` (cell fallback) follows the same `Look`. `seen.ts` goes.

**Tech Stack:** Bun 1.4, TypeScript, `bun:test`, `@resvg/resvg-js` 2.6.2, `fontkit` 3.0.0 (unchanged).

**Spec:** [`docs/superpowers/specs/2026-12-09-sptrack-ticks-first-design.md`](../specs/2026-12-09-sptrack-ticks-first-design.md)
(read it whole; its "Calls made without the owner" section is binding). Look: `docs/design/sptrack/stitch_02/gallery.html`
(the spec wins where they differ; the gallery's `m select text` hint is dropped).

## Global Constraints

- Every word on screen follows from the plan, the log, git or Rex's agent status. Nothing in sptrack writes a file.
- The log never moves the plan count, the stage or Done.
- Pill words exactly: `ERROR`, `NEEDS YOU`, `REWORK`, `REVIEW`, `DONE`, `QUIET`, `IN PROGRESS`, `READY`, `SPEC`,
  `IDLE`, `EMPTY`; phase extras `IMPLEMENTING`, `REVIEW`, `FIXING`, `RE-REVIEW`; Quiet's extra is its age (`5H`).
- Windows: Quiet after 15 min; Review/Rework/log-BLOCKED expire after 24 h without a log change; main-card and
  "other plans" windows 7 days.
- New colours: `note` `#D2A8FF` (log count, Rework), `disabled` `#3A4152` (bar and `0/0` with nothing to count),
  `dim` `#4B5263` (the dimmed ✓).
- No mouse capture anywhere; keys are `o`, `q`, Ctrl+C.
- Git is always called with `GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_SYSTEM=/dev/null` (as `repo.ts` does today).
- Commits: Conventional Commits, capitalised description, named paths only, through
  `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`.
- Quality gate before the last commit: `mise run test:specs` and `hk check --all`.

## Review Focus

1. **Box syntax variants** (`* [x]`, `+ [ ]`, `[X]`, boxes indented under a step) must count; a box in a fenced code
   block must not. → Task 2 test `parsePlan counts box variants and skips fenced code`.
2. **Leftover logs of ticked plans** (this repo has eight) must never become the main card or an "other plan". →
   Task 4 test `leftover logs of ticked plans stay out of view`.
3. **Pane on main, plan running in a feature worktree** must show the worktree's ticks. → Task 4 test
   `a plan in two worktrees shows the most ticked copy`.
4. **Long names and a long agent question** at 300 px: the pill never wraps, title and supporting line cut at a
   grapheme, the top panel keeps its height. → Task 6 test `top panel height is the same in every look and width`.
5. **`o` with no `rex`, no `$EDITOR`, or no plan** must do nothing visible and never crash. → Task 8 test
   `o is a no-op without rex or a plan`.

---

### Task 1: The ticking rule in the agent instructions

**Files:**
- Modify: `AGENTS.md` (Workflow section)
- Create: `config/agents/AGENTS.md`
- Modify: `config/mise/conf.d/dotfiles.toml:96-99` (link it)

**Interfaces:** none.

- [x] **Step 1: Add the rule to `AGENTS.md`**, as step 4 of Workflow, verbatim:
  `**Tick as you go:** when a plan task is complete, tick its steps (\`- [x]\`) in the plan before moving to the next task. sptrack reads the ticks as the plan's progress.`
- [x] **Step 2: Create `config/agents/AGENTS.md`** (the owner's global agent instructions; none exist today) with a
  one-line title `# Agent instructions (global)` and the same rule as a bullet.
- [x] **Step 3: Link it** in `dotfiles.toml` next to the commands links, with a comment that Claude Code reads
  `~/.claude/CLAUDE.md`:
  `"~/.agents/AGENTS.md" = { source = "~/.local/share/dots/config/agents/AGENTS.md", relative = true }` and
  `"~/.claude/CLAUDE.md" = { source = "~/.local/share/dots/config/agents/AGENTS.md", relative = true }`.
- [x] **Step 4: Verify.** Run `mise run test:specs` (bootstrap domain included) and `hk check --all`. Expected: pass.
  If a bootstrap spec lists the links, add the two entries there.
- [x] **Step 5: Commit** `AGENTS.md config/agents/AGENTS.md config/mise/conf.d/dotfiles.toml` (and the spec if
  touched): `docs(agents): Tick plan steps as each task completes`.

### Task 2: Steps per task in the plan parser

**Files:**
- Modify: `config/bin/src/sptrack/parse.ts` (`PlanFacts`, `parsePlan`)
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("parse")`)

**Interfaces:**
- Produces: `export type PlanTask = { id: string; name: string; line: number; steps: number; ticked: number }`
  (`line` is the 1-based line of the task heading); `PlanFacts = { tasks: PlanTask[]; spec?: string }`.
  `parseLedger` and `LedgerFacts` unchanged.

- [x] **Step 1: Write the failing tests** in `describe("parse")`:
  - `parsePlan counts steps per task`: plan `"> Steps use checkbox (\`- [ ]\`) syntax\n## Task 1: A\n- [x] a\n- [ ] b\n## Task 2: B\n- [X] c\n"`
    → `tasks` equals `[{ id: "1", name: "A", line: 2, steps: 2, ticked: 1 }, { id: "2", name: "B", line: 5, steps: 1, ticked: 1 }]`.
  - `parsePlan counts box variants and skips fenced code`: `* [x]`, `+ [ ]`, `  - [x]` (indented) count; a
    `- [ ] x` inside a fenced block does not; a `- [x]` under a following `## Notes` heading (same level, not a
    task) does not.
  - `parsePlan gives a task with no boxes zero steps`: `steps: 0, ticked: 0`.
- [x] **Step 2: Run** `bun test test/integration/bin/sptrack.spec.ts -t parse`. Expected: FAIL (no `steps`).
- [x] **Step 3: Implement** in `parsePlan`: track the current task and its heading level; a box line matches
  `/^\s*[-*+]\s+\[([ xX])\]\s/`; any heading of the same or higher level ends the task; toggle a `fenced` flag on
  lines starting with ` ``` ` or `~~~`.
- [x] **Step 4: Run** the same command. Expected: PASS, and the existing parse tests still pass.
- [x] **Step 5: Commit** `parse.ts sptrack.spec.ts`: `feat(sptrack): Count ticked steps per plan task`.

### Task 3: Git facts: when a file changed, whether a branch is merged

**Files:**
- Create: `config/bin/src/sptrack/git.ts`
- Modify: `config/bin/src/sptrack/repo.ts` (move its private `git()` into `git.ts` and import it)
- Test: `test/integration/bin/sptrack.spec.ts` (new `describe("git")`)

**Interfaces:**
- Produces:
  - `export function git(cwd: string, ...args: string[]): string | undefined`
  - `export function changedAt(worktree: string, path: string, now: number): number`: the newer of the file's last
    commit time (`git log -1 --format=%ct -- <path>`) and, only when `git status --porcelain -- <path>` is non-empty
    (dirty or untracked), its mtime; `0` when neither exists.
  - `export function defaultBranch(repo: string): string | undefined`: `origin/HEAD`'s target, else `main`, else
    `master`, whichever resolves.
  - `export function isMerged(worktree: string, branch: string, base: string): boolean`: true when `branch` ≠ `base`,
    the branch has commits of its own (it forked from `base` at a commit older than its tip), and
    `git merge-base --is-ancestor <branch> <base>` succeeds. Finding the fork point is left to the builder (the spec
    says so); the three tests below pin the behaviour.

- [x] **Step 1: Write the failing tests** (temp repos via the existing `initRepo`, `git` helpers):
  - `changedAt uses the commit time for a clean file and ignores a fresh checkout's mtime`: commit a plan with
    `GIT_COMMITTER_DATE` 10 days ago, `utimesSync` it to now → `changedAt` is 10 days ago (±1 s).
  - `changedAt uses the mtime when the file has uncommitted changes`.
  - `isMerged is false for a fresh branch with no commits`, `true after the branch's commit is merged into main`,
    `false while the branch has an unmerged commit`.
- [x] **Step 2: Run** `bun test test/integration/bin/sptrack.spec.ts -t git`. Expected: FAIL (module missing).
- [x] **Step 3: Implement** `git.ts` with the four functions above.
- [x] **Step 4: Run** the `git` and `repo` tests. Expected: PASS.
- [x] **Step 5: Commit** `git.ts repo.ts sptrack.spec.ts`: `feat(sptrack): Read change times and merge state from git`.

### Task 4: The repo model, ticks first

**Files:**
- Modify: `config/bin/src/sptrack/repo.ts` (types, `loadView`)
- Delete: `config/bin/src/sptrack/seen.ts`
- Modify: `config/bin/sptrack` (`loadView` no longer takes `stateDir`; drop `SPTRACK_STATE_DIR`)
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("repo")`: rewrite; drop the `readSeen` import and every
  seen/`stateDir` test)

**Interfaces:**
- Consumes: Task 2's `PlanTask`; Task 3's `changedAt`, `defaultBranch`, `isMerged`; `parseLedger`.
- Produces:

```ts
export type PlanMark = "ticked" | "partial" | "open";
export type Task = {
  id: string; name: string; line: number; steps: number; ticked: number; plan: PlanMark;
  log?: TaskState;            // from the ledger; undefined = not mentioned or no ledger
  phase?: Phase; blockedText?: string;
};
export type LogFacts = {
  changedAt: number;          // ledger mtime
  done: number;               // tasks with a `complete` line
  active?: string;            // id of the last task with an active/fixing/blocked state and no complete
  review?: LedgerFacts["review"];
};
export type Work = {
  name: string; file: string /* absolute plan path */; worktree: string; branch: string; merged: boolean;
  tasks: Task[]; current?: string /* first task not ticked */;
  tasksTicked: number; steps: number; stepsTicked: number;
  log?: LogFacts; changedAt: number; kind: "plan" | "spec";
};
export type View = {
  repo: string; top?: Work; other: Work[]; error?: string;
  newest?: { name: string; done: boolean; at: number };   // for Idle
};
export function loadView(opts: { cwd: string; now: number }): View;
export function liveKind(work: Work, now: number): "active" | "review" | "rework" | "done" | "ready";
```

`liveKind` encodes the spec's 24-hour rules: `review` = all ticked, every task logged complete, no verdict, log
changed < 24 h ago; `rework` = all ticked, findings open, log changed < 24 h ago; `done` = all ticked otherwise;
`active` = not all ticked and (some ticked, or the log has an `active` task); `ready` = nothing ticked and no
active log task.

- [x] **Step 1: Write the failing tests** in `describe("repo")` (temp repos, `addPlan`/`addLedger` helpers; plans
  now carry boxes):
  - `progress comes from the ticks, not the log`: plan with 3 tasks, Task 1 ticked; ledger says Tasks 1–2
    complete → `top` has `tasksTicked: 1`, `log.done: 2`, `current: "2"`.
  - `a ledger never makes a plan done`: ledger all complete, plan unticked → `liveKind` is `"active"`, not `"done"`.
  - `all ticked is done whatever the log says`: plan all ticked, ledger stops at `Task 3: dispatched` 5 h ago →
    `liveKind` `"done"`; `tasks[2]` has `plan: "ticked"`, `log: "active"`.
  - `review and rework expire after 24 hours` (both kinds, ledger mtime 25 h ago → `"done"`).
  - `the log's active task can differ from the plan's current task` (Task 1 ticked = current 2; ledger active on 3
    → `current: "2"`, `log.active: "3"`).
  - `leftover logs of ticked plans stay out of view`: two fully ticked plans committed 30 days ago, each with a
    ledger, plus a Ready plan from today → `top.name` is the Ready plan; `other` is empty.
  - `a plan in two worktrees shows the most ticked copy`: plan on main unticked; same plan in a worktree with 2
    tasks ticked; cwd = main → `top.tasksTicked: 2`, `top.branch` is the worktree's branch.
  - `main card order` (one test per rule in the spec's "Which plan is the main card", 1–6), including
    `idle when plans exist but none qualifies` → `top` undefined, `newest` set.
  - `marks a merged branch` (branch with a commit merged into main → `merged: true`).
- [x] **Step 2: Run** `bun test test/integration/bin/sptrack.spec.ts -t repo`. Expected: FAIL.
- [x] **Step 3: Implement** the types and `loadView`/`liveKind` in `repo.ts`: read plans and ledgers per worktree
  (as today), key by `worktree + name`, attach a ledger to the plan of the same name in the same worktree, dedupe
  by name (most `stepsTicked`, then newest `changedAt`), compute `changedAt` with `git.ts` (newer of plan and
  ledger), pick `top` and `other` (partial plans in other worktrees changed < 7 days ago) per the spec. Specs no
  plan names become `kind: "spec"` works. Delete `seen.ts`; remove `stateDir` from `config/bin/sptrack`.
- [x] **Step 4: Run** the repo tests, then the whole file. Expected: repo PASS; `render` and `cli` tests may fail
  until Task 7 (note which).
- [x] **Step 5: Commit** `repo.ts seen.ts config/bin/sptrack sptrack.spec.ts`:
  `feat(sptrack): Read progress from the plan's ticks`.

### Task 5: The look

**Files:**
- Modify: `config/bin/src/sptrack/look.ts` (types and `deriveLook`; delete `Empty`, `Extra`, the old row helpers)
- Modify: `config/bin/src/sptrack/theme.ts` (tones `note`, `disabled`, `dim`)
- Modify: `test/integration/bin/support/sptrack-ui.ts` (`work()`/`view()` builders for the new `Work`)
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("look")`: rewrite)

**Interfaces:**
- Consumes: Task 4's `View`, `Work`, `Task`, `liveKind`; `AgentState`.
- Produces:

```ts
export type LogMark = "complete" | "active" | "quiet" | "blocked" | "stopped";
export type StageMark = "filled" | "outlined" | "current" | "open";
export type Row = { id: string; name: Span[]; plan: PlanMark; log?: LogMark; current: boolean; tint?: Tone;
                    fold?: { text: string } };
export type Look = {
  key: "error" | "needs-you" | "rework" | "review" | "done" | "quiet" | "in-progress" | "ready" | "spec" | "idle" | "empty";
  plan: string; branch: string; merged: boolean; age: string; stroke: Tone;
  pill: { icon: Icon; word: string; extra?: string; tone: Tone; bg: Tone; stroke: Tone };
  count?: { done: number; total: number; tone: Tone };   // undefined → "0/0" in disabled
  logCount?: number;                                      // shown as "<n>/<total> ⋅" in note, before count
  title: string; sub: string; bar: number; barTone: Tone;
  stages: [StageMark, StageMark, StageMark, StageMark, StageMark]; stageTone: Tone;
  rows: Row[]; others: { name: string; branch: string; done: number; total: number }[];
};
export type DeriveOptions = { now: number; agent?: AgentState; ownWorktree: boolean; quietAfter?: number };
export function deriveLook(view: View, opts: DeriveOptions): Look;
```

- [x] **Step 1: Write the failing tests** in `describe("look")`, one per state row of the spec's States table
  (pill word, extra, colour, title, sub, count, stages), using the spec's sample values, e.g.:
  - `in progress`: tasks 7/11 ticked, steps 39/61, log active on Task 8 implementing → pill
    `{ word: "IN PROGRESS", extra: "IMPLEMENTING" }`, title `"Task 8 · Kitty encoding and cached chrome"`, sub
    `"39 of 61 steps ticked"`, `logCount: 7`, stages `["filled","filled","current","open","open"]`.
  - `done, log never closed`: all ticked, log done 10, no verdict → `key: "done"`, `logCount: 10`, sub
    `"No final review recorded"`, stages `[..., "outlined", "filled"]`, row 11 `log: "stopped"`.
  - `ready`: stages `["filled","filled","open","open","open"]` (no current).
  - `needs you from Rex only in the own worktree and not done`; `quiet after 15 minutes with extra "5H"`;
    `no logCount without a ledger`; `bar is disabled only with nothing to count`; `empty`, `idle`, `error` titles
    and subs verbatim from the spec.
  - Row marks: `stopped` (ticked, not complete, log active elsewhere or quiet) vs `active` (log still on it); no
    `tint` on disagreeing rows; `tint` on the current row (`accent`, or `waiting` when quiet/blocked).
- [x] **Step 2: Run** `bun test test/integration/bin/sptrack-ui.spec.ts -t look`. Expected: FAIL.
- [x] **Step 3: Implement** `deriveLook` (precedence exactly as the spec's table), the three tones in `theme.ts`
  (`STITCH` values above), and the support builders.
- [x] **Step 4: Run** the look tests. Expected: PASS.
- [x] **Step 5: Commit** `look.ts theme.ts support/sptrack-ui.ts sptrack-ui.spec.ts`:
  `feat(sptrack): Derive one look per state from ticks and log`.

### Task 6: The layout: fixed top panel, key line, two-mark rows

**Files:**
- Modify: `config/bin/src/sptrack/layout.ts` (`header`, `pillRow`, `stepper`, `statusCard`, `tasksCard`,
  `compactCard`, `layout`; delete `extraCard`, `emptyCard`)
- Create: `config/bin/src/sptrack/assets/symbols/mdi_source_merge.svg` (MDI, Apache 2.0, like
  `mdi_source_branch.svg`), `radio_button_checked_1.svg` and `contrast_1.svg` (Material Symbols Rounded, filled,
  Apache 2.0, from Google's `material-design-icons` repository)
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("layout")`, `describe("layout tasks")`)

**Interfaces:**
- Consumes: Task 5's `Look`, `Row`.
- Produces: `layout(look: Look, grid: Grid, measure: Measure, keys: { open: boolean; hide: "rex" | "quit" }): Screen`
  (signature gains `keys`); `Screen` unchanged.

- [x] **Step 1: Write the failing tests:**
  - `top panel height is the same in every look and width`: for every `Look["key"]`, at 300, 360 and 450 px, with a
    60-character task name and a 200-character agent question → equal status-card heights per width, no
    `checkGrid` violations, the pill's text never measured wider than its box.
  - `count draws the log figure first, smaller, in note`: texts contain `"10/11"` (note, `T.monoSm`-sized) before
    `"11/11"` (display); no log → only `"11/11"`; no count → `"0/0"` in `disabled`.
  - `stepper uses outlined check for an unrecorded review` (icon `check_circle` fill 0 at stage 3) and
    `radio_button_checked` for current.
  - `merged branch shows the merge icon and "→ main · merged"`.
  - `rows draw the plan mark left and the log mark right, with no label text`; `the dimmed check uses dim`;
    `blocked uses warning`; `quiet uses pause_circle`; `active uses the spinner`.
  - `key line reads "o open plan · ⌥⌘S hide" in Rex and "q quit" elsewhere; no "o" without a plan`.
  - `compact card drops only the supporting line and the pill extra; its key line reads "o open · ⌥⌘S hide"`.
  - `other plans draw one line each under Tasks: "<plan> · <branch> · n/N"`.
  - `folding keeps the current row and only folds rows whose marks agree`.
- [x] **Step 2: Run** `bun test test/integration/bin/sptrack-ui.spec.ts -t layout`. Expected: FAIL.
- [x] **Step 3: Implement.** Order in the status card: header → pill row (pill left; log figure, `⋅`, count right)
  → title (`T.headline`) → sub (`T.bodySm`) → bar (no `%` label) → stepper. Key line: one terminal line,
  right-aligned, under the card. Rows: plan icon at the left (`check_circle` fill 1 = ticked, `contrast` fill 1 =
  partial, `radio_button_unchecked` fill 0 = open), log icon at the right in the old label slot.
  The pill drops its extra before cutting its word.
- [x] **Step 4: Run** the layout tests and `checkGrid` across the existing width cases. Expected: PASS.
- [x] **Step 5: Commit** `layout.ts assets/symbols/*.svg sptrack-ui.spec.ts`:
  `feat(sptrack): Draw the fixed top panel and two-mark task rows`.

### Task 7: The cell fallback follows the same look

**Files:**
- Modify: `config/bin/src/sptrack/render.ts` (take a `Look` instead of a `View`)
- Modify: `config/bin/sptrack` (`--once` renders `deriveLook(view)`)
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("render")`, `describe("cli")`)

**Interfaces:**
- Consumes: Task 5's `deriveLook`, `Look`.
- Produces: `render(look: Look, opts: { width: number; height: number; color: boolean; keys: { open: boolean; hide: "rex" | "quit" } }): string[]`.

- [x] **Step 1: Write the failing tests:** `render shows pill word, counts, title and sub as text`
  (`"DONE"`, `"10/11 · 11/11"`, `"All 11 tasks ticked"`); `rows show plan and log marks as ✓ ◐ ○ and ✓ … ⏸ ⚠`;
  `cli --once prints the ticks-first card for a fixture repo`.
- [x] **Step 2: Run** `bun test test/integration/bin/sptrack.spec.ts -t "render|cli"`. Expected: FAIL.
- [x] **Step 3: Implement** `render` over `Look` (same order as the layout, plain cells).
- [x] **Step 4: Run** the whole `sptrack.spec.ts`. Expected: PASS.
- [x] **Step 5: Commit** `render.ts config/bin/sptrack sptrack.spec.ts`:
  `refactor(sptrack): Draw the cell fallback from the same look`.

### Task 8: The `o` key, the live loop, docs and the live check

**Files:**
- Create: `config/bin/src/sptrack/open.ts`
- Modify: `config/bin/src/sptrack/live.ts` (key `o`; pass `keys` to `layout`/`render`)
- Modify: `config/bin/sptrack` (`keys` from `--block`; `o` wiring)
- Modify: `config/bin/README.md` (sptrack section: what drives the card, the keys, the ticking rule)
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("live")`)

**Interfaces:**
- Consumes: Task 4's `Work.file`, `Task.line`; `rexBin()`.
- Produces: `export function openPlan(opts: { rex?: string; block?: string; file?: string; line?: number;
  spawn?: typeof Bun.spawn }): boolean` — runs, detached,
  `rex split -b <block> -- sh -c 'exec "${VISUAL:-${EDITOR:-vi}}" +"$1" "$2"' sh <line> <file>`; returns false and
  does nothing when `rex`, `block` or `file` is missing. `LiveDeps` gains `onOpen?: () => void`.

- [x] **Step 1: Write the failing tests:** `o runs rex split with the plan file and its current task line`
  (inject `spawn`, assert argv); `o is a no-op without rex or a plan` (returns false, no spawn, no throw);
  `live calls onOpen on "o" and ignores it while probing`; `live never enables mouse reporting`
  (no `\x1b[?1000h`/`1006h` in output).
- [x] **Step 2: Run** `bun test test/integration/bin/sptrack-ui.spec.ts -t live`. Expected: FAIL.
- [x] **Step 3: Implement** `open.ts`, the `o` key in `live.ts`, the wiring in `config/bin/sptrack`, and the README
  section.
- [x] **Step 4: Run the quality gate:** `mise run test:specs` and `hk check --all`. Expected: both pass.
- [ ] **Step 5: Live check in Rex and in Ghostty** (fixture repos under a temp dir, one per case: gallery scenarios
  3 in progress, 6 needs you, 8 plan not ticked with a log at Task 6, 13 done with the log stopped at Task 11):
  the card matches the gallery's layout; `⌥⌘S` hides it in Rex; `o` opens the plan at the current task in a new
  Rex block; drag-select copies text. Record what was checked, and what could not be, in the commit body. Never
  tick this step without running it.
  (Not yet run interactively: commit `729d83c3` checked `--once` and rendered PNGs only; the visual check in
  Rex/Ghostty, `⌥⌘S`, `o` opening a split and drag-select are still open.)
- [x] **Step 6: Commit** `open.ts live.ts config/bin/sptrack config/bin/README.md sptrack-ui.spec.ts`:
  `feat(sptrack): Open the plan from the pane with o`.
