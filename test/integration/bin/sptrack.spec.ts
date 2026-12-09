#!/usr/bin/env bun
import { afterEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readAgent, type AgentState } from "../../../config/bin/src/sptrack/agent";
import { changedAt, defaultBranch, isMerged } from "../../../config/bin/src/sptrack/git";
import { parseLedger, parsePlan } from "../../../config/bin/src/sptrack/parse";
import { loadView, type View, type Work } from "../../../config/bin/src/sptrack/repo";
import { render } from "../../../config/bin/src/sptrack/render";
import { readSeen } from "../../../config/bin/src/sptrack/seen";
import { colorEnabled } from "../../../config/bin/src/sptrack/theme";
import { clean, fit, width, wrap } from "../../../config/bin/src/sptrack/text";
import { read, scriptPath } from "./support/paths";

describe("parse", () => {
  it("reads task headings at levels 2-4 with ids like 12, 3a, A1", () => {
    const p = parsePlan("## Task 1: One\n#### Task 3a: Two\n### Task A1: Three\n### Not a task\n");
    expect(p.tasks).toEqual([
      { id: "1", name: "One", line: 1, steps: 0, ticked: 0 },
      { id: "3a", name: "Two", line: 2, steps: 0, ticked: 0 },
      { id: "A1", name: "Three", line: 3, steps: 0, ticked: 0 },
    ]);
  });
  it("parsePlan counts steps per task", () => {
    const p = parsePlan("> Steps use checkbox (`- [ ]`) syntax\n## Task 1: A\n- [x] a\n- [ ] b\n## Task 2: B\n- [X] c\n");
    expect(p.tasks).toEqual([
      { id: "1", name: "A", line: 2, steps: 2, ticked: 1 },
      { id: "2", name: "B", line: 5, steps: 1, ticked: 1 },
    ]);
  });
  it("parsePlan counts box variants and skips fenced code", () => {
    const p = parsePlan(
      [
        "## Task 1: Variants",
        "* [x] star",
        "+ [ ] plus",
        "  - [x] indented",
        "```md",
        "- [ ] inside backtick fence",
        "```",
        "~~~",
        "- [x] inside tilde fence",
        "~~~",
        "### Subheading inside task",
        "- [ ] subheading step counts",
        "## Notes",
        "- [x] outside task",
      ].join("\n"),
    );
    expect(p.tasks).toEqual([{ id: "1", name: "Variants", line: 1, steps: 4, ticked: 2 }]);
  });
  it("parsePlan gives a task with no boxes zero steps", () => {
    const p = parsePlan("### Task 1: Empty\nJust prose.\n### Task 2: Also empty\n");
    expect(p.tasks).toEqual([
      { id: "1", name: "Empty", line: 1, steps: 0, ticked: 0 },
      { id: "2", name: "Also empty", line: 3, steps: 0, ticked: 0 },
    ]);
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
    expect(l.tasks["6"]).toBeUndefined(); // journal word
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
  it("expands lettered ranges that share a prefix, and counts an unreadable id list as not understood", () => {
    const l = parseLedger("Tasks A1-A3: complete\nTasks 4a-4c: complete\n");
    expect(["A1", "A2", "A3"].map((n) => l.tasks[n]?.state)).toEqual(["done", "done", "done"]);
    expect(l.unknown).toBe(1);
  });
  it("names the plan from the SDD ledger header only, not a later heading", () => {
    const l = parseLedger("# SDD ledger - plan: docs/superpowers/plans/2026-01-01-demo.md\n## Changes to the plan: drop Task 4\n");
    expect(l.plan).toBe("2026-01-01-demo");
  });
  it("counts only unreadable task lines as not understood, not other prose", () => {
    expect(parseLedger("Pre-flight: all consistent\nBase: abc123\nFinal: fixed X\nTask 1: wibble\n").unknown).toBe(1);
  });
  it("keeps the ledger line without its bullet or indent", () => {
    expect(parseLedger("  - Task 5: implementer BLOCKED: key\n").tasks["5"]?.line).toBe("Task 5: implementer BLOCKED: key");
  });
  it("reads the final review counts, fixed count, and cleaned lastFix", () => {
    const l = parseLedger(
      [
        "Final review: opus reviewer (fresh context). Critical 1, Important 4, Minor 10.",
        'Final: fixed Critical 1 (merge would unpublish the live Omarchy article) — articlePayload "never takes a live article offline" RED→GREEN; suite 28/28.',
        'Final: fixed Important 2 (PR/main overlap) — single concurrency group "posts" + PR-open check — verified by actionlint.',
        "Final: fixed Important 3 (id created on main not saved) — the id step now also pushes to main with rebase retries — actionlint.",
        'Final: fixed Important 4 (referrer zero rows) — rowsFromReferrers moved to _lib, "reads referrers only when dev.to returns them" RED→GREEN.',
        "Final: fixed Important (renamed post → orphan draft) — \x1b[31marticlePayload\x1b[0m marker + resolveArticleId marker tests RED→GREEN, suite 32/32.",
      ].join("\n"),
    );
    expect(l.review).toEqual({
      critical: 1,
      important: 4,
      minor: 10,
      fixed: 5,
      lastFix: "articlePayload marker + resolveArticleId marker tests RED→GREEN, suite 32/32.",
    });
    expect(parseLedger("Final review: opus. Critical 0, Important 1, Minor 0.\nFinal: fixed bare fix\n").review?.lastFix).toBe(
      "bare fix",
    );
  });
  it("resets fixed on a later Final review line with counts", () => {
    const l = parseLedger(
      [
        "Final review: opus reviewer (fresh context). Critical 1, Important 4, Minor 10.",
        "Final: fixed Critical 1 — first fix",
        "Final: fixed Important 2 — second fix",
        "Final review 2 (commits 92e232c..94548be, opus): Critical 0, Important 1, Minor 12.",
        "Final: fixed Important — post-reset fix",
      ].join("\n"),
    );
    expect(l.review).toEqual({
      critical: 0,
      important: 1,
      minor: 12,
      fixed: 1,
      lastFix: "post-reset fix",
    });
  });
  it("ignores Final review lines without all three counts, and leaves fixed unchanged on Ruling/minor lines", () => {
    expect(parseLedger("Final review: started\nFinal: fixed X\n").review).toBeUndefined();
    const l = parseLedger(
      [
        "Final review: opus. Critical 0, Important 1, Minor 2.",
        "Final: Ruling: defer something — cost: none.",
        "Final: minor (deferred): pin actions to SHAs.",
      ].join("\n"),
    );
    expect(l.review).toEqual({ critical: 0, important: 1, minor: 2, fixed: 0 });
  });
  it("tracks the running task's phase, keeping it across blocked, and omits phase on complete", () => {
    const s1 = parseLedger("Task 5: dispatched\nTask 3: dispatched\nTask 3: complete\n");
    expect(s1.tasks["5"]?.phase).toEqual({ step: "implementing" });
    expect(s1.tasks["3"]?.phase).toBeUndefined();

    const s2 = parseLedger("Task 5: re-dispatched\nTask 5: implementer DONE\n");
    expect(s2.tasks["5"]?.phase).toEqual({ step: "review" });
    expect(parseLedger("Task 5: review\n").tasks["5"]?.phase).toEqual({ step: "review" });

    const s3 = parseLedger("Task 5: dispatched\nTask 5: fix round 1/2\n");
    expect(s3.tasks["5"]?.phase).toEqual({ step: "fixing", round: "1/2" });

    const s4 = parseLedger("Task 5: fix round 1/2\nTask 5: re-review\n");
    expect(s4.tasks["5"]?.phase).toEqual({ step: "re-review" });

    const s5 = parseLedger("Task 5: fix round 1/2\nTask 5: implementer BLOCKED: needs key\n");
    expect(s5.tasks["5"]?.state).toBe("blocked");
    expect(s5.tasks["5"]?.phase).toEqual({ step: "fixing", round: "1/2" });
  });
});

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

const DAY = 86_400_000;
const now = Date.parse("2026-12-05T12:00:00Z");
const temps: string[] = [];

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop() as string, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): string {
  return gitEnv(cwd, {}, ...args);
}

function gitEnv(cwd: string, extraEnv: Record<string, string>, ...args: string[]): string {
  const r = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...Bun.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", ...extraEnv },
  });
  if (r.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${new TextDecoder().decode(r.stderr)}`);
  return new TextDecoder().decode(r.stdout);
}

function initRepo(branch = "main"): string {
  const root = temp("sptrack-repo-");
  git(root, "init", "-q", "-b", branch);
  git(root, "config", "user.email", "test@example.com");
  git(root, "config", "user.name", "Test User");
  writeFileSync(join(root, "README.md"), "x\n");
  git(root, "add", "README.md");
  git(root, "commit", "-qm", "init");
  return root;
}

function writeAt(path: string, text: string, mtime = now - 3_600_000): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  utimesSync(path, mtime / 1000, mtime / 1000);
}

function addPlan(root: string, name: string, text: string, mtime?: number): void {
  writeAt(join(root, "docs/superpowers/plans", `${name}.md`), text, mtime);
}

function addLedger(root: string, plan: string, text: string, mtime?: number): void {
  writeAt(join(root, ".superpowers/sdd", plan, "progress.md"), text, mtime);
}

function addSpec(root: string, name: string, mtime?: number): void {
  writeAt(join(root, "docs/superpowers/specs", `${name}.md`), "# Spec\n", mtime);
}

function ledgerFor(plan: string, body: string): string {
  return `# SDD ledger — plan: docs/superpowers/plans/${plan}.md\n${body}`;
}

function repoWith(opts: { ledger?: string; plan?: string; mtime?: number } = {}): { root: string; stateDir: string } {
  const root = initRepo("fix/rex-leftovers");
  const plan = opts.plan ?? "2026-12-04-rex-leftovers";
  addPlan(root, plan, read(`plans/${plan}.md`));
  if (opts.ledger) addLedger(root, plan, read(`ledgers/${opts.ledger}.md`), opts.mtime);
  return { root, stateDir: temp("sptrack-state-") };
}

describe("git", () => {
  it("changedAt uses the commit time for a clean file and ignores a fresh checkout's mtime", () => {
    const root = initRepo();
    const rel = "docs/superpowers/plans/2026-11-25-old.md";
    const full = join(root, rel);
    const tenDaysAgo = now - 10 * DAY;
    const dateStr = `${Math.floor(tenDaysAgo / 1000)} +0000`;
    writeAt(full, "## Task 1: A\n- [x] a\n", tenDaysAgo);
    git(root, "add", rel);
    gitEnv(root, { GIT_AUTHOR_DATE: dateStr, GIT_COMMITTER_DATE: dateStr }, "commit", "-qm", "old plan");
    utimesSync(full, now / 1000, now / 1000);

    const at = changedAt(root, full, now);
    expect(Math.abs(at - tenDaysAgo)).toBeLessThanOrEqual(1000);
  });

  it("changedAt uses the mtime when the file has uncommitted changes", () => {
    const root = initRepo();
    const rel = "docs/superpowers/plans/2026-11-25-dirty.md";
    const full = join(root, rel);
    const tenDaysAgo = now - 10 * DAY;
    const dateStr = `${Math.floor(tenDaysAgo / 1000)} +0000`;
    writeAt(full, "## Task 1: A\n- [ ] a\n", tenDaysAgo);
    git(root, "add", rel);
    gitEnv(root, { GIT_AUTHOR_DATE: dateStr, GIT_COMMITTER_DATE: dateStr }, "commit", "-qm", "plan");

    const oneHourAgo = now - 3_600_000;
    writeAt(full, "## Task 1: A\n- [x] a\n", oneHourAgo);
    const at = changedAt(root, full, now);
    expect(Math.abs(at - oneHourAgo)).toBeLessThanOrEqual(1000);
  });

  it("isMerged is false for a fresh branch with no commits", () => {
    const root = initRepo("main");
    git(root, "checkout", "-q", "-b", "feat/fresh");
    expect(defaultBranch(root)).toBe("main");
    expect(isMerged(root, "feat/fresh", "main")).toBe(false);
  });

  it("isMerged is true after the branch's commit is merged into main", () => {
    const root = initRepo("main");
    git(root, "checkout", "-q", "-b", "feat/ff");
    writeAt(join(root, "ff.txt"), "hi\n");
    git(root, "add", "ff.txt");
    git(root, "commit", "-qm", "ff commit");
    git(root, "checkout", "-q", "main");
    git(root, "merge", "-q", "feat/ff");
    expect(isMerged(root, "feat/ff", "main")).toBe(true);

    // Also non-fast-forward merge commit
    git(root, "checkout", "-q", "-b", "feat/noff");
    writeAt(join(root, "noff.txt"), "hi\n");
    git(root, "add", "noff.txt");
    git(root, "commit", "-qm", "noff commit");
    git(root, "checkout", "-q", "main");
    git(root, "merge", "-q", "--no-ff", "feat/noff", "-m", "merge noff");
    expect(isMerged(root, "feat/noff", "main")).toBe(true);
  });

  it("isMerged is false while the branch has an unmerged commit", () => {
    const root = initRepo("main");
    git(root, "checkout", "-q", "-b", "feat/open");
    writeAt(join(root, "open.txt"), "hi\n");
    git(root, "add", "open.txt");
    git(root, "commit", "-qm", "open commit");
    expect(isMerged(root, "feat/open", "main")).toBe(false);
  });
});

describe("repo", () => {
  it("shows the plan with the newest ledger at stage tasks", () => {
    const { root, stateDir } = repoWith({ ledger: "rex-leftovers" });
    const v = loadView({ cwd: root, now, stateDir });
    expect(v.top).toMatchObject({ name: "2026-12-04-rex-leftovers", stage: "tasks", done: 4, total: 5 });
  });

  it("prefers the pane's own worktree over a newer ledger elsewhere", () => {
    const a = initRepo();
    addPlan(a, "2026-12-01-plan-a", "## Task 1: One\n");
    addLedger(a, "2026-12-01-plan-a", ledgerFor("2026-12-01-plan-a", "Task 1: dispatched\n"), now - 2 * DAY);

    const holder = temp("sptrack-wt-");
    const b = join(holder, "wt");
    git(a, "worktree", "add", "-q", "-b", "other", b);
    addPlan(b, "2026-12-04-plan-b", "## Task 1: One\n");
    addLedger(b, "2026-12-04-plan-b", ledgerFor("2026-12-04-plan-b", "Task 1: dispatched\n"), now - 1 * DAY);

    const v = loadView({ cwd: a, now, stateDir: temp("sptrack-state-") });
    expect(v.top?.name).toBe("2026-12-01-plan-a");
    expect(v.other.map((w) => w.name)).toContain("2026-12-04-plan-b");
  });

  it("merges a plan present in two worktrees into one entry", () => {
    const plan = "2026-12-02-shared";
    const a = initRepo();
    addPlan(a, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(a, plan, ledgerFor(plan, "Task 1: dispatched\n"), now - 2 * 3_600_000);

    const holder = temp("sptrack-wt-");
    const b = join(holder, "wt");
    git(a, "worktree", "add", "-q", "-b", "other", b);
    addPlan(b, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(b, plan, ledgerFor(plan, "Task 1: complete\n"), now - 1 * 3_600_000);

    const v = loadView({ cwd: a, now, stateDir: temp("sptrack-state-") });
    expect(v.top?.name).toBe(plan);
    expect(v.other.filter((w) => w.name === plan)).toEqual([]);
    expect([...(v.top ? [v.top] : []), ...v.other].filter((w) => w.name === plan)).toHaveLength(1);
  });

  it("moves to review when every task is done", () => {
    const root = initRepo();
    const plan = "2026-12-04-finished";
    addPlan(root, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(root, plan, ledgerFor(plan, "Task 1: complete\nTask 2: complete\n"));
    const v = loadView({ cwd: root, now, stateDir: temp("sptrack-state-") });
    expect(v.top).toMatchObject({ name: plan, stage: "review", done: 2, total: 2 });
  });

  it("remembers a seen ledger and shows done when it disappears", () => {
    const { root, stateDir } = repoWith({ ledger: "rex-leftovers" });
    loadView({ cwd: root, now, stateDir });
    rmSync(join(root, ".superpowers/sdd"), { recursive: true, force: true });
    const v2 = loadView({ cwd: root, now: now + 60_000, stateDir });
    const work = v2.top ?? v2.other[0];
    expect(work?.stage).toBe("done");
  });

  it("reports 'recorded' when a ledger vanished before every task was done", () => {
    const { root, stateDir } = repoWith({ ledger: "rex-leftovers" });
    loadView({ cwd: root, now, stateDir });
    rmSync(join(root, ".superpowers/sdd"), { recursive: true, force: true });
    const v2 = loadView({ cwd: root, now: now + 60_000, stateDir });
    const work = v2.top ?? v2.other[0];
    expect(work?.recorded).toEqual({ done: 4, total: 5 });
  });

  it("shows a plan without a ledger only within 7 days of its file date", () => {
    const stale = initRepo();
    addPlan(stale, "2026-11-01-old", "## Task 1: One\n", now - 34 * DAY);
    expect(loadView({ cwd: stale, now, stateDir: temp("sptrack-state-") }).top).toBeUndefined();

    const fresh = initRepo();
    addPlan(fresh, "2026-12-04-fresh", "## Task 1: One\n", now - DAY);
    expect(loadView({ cwd: fresh, now, stateDir: temp("sptrack-state-") }).top).toMatchObject({
      name: "2026-12-04-fresh",
      stage: "plan",
      total: 1,
    });
  });

  it("shows a spec no plan names at stage spec", () => {
    const root = initRepo();
    addSpec(root, "2026-12-04-orphan-design", now - DAY);
    const v = loadView({ cwd: root, now, stateDir: temp("sptrack-state-") });
    expect(v.top).toMatchObject({ name: "2026-12-04-orphan-design", stage: "spec" });
  });

  it("returns an error, not a throw, outside a git repo", () => {
    const dir = temp("sptrack-nogit-");
    expect(loadView({ cwd: dir, now, stateDir: temp("sptrack-state-") }).error).toBe("not a git repository");
  });

  it("surfaces a blocked task with its cleaned ledger line", () => {
    const root = initRepo();
    const plan = "2026-12-04-blocked";
    addPlan(root, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(
      root,
      plan,
      ledgerFor(plan, "Task 2: implementer BLOCKED: needs the \x1b[31mAPI\x1b[0m key\n"),
    );
    const v = loadView({ cwd: root, now, stateDir: temp("sptrack-state-") });
    expect(v.top?.blocked?.task).toBe("2");
    expect(v.top?.blocked?.text).toContain("needs the API key");
    expect(v.top?.blocked?.text).not.toContain("\x1b");
  });

  it("ignores a folder named like a spec and stray files in .superpowers/sdd", () => {
    const root = initRepo();
    mkdirSync(join(root, "docs/superpowers/specs/2026-12-05-folder-design.md"), { recursive: true });
    mkdirSync(join(root, ".superpowers/sdd"), { recursive: true });
    writeFileSync(join(root, ".superpowers/sdd/notes.txt"), "x");
    const v = loadView({ cwd: root, now, stateDir: temp("sptrack-state-") });
    expect(v.top).toBeUndefined();
  });

  it("leaves ledgers untouched for more than 7 days out of other work", () => {
    const root = initRepo();
    addPlan(root, "2026-12-04-live", "## Task 1: One\n");
    addLedger(root, "2026-12-04-live", ledgerFor("2026-12-04-live", "Task 1: dispatched\n"), now - DAY);
    addPlan(root, "2026-11-01-stale", "## Task 1: One\n");
    addLedger(root, "2026-11-01-stale", ledgerFor("2026-11-01-stale", "Task 1: dispatched\n"), now - 30 * DAY);
    addPlan(root, "2026-12-05-top", "## Task 1: One\n");
    addLedger(root, "2026-12-05-top", ledgerFor("2026-12-05-top", "Task 1: dispatched\n"), now - 60_000);
    const v = loadView({ cwd: root, now, stateDir: temp("sptrack-state-") });
    expect(v.top?.name).toBe("2026-12-05-top");
    expect(v.other.map((w) => w.name)).toEqual(["2026-12-04-live"]);
  });

  it("forgets finished plans once they are past the 7-day window", () => {
    const { root, stateDir } = repoWith({ ledger: "rex-leftovers" });
    loadView({ cwd: root, now, stateDir });
    rmSync(join(root, ".superpowers/sdd/2026-12-04-rex-leftovers"), { recursive: true });
    loadView({ cwd: root, now, stateDir });
    loadView({ cwd: root, now: now + 8 * DAY, stateDir });
    const seen = JSON.parse(readFileSync(join(stateDir, "seen.json"), "utf8"));
    expect(Object.keys(Object.values(seen)[0] as object)).toEqual([]);
  });

  it("surfaces the final review on top and stores it without lastFix in seen.json", () => {
    const root = initRepo();
    const stateDir = temp("sptrack-state-");
    const plan = "2026-12-05-reviewed";
    addPlan(root, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(
      root,
      plan,
      ledgerFor(
        plan,
        [
          "Task 1: complete",
          "Task 2: complete",
          "Final review: opus. Critical 1, Important 2, Minor 3.",
          "Final: fixed Critical 1 — fixed leak",
        ].join("\n"),
      ),
    );
    const v = loadView({ cwd: root, now, stateDir });
    expect(v.top?.review).toEqual({
      critical: 1,
      important: 2,
      minor: 3,
      fixed: 1,
      lastFix: "fixed leak",
    });
    expect(v.top?.reviewed).toBeUndefined();

    const seen = JSON.parse(readFileSync(join(stateDir, "seen.json"), "utf8"));
    const entry = seen[realpathSync(root)][plan];
    expect(entry.review).toEqual({ critical: 1, important: 2, minor: 3, fixed: 1 });
    expect("lastFix" in entry.review).toBe(false);
  });

  it("keeps the saved review and sets reviewed: true on Done after the ledger is deleted", () => {
    const root = initRepo();
    const stateDir = temp("sptrack-state-");
    const plan = "2026-12-05-closed";
    addPlan(root, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(
      root,
      plan,
      ledgerFor(
        plan,
        [
          "Task 1: complete",
          "Task 2: complete",
          "Final review: opus. Critical 0, Important 1, Minor 4.",
          "Final: fixed Important 1 — cleaned edge case",
        ].join("\n"),
      ),
    );
    loadView({ cwd: root, now, stateDir });
    rmSync(join(root, ".superpowers/sdd"), { recursive: true, force: true });

    const v2 = loadView({ cwd: root, now: now + 60_000, stateDir });
    const work = v2.top ?? v2.other[0];
    expect(work?.stage).toBe("done");
    expect(work?.reviewed).toBe(true);
    expect(work?.review).toEqual({ critical: 0, important: 1, minor: 4, fixed: 1 });
  });

  it("does not mark partly recorded Done works as reviewed even if a review was saved", () => {
    const root = initRepo();
    const stateDir = temp("sptrack-state-");
    const plan = "2026-12-05-partly-recorded";
    addPlan(root, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(
      root,
      plan,
      ledgerFor(
        plan,
        [
          "Task 1: complete",
          "Final review: opus. Critical 0, Important 1, Minor 2.",
        ].join("\n"),
      ),
    );
    loadView({ cwd: root, now, stateDir });
    rmSync(join(root, ".superpowers/sdd"), { recursive: true, force: true });

    const v2 = loadView({ cwd: root, now: now + 60_000, stateDir });
    const work = v2.top ?? v2.other[0];
    expect(work?.stage).toBe("done");
    expect(work?.recorded).toEqual({ done: 1, total: 2 });
    expect(work?.reviewed).toBeUndefined();
    expect(work?.review).toEqual({ critical: 0, important: 1, minor: 2, fixed: 0 });
  });

  it("shows Done without reviewed when seen.json has an entry without review or with invalid review", () => {
    const root = initRepo();
    const stateDir = temp("sptrack-state-");
    const repoKey = realpathSync(root);
    const planPlain = "2026-12-05-legacy";
    const planBad = "2026-12-05-malformed";
    const planMissing = "2026-12-05-missing-field";
    addPlan(root, planPlain, "## Task 1: One\n");
    addPlan(root, planBad, "## Task 1: One\n");
    addPlan(root, planMissing, "## Task 1: One\n");

    writeFileSync(
      join(stateDir, "seen.json"),
      JSON.stringify({
        [repoKey]: {
          [planPlain]: { done: 1, total: 1, seenAt: now - 60_000 },
          [planBad]: {
            done: 1,
            total: 1,
            seenAt: now - 120_000,
            review: { critical: 1, important: "2", minor: 3, fixed: 0 },
          },
          [planMissing]: {
            done: 1,
            total: 1,
            seenAt: now - 180_000,
            review: { critical: 1, important: 2, minor: 3 },
          },
        },
      }),
    );

    const parsed = readSeen(stateDir);
    expect(parsed[repoKey]?.[planPlain]?.review).toBeUndefined();
    expect(parsed[repoKey]?.[planBad]?.review).toBeUndefined();
    expect(parsed[repoKey]?.[planMissing]?.review).toBeUndefined();

    const v = loadView({ cwd: root, now, stateDir });
    const all = [...(v.top ? [v.top] : []), ...v.other];
    expect(all.map((w) => w.name).sort()).toEqual([planPlain, planBad, planMissing].sort());
    for (const work of all) {
      expect(work.stage).toBe("done");
      expect(work.reviewed).toBeUndefined();
      expect(work.review).toBeUndefined();
    }
  });

  it("carries phase on tasks from the ledger", () => {
    const root = initRepo();
    const plan = "2026-12-05-phases";
    addPlan(root, plan, "## Task 1: One\n## Task 2: Two\n## Task 3: Three\n## Task 4: Four\n");
    addLedger(
      root,
      plan,
      ledgerFor(
        plan,
        [
          "Task 1: complete",
          "Task 2: fix round 1/2",
          "Task 3: implementer DONE",
        ].join("\n"),
      ),
    );
    const v = loadView({ cwd: root, now, stateDir: temp("sptrack-state-") });
    expect(v.top?.tasks).toEqual([
      { id: "1", name: "One", state: "done" },
      { id: "2", name: "Two", state: "fixing", round: "1/2", phase: { step: "fixing", round: "1/2" } },
      { id: "3", name: "Three", state: "active", phase: { step: "review" } },
      { id: "4", name: "Four", state: "todo" },
    ]);
  });

  it("preserves review and phase consistently with the winning ledger across worktrees", () => {
    const plan = "2026-12-05-wt-verdict";
    const a = initRepo();
    addPlan(a, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(a, plan, ledgerFor(plan, "Task 1: dispatched\n"), now - 2 * 3_600_000);

    const holder = temp("sptrack-wt-");
    const b = join(holder, "wt");
    git(a, "worktree", "add", "-q", "-b", "other", b);
    addPlan(b, plan, "## Task 1: One\n## Task 2: Two\n");
    addLedger(
      b,
      plan,
      ledgerFor(
        plan,
        [
          "Task 1: complete",
          "Task 2: re-review",
          "Final review: opus. Critical 0, Important 1, Minor 2.",
        ].join("\n"),
      ),
      now - 1 * 3_600_000,
    );

    const fromA = loadView({ cwd: a, now, stateDir: temp("sptrack-state-") });
    expect(fromA.top?.tasks[0]?.phase).toEqual({ step: "implementing" });
    expect(fromA.top?.review).toBeUndefined();

    const fromB = loadView({ cwd: b, now, stateDir: temp("sptrack-state-") });
    expect(fromB.top?.tasks[1]?.phase).toEqual({ step: "re-review" });
    expect(fromB.top?.review).toEqual({ critical: 0, important: 1, minor: 2, fixed: 0 });
  });
});

function fakeRex(out: string, code = 0): string {
  const dir = temp("sptrack-rex-");
  const file = join(dir, "rex");
  writeFileSync(file, `#!/bin/sh\nprintf '%s' '${out.replace(/'/g, `'\\''`)}'\nexit ${code}\n`);
  chmodSync(file, 0o755);
  return file;
}

describe("agent", () => {
  it("reads a blocked child record and its message", () => {
    const rex = fakeRex(
      `{"records":[{"state":"working","updated_at":"x"},{"id":"t","state":"blocked","msg":"Approve rm?","updated_at":"x"}]}`,
    );
    expect(readAgent("block:1", rex)).toEqual({ blocked: true, text: "Approve rm?" });
  });
  it("is not blocked when every record works", () => {
    const rex = fakeRex(`{"records":[{"state":"working"},{"state":"done"}]}`);
    expect(readAgent("block:1", rex)).toEqual({ blocked: false });
  });
  it("returns undefined on non-JSON, a non-zero exit, or a missing binary", () => {
    expect(readAgent("block:1", fakeRex("oops"))).toBeUndefined();
    expect(readAgent("block:1", fakeRex("{}", 1))).toBeUndefined();
    expect(readAgent("block:1", "/nonexistent/rex")).toBeUndefined();
  });
});

function sampleView(): View {
  return {
    repo: "dots",
    top: {
      name: "2026-12-04-rex-leftovers",
      worktree: "/repo",
      branch: "fix/rex-leftovers",
      stage: "tasks",
      tasks: [
        { id: "1", name: "Leftover lookup + doctor", state: "done" },
        { id: "2", name: "Open yb term on the focused display", state: "done" },
        { id: "3", name: "Manual checks", state: "done" },
        { id: "4", name: "Clean machine, verify login", state: "blocked" },
        { id: "5", name: "Quality gate", state: "todo" },
      ],
      current: "4",
      done: 3,
      total: 5,
      rulings: 5,
      minors: 3,
      fixes: 0,
      unknown: 2,
      blocked: { task: "4", text: "Task 4: implementer BLOCKED: approve rm?" },
      changedAt: now - 4 * 60_000,
    },
    other: [
      {
        name: "2026-11-20-blog-cover",
        worktree: "/repo",
        branch: "main",
        stage: "review",
        tasks: [],
        done: 1,
        total: 1,
        rulings: 0,
        minors: 0,
        fixes: 0,
        unknown: 0,
      },
    ],
  };
}

function viewWithTitle(title: string): View {
  const v = sampleView();
  (v.top as Work).tasks[0] = { id: "1", name: title, state: "done" };
  return v;
}

function viewWithTasks(count: number, current: number): View {
  const v = sampleView();
  v.top = {
    ...(v.top as Work),
    tasks: Array.from({ length: count }, (_, i) => ({
      id: String(i + 1),
      name: `Task ${i + 1} of the plan`,
      state: i + 1 === current ? "active" : "done",
    })),
    current: String(current),
    done: count - 1,
    total: count,
    blocked: undefined,
  };
  v.other = [];
  return v;
}

describe("render", () => {
  const plain = (v: View, w = 40, h = 30, extra: { agent?: AgentState; ownWorktree?: boolean } = {}) =>
    render(v, { width: w, height: h, color: false, now, ownWorktree: true, ...extra });

  it("draws the sections in order at 40 columns", () => {
    const out = plain(sampleView()).join("\n");
    for (const s of ["SUPERPOWERS", "TASKS", "4 of 5", "NEEDS YOU", "LEDGER", "OTHER WORK", "⌥⌘S", "hide"])
      expect(out).toContain(s);
    expect(out.indexOf("TASKS")).toBeLessThan(out.indexOf("LEDGER"));
  });

  it("keeps every line exactly the width, even with hostile titles", () => {
    const out = plain(viewWithTitle("\x1b[2J日本語👩‍👩‍👧 " + "x".repeat(200)), 40);
    expect(out.every((l) => width(l) === 40)).toBe(true);
    expect(out.join("")).not.toContain("\x1b[2J");
  });

  it("returns exactly height lines and shrinks the task list around the current task", () => {
    const out = plain(viewWithTasks(30, 17), 40, 20);
    expect(out.length).toBe(20);
    expect(out.join("\n")).toContain("… ");
    expect(out.join("\n")).toContain("17 ");
  });

  it("prefers the agent's message for NEEDS YOU in its own worktree only", () => {
    expect(plain(sampleView(), 40, 30, { agent: { blocked: true, text: "Approve rm?" } }).join("\n")).toContain(
      "Approve rm?",
    );
    expect(
      plain(sampleView(), 40, 30, { agent: { blocked: true, text: "Approve rm?" }, ownWorktree: false }).join("\n"),
    ).not.toContain("Approve rm?");
  });

  it("goes compact below 28 columns", () => {
    const out = plain(sampleView(), 26).join("\n");
    expect(out).toContain("4 of 5");
    expect(out).not.toContain("LEDGER");
  });

  it("draws the empty, error, spec and recorded views", () => {
    expect(plain({ repo: "dots", other: [] }).join("\n")).toContain("No Superpowers plan in");
    expect(plain({ repo: "dots", other: [], error: "not a git repository" }).join("\n")).toContain(
      "✗ not a git repository",
    );

    const spec = sampleView();
    spec.top = { ...(spec.top as Work), stage: "spec", tasks: [], current: undefined, done: 0, total: 0, blocked: undefined };
    expect(plain(spec).join("\n")).toContain("No plan yet");

    const recorded = sampleView();
    recorded.top = {
      ...(recorded.top as Work),
      stage: "done",
      tasks: [],
      current: undefined,
      done: 4,
      total: 5,
      recorded: { done: 4, total: 5 },
      blocked: undefined,
    };
    expect(plain(recorded).join("\n")).toContain("4 of 5 recorded");
  });

  it("keeps every state's symbol without color", () => {
    const out = plain(sampleView()).join("\n");
    for (const s of ["✓", "●", "·"]) expect(out).toContain(s);
  });

  it("never hides the current task behind a '… more' marker, however short the pane", () => {
    for (let h = 8; h <= 30; h++) {
      const out = plain(viewWithTasks(10, 5), 40, h).join("\n");
      if (out.includes(" more")) expect(out).toContain("Task 5 of the plan");
    }
  });

  it("does not repeat the task prefix in NEEDS YOU", () => {
    const v = sampleView();
    (v.top as Work).blocked = { task: "2", text: "Tasks 2+3: BLOCKED" };
    const out = plain(v).join("\n");
    expect(out).toContain("Tasks 2+3: BLOCKED");
    expect(out).not.toContain("Task 2: Tasks");
  });
});

describe("theme", () => {
  it("turns color off for a non-empty NO_COLOR only", () => {
    expect(colorEnabled({ NO_COLOR: "1" })).toBe(false);
    expect(colorEnabled({ NO_COLOR: "" })).toBe(true);
  });
});

function run(args: string[], env: Record<string, string> = {}, bin = scriptPath("sptrack")) {
  const r = Bun.spawnSync([bin, ...args], {
    stdout: "pipe",
    stderr: "pipe",
    env: { ...Bun.env, ...env },
  });
  return {
    exitCode: r.exitCode,
    stdout: new TextDecoder().decode(r.stdout),
    stderr: new TextDecoder().decode(r.stderr),
  };
}

describe("cli", () => {
  it("prints help", () => {
    const r = run(["--help"]);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("sptrack");
  });

  it("draws one frame with --once through a symlink, like ~/.local/bin", () => {
    const link = join(temp("sptrack-link-"), "sptrack");
    symlinkSync(scriptPath("sptrack"), link);
    const { root, stateDir } = repoWith({ ledger: "rex-leftovers" });
    const r = run(["--once", "--repo", root, "--width", "40"], { NO_COLOR: "1", SPTRACK_STATE_DIR: stateDir }, link);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("4 of 5");
    expect(r.stdout).not.toContain("\x1b[");
  });

  it("prints an error line and exits 0 outside a git repo", () => {
    const dir = temp("sptrack-nogit-");
    const r = run(["--once", "--repo", dir], { NO_COLOR: "1", SPTRACK_STATE_DIR: temp("sptrack-state-") });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("not a git repository");
  });

  it("records seen ledgers only under SPTRACK_STATE_DIR", () => {
    const { root, stateDir } = repoWith({ ledger: "rex-leftovers" });
    run(["--once", "--repo", root], { NO_COLOR: "1", SPTRACK_STATE_DIR: stateDir });
    expect(existsSync(join(stateDir, "seen.json"))).toBe(true);
  });

  it("restores the terminal when killed with SIGTERM", async () => {
    const link = join(temp("sptrack-link-"), "sptrack");
    symlinkSync(scriptPath("sptrack"), link);
    const { root, stateDir } = repoWith({ ledger: "rex-leftovers" });
    const proc = Bun.spawn(["script", "-q", "/dev/null", link, "--repo", root], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...Bun.env, NO_COLOR: "1", SPTRACK_STATE_DIR: stateDir },
    });
    await Bun.sleep(700);
    // `script` runs the tracker as a child; signal it (not `script`) so it restores before the PTY closes.
    const pgrep = Bun.spawnSync(["pgrep", "-P", String(proc.pid)], { stdout: "pipe" });
    const children = new TextDecoder().decode(pgrep.stdout).trim().split(/\s+/).filter(Boolean);
    for (const pid of children) process.kill(Number(pid), "SIGTERM");
    const out = await new Response(proc.stdout).text();
    await proc.exited;
    const text = out.trimEnd();
    expect(text.endsWith("\x1b[?1049l")).toBe(true);
    expect(text).toContain("\x1b[?25h");
  });

  it("exits 0 quietly with empty stderr when stdout closes with EPIPE", async () => {
    const link = join(temp("sptrack-link-"), "sptrack");
    symlinkSync(scriptPath("sptrack"), link);
    const { root, stateDir } = repoWith({ ledger: "rex-leftovers" });
    const proc = Bun.spawn([link, "--repo", root], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...Bun.env, NO_COLOR: "1", SPTRACK_STATE_DIR: stateDir },
    });
    const reader = proc.stdout.getReader();
    await reader.read();
    await reader.cancel();
    // Trigger a redraw in case the initial frame fit in the pipe buffer before cancel().
    proc.kill("SIGWINCH");
    const stderr = await new Response(proc.stderr).text();
    const exitCode = await proc.exited;
    expect(exitCode).toBe(0);
    expect(stderr).toBe("");
  });
});
