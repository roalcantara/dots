// The repo as the tracker sees it: worktrees, plans, ledgers, specs, and the plan to show on top.

import { readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { type LedgerFacts, parseLedger, parsePlan, type Phase, type PlanFacts, type TaskState } from "./parse";
import { readSeen, type Seen, type SeenEntry, writeSeen } from "./seen";
import { clean } from "./text";

export type Stage = "spec" | "plan" | "tasks" | "review" | "done";

export type Task = { id: string; name: string; state: TaskState; round?: string; phase?: Phase };

export type Work = {
  name: string;
  worktree: string;
  branch: string;
  stage: Stage;
  tasks: Task[];
  current?: string;
  done: number;
  total: number;
  recorded?: { done: number; total: number };
  rulings: number;
  minors: number;
  fixes: number;
  unknown: number;
  review?: LedgerFacts["review"];
  reviewed?: boolean;
  blocked?: { task: string; text: string };
  changedAt?: number;
};

export type View = { repo: string; top?: Work; other: Work[]; error?: string };

type Worktree = { path: string; branch: string };

type PlanFile = { name: string; worktree: Worktree; facts: PlanFacts; mtime: number };
type SpecFile = { name: string; worktree: Worktree; mtime: number };
type LedgerFile = { plan: string; worktree: Worktree; facts: LedgerFacts; mtime: number };

const DAY = 86_400_000;

function git(cwd: string, ...args: string[]): string | undefined {
  const r = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "ignore",
    env: { ...Bun.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
  return r.exitCode === 0 ? new TextDecoder().decode(r.stdout) : undefined;
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function modifiedAt(path: string): number {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

function entries(dir: string): { name: string; isFile: boolean; isDirectory: boolean }[] {
  try {
    return readdirSync(dir, { withFileTypes: true }).map((e) => ({
      name: e.name,
      isFile: e.isFile(),
      isDirectory: e.isDirectory(),
    }));
  } catch {
    return [];
  }
}

function readWorktrees(toplevel: string): Worktree[] {
  const out = git(toplevel, "worktree", "list", "--porcelain");
  const list: Worktree[] = [];
  if (!out) return [{ path: toplevel, branch: "detached" }];

  let path: string | undefined;
  let branch: string | undefined;
  const flush = () => {
    if (path !== undefined) list.push({ path: canonical(path), branch: branch ?? "detached" });
    path = undefined;
    branch = undefined;
  };
  for (const raw of out.split("\n")) {
    const line = raw.trimEnd();
    if (line === "") {
      flush();
      continue;
    }
    const space = line.indexOf(" ");
    const key = space < 0 ? line : line.slice(0, space);
    const value = space < 0 ? "" : line.slice(space + 1);
    if (key === "worktree") path = value;
    else if (key === "branch") branch = value.replace(/^refs\/heads\//, "");
    else if (key === "detached") branch = "detached";
  }
  flush();
  return list.length > 0 ? list : [{ path: toplevel, branch: "detached" }];
}

function readPlans(worktree: Worktree): PlanFile[] {
  const dir = join(worktree.path, "docs/superpowers/plans");
  const plans: PlanFile[] = [];
  for (const entry of entries(dir)) {
    if (!entry.isFile || !entry.name.endsWith(".md")) continue;
    const path = join(dir, entry.name);
    const text = readText(path);
    if (text === undefined) continue;
    plans.push({
      name: entry.name.replace(/\.md$/, ""),
      worktree,
      facts: parsePlan(text),
      mtime: modifiedAt(path),
    });
  }
  return plans;
}

function readSpecs(worktree: Worktree): SpecFile[] {
  const dir = join(worktree.path, "docs/superpowers/specs");
  const specs: SpecFile[] = [];
  for (const entry of entries(dir)) {
    if (!entry.isFile || !entry.name.endsWith("-design.md")) continue;
    const path = join(dir, entry.name);
    specs.push({
      name: entry.name.replace(/\.md$/, ""),
      worktree,
      mtime: modifiedAt(path),
    });
  }
  return specs;
}

function readLedgers(worktree: Worktree): LedgerFile[] {
  const dir = join(worktree.path, ".superpowers/sdd");
  const ledgers: LedgerFile[] = [];
  for (const entry of entries(dir)) {
    if (!entry.isDirectory) continue;
    const path = join(dir, entry.name, "progress.md");
    const text = readText(path);
    if (text === undefined) continue;
    const facts = parseLedger(text);
    ledgers.push({ plan: facts.plan ?? entry.name, worktree, facts, mtime: modifiedAt(path) });
  }
  return ledgers;
}

function tasksFrom(plan: PlanFile | undefined, ledger: LedgerFacts): Task[] {
  const base = plan
    ? plan.facts.tasks
    : Object.keys(ledger.tasks).map((id) => ({ id, name: id }));
  return base.map((task) => {
    const fact = ledger.tasks[task.id];
    if (fact === undefined) return { id: task.id, name: task.name, state: "todo" as const };
    return {
      id: task.id,
      name: task.name,
      state: fact.state,
      ...(fact.round === undefined ? {} : { round: fact.round }),
      ...(fact.phase === undefined ? {} : { phase: fact.phase }),
    };
  });
}

/** The task the plan is on: the first not-done one with a live status, else the first not started. */
function currentTask(tasks: Task[]): string | undefined {
  const live = tasks.find((t) => t.state === "active" || t.state === "fixing" || t.state === "blocked");
  return (live ?? tasks.find((t) => t.state === "todo"))?.id;
}

function blockedTask(
  tasks: Task[],
  ledger: LedgerFacts,
): { task: string; text: string } | undefined {
  for (const task of tasks) {
    const fact = ledger.tasks[task.id];
    if (task.state === "blocked" && fact !== undefined) return { task: task.id, text: clean(fact.line) };
  }
  return undefined;
}

/** `YYYY-MM-DD` at the front of a file name, as noon UTC that day. */
function nameDate(name: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(name);
  if (!m) return undefined;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`);
  return Number.isNaN(t) ? undefined : t;
}

function withinWeek(at: number, now: number): boolean {
  return Math.abs(now - at) <= 7 * DAY;
}

function newestFile<T extends { worktree: Worktree; mtime: number }>(files: T[], toplevel: string): T | undefined {
  let best: T | undefined;
  for (const file of files) {
    if (best === undefined) {
      best = file;
      continue;
    }
    const own = file.worktree.path === toplevel;
    const bestOwn = best.worktree.path === toplevel;
    if (own !== bestOwn ? own : file.mtime > best.mtime) best = file;
  }
  return best;
}

export function loadView(opts: { cwd: string; now: number; stateDir: string }): View {
  const { cwd, now, stateDir } = opts;
  const toplevelOutput = git(cwd, "rev-parse", "--show-toplevel");
  if (toplevelOutput === undefined) {
    return { repo: basename(resolve(cwd)), other: [], error: "not a git repository" };
  }
  const toplevel = canonical(toplevelOutput.trim());
  const worktrees = readWorktrees(toplevel);
  const own = worktrees.find((w) => w.path === toplevel) ?? { path: toplevel, branch: "detached" };

  const plans = new Map<string, PlanFile>();
  const specs = new Map<string, SpecFile>();
  const ledgersByPlan = new Map<string, LedgerFile[]>();

  for (const worktree of worktrees) {
    const foundPlans = readPlans(worktree);
    for (const plan of foundPlans) {
      const current = plans.get(plan.name);
      if (
        current === undefined ||
        (current.worktree.path !== toplevel && plan.worktree.path === toplevel) ||
        (current.worktree.path !== toplevel && plan.worktree.path !== toplevel && plan.mtime > current.mtime)
      ) {
        plans.set(plan.name, plan);
      }
    }

    for (const spec of readSpecs(worktree)) {
      const current = specs.get(spec.name);
      if (
        current === undefined ||
        (current.worktree.path !== toplevel && spec.worktree.path === toplevel) ||
        (current.worktree.path !== toplevel && spec.worktree.path !== toplevel && spec.mtime > current.mtime)
      ) {
        specs.set(spec.name, spec);
      }
    }

    for (const ledger of readLedgers(worktree)) {
      const list = ledgersByPlan.get(ledger.plan);
      if (list === undefined) ledgersByPlan.set(ledger.plan, [ledger]);
      else list.push(ledger);
    }
  }

  const seen: Seen = readSeen(stateDir);
  const mine: Record<string, SeenEntry> = seen[toplevel] ?? {};

  const ledgerWorks: Work[] = [];
  const nextSeen: Record<string, SeenEntry> = {};

  for (const [name, list] of ledgersByPlan) {
    const winner = newestFile(list, toplevel);
    if (winner === undefined) continue;
    const plan = plans.get(name);
    const tasks = tasksFrom(plan, winner.facts);
    const done = tasks.filter((t) => t.state === "done").length;
    const total = tasks.length;
    const current = currentTask(tasks);
    const blocked = blockedTask(tasks, winner.facts);

    const review = winner.facts.review;
    nextSeen[name] = {
      done,
      total,
      seenAt: now,
      ...(review === undefined
        ? {}
        : {
            review: {
              critical: review.critical,
              important: review.important,
              minor: review.minor,
              fixed: review.fixed,
            },
          }),
    };
    ledgerWorks.push({
      name,
      worktree: winner.worktree.path,
      branch: winner.worktree.branch,
      stage: total > 0 && done === total ? "review" : "tasks",
      tasks,
      ...(current === undefined ? {} : { current }),
      done,
      total,
      rulings: winner.facts.rulings,
      minors: winner.facts.minors,
      fixes: winner.facts.fixes,
      unknown: winner.facts.unknown,
      ...(review === undefined ? {} : { review }),
      ...(blocked === undefined ? {} : { blocked }),
      changedAt: winner.mtime,
    });
  }

  // A ledger the tracker has seen and no longer finds is Done; a seen entry updated only when its
  // ledger is actually read, so `goneAt` is the first moment it went missing.
  const carried: Record<string, SeenEntry> = {};
  for (const [name, entry] of Object.entries(mine)) {
    if (nextSeen[name] !== undefined) continue;
    // past the display window a finished plan is forgotten, so seen.json doesn't grow forever
    if (entry.goneAt !== undefined && !withinWeek(entry.goneAt, now)) continue;
    carried[name] = entry.goneAt === undefined ? { ...entry, goneAt: now } : entry;
  }
  seen[toplevel] = { ...carried, ...nextSeen };
  writeSeen(stateDir, seen);

  const doneWorks: Work[] = [];
  for (const [name, entry] of Object.entries(carried)) {
    const plan = plans.get(name);
    const worktree = plan?.worktree ?? own;
    const recorded = entry.done < entry.total ? { done: entry.done, total: entry.total } : undefined;
    doneWorks.push({
      name,
      worktree: worktree.path,
      branch: worktree.branch,
      stage: "done",
      tasks: [],
      done: entry.done,
      total: entry.total,
      ...(recorded === undefined ? {} : { recorded }),
      ...(entry.review === undefined
        ? {}
        : { review: entry.review, ...(recorded === undefined ? { reviewed: true } : {}) }),
      rulings: 0,
      minors: 0,
      fixes: 0,
      unknown: 0,
      changedAt: entry.goneAt ?? entry.seenAt,
    });
  }

  const planWorks: Work[] = [];
  for (const [name, plan] of plans) {
    if (ledgersByPlan.has(name) || mine[name] !== undefined) continue;
    planWorks.push({
      name,
      worktree: plan.worktree.path,
      branch: plan.worktree.branch,
      stage: "plan",
      tasks: plan.facts.tasks.map((task) => ({ id: task.id, name: task.name, state: "todo" as const })),
      done: 0,
      total: plan.facts.tasks.length,
      rulings: 0,
      minors: 0,
      fixes: 0,
      unknown: 0,
      changedAt: plan.mtime,
    });
  }

  const namedSpecs = new Set<string>();
  for (const plan of plans.values()) if (plan.facts.spec !== undefined) namedSpecs.add(plan.facts.spec);

  const specWorks: Work[] = [];
  for (const [name, spec] of specs) {
    if (namedSpecs.has(name)) continue;
    specWorks.push({
      name,
      worktree: spec.worktree.path,
      branch: spec.worktree.branch,
      stage: "spec",
      tasks: [],
      done: 0,
      total: 0,
      rulings: 0,
      minors: 0,
      fixes: 0,
      unknown: 0,
      changedAt: spec.mtime,
    });
  }

  ledgerWorks.sort((a, b) => (b.changedAt ?? 0) - (a.changedAt ?? 0));
  let top: Work | undefined = ledgerWorks.find((work) => work.worktree === toplevel) ?? ledgerWorks[0];

  if (top === undefined) {
    const dated = [...planWorks, ...specWorks, ...doneWorks]
      .map((work) => ({ work, at: nameDate(work.name) ?? work.changedAt ?? now }))
      .filter(({ at }) => withinWeek(at, now))
      .sort((a, b) => b.at - a.at);
    top = dated[0]?.work;
  }

  const other = [...ledgerWorks, ...doneWorks]
    .filter((work) => work !== top)
    // live work only: a ledger (or a finish) that moved in the last 7 days
    .filter((work) => withinWeek(work.changedAt ?? now, now))
    .sort((a, b) => (b.changedAt ?? 0) - (a.changedAt ?? 0));

  return top === undefined ? { repo: basename(toplevel), other } : { repo: basename(toplevel), top, other };
}
