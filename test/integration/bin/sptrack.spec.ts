#!/usr/bin/env bun
import { afterEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { readAgent } from "../../../config/bin/src/sptrack/agent";
import { parseLedger, parsePlan } from "../../../config/bin/src/sptrack/parse";
import { loadView } from "../../../config/bin/src/sptrack/repo";
import { clean, fit, width, wrap } from "../../../config/bin/src/sptrack/text";
import { read } from "./support/paths";

describe("parse", () => {
  it("reads task headings at levels 2-4 with ids like 12, 3a, A1", () => {
    const p = parsePlan("## Task 1: One\n#### Task 3a: Two\n### Task A1: Three\n### Not a task\n");
    expect(p.tasks).toEqual([
      { id: "1", name: "One" },
      { id: "3a", name: "Two" },
      { id: "A1", name: "Three" },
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
  const r = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
    env: { ...Bun.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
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
