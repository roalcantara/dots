// The repo as the tracker sees it: worktrees, plans, ledgers, specs, and the plan to show on top.

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { defaultBranch, git, isMerged, worktreeChangedAt } from "./git";
import { type LedgerFacts, parseLedger, parsePlan, type Phase, type PlanFacts, type TaskState } from "./parse";
import { clean } from "./text";

export type PlanMark = "ticked" | "partial" | "open";

export type Task = {
  id: string;
  name: string;
  line: number;
  steps: number;
  ticked: number;
  plan: PlanMark;
  log?: TaskState;
  phase?: Phase;
  blockedText?: string;
};

export type LogFacts = {
  changedAt: number;
  done: number;
  active?: string;
  review?: LedgerFacts["review"];
};

export type Work = {
  name: string;
  file: string;
  worktree: string;
  branch: string;
  merged: boolean;
  defaultBranch?: string;
  tasks: Task[];
  current?: string;
  tasksTicked: number;
  steps: number;
  stepsTicked: number;
  log?: LogFacts;
  changedAt: number;
  kind: "plan" | "spec";
};

export type View = {
  repo: string;
  top?: Work;
  other: Work[];
  error?: string;
  newest?: { name: string; done: boolean; at: number };
};

type Worktree = { path: string; branch: string };
type PlanFile = { name: string; file: string; worktree: Worktree; facts: PlanFacts; changedAt: number };
type SpecFile = { name: string; file: string; worktree: Worktree; changedAt: number };
type LedgerFile = { plan: string; worktree: Worktree; facts: LedgerFacts; mtime: number };

const HOUR = 3_600_000;
const DAY = 86_400_000;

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
  let prunable = false;
  const flush = () => {
    if (path !== undefined && !prunable && existsSync(path)) {
      list.push({ path: canonical(path), branch: branch ?? "detached" });
    }
    path = undefined;
    branch = undefined;
    prunable = false;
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
    else if (key === "prunable") prunable = true;
  }
  flush();
  return list.length > 0 ? list : [{ path: toplevel, branch: "detached" }];
}

function readPlans(worktree: Worktree, changedAtOf: (path: string) => number): PlanFile[] {
  const dir = join(worktree.path, "docs/superpowers/plans");
  const plans: PlanFile[] = [];
  for (const entry of entries(dir)) {
    if (!entry.isFile || !entry.name.endsWith(".md")) continue;
    const file = join(dir, entry.name);
    const text = readText(file);
    if (text === undefined) continue;
    plans.push({
      name: entry.name.replace(/\.md$/, ""),
      file,
      worktree,
      facts: parsePlan(text),
      changedAt: changedAtOf(file),
    });
  }
  return plans;
}

function readSpecs(
  worktree: Worktree,
  namedSpecs: ReadonlySet<string>,
  changedAtOf: (path: string) => number,
): SpecFile[] {
  const dir = join(worktree.path, "docs/superpowers/specs");
  const specs: SpecFile[] = [];
  for (const entry of entries(dir)) {
    if (!entry.isFile || !entry.name.endsWith("-design.md")) continue;
    const name = entry.name.replace(/\.md$/, "");
    if (namedSpecs.has(name)) continue;
    const file = join(dir, entry.name);
    specs.push({
      name,
      file,
      worktree,
      changedAt: changedAtOf(file),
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

/** `YYYY-MM-DD` at the front of a file name, as noon UTC that day. */
function nameDate(name: string): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(name);
  if (!m) return undefined;
  const t = Date.parse(`${m[1]}-${m[2]}-${m[3]}T12:00:00Z`);
  return Number.isNaN(t) ? undefined : t;
}

function withinWeek(at: number, now: number): boolean {
  return at > 0 && Math.abs(now - at) <= 7 * DAY;
}

function isAllTicked(work: Work): boolean {
  return work.tasks.length > 0 && work.tasks.every((t) => t.plan === "ticked");
}

function isLiveState(kind: ReturnType<typeof liveKind>): boolean {
  return kind === "active" || kind === "review" || kind === "rework";
}

export function liveKind(work: Work, now: number): "active" | "review" | "rework" | "done" | "ready" {
  if (isAllTicked(work)) {
    const log = work.log;
    if (log !== undefined && now - log.changedAt < 24 * HOUR) {
      if (log.review !== undefined && log.review.critical + log.review.important > log.review.fixed) {
        return "rework";
      }
      if (log.review === undefined && log.done >= work.tasks.length) {
        return "review";
      }
    }
    return "done";
  }
  if (work.stepsTicked > 0 || work.log?.active !== undefined) return "active";
  return "ready";
}

function buildPlanWork(
  plan: PlanFile,
  ledger: LedgerFile | undefined,
  merged: boolean,
  base: string | undefined,
): Work {
  const tasks: Task[] = plan.facts.tasks.map((pt) => {
    const mark: PlanMark =
      pt.steps > 0 && pt.ticked === pt.steps ? "ticked" : pt.ticked > 0 ? "partial" : "open";
    const fact = ledger?.facts.tasks[pt.id];
    return {
      id: pt.id,
      name: pt.name,
      line: pt.line,
      steps: pt.steps,
      ticked: pt.ticked,
      plan: mark,
      ...(fact === undefined ? {} : { log: fact.state }),
      ...(fact?.phase === undefined ? {} : { phase: fact.phase }),
      ...(fact?.state === "blocked" ? { blockedText: clean(fact.line) } : {}),
    };
  });

  let active: string | undefined;
  let logDone = 0;
  for (const task of tasks) {
    if (task.log === "done") logDone++;
    else if (task.log === "active" || task.log === "fixing" || task.log === "blocked") active = task.id;
  }

  const log: LogFacts | undefined =
    ledger === undefined
      ? undefined
      : {
          changedAt: ledger.mtime,
          done: logDone,
          ...(active === undefined ? {} : { active }),
          ...(ledger.facts.review === undefined ? {} : { review: ledger.facts.review }),
        };

  const tasksTicked = tasks.filter((t) => t.plan === "ticked").length;
  const steps = tasks.reduce((sum, t) => sum + t.steps, 0);
  const stepsTicked = tasks.reduce((sum, t) => sum + t.ticked, 0);
  const current = tasks.find((t) => t.plan !== "ticked")?.id;

  return {
    name: plan.name,
    file: plan.file,
    worktree: plan.worktree.path,
    branch: plan.worktree.branch,
    merged,
    ...(base === undefined ? {} : { defaultBranch: base }),
    tasks,
    ...(current === undefined ? {} : { current }),
    tasksTicked,
    steps,
    stepsTicked,
    ...(log === undefined ? {} : { log }),
    changedAt: Math.max(plan.changedAt, ledger?.mtime ?? 0),
    kind: "plan",
  };
}

function preferPlan(candidate: Work, existing: Work, toplevel: string): boolean {
  if (candidate.stepsTicked !== existing.stepsTicked) {
    return candidate.stepsTicked > existing.stepsTicked;
  }
  if (candidate.changedAt !== existing.changedAt) {
    return candidate.changedAt > existing.changedAt;
  }
  return candidate.worktree === toplevel && existing.worktree !== toplevel;
}

export function loadView(opts: { cwd: string; now: number }): View {
  const { cwd, now } = opts;
  const toplevelOutput = git(cwd, "rev-parse", "--show-toplevel");
  if (toplevelOutput === undefined) {
    return { repo: basename(resolve(cwd)), other: [], error: "not a git repository" };
  }
  const toplevel = canonical(toplevelOutput.trim());
  const worktrees = readWorktrees(toplevel);
  const base = defaultBranch(toplevel);

  const mergedByWorktree = new Map<string, boolean>();
  for (const wt of worktrees) {
    mergedByWorktree.set(wt.path, base !== undefined && isMerged(wt.path, wt.branch, base));
  }

  const dedupedPlans = new Map<string, Work>();
  const namedSpecs = new Set<string>();
  const specs = new Map<string, SpecFile>();
  const changedAtByWorktree = new Map<string, (path: string) => number>();

  // A ledger belongs to the same-named plan in its own worktree; failing that, to the newest one of that
  // name anywhere (the controller may keep its log in another checkout than the one the plan is ticked in).
  const newer = (map: Map<string, LedgerFile>, ledger: LedgerFile) => {
    const prev = map.get(ledger.plan);
    if (prev === undefined || ledger.mtime > prev.mtime) map.set(ledger.plan, ledger);
  };
  const ledgersByWorktree = new Map<string, Map<string, LedgerFile>>();
  const ledgerAnywhere = new Map<string, LedgerFile>();
  for (const worktree of worktrees) {
    const own = new Map<string, LedgerFile>();
    for (const ledger of readLedgers(worktree)) {
      newer(own, ledger);
      newer(ledgerAnywhere, ledger);
    }
    ledgersByWorktree.set(worktree.path, own);
  }

  for (const worktree of worktrees) {
    const changedAtOf = worktreeChangedAt(worktree.path, ["docs/superpowers/plans", "docs/superpowers/specs"]);
    changedAtByWorktree.set(worktree.path, changedAtOf);

    const ledgerByPlan = ledgersByWorktree.get(worktree.path) ?? new Map<string, LedgerFile>();
    const merged = mergedByWorktree.get(worktree.path) ?? false;
    for (const plan of readPlans(worktree, changedAtOf)) {
      if (plan.facts.spec !== undefined) namedSpecs.add(plan.facts.spec);
      const ledger = ledgerByPlan.get(plan.name) ?? ledgerAnywhere.get(plan.name);
      const work = buildPlanWork(plan, ledger, merged, base);
      const prev = dedupedPlans.get(plan.name);
      if (prev === undefined || preferPlan(work, prev, toplevel)) {
        dedupedPlans.set(plan.name, work);
      }
    }
  }

  for (const worktree of worktrees) {
    const changedAtOf = changedAtByWorktree.get(worktree.path)!;
    for (const spec of readSpecs(worktree, namedSpecs, changedAtOf)) {
      const prev = specs.get(spec.name);
      if (
        prev === undefined ||
        (prev.worktree.path !== toplevel && spec.worktree.path === toplevel) ||
        (prev.worktree.path !== toplevel && spec.worktree.path !== toplevel && spec.changedAt > prev.changedAt)
      ) {
        specs.set(spec.name, spec);
      }
    }
  }

  const plans = [...dedupedPlans.values()];
  const specWorks: Work[] = [];
  for (const [name, spec] of specs) {
    if (namedSpecs.has(name)) continue;
    specWorks.push({
      name,
      file: spec.file,
      worktree: spec.worktree.path,
      branch: spec.worktree.branch,
      merged: mergedByWorktree.get(spec.worktree.path) ?? false,
      ...(base === undefined ? {} : { defaultBranch: base }),
      tasks: [],
      tasksTicked: 0,
      steps: 0,
      stepsTicked: 0,
      changedAt: spec.changedAt,
      kind: "spec",
    });
  }

  // Main card selection (Rules 1-6).
  const byChangedDesc = (a: Work, b: Work) => b.changedAt - a.changedAt;
  const liveAll = plans.filter((w) => isLiveState(liveKind(w, now))).sort(byChangedDesc);
  const liveOwn = liveAll.filter((w) => w.worktree === toplevel);

  let top: Work | undefined = liveOwn[0] ?? liveAll[0];

  if (top === undefined) {
    const doneRecent = plans
      .filter((w) => liveKind(w, now) === "done" && withinWeek(w.changedAt, now))
      .sort(byChangedDesc);
    top = doneRecent[0];
  }

  if (top === undefined) {
    const readyRecent = plans
      .filter((w) => liveKind(w, now) === "ready")
      .map((work) => ({ work, at: nameDate(work.name) ?? work.changedAt }))
      .filter(({ at }) => withinWeek(at, now))
      .sort((a, b) => b.at - a.at);
    top = readyRecent[0]?.work;
  }

  if (top === undefined) {
    const recentSpecs = specWorks
      .map((work) => ({ work, at: nameDate(work.name) ?? work.changedAt }))
      .filter(({ at }) => withinWeek(at, now))
      .sort((a, b) => b.at - a.at);
    top = recentSpecs[0]?.work;
  }

  const other = plans
    .filter((w) => w !== top && w.stepsTicked > 0 && !isAllTicked(w) && withinWeek(w.changedAt, now))
    .sort(byChangedDesc);

  let newest: View["newest"];
  if (top === undefined && plans.length > 0) {
    const ranked = plans
      .map((w) => ({ w, at: w.changedAt || nameDate(w.name) || 0 }))
      .sort((a, b) => b.at - a.at);
    const pick = ranked[0]!;
    newest = { name: pick.w.name, done: isAllTicked(pick.w), at: pick.at };
  }

  return {
    repo: basename(toplevel),
    ...(top === undefined ? {} : { top }),
    other,
    ...(newest === undefined ? {} : { newest }),
  };
}
