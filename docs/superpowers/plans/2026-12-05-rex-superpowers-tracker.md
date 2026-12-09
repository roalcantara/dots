# Rex Superpowers Tracker Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A 40-column column that ⌥⌘S toggles beside an agent's Rex pane, showing where the repo's Superpowers plan
stands (stage, tasks, what needs the owner) from the files on disk.

**Architecture:** Pure TypeScript modules in `config/bin/src/sptrack/`: a parser, a repo model with a small
seen-ledger memory, an agent-status reader, and a renderer. A Bun entry script `config/bin/sptrack` draws them
on the alternate screen and redraws on file changes. A `config/rex/actions.lua` entry opens and closes it as a
right split, sized from the pane's width.

**Tech Stack:** Bun (pinned in `config/bin/mise.toml`), TypeScript, `bun:test`, Rex Lua config, `rex block call`.

**Spec:** [`docs/superpowers/specs/2026-12-05-rex-superpowers-tracker-design.md`](../specs/2026-12-05-rex-superpowers-tracker-design.md)
(the chosen look: [`assets/2026-12-05-rex-superpowers-tracker.html`](../specs/assets/2026-12-05-rex-superpowers-tracker.html))

## Global Constraints

- Read-only toward the repo, the agent's terminal and its context: no hooks, no network, no writes under the repo.
  The one write is `~/.local/state/sptrack/seen.json` (overridable by `SPTRACK_STATE_DIR` for tests).
- Never guess a state: a ledger line the parser doesn't understand is counted as "not understood".
- Inputs: `docs/superpowers/plans/*.md`, `.superpowers/sdd/<plan>/progress.md`, `docs/superpowers/specs/*-design.md`,
  every worktree of the repo (`git worktree list --porcelain`), and the agent pane's `program_status` via Rex.
- Target width 40 columns. The compact view applies below 28 columns. The live window is 7 days.
- Refresh on file change (`fs.watch`), a 3 s re-read fallback, a 2 s agent-status poll, and a redraw on resize.
- Every state has a symbol: `✓` done, `●` active/fixing/blocked, `·` not started, `✗` error. A non-empty
  `NO_COLOR` drops colors and backgrounds and keeps bold.
- Colors come from semantic slots with Tokyo Night Storm defaults in one table. Keys are orange text with a dim
  label, and that style is used for keys only. There are no filled labels, glow or outer frame. The column paints
  its own background a step lighter than the terminal's, with a thin dim accent `▏` on its left edge.
- Text from files is stripped of control characters and escape sequences, and cut at grapheme boundaries by cell
  width with `…`.
- Rex: key `alt+cmd+s`, title "Toggle Superpowers Tracker", label `superpowers`, `open = "right"`, `toggle = true`,
  `focus = false`, ratio = 40 / pane columns, clamped to 0.25–0.5.
- Tests never pin palette values or the chosen key (owner's rule: test behaviour, not theme or config values).
- Commits: Conventional Commits with a capitalized description. Stage named paths only. Run git as
  `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`.

## Review Focus

- **Run through the `~/.local/bin` symlink:** `sptrack`'s relative imports of `src/sptrack/*` must resolve when it
  is started through the absolute symlink that `mise` creates. Task 6 runs it through a symlink.
- **A pane that isn't in a git repo, or is in one with no Superpowers folders:** a single dim or red line, exit 0
  with `--once`, never a stack trace. Task 6.
- **A hostile or odd plan title** (an escape sequence, CJK or emoji, 200 characters): it never moves the cursor or
  wraps a row past the width. Tasks 2 and 5.
- **Rex missing or failing** (no `rex` binary, a dead block ID, non-JSON output): the agent state is simply absent.
  The column keeps working. Task 4.
- **The terminal left dirty after quitting** (the cursor hidden or the alternate screen still on) after `q`,
  SIGTERM from the Rex toggle, or an exception while drawing. Task 6.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `config/bin/src/sptrack/parse.ts` | Plan and ledger text → facts (no I/O). A port of shaiu/herdr-plan-progress `parse.js` (MIT notice at the top). |
| `config/bin/src/sptrack/text.ts` | Sanitizing, cell width, truncating and wrapping |
| `config/bin/src/sptrack/seen.ts` | Reading and writing `seen.json` |
| `config/bin/src/sptrack/repo.ts` | Worktrees and files → `View` (stage, selection, other work, Done) |
| `config/bin/src/sptrack/agent.ts` | `rex block call program_status` → `AgentState` |
| `config/bin/src/sptrack/theme.ts` | Semantic color slots, Tokyo Night Storm defaults, `NO_COLOR` |
| `config/bin/src/sptrack/render.ts` | `View` + `AgentState` → screen lines at a width |
| `config/bin/sptrack` | Entry script: arguments, loop, watching, terminal lifecycle |
| `config/rex/util.lua` | `size` may be a function of `ctx` |
| `config/rex/actions.lua` | The ⌥⌘S entry |
| `config/bin/README.md` | Tools table row and a short note |
| `test/integration/bin/sptrack.spec.ts` | All specs (`describe` per module) |
| `test/integration/bin/fixtures/sptrack/` | Real plans and ledgers copied from this repo |

---

### Task 1: Parser

**Files:**

- Create: `config/bin/src/sptrack/parse.ts`
- Create: `test/integration/bin/fixtures/sptrack/` with `plans/2026-12-04-rex-leftovers.md`, `ledgers/rex-leftovers.md`
  (copy of `.superpowers/sdd/2026-12-04-rex-leftovers/progress.md`), `ledgers/shell-ux-theme.md` (copy of
  `.superpowers/sdd/2026-11-17-shell-ux-theme/progress.md`), and `ledgers/grouped.md` (hand-written: below)
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("parse")`)

**Interfaces:**

- Produces:
  - `type TaskState = "done" | "active" | "fixing" | "blocked" | "todo"`
  - `type PlanFacts = { tasks: { id: string; name: string }[]; spec?: string }`, where `spec` is the base name of the linked spec file
  - `type TaskFact = { state: Exclude<TaskState, "todo">; round?: string; line: string }`, where `round` is like `"2/5"` and `line` is the raw ledger line
  - `type LedgerFacts = { plan?: string; tasks: Record<string, TaskFact>; rulings: number; minors: number; fixes: number; unknown: number }`, where `plan` is the plan's base name without `.md`
  - `parsePlan(text: string): PlanFacts`
  - `parseLedger(text: string): LedgerFacts`

`ledgers/grouped.md`:

```text
# SDD ledger – plan: /abs/elsewhere/docs/superpowers/plans/2026-01-01-demo.md
- Task 1: dispatched
- Tasks 2+3: complete (commits a..b)
Task 4: fix round 2/5 — reviewer found X
Task 5: implementer BLOCKED: needs the API key
Task 6: parked until Monday
Task 7: wibble
Ruling: kept the old name — cost if wrong: none
```

- [ ] **Step 1: Write the failing tests**

```ts
describe("parse", () => {
  it("reads task headings at levels 2-4 with ids like 12, 3a, A1", () => {
    const p = parsePlan("## Task 1: One\n#### Task 3a: Two\n### Task A1: Three\n### Not a task\n");
    expect(p.tasks).toEqual([{ id: "1", name: "One" }, { id: "3a", name: "Two" }, { id: "A1", name: "Three" }]);
  });
  it("reads the spec from **Spec:** (plain or link) and spec:", () => {
    expect(parsePlan("**Spec:** `docs/superpowers/specs/2026-12-04-x-design.md`").spec).toBe("2026-12-04-x-design");
    expect(parsePlan("**Spec:** [d](../specs/2026-12-04-y-design.md)").spec).toBe("2026-12-04-y-design");
    expect(parsePlan("spec: docs/superpowers/specs/z-design.md").spec).toBe("z-design");
  });
  it("names the plan by base name from any dash and an absolute path", () => {
    expect(parseLedger(read("ledgers/grouped.md")).plan).toBe("2026-01-01-demo");
  });
  it("maps ledger lines to states, unfolding groups, never guessing", () => {
    const l = parseLedger(read("ledgers/grouped.md"));
    expect(l.tasks["1"]?.state).toBe("active");
    expect(l.tasks["2"]?.state).toBe("done");
    expect(l.tasks["3"]?.state).toBe("done");
    expect(l.tasks["4"]).toMatchObject({ state: "fixing", round: "2/5" });
    expect(l.tasks["5"]?.state).toBe("blocked");
    expect(l.tasks["6"]).toBeUndefined();          // journal word
    expect(l).toMatchObject({ rulings: 1, fixes: 1, unknown: 1 }); // "wibble"
  });
  it("keeps done final", () => {
    expect(parseLedger("Task 1: complete\nTask 1: fix round 1/2\n").tasks["1"]?.state).toBe("done");
  });
  it("reads the real rex-leftovers ledger: tasks 1, 2, 3, 5 done", () => {
    const l = parseLedger(read("ledgers/rex-leftovers.md"));
    expect(["1", "2", "3", "5"].map((n) => l.tasks[n]?.state)).toEqual(["done", "done", "done", "done"]);
    expect(l.rulings).toBeGreaterThan(0);
  });
  it("does not read the older '## Task 1 — <sha>' format", () => {
    expect(Object.keys(parseLedger(read("ledgers/shell-ux-theme.md")).tasks)).toEqual([]);
  });
});
```

`read(rel)` reads from `fixturesDir/sptrack` (`./support/paths`).

- [ ] **Step 2: Run them and see them fail**

Run: `cd test && bun test integration/bin/sptrack.spec.ts`
Expected: FAIL, because `parse.ts` doesn't exist.

- [ ] **Step 3: Implement `parsePlan` and `parseLedger` in `parse.ts`**

Port `taskDetails`-free parts of shaiu's `parse.js` (`parsePlan`, `classifyTaskLine`, the ledger loop) and keep
its MIT notice at the top. Additions:

- **Grouped ids:** `Tasks? <ids>:` where `<ids>` is `3+4`, `2-4` (numeric range) or `1, 3a`.
- **Journal words** (no state change, not unknown): `minor`, `note`, `parked`, `ruling`, `released`, `base`.
  A `minor (deferred)` line also counts as a minor.
- **Counters:** `Ruling` lines (on their own or after `Task N:`) count as `rulings`, and `fix round` lines as `fixes`.
- **Statuses:** `implementer … DONE` and `review`/`re-review` → `active`; `BLOCKED`/`NEEDS_CONTEXT` → `blocked`.

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd test && bun test integration/bin/sptrack.spec.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
g add config/bin/src/sptrack/parse.ts test/integration/bin/sptrack.spec.ts test/integration/bin/fixtures/sptrack
g commit -m "feat(sptrack): Parse Superpowers plans and ledgers"
```

### Task 2: Text safety and width

**Files:**

- Create: `config/bin/src/sptrack/text.ts`
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("text")`)

**Interfaces:**

- Produces:
  - `clean(s: string): string`: strips C0/C1 controls, ESC sequences (CSI, OSC, DCS) and DEL. Tabs become spaces.
  - `width(s: string): number`: cell width (`Bun.stringWidth`)
  - `fit(s: string, cells: number): string`: cuts at grapheme boundaries (`Intl.Segmenter`) and adds `…` when cut. The result is never wider than `cells`.
  - `wrap(s: string, cells: number, maxLines: number): string[]`: wraps on words. The last line ends in `…` when the text is cut.

- [ ] **Step 1: Write the failing tests**

```ts
describe("text", () => {
  it("strips escape sequences and controls", () => {
    expect(clean("a\x1b]0;pwn\x07b\x1b[2Jc\x9bd\x00e")).toBe("abcde");
  });
  it("fits by cells, never splitting a grapheme", () => {
    expect(fit("Leftover lookup and the doctor check", 12)).toBe("Leftover lo…");
    expect(width(fit("日本語のタスク名", 7))).toBeLessThanOrEqual(7);
    expect(fit("👩‍👩‍👧 family", 3)).toBe("👩‍👩‍👧…");
    expect(fit("short", 12)).toBe("short");
  });
  it("wraps to at most maxLines", () => {
    const w = wrap("Task 4, steps 2-3: log out and back in, then report back to the agent", 20, 3);
    expect(w.length).toBe(3);
    expect(w.every((l) => width(l) <= 20)).toBe(true);
    expect(w[2]!.endsWith("…")).toBe(true);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t text`
Expected: FAIL, because `text.ts` doesn't exist.

- [ ] **Step 3: Implement `clean`, `width`, `fit`, `wrap` in `text.ts`**

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t text`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
g add config/bin/src/sptrack/text.ts test/integration/bin/sptrack.spec.ts
g commit -m "feat(sptrack): Clean and fit untrusted text by cell width"
```

### Task 3: Repo model, stages and the seen memory

**Files:**

- Create: `config/bin/src/sptrack/seen.ts`, `config/bin/src/sptrack/repo.ts`
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("repo")`), using temporary git repos built in the test
  (`git init`, `git worktree add`) with fixture files copied in

**Interfaces:**

- Consumes: `parsePlan`, `parseLedger`, `TaskState` (Task 1); `clean` (Task 2)
- Produces:
  - `type Stage = "spec" | "plan" | "tasks" | "review" | "done"`
  - `type Task = { id: string; name: string; state: TaskState; round?: string }`
  - `type Work = { name: string; worktree: string; branch: string; stage: Stage; tasks: Task[]; current?: string; done: number; total: number; recorded?: { done: number; total: number }; rulings: number; minors: number; fixes: number; unknown: number; blocked?: { task: string; text: string }; changedAt?: number }`
  - `type View = { repo: string; top?: Work; other: Work[]; error?: string }`
  - `loadView(opts: { cwd: string; now: number; stateDir: string }): View`
  - `seen.ts`: `type Seen = Record<string, Record<string, { done: number; total: number; seenAt: number; goneAt?: number }>>`, `readSeen(dir: string): Seen`, `writeSeen(dir: string, s: Seen): void` (atomic write: temp file + rename)

Rules (the spec's "What it reads", "Stage" and "Which plan is shown" sections), restated so the tests can pin them:

- **Worktrees:** `git -C <cwd> rev-parse --show-toplevel` gives the pane's own worktree.
  `git worktree list --porcelain` gives all of them, with their branches.
- **Plans** are merged by file name across worktrees. A ledger belongs to the plan whose base name matches its header. When two worktrees have a ledger for one plan, the newer `mtime` wins.
- **Stage:** first match wins. Done: in `seen` and the ledger is gone. Review: ledger, every task done. Tasks: ledger. Plan: no ledger. Spec: a spec that no plan names.
- **`recorded`** is set on Done when `seen.done < seen.total`.
- **`seen`** gets an entry, or an update, for every ledger read. `goneAt` is set the first time a seen ledger is missing.
- **Top:**
  1. The pane's own worktree, newest ledger.
  2. Any worktree, newest ledger.
  3. The newest plan, or a spec no plan names, by the `YYYY-MM-DD` in its file name, within 7 days of `now`.
  4. None.
- **Other:** plans other than the top one that have a ledger, or have `goneAt` within 7 days, in newest-first order.
- **`blocked`:** the first task in the `blocked` state, with `text` = its cleaned ledger line.
- **`error`:** set, with no throw, when `cwd` is not in a git repo (`"not a git repository"`).

- [ ] **Step 1: Write the failing tests**

```ts
describe("repo", () => {
  it("shows the plan with the newest ledger at stage tasks", () => {
    const v = loadView({ cwd: repoWith({ ledger: "rex-leftovers" }), now, stateDir });
    expect(v.top).toMatchObject({ name: "2026-12-04-rex-leftovers", stage: "tasks", done: 4, total: 5 });
  });
  it("prefers the pane's own worktree over a newer ledger elsewhere", () => { /* two worktrees, newer ledger in B, cwd in A → top is A's plan */ });
  it("merges a plan present in two worktrees into one entry", () => { /* other has no duplicate */ });
  it("moves to review when every task is done", () => {});
  it("remembers a seen ledger and shows done when it disappears", () => {
    // load once with the ledger, delete it, load again
    expect(v2.top?.stage ?? v2.other[0]?.stage).toBe("done");
  });
  it("reports 'recorded' when a ledger vanished before every task was done", () => {
    expect(work.recorded).toEqual({ done: 4, total: 5 });
  });
  it("shows a plan without a ledger only within 7 days of its file date", () => {});
  it("shows a spec no plan names at stage spec", () => {});
  it("returns an error, not a throw, outside a git repo", () => {
    expect(loadView({ cwd: tmp, now, stateDir }).error).toBe("not a git repository");
  });
  it("surfaces a blocked task with its cleaned ledger line", () => {});
});
```

Fill in each body with the setup its comment names and an `expect` on the named field. `now` is fixed (`Date.parse("2026-12-05T12:00:00Z")`), and so are the file `mtime`s (`utimesSync`).

- [ ] **Step 2: Run them and see them fail**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t repo`
Expected: FAIL, because `repo.ts` doesn't exist.

- [ ] **Step 3: Implement `readSeen`/`writeSeen` in `seen.ts` and `loadView` in `repo.ts`**

Run `git` through `Bun.spawnSync` with `cwd` set. A failed `git` call means `error`. Never let it throw.

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t repo`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
g add config/bin/src/sptrack/seen.ts config/bin/src/sptrack/repo.ts test/integration/bin/sptrack.spec.ts
g commit -m "feat(sptrack): Read stages, worktrees and finished plans"
```

### Task 4: Agent state from Rex

**Files:**

- Create: `config/bin/src/sptrack/agent.ts`
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("agent")`), with a fake `rex` shell script in a temp dir

**Interfaces:**

- Produces:
  - `type AgentState = { blocked: boolean; text?: string }`
  - `rexBin(): string | undefined`: `SPTRACK_REX` if set, otherwise `rex` on `PATH`, otherwise `/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex` if it exists
  - `readAgent(block: string, rex?: string): AgentState | undefined`: runs `<rex> block call -b <block> program_status`, times out after 2 s, and returns `undefined` on any failure

**Rule:** `blocked` is true when any record has `state === "blocked"`. `text` is the `msg` of the first blocked record, cleaned (Task 2).

- [ ] **Step 1: Write the failing tests**

```ts
describe("agent", () => {
  it("reads a blocked child record and its message", () => {
    const rex = fakeRex(`{"records":[{"state":"working","updated_at":"x"},{"id":"t","state":"blocked","msg":"Approve rm?","updated_at":"x"}]}`);
    expect(readAgent("block:1", rex)).toEqual({ blocked: true, text: "Approve rm?" });
  });
  it("is not blocked when every record works", () => {});
  it("returns undefined on non-JSON, a non-zero exit, or a missing binary", () => {
    expect(readAgent("block:1", fakeRex("oops"))).toBeUndefined();
    expect(readAgent("block:1", fakeRex("{}", 1))).toBeUndefined();
    expect(readAgent("block:1", "/nonexistent/rex")).toBeUndefined();
  });
});
```

`fakeRex(out, code = 0)` writes an executable `#!/bin/sh` script that prints `out` and exits with `code`.

- [ ] **Step 2: Run them and see them fail**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t agent`
Expected: FAIL

- [ ] **Step 3: Implement `rexBin` and `readAgent` in `agent.ts`**

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t agent`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
g add config/bin/src/sptrack/agent.ts test/integration/bin/sptrack.spec.ts
g commit -m "feat(sptrack): Read the agent pane's blocked state from Rex"
```

### Task 5: Theme and renderer

**Files:**

- Create: `config/bin/src/sptrack/theme.ts`, `config/bin/src/sptrack/render.ts`
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("render")`)

**Interfaces:**

- Consumes: `View`, `Work` (Task 3); `AgentState` (Task 4); `fit`, `wrap`, `width` (Task 2)
- Produces:
  - `type Slot = "bg" | "fg" | "muted" | "accent" | "done" | "active" | "waiting" | "error" | "key" | "heading"`
  - `theme(color: boolean): (slot: Slot, text: string, bold?: boolean) => string`. With `color` false it returns the text, bold only.
  - `colorEnabled(env: Record<string, string | undefined>): boolean`: false when `NO_COLOR` is non-empty
  - `render(v: View, o: { width: number; height: number; color: boolean; now: number; agent?: AgentState; ownWorktree: boolean }): string[]`: exactly `height` lines. Each line is `width` cells wide, padded with the background, starting with `▏` in `muted`.

Content and order follow the spec's "The column" sketch:

- **Header:** `✦ SUPERPOWERS` (accent, bold), then `repo · branch` (muted).
- **Stage strip:** past stages `✓ name` in `done`, the current one in upper case and bold, later ones in `muted`.
- **Counts:** a `task` label, then `<current> of <total>` (`done`, bold), then `N done · M waits`. The progress bar is accent blocks on a muted `░` track.
- **Task rows:** a mark, the id and the name cut to fit. The current task is bold.
- **Needs you:**
  - The block (a `waiting` `▏` before each of up to 3 wrapped lines) appears when `agent.blocked` is set and the top work is in the pane's own worktree, using `agent.text`.
  - Otherwise it appears when `top.blocked` is set, using `Task <id>: <text>`.
  - The title is `NEEDS YOU`.
- **Ledger:** `rulings N   minors N   fixes N`, plus `? N not understood` when it's above 0.
- **Other work:** `name` (shortened by dropping its date prefix) and the stage, omitted when the list is empty.
- **Footer:** at the last line, the key `⌥⌘S` in `key`, the label `hide` in `muted`, and on the right the age of the top work's `changedAt` (`4m ago`, `2h ago`, `3d ago`) in `muted`.

Space rules:

- **Overflow:** when the lines don't fit, the task list shrinks first. It keeps the current task, with `… N more` rows before and after it.
- **Compact:** below 28 columns, show only the header, the counts line, the bar and the footer.
- **Done with `recorded`:** the counts line reads `4 of 5 recorded`.
- **Other states:** with no top work, one muted line `No Superpowers plan in <repo>`. With `v.error`, one `error` line `✗ <error>`.
- **Spec stage:** the line `No plan yet` in `muted`.

- [ ] **Step 1: Write the failing tests** (`color: false`, so they check text and order, not colors)

```ts
describe("render", () => {
  const plain = (v: View, w = 40, h = 30, extra = {}) => render(v, { width: w, height: h, color: false, now, ownWorktree: true, ...extra });
  it("draws the sections in order at 40 columns", () => {
    const out = plain(sampleView).join("\n");
    for (const s of ["SUPERPOWERS", "TASKS", "4 of 5", "NEEDS YOU", "LEDGER", "OTHER WORK", "⌥⌘S", "hide"]) expect(out).toContain(s);
    expect(out.indexOf("TASKS")).toBeLessThan(out.indexOf("LEDGER"));
  });
  it("keeps every line exactly the width, even with hostile titles", () => {
    const out = plain(viewWithTitle("\x1b[2J日本語👩‍👩‍👧 " + "x".repeat(200)), 40);
    expect(out.every((l) => width(l) === 40)).toBe(true);
    expect(out.join("")).not.toContain("\x1b[2J");
  });
  it("returns exactly height lines and shrinks the task list around the current task", () => {
    const out = plain(viewWithTasks(30, /* current */ 17), 40, 20);
    expect(out.length).toBe(20);
    expect(out.join("\n")).toContain("… ");
    expect(out.join("\n")).toContain("17 ");
  });
  it("prefers the agent's message for NEEDS YOU in its own worktree only", () => {
    expect(plain(sampleView, 40, 30, { agent: { blocked: true, text: "Approve rm?" } }).join("\n")).toContain("Approve rm?");
    expect(plain(sampleView, 40, 30, { agent: { blocked: true, text: "Approve rm?" }, ownWorktree: false }).join("\n")).not.toContain("Approve rm?");
  });
  it("goes compact below 28 columns", () => {
    const out = plain(sampleView, 26).join("\n");
    expect(out).toContain("4 of 5");
    expect(out).not.toContain("LEDGER");
  });
  it("draws the empty, error, spec and recorded views", () => {});
  it("keeps every state's symbol without color", () => {
    const out = plain(sampleView).join("\n");
    for (const s of ["✓", "●", "·"]) expect(out).toContain(s);
  });
});
describe("theme", () => {
  it("turns color off for a non-empty NO_COLOR only", () => {
    expect(colorEnabled({ NO_COLOR: "1" })).toBe(false);
    expect(colorEnabled({ NO_COLOR: "" })).toBe(true);
  });
});
```

`sampleView` is built from the rex-leftovers fixture shape: 5 tasks, task 4 blocked, one other work item.
`viewWithTitle` and `viewWithTasks` are small builders in the spec file. The spec's "draws the empty, error, spec
and recorded views" test asserts `No Superpowers plan in`, `✗ not a git repository`, `No plan yet` and
`4 of 5 recorded`.

- [ ] **Step 2: Run them and see them fail**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t "render|theme"`
Expected: FAIL

- [ ] **Step 3: Implement `theme.ts` and `render.ts`**

`theme.ts` defines the slots in one table with Tokyo Night Storm truecolor defaults:

| Slot | Color | Tokyo Night name |
| --- | --- | --- |
| bg | `#1F2335` | `bg_dark` |
| fg | `#C0CAF5` | |
| muted | `#565F89` | comment |
| accent | `#7DCFFF` | cyan |
| done | `#9ECE6A` | green |
| active | `#7AA2F7` | blue |
| waiting | `#E0AF68` | yellow |
| error | `#F7768E` | red |
| key | `#FF9E64` | orange |
| heading | `#7AA2F7` | blue |

The builder may tune these by eye in Task 7. Backgrounds use `48;2;r;g;b` and re-apply after every reset.

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t "render|theme"`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
g add config/bin/src/sptrack/theme.ts config/bin/src/sptrack/render.ts test/integration/bin/sptrack.spec.ts
g commit -m "feat(sptrack): Draw the tracker column in the theme's colors"
```

### Task 6: The `sptrack` command

**Files:**

- Create: `config/bin/sptrack` (mode 755, `#!/usr/bin/env bun`)
- Modify: `config/bin/README.md` (a row in the Tools table, and one line saying it is the Bun exception to the
  `#USAGE` convention, with its modules in `src/sptrack/`)
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("cli")`)

**Interfaces:**

- Consumes: `loadView` (Task 3), `readAgent`/`rexBin` (Task 4), `render`/`colorEnabled` (Task 5)
- Produces:
  - The command `sptrack [--repo <path>] [--block <id>] [--width <n>] [--height <n>] [--once] [-h|--help]`.
  - `--repo` defaults to `process.cwd()`. `--width` and `--height` default to the terminal size, or 40×30 when stdout isn't a TTY.
  - `--once` prints one frame (no alternate screen, no cursor codes) and exits 0, even on error views.
  - It reads `SPTRACK_STATE_DIR`, `SPTRACK_REX` and `NO_COLOR`.

Live mode:

- **Entering:** enter the alternate screen (`\x1b[?1049h`), hide the cursor and set raw mode.
- **Redraw** on: an `fs.watch` event (debounced 150 ms) on each worktree's plans, specs and `.superpowers/sdd`
  folders that exist; a 3 s interval; a 2 s agent poll when `--block` is given; a `SIGWINCH`/`resize` event; and
  a 30 s tick for the age.
- **Quitting:** `q` and Ctrl+C quit.
- **Restoring:** show the cursor, leave the alternate screen and unset raw mode on exit, on SIGTERM, SIGHUP and
  SIGINT, and in an uncaught-exception handler. It's one idempotent `restore()`.
- **Draw errors** become an `error` view, not a crash.
- **One write per frame:** home the cursor and write the joined lines.

- [ ] **Step 1: Write the failing tests**

```ts
describe("cli", () => {
  it("prints help", () => { expect(run(["--help"]).stdout).toContain("sptrack"); });
  it("draws one frame with --once through a symlink, like ~/.local/bin", () => {
    const link = join(tmp, "sptrack"); symlinkSync(scriptPath("sptrack"), link);
    const r = run(["--once", "--repo", repoWith({ ledger: "rex-leftovers" }), "--width", "40"], { NO_COLOR: "1", SPTRACK_STATE_DIR: stateDir }, link);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("4 of 5");
    expect(r.stdout).not.toContain("\x1b[");
  });
  it("prints an error line and exits 0 outside a git repo", () => {
    const r = run(["--once", "--repo", tmp], { NO_COLOR: "1", SPTRACK_STATE_DIR: stateDir });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("not a git repository");
  });
  it("records seen ledgers only under SPTRACK_STATE_DIR", () => {
    run(["--once", "--repo", repoWith({ ledger: "rex-leftovers" })], { SPTRACK_STATE_DIR: stateDir });
    expect(existsSync(join(stateDir, "seen.json"))).toBe(true);
  });
  it("restores the terminal when killed with SIGTERM", async () => {
    // spawn with a PTY via `script -q /dev/null <link> --repo …` (macOS `script`), wait 500 ms, kill TERM,
    // then expect the output to end with show-cursor "\x1b[?25h" and leave-alt-screen "\x1b[?1049l"
  });
});
```

`run(args, env, bin = scriptPath("sptrack"))` uses `Bun.spawnSync` and returns `{ exitCode, stdout }`.

- [ ] **Step 2: Run them and see them fail**

Run: `cd test && bun test integration/bin/sptrack.spec.ts -t cli`
Expected: FAIL

- [ ] **Step 3: Implement `config/bin/sptrack`**

Import modules with `import.meta.dir` + `src/sptrack/…` resolved through `realpathSync(import.meta.path)`,
so a symlinked start finds them. Parse arguments with `node:util` `parseArgs`. Add the README row.

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd test && bun test integration/bin/sptrack.spec.ts`
Expected: PASS, every sptrack test

- [ ] **Step 5: Commit**

```bash
g add config/bin/sptrack config/bin/README.md test/integration/bin/sptrack.spec.ts
g commit -m "feat(sptrack): Add the live tracker command"
```

### Task 7: The ⌥⌘S Rex action, and a live check

**Files:**

- Modify: `config/rex/util.lua`: in `open.split` (around line 424), let `size` be a function. Also document it in the header comment's `size` line.
- Modify: `config/rex/actions.lua`: add the entry after "Toggle Rex Logs".

**Interfaces:**

- Consumes: the `sptrack` command (Task 6), `util.quote`, `util.terminal`

- [ ] **Step 1: Let `size` be a function in `util.lua`**

```lua
local size = def.size or 0.5
if type(size) == "function" then size = size(ctx) end
```

Update the header comment: `size = 0.4 | function(ctx) -> 0..1`.

- [ ] **Step 2: Add the action to `actions.lua`**

```lua
  -- toggles the Superpowers tracker: a 40-column column beside the focused pane, following its repo's plan
  -- (docs/superpowers/specs/2026-12-05-rex-superpowers-tracker-design.md)
  ["alt+cmd+s"] = {
    title = "Toggle Superpowers Tracker",
    name = "superpowers_tracker",
    run = function(_, ctx)
      return "sptrack" .. (ctx.block_id and (" --block " .. util.quote(ctx.block_id)) or "")
    end,
    open = "right",
    size = function(ctx)
      local s = ctx.block_id and rex.block.call(util.terminal, "size", { block_id = ctx.block_id })
      local cols = s and s.columns or 120
      return math.max(0.25, math.min(0.5, 40 / cols))
    end,
    toggle = true,
    label = "superpowers",
    focus = false,
  },
```

`cwd` stays at its default (`"focused"`), so `sptrack` starts in the agent's directory.

- [ ] **Step 3: Link the command and reload Rex**

Run: `ls -l ~/.local/bin/sptrack || ln -s ~/.local/share/dots/config/bin/sptrack ~/.local/bin/sptrack`. This is
the same absolute link that `mise`'s `symlink-each` rule makes. Then run `rex config reload`.
Expected: the reload prints no error. `tail ~/.local/state/rex/actions.log` shows no Lua error.

- [ ] **Step 4: Live check (with the owner)**

In a Rex tab running an agent in this repo, with a ledger present:

1. Press ⌥⌘S. The column appears on the right at about 40 columns, and focus stays on the agent's pane.
2. Append `Task 1: dispatched` to a scratch ledger. The column updates within about 1 s.
3. While the agent asks for permission, the NEEDS YOU block shows its message.
4. Press ⌥⌘S again. The column closes. In the agent's pane, the cursor and echo are normal.
5. Check by eye against the mockup: the background a step lighter, the dim `▏` edge, the orange key text, no
   filled labels. Tune the `theme.ts` values if needed.

Record each check's result in the ledger. Checks 3 and 5 need the owner's eyes; hand them over if they can't be seen here.

- [ ] **Step 5: Commit**

```bash
g add config/rex/util.lua config/rex/actions.lua config/bin/src/sptrack/theme.ts
g commit -m "feat(rex): Toggle the Superpowers tracker with Option-Cmd-S"
```

### Task 8: Quality gate

- [ ] **Step 1:** `mise run test:specs` → exit 0, every domain with 0 failures
- [ ] **Step 2:** `hk check --all` → exit 0
- [ ] **Step 3:** `mise doctor project` → every check PASS
- [ ] **Step 4:** Fix whatever fails in the owning task's files, and commit with a `fix(sptrack): …` message
