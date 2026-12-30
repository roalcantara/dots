#!/usr/bin/env bun
import { afterEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readAgent, type AgentState } from "../../../config/bin/src/sptrack/agent";
import { changedAt, defaultBranch, git as gitQuery, isMerged } from "../../../config/bin/src/sptrack/git";
import { deriveLook, type Look } from "../../../config/bin/src/sptrack/look";
import { parseLedger, parsePlan } from "../../../config/bin/src/sptrack/parse";
import { loadView, liveKind, type View, type Work } from "../../../config/bin/src/sptrack/repo";
import { render } from "../../../config/bin/src/sptrack/render";
import { colorEnabled } from "../../../config/bin/src/sptrack/theme";
import { clean, fit, width, wrap } from "../../../config/bin/src/sptrack/text";
import { read, scriptPath } from "./support/paths";
import { inPty } from "../support/pty";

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

function repoWith(opts: { ledger?: string; plan?: string; mtime?: number } = {}): { root: string } {
  const root = initRepo("fix/rex-leftovers");
  const plan = opts.plan ?? "2026-12-04-rex-leftovers";
  addPlan(root, plan, read(`plans/${plan}.md`));
  if (opts.ledger) addLedger(root, plan, read(`ledgers/${opts.ledger}.md`), opts.mtime);
  return { root };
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

  it("isMerged is false for a fresh branch moved onto a newer main", () => {
    const root = initRepo("main");
    git(root, "branch", "feat/moved");
    writeAt(join(root, "main.txt"), "hi\n");
    git(root, "add", "main.txt");
    git(root, "commit", "-qm", "main moves on");
    git(root, "checkout", "-q", "feat/moved");
    git(root, "rebase", "-q", "main");
    expect(isMerged(root, "feat/moved", "main")).toBe(false);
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

  it("git returns undefined when cwd does not exist", () => {
    expect(gitQuery("/tmp/sptrack-does-not-exist-999999", "status")).toBeUndefined();
  });
});

function commitAt(root: string, rel: string, at: number, msg = "commit"): void {
  const dateStr = `${Math.floor(at / 1000)} +0000`;
  git(root, "add", rel);
  gitEnv(root, { GIT_AUTHOR_DATE: dateStr, GIT_COMMITTER_DATE: dateStr }, "commit", "-qm", msg);
}

describe("repo", () => {
  it("progress comes from the ticks, not the log", () => {
    const root = initRepo();
    const plan = "2026-12-05-progress";
    addPlan(
      root,
      plan,
      ["## Task 1: One", "- [x] a", "## Task 2: Two", "- [ ] b", "## Task 3: Three", "- [ ] c"].join("\n"),
      now - 60_000,
    );
    addLedger(root, plan, ledgerFor(plan, "Task 1: complete\nTask 2: complete\n"), now - 30_000);

    const v = loadView({ cwd: root, now });
    expect(v.top).toMatchObject({
      name: plan,
      tasksTicked: 1,
      steps: 3,
      stepsTicked: 1,
      current: "2",
    });
    expect(v.top?.log?.done).toBe(2);
  });

  it("a ledger never makes a plan done", () => {
    const root = initRepo();
    const unticked = "2026-12-05-unticked";
    addPlan(root, unticked, "## Task 1: One\n- [ ] a\n## Task 2: Two\n- [ ] b\n", now - 60_000);
    addLedger(root, unticked, ledgerFor(unticked, "Task 1: complete\nTask 2: complete\n"), now - 30_000);

    const v1 = loadView({ cwd: root, now });
    expect(v1.top?.name).toBe(unticked);
    expect(liveKind(v1.top!, now)).not.toBe("done");
    expect(liveKind(v1.top!, now)).toBe("ready");

    // Partial ticks with all-complete ledger is active, still never done
    addPlan(root, unticked, "## Task 1: One\n- [x] a\n## Task 2: Two\n- [ ] b\n", now - 20_000);
    const v2 = loadView({ cwd: root, now });
    expect(liveKind(v2.top!, now)).toBe("active");
  });

  it("all ticked is done whatever the log says", () => {
    const root = initRepo();
    const plan = "2026-12-05-all-ticked";
    addPlan(
      root,
      plan,
      ["## Task 1: One", "- [x] a", "## Task 2: Two", "- [x] b", "## Task 3: Three", "- [x] c"].join("\n"),
      now - 60_000,
    );
    addLedger(
      root,
      plan,
      ledgerFor(plan, "Task 1: complete\nTask 2: complete\nTask 3: dispatched\n"),
      now - 5 * 3_600_000,
    );

    const v = loadView({ cwd: root, now });
    expect(v.top?.name).toBe(plan);
    expect(liveKind(v.top!, now)).toBe("done");
    expect(v.top?.tasks[2]).toMatchObject({ id: "3", plan: "ticked", log: "active" });
  });

  it("review and rework expire after 24 hours", () => {
    const root = initRepo();
    const plan = "2026-12-05-review-expiry";
    addPlan(root, plan, "## Task 1: One\n- [x] a\n## Task 2: Two\n- [x] b\n", now - 2 * DAY);

    // Review fresh (< 24h) vs expired (25h)
    addLedger(root, plan, ledgerFor(plan, "Task 1: complete\nTask 2: complete\n"), now - 2 * 3_600_000);
    expect(liveKind(loadView({ cwd: root, now }).top!, now)).toBe("review");

    addLedger(root, plan, ledgerFor(plan, "Task 1: complete\nTask 2: complete\n"), now - 25 * 3_600_000);
    expect(liveKind(loadView({ cwd: root, now }).top!, now)).toBe("done");

    // Rework fresh (< 24h) vs expired (25h)
    const reworkLog = ledgerFor(
      plan,
      "Task 1: complete\nTask 2: complete\nFinal review: opus. Critical 1, Important 0, Minor 2.\n",
    );
    addLedger(root, plan, reworkLog, now - 2 * 3_600_000);
    expect(liveKind(loadView({ cwd: root, now }).top!, now)).toBe("rework");

    addLedger(root, plan, reworkLog, now - 25 * 3_600_000);
    expect(liveKind(loadView({ cwd: root, now }).top!, now)).toBe("done");
  });

  it("the log's active task can differ from the plan's current task", () => {
    const root = initRepo();
    const plan = "2026-12-05-diverged";
    addPlan(
      root,
      plan,
      ["## Task 1: One", "- [x] a", "## Task 2: Two", "- [ ] b", "## Task 3: Three", "- [ ] c"].join("\n"),
      now - 60_000,
    );
    addLedger(root, plan, ledgerFor(plan, "Task 1: complete\nTask 2: complete\nTask 3: dispatched\n"), now - 30_000);

    const v = loadView({ cwd: root, now });
    expect(v.top?.current).toBe("2");
    expect(v.top?.log?.active).toBe("3");
  });

  it("leftover logs of ticked plans stay out of view", () => {
    const root = initRepo();
    const old1 = "2026-11-01-old-a";
    const old2 = "2026-11-05-old-b";
    const thirtyDaysAgo = now - 30 * DAY;

    addPlan(root, old1, "## Task 1: One\n- [x] a\n", thirtyDaysAgo);
    commitAt(root, `docs/superpowers/plans/${old1}.md`, thirtyDaysAgo, "old a");
    addLedger(root, old1, ledgerFor(old1, "Task 1: complete\n"), thirtyDaysAgo);

    addPlan(root, old2, "## Task 1: One\n- [x] a\n", thirtyDaysAgo);
    commitAt(root, `docs/superpowers/plans/${old2}.md`, thirtyDaysAgo, "old b");
    addLedger(root, old2, ledgerFor(old2, "Task 1: dispatched\n"), thirtyDaysAgo);

    const ready = "2026-12-05-fresh-ready";
    addPlan(root, ready, "## Task 1: One\n- [ ] a\n", now - 60_000);

    const v = loadView({ cwd: root, now });
    expect(v.top?.name).toBe(ready);
    expect(v.other).toEqual([]);
  });

  it("a plan in two worktrees shows the most ticked copy", () => {
    const plan = "2026-12-05-shared";
    const a = initRepo("main");
    addPlan(a, plan, "## Task 1: One\n- [ ] a\n## Task 2: Two\n- [ ] b\n## Task 3: Three\n- [ ] c\n", now - DAY);
    commitAt(a, `docs/superpowers/plans/${plan}.md`, now - DAY, "add plan");

    const holder = temp("sptrack-wt-");
    const b = join(holder, "wt");
    git(a, "worktree", "add", "-q", "-b", "feat/work", b);
    addPlan(b, plan, "## Task 1: One\n- [x] a\n## Task 2: Two\n- [x] b\n## Task 3: Three\n- [ ] c\n", now - 60_000);

    const v = loadView({ cwd: a, now });
    expect(v.top?.name).toBe(plan);
    expect(v.top?.tasksTicked).toBe(2);
    expect(v.top?.branch).toBe("feat/work");
    expect(v.other).toEqual([]);
  });

  it("a ledger kept in another worktree still reaches the most ticked copy", () => {
    const plan = "2026-12-05-shared";
    const a = initRepo("main");
    addPlan(a, plan, "## Task 1: One\n- [ ] a\n## Task 2: Two\n- [ ] b\n", now - DAY);
    commitAt(a, `docs/superpowers/plans/${plan}.md`, now - DAY, "add plan");
    addLedger(a, plan, ledgerFor(plan, "Task 1: complete\nTask 2: dispatched\n"), now - 60_000);

    const b = join(temp("sptrack-wt-"), "wt");
    git(a, "worktree", "add", "-q", "-b", "feat/work", b);
    addPlan(b, plan, "## Task 1: One\n- [x] a\n## Task 2: Two\n- [ ] b\n", now - 60_000);

    const v = loadView({ cwd: a, now });
    expect(v.top?.branch).toBe("feat/work");
    expect(v.top?.log).toMatchObject({ done: 1, active: "2" });
  });

  it("main card order follows rules 1 to 6 and sets newest for idle", () => {
    // Rule 1 vs Rule 2: own worktree active beats newer other worktree active, which appears in other
    const a = initRepo("main");
    addPlan(a, "2026-12-04-own", "## Task 1: One\n- [x] a\n## Task 2: Two\n- [ ] b\n", now - 2 * DAY);
    const holder = temp("sptrack-wt-");
    const b = join(holder, "wt");
    git(a, "worktree", "add", "-q", "-b", "feat/other", b);
    addPlan(b, "2026-12-05-other", "## Task 1: One\n- [x] a\n## Task 2: Two\n- [ ] b\n", now - 60_000);

    const r1 = loadView({ cwd: a, now });
    expect(r1.top?.name).toBe("2026-12-04-own");
    expect(r1.other.map((w) => w.name)).toEqual(["2026-12-05-other"]);

    // Rule 2: no live plan in own worktree → picks other worktree live over own Done plan
    addPlan(a, "2026-12-04-own", "## Task 1: One\n- [x] a\n## Task 2: Two\n- [x] b\n", now - 10_000);
    const r2 = loadView({ cwd: a, now });
    expect(r2.top?.name).toBe("2026-12-05-other");

    // Rule 3: Done plan changed within 7 days beats Ready plan
    const r3Root = initRepo();
    addPlan(r3Root, "2026-12-04-done", "## Task 1: One\n- [x] a\n", now - 2 * DAY);
    addPlan(r3Root, "2026-12-05-ready", "## Task 1: One\n- [ ] a\n", now - 60_000);
    expect(loadView({ cwd: r3Root, now }).top?.name).toBe("2026-12-04-done");

    // Rule 4: Ready plan within 7 days beats orphan spec
    const r4Root = initRepo();
    addPlan(r4Root, "2026-12-04-ready", "## Task 1: One\n- [ ] a\n", now - 2 * DAY);
    addSpec(r4Root, "2026-12-05-orphan-design", now - 60_000);
    expect(loadView({ cwd: r4Root, now }).top?.name).toBe("2026-12-04-ready");

    // Rule 5: Orphan spec within 7 days when no plan qualifies
    const r5Root = initRepo();
    addSpec(r5Root, "2026-12-04-orphan-design", now - DAY);
    expect(loadView({ cwd: r5Root, now }).top).toMatchObject({ name: "2026-12-04-orphan-design", kind: "spec" });

    // Rule 6 (Idle): plans exist but none qualifies → top undefined, newest set
    const r6Idle = initRepo();
    const oldAt = now - 20 * DAY;
    addPlan(r6Idle, "2026-11-15-old-done", "## Task 1: One\n- [x] a\n", oldAt);
    commitAt(r6Idle, "docs/superpowers/plans/2026-11-15-old-done.md", oldAt, "old done");
    const idleView = loadView({ cwd: r6Idle, now });
    expect(idleView.top).toBeUndefined();
    expect(idleView.newest?.name).toBe("2026-11-15-old-done");
    expect(idleView.newest?.done).toBe(true);

    // Rule 6 (Empty): no plans or specs → top undefined, newest undefined
    const r6Empty = initRepo();
    const emptyView = loadView({ cwd: r6Empty, now });
    expect(emptyView.top).toBeUndefined();
    expect(emptyView.newest).toBeUndefined();
  });

  it("marks a merged branch", () => {
    const root = initRepo("main");
    git(root, "checkout", "-q", "-b", "feat/merged");
    addPlan(root, "2026-12-05-merged", "## Task 1: One\n- [x] a\n", now - 60_000);
    commitAt(root, "docs/superpowers/plans/2026-12-05-merged.md", now - 60_000, "plan");
    git(root, "checkout", "-q", "main");
    git(root, "merge", "-q", "--no-ff", "feat/merged", "-m", "merge feat");
    git(root, "checkout", "-q", "feat/merged");

    const v = loadView({ cwd: root, now });
    expect(v.top?.branch).toBe("feat/merged");
    expect(v.top?.merged).toBe(true);
  });

  it("returns an error, not a throw, outside a git repo", () => {
    const dir = temp("sptrack-nogit-");
    expect(loadView({ cwd: dir, now }).error).toBe("not a git repository");
  });

  it("ignores a folder named like a spec and stray files in .superpowers/sdd", () => {
    const root = initRepo();
    mkdirSync(join(root, "docs/superpowers/specs/2026-12-05-folder-design.md"), { recursive: true });
    mkdirSync(join(root, ".superpowers/sdd"), { recursive: true });
    writeFileSync(join(root, ".superpowers/sdd/notes.txt"), "x");
    const v = loadView({ cwd: root, now });
    expect(v.top).toBeUndefined();
    expect(v.newest).toBeUndefined();
  });

  it("skips a deleted prunable worktree and missing cwd without throwing ENOENT", () => {
    expect(loadView({ cwd: "/tmp/sptrack-missing-cwd-999999", now }).error).toBe("not a git repository");

    const root = initRepo("main");
    const plan = "2026-12-05-survives";
    addPlan(root, plan, "## Task 1: One\n- [x] a\n## Task 2: Two\n- [ ] b\n", now - 60_000);

    const holder = temp("sptrack-prunable-");
    const wt = join(holder, "gone");
    git(root, "worktree", "add", "-q", "-b", "feat/gone", wt);
    rmSync(wt, { recursive: true, force: true });

    const v = loadView({ cwd: root, now });
    expect(v.error).toBeUndefined();
    expect(v.top?.name).toBe(plan);
  });

  it("batches git queries per worktree and caches clean commit times by HEAD", () => {
    const root = initRepo("main");
    const oldAt = now - 20 * DAY;
    for (let i = 1; i <= 15; i++) {
      const name = `2026-11-${String(i).padStart(2, "0")}-p${i}`;
      const spec = `${name}-design`;
      addSpec(root, spec, oldAt);
      addPlan(root, name, `**Spec:** \`docs/superpowers/specs/${spec}.md\`\n## Task 1: A\n- [x] a\n`, oldAt);
    }
    const dateStr = `${Math.floor(oldAt / 1000)} +0000`;
    git(root, "add", "docs");
    gitEnv(root, { GIT_AUTHOR_DATE: dateStr, GIT_COMMITTER_DATE: dateStr }, "commit", "-qm", "bulk plans");

    // Touch all committed files to now: batched lookup must still use commit time, not mtime
    for (let i = 1; i <= 15; i++) {
      const name = `2026-11-${String(i).padStart(2, "0")}-p${i}`;
      utimesSync(join(root, "docs/superpowers/plans", `${name}.md`), now / 1000, now / 1000);
    }
    // Add one dirty plan from today
    addPlan(root, "2026-12-05-live", "## Task 1: A\n- [x] a\n## Task 2: B\n- [ ] b\n", now - 60_000);

    // Warm once, then measure a refresh tick
    const v1 = loadView({ cwd: root, now });
    expect(v1.top?.name).toBe("2026-12-05-live");
    expect(v1.other).toEqual([]);

    const t0 = performance.now();
    const v2 = loadView({ cwd: root, now });
    const elapsedMs = performance.now() - t0;
    expect(v2.top?.name).toBe("2026-12-05-live");
    expect(elapsedMs).toBeLessThan(120);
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

function sampleLook(overrides: Partial<Look> = {}): Look {
  return {
    key: "done",
    plan: "2026-12-07-sptrack-ui",
    branch: "fix/lig-alias-rex",
    merged: false,
    age: "updated 5h ago",
    stroke: "done",
    pill: { icon: { name: "check_circle", fill: 1 }, word: "DONE", tone: "done", bg: "tintDone", stroke: "done" },
    count: { done: 11, total: 11, tone: "done" },
    logCount: 10,
    title: "All 11 tasks ticked",
    sub: "No final review recorded",
    bar: 1,
    barTone: "done",
    stages: ["filled", "filled", "filled", "outlined", "filled"],
    stageTone: "done",
    rows: [
      { id: "1", name: [{ t: "1. Ticked complete", tone: "text" }], plan: "ticked", log: "complete", current: false },
      { id: "2", name: [{ t: "2. Partial active", tone: "accent", bold: true }], plan: "partial", log: "active", current: true, tint: "tintAccent" },
      { id: "3", name: [{ t: "3. Open quiet", tone: "muted" }], plan: "open", log: "quiet", current: false },
      { id: "4", name: [{ t: "4. Open blocked", tone: "muted" }], plan: "open", log: "blocked", current: false },
      { id: "5", name: [{ t: "5. Ticked stopped", tone: "text" }], plan: "ticked", log: "stopped", current: false },
    ],
    others: [{ name: "2026-12-08-verdict", branch: "feat/verdict", done: 3, total: 5 }],
    ...overrides,
  };
}

describe("render", () => {
  const defaultKeys = { open: true, hide: "rex" as const };
  const plain = (look: Look, w = 44, h = 30, keys: { open: boolean; hide: "rex" | "quit" } = defaultKeys) =>
    render(look, { width: w, height: h, color: false, keys }).map((l) => l.replace(/\x1b\[[0-9;]*m/g, ""));

  it("render shows pill word, counts, title and sub as text", () => {
    const out = plain(sampleLook()).join("\n");
    for (const s of [
      "2026-12-07-sptrack-ui",
      "DONE",
      "10/11 · 11/11",
      "All 11 tasks ticked",
      "No final review recorded",
      "o open plan · ⌥⌘S hide",
    ]) {
      expect(out).toContain(s);
    }
  });

  it("rows show plan and log marks as ✓ ◐ ○ and ✓ … ⏸ ⚠", () => {
    const lines = plain(sampleLook(), 44, 30);
    const row1 = lines.find((l) => l.includes("1. Ticked complete"))!;
    const row2 = lines.find((l) => l.includes("2. Partial active"))!;
    const row3 = lines.find((l) => l.includes("3. Open quiet"))!;
    const row4 = lines.find((l) => l.includes("4. Open blocked"))!;
    expect(row1).toContain("✓");
    expect(row2).toContain("◐");
    expect(row2).toContain("…");
    expect(row3).toContain("○");
    expect(row3).toContain("⏸");
    expect(row4).toContain("○");
    expect(row4).toContain("⚠");
  });

  it("keeps every line exactly the width, even with hostile titles", () => {
    const hostile = sampleLook({
      title: "\x1b[2J日本語👩‍👩‍👧 " + "x".repeat(200),
      rows: [{ id: "1", name: [{ t: "1. \x1b[2J日本語👩‍👩‍👧 " + "y".repeat(200), tone: "text" }], plan: "ticked", current: false }],
    });
    const out = plain(hostile, 40, 24);
    expect(out.length).toBe(24);
    expect(out.every((l) => width(l) === 40)).toBe(true);
    expect(out.join("")).not.toContain("\x1b[2J");
  });

  it("returns exactly height lines and keeps the current task visible when windowed", () => {
    const rows = Array.from({ length: 30 }, (_, i) => ({
      id: String(i + 1),
      name: [{ t: `${i + 1}. Task ${i + 1} of the plan`, tone: "text" as const }],
      plan: (i < 16 ? "ticked" : i === 16 ? "partial" : "open") as "ticked" | "partial" | "open",
      current: i === 16,
    }));
    const out = plain(sampleLook({ rows, others: [] }), 40, 20);
    expect(out.length).toBe(20);
    expect(out.join("\n")).toContain("… ");
    expect(out.join("\n")).toContain("17. Task 17");
  });

  it("goes compact below 28 columns and drops supporting line", () => {
    const out = plain(sampleLook(), 26, 20).join("\n");
    expect(out).toContain("DONE");
    expect(out).not.toContain("No final review recorded");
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

  it("cli --once prints the ticks-first card for a fixture repo", () => {
    const link = join(temp("sptrack-link-"), "sptrack");
    symlinkSync(scriptPath("sptrack"), link);
    const root = initRepo("feat/ticks");
    const plan = "2026-12-09-fixture";
    addPlan(
      root,
      plan,
      [
        "## Task 1: First",
        "- [x] step a",
        "- [x] step b",
        "## Task 2: Second",
        "- [x] step c",
        "- [ ] step d",
        "## Task 3: Third",
        "- [ ] step e",
      ].join("\n"),
      Date.now() - 60_000,
    );
    addLedger(root, plan, ledgerFor(plan, "Task 1: complete\nTask 2: dispatched\n"), Date.now() - 30_000);

    const r = run(["--once", "--repo", root, "--width", "44"], { NO_COLOR: "1" }, link);
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("IN PROGRESS");
    expect(r.stdout).toContain("1/3 · 1/3");
    expect(r.stdout).toContain("Task 2 · Second");
    expect(r.stdout).toContain("3 of 5 steps ticked");
    expect(r.stdout).not.toContain("\x1b[");
  });

  it("prints an error line and exits 0 outside a git repo", () => {
    const dir = temp("sptrack-nogit-");
    const r = run(["--once", "--repo", dir], { NO_COLOR: "1" });
    expect(r.exitCode).toBe(0);
    expect(r.stdout).toContain("Not a git repository");
  });

  it("restores the terminal when killed with SIGTERM", async () => {
    const link = join(temp("sptrack-link-"), "sptrack");
    symlinkSync(scriptPath("sptrack"), link);
    const { root } = repoWith({ ledger: "rex-leftovers" });
    const proc = Bun.spawn(inPty([link, "--repo", root]), {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...Bun.env, NO_COLOR: "1" },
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
    const { root } = repoWith({ ledger: "rex-leftovers" });
    const proc = Bun.spawn([link, "--repo", root], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      env: { ...Bun.env, NO_COLOR: "1" },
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
