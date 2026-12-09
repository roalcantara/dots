// View + agent state -> one Look for every state, with every word backed by files.

import type { AgentState } from "./agent";
import { inlineSpans, type Span } from "./inline";
import type { Phase } from "./parse";
import { liveKind, type PlanMark, type Task, type View, type Work } from "./repo";
import { clean } from "./text";
import type { Tone } from "./theme";

export type { Span };

export type Icon = { name: string; fill?: 0 | 1; spin?: boolean };

export type LogMark = "complete" | "active" | "quiet" | "blocked" | "stopped";

export type StageMark = "filled" | "outlined" | "current" | "open";

export type Row = {
  id: string;
  name: Span[];
  plan: PlanMark;
  log?: LogMark;
  current: boolean;
  tint?: Tone;
  fold?: { text: string };
};

export type Look = {
  key:
    | "error"
    | "needs-you"
    | "rework"
    | "review"
    | "done"
    | "quiet"
    | "in-progress"
    | "ready"
    | "spec"
    | "idle"
    | "empty";
  plan: string;
  branch: string;
  merged: boolean;
  defaultBranch?: string;
  age: string;
  stroke: Tone;
  pill: { icon: Icon; word: string; extra?: string; tone: Tone; bg: Tone; stroke: Tone };
  count?: { done: number; total: number; tone: Tone };
  logCount?: number;
  title: string;
  sub: string;
  bar: number;
  barTone: Tone;
  stages: [StageMark, StageMark, StageMark, StageMark, StageMark];
  stageTone: Tone;
  rows: Row[];
  others: { name: string; branch: string; done: number; total: number }[];
};

export type DeriveOptions = {
  now: number;
  agent?: AgentState;
  ownWorktree: boolean;
  quietAfter?: number;
};

/** Whether the card is on a plan `o` can open: not a spec (a spec's Needs you keeps its spec stage current). */
export function opensPlan(look: Look): boolean {
  if (look.key === "spec" || look.key === "idle" || look.key === "empty" || look.key === "error") return false;
  return look.stages[0] !== "current";
}

const HOUR = 3_600_000;
const DAY = 86_400_000;
const DEFAULT_QUIET_AFTER = 15 * 60_000;

/** Human-readable elapsed time from `from` to `now`. */
export function ageText(from: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - from) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function idleAge(from: number, now: number): string {
  const days = Math.floor(Math.max(0, now - from) / DAY);
  if (days >= 1) return `${days} ${days === 1 ? "day" : "days"} ago`;
  return ageText(from, now);
}

function quietExtra(from: number, now: number): string {
  const minutes = Math.floor(Math.max(0, now - from) / 60_000);
  if (minutes < 60) return `${minutes}M`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}H`;
  return `${Math.floor(hours / 24)}D`;
}

function phaseExtra(phase: Phase | undefined): string | undefined {
  switch (phase?.step) {
    case "implementing":
      return "IMPLEMENTING";
    case "review":
      return "REVIEW";
    case "fixing":
      return "FIXING";
    case "re-review":
      return "RE-REVIEW";
    default:
      return undefined;
  }
}

function span(t: string, tone: Tone, bold = false): Span {
  return bold ? { t, tone, bold } : { t, tone };
}

function prependPrefix(prefix: string, spans: Span[], tone: Tone, bold = false): Span[] {
  const first = spans[0];
  if (first !== undefined && !first.code && first.href === undefined && Boolean(first.bold) === bold) {
    return [{ ...first, t: prefix + first.t }, ...spans.slice(1)];
  }
  return [span(prefix, tone, bold), ...spans];
}

function taskName(task: Task, tone: Tone, bold = false): Span[] {
  return prependPrefix(`${clean(task.id)}. `, inlineSpans(task.name, tone, { bold }), tone, bold);
}

/** The title is image text, so inline Markdown is dropped to its plain words, as the task rows show them. */
function taskTitle(task: Task): string {
  const plain = inlineSpans(task.name, "text").map((s) => s.t).join("");
  return `Task ${clean(task.id)} · ${plain}`;
}

function rowLogMark(
  task: Task,
  work: Work,
  now: number,
  quietAfter: number,
): LogMark | undefined {
  const log = work.log;
  if (log === undefined) return undefined;
  if (task.log === "done") return "complete";
  if (task.plan === "ticked") {
    if (task.id === log.active && now - log.changedAt < quietAfter) return "active";
    return "stopped";
  }
  if (task.id === log.active) {
    if (task.log === "blocked" && now - log.changedAt < 24 * HOUR) return "blocked";
    if (now - log.changedAt >= quietAfter) return "quiet";
    return "active";
  }
  return undefined;
}

function buildRows(
  work: Work,
  key: Look["key"],
  now: number,
  quietAfter: number,
): Row[] {
  return work.tasks.map((task) => {
    const current = work.current !== undefined && task.id === work.current;
    const log = rowLogMark(task, work, now, quietAfter);
    const tint: Tone | undefined = !current
      ? undefined
      : key === "in-progress"
        ? "tintAccent"
        : key === "quiet" || key === "needs-you"
          ? "tintWaiting"
          : undefined;
    const bold = tint !== undefined;
    const nameTone: Tone =
      tint === "tintAccent"
        ? "accent"
        : tint === "tintWaiting"
          ? "waiting"
          : task.plan === "ticked" || current
            ? "text"
            : "muted";
    return {
      id: task.id,
      name: taskName(task, nameTone, bold),
      plan: task.plan,
      ...(log === undefined ? {} : { log }),
      current,
      ...(tint === undefined ? {} : { tint }),
    };
  });
}

function otherPlans(view: View): Look["others"] {
  return view.other.map((w) => ({
    name: clean(w.name),
    branch: clean(w.branch),
    done: w.tasksTicked,
    total: w.tasks.length,
  }));
}

export function deriveLook(view: View, opts: DeriveOptions): Look {
  const repo = clean(view.repo);
  const others = otherPlans(view);

  // 1. Error
  if (view.error !== undefined) {
    const notGit = view.error.trim().toLowerCase() === "not a git repository";
    return {
      key: "error",
      plan: repo,
      branch: "",
      merged: false,
      age: "",
      stroke: "error",
      pill: {
        icon: { name: "error", fill: 1 },
        word: "ERROR",
        tone: "error",
        bg: "tintError",
        stroke: "error",
      },
      title: notGit ? "Not a git repository" : "Error",
      sub: notGit ? "sptrack reads plans from a git repo" : clean(view.error),
      bar: 0,
      barTone: "disabled",
      stages: ["open", "open", "open", "open", "open"],
      stageTone: "error",
      rows: [],
      others: [],
    };
  }

  const work = view.top;

  // 10. Idle & 11. Empty
  if (work === undefined) {
    if (view.newest !== undefined) {
      const verb = view.newest.done ? "done" : "changed";
      return {
        key: "idle",
        plan: repo,
        branch: "",
        merged: false,
        age: "",
        stroke: "border",
        pill: {
          icon: { name: "radio_button_unchecked" },
          word: "IDLE",
          tone: "muted",
          bg: "raised",
          stroke: "border",
        },
        title: "No plan in progress",
        sub: `Newest plan: ${clean(view.newest.name)} · ${verb} ${idleAge(view.newest.at, opts.now)}`,
        bar: 0,
        barTone: "disabled",
        stages: ["open", "open", "open", "open", "open"],
        stageTone: "muted",
        rows: [],
        others,
      };
    }
    return {
      key: "empty",
      plan: repo,
      branch: "",
      merged: false,
      age: "",
      stroke: "border",
      pill: {
        icon: { name: "radio_button_unchecked" },
        word: "EMPTY",
        tone: "muted",
        bg: "raised",
        stroke: "border",
      },
      title: "No spec or plan found",
      sub: "Looked in docs/superpowers/specs and plans",
      bar: 0,
      barTone: "disabled",
      stages: ["open", "open", "open", "open", "open"],
      stageTone: "muted",
      rows: [],
      others: [],
    };
  }

  const plan = clean(work.name);
  const branch = clean(work.branch);
  const age = work.changedAt > 0 ? `updated ${ageText(work.changedAt, opts.now)}` : "";
  const baseHeader = {
    plan,
    branch,
    merged: work.merged,
    ...(work.defaultBranch === undefined ? {} : { defaultBranch: work.defaultBranch }),
    age,
    others,
  };

  // Spec (also allows Rex blocked in own worktree)
  if (work.kind === "spec") {
    const rexBlocked = opts.agent?.blocked === true && opts.ownWorktree;
    if (rexBlocked) {
      return {
        ...baseHeader,
        key: "needs-you",
        stroke: "waiting",
        pill: {
          icon: { name: "warning", fill: 1 },
          word: "NEEDS YOU",
          tone: "waiting",
          bg: "tintWaiting",
          stroke: "waiting",
        },
        title: "No plan yet",
        sub: opts.agent?.text ? clean(opts.agent.text) : "Check the agent's pane",
        bar: 0,
        barTone: "disabled",
        stages: ["current", "open", "open", "open", "open"],
        stageTone: "waiting",
        rows: [],
      };
    }
    return {
      ...baseHeader,
      key: "spec",
      stroke: "border",
      pill: {
        icon: { name: "edit_note" },
        word: "SPEC",
        tone: "accent",
        bg: "tintAccent",
        stroke: "border",
      },
      title: "No plan yet",
      sub: "Next: write the plan",
      bar: 0,
      barTone: "disabled",
      stages: ["current", "open", "open", "open", "open"],
      stageTone: "accent",
      rows: [],
    };
  }

  const quietAfter = opts.quietAfter ?? DEFAULT_QUIET_AFTER;
  const kind = liveKind(work, opts.now);
  const allTicked = work.tasks.length > 0 && work.tasks.every((t) => t.plan === "ticked");
  const totalTasks = work.tasks.length;
  const log = work.log;
  const logActiveTask = log?.active === undefined ? undefined : work.tasks.find((t) => t.id === log.active);
  const currentTask = work.current === undefined ? undefined : work.tasks.find((t) => t.id === work.current);
  const bar = work.steps > 0 ? work.stepsTicked / work.steps : 0;
  const logCountField = log === undefined ? {} : { logCount: log.done };
  const hasCount = totalTasks > 0;
  const hasSteps = work.steps > 0;

  // 2. Needs you
  const rexBlocked = opts.agent?.blocked === true && opts.ownWorktree && kind !== "done";
  const logBlocked =
    !allTicked && log !== undefined && logActiveTask?.log === "blocked" && opts.now - log.changedAt < 24 * HOUR;
  if (rexBlocked || logBlocked) {
    const title =
      kind === "rework"
        ? "Final review findings"
        : kind === "review"
          ? "Final review"
          : currentTask !== undefined
            ? taskTitle(currentTask)
            : logActiveTask !== undefined
              ? taskTitle(logActiveTask)
              : work.tasks[0] !== undefined
                ? taskTitle(work.tasks[0])
                : "Waiting on you";
    const sub =
      (rexBlocked && opts.agent?.text ? clean(opts.agent.text) : undefined) ??
      logActiveTask?.blockedText ??
      "Check the agent's pane";
    const stages: Look["stages"] =
      kind === "review" || kind === "rework"
        ? ["filled", "filled", "filled", "current", "open"]
        : work.stepsTicked > 0
          ? ["filled", "filled", "current", "open", "open"]
          : totalTasks > 0
            ? ["filled", "filled", "open", "open", "open"]
            : ["filled", "open", "open", "open", "open"];
    return {
      ...baseHeader,
      key: "needs-you",
      stroke: "waiting",
      pill: {
        icon: { name: "warning", fill: 1 },
        word: "NEEDS YOU",
        tone: "waiting",
        bg: "tintWaiting",
        stroke: "waiting",
      },
      ...(hasCount ? { count: { done: work.tasksTicked, total: totalTasks, tone: "waiting" as const } } : {}),
      ...logCountField,
      title,
      sub,
      bar,
      barTone: hasSteps ? "waiting" : "disabled",
      stages,
      stageTone: "waiting",
      rows: buildRows(work, "needs-you", opts.now, quietAfter),
    };
  }

  // 3. Rework
  if (kind === "rework" && log?.review !== undefined) {
    const rev = log.review;
    return {
      ...baseHeader,
      key: "rework",
      stroke: "note",
      pill: {
        icon: { name: "replay" },
        word: "REWORK",
        tone: "note",
        bg: "tintNote",
        stroke: "note",
      },
      count: { done: work.tasksTicked, total: totalTasks, tone: "note" },
      ...logCountField,
      title: "Final review findings",
      sub: `Critical ${rev.critical} · Important ${rev.important} · ${rev.fixed} fixed`,
      bar: 1,
      barTone: "note",
      stages: ["filled", "filled", "filled", "current", "open"],
      stageTone: "note",
      rows: buildRows(work, "rework", opts.now, quietAfter),
    };
  }

  // 4. Review
  if (kind === "review") {
    return {
      ...baseHeader,
      key: "review",
      stroke: "border",
      pill: {
        icon: { name: "fact_check" },
        word: "REVIEW",
        tone: "accent",
        bg: "tintAccent",
        stroke: "border",
      },
      count: { done: work.tasksTicked, total: totalTasks, tone: "accent" },
      ...logCountField,
      title: "Final review",
      sub: `${work.stepsTicked} of ${work.steps} steps ticked`,
      bar: 1,
      barTone: "accent",
      stages: ["filled", "filled", "filled", "current", "open"],
      stageTone: "accent",
      rows: buildRows(work, "review", opts.now, quietAfter),
    };
  }

  // 5. Done
  if (kind === "done") {
    const rev = log?.review;
    const passed = rev !== undefined && rev.critical + rev.important <= rev.fixed;
    // Without a log sptrack cannot know whether a review ran (Superpowers deletes the log after a clean one),
    // so it says only what the plan says.
    const sub =
      log === undefined
        ? `${work.stepsTicked} of ${work.steps} steps ticked`
        : rev === undefined
          ? "No final review recorded"
          : passed
            ? `Review passed · Critical ${rev.critical} · Important ${rev.important} · Minor ${rev.minor}`
            : `Critical ${rev.critical} · Important ${rev.important} · ${rev.fixed} fixed`;
    return {
      ...baseHeader,
      key: "done",
      stroke: "done",
      pill: {
        icon: { name: "check_circle", fill: 1 },
        word: "DONE",
        tone: "done",
        bg: "tintDone",
        stroke: "done",
      },
      count: { done: work.tasksTicked, total: totalTasks, tone: "done" },
      ...logCountField,
      title: `All ${totalTasks} tasks ticked`,
      sub,
      bar: 1,
      barTone: "done",
      stages: ["filled", "filled", "filled", passed ? "filled" : "outlined", "filled"],
      stageTone: "done",
      rows: buildRows(work, "done", opts.now, quietAfter),
    };
  }

  // 6. Quiet
  if (log !== undefined && log.active !== undefined && opts.now - log.changedAt >= quietAfter) {
    return {
      ...baseHeader,
      key: "quiet",
      stroke: "waiting",
      pill: {
        icon: { name: "pause_circle", fill: 1 },
        word: "QUIET",
        extra: quietExtra(log.changedAt, opts.now),
        tone: "waiting",
        bg: "tintWaiting",
        stroke: "waiting",
      },
      ...(hasCount ? { count: { done: work.tasksTicked, total: totalTasks, tone: "waiting" as const } } : {}),
      ...logCountField,
      title: currentTask !== undefined ? taskTitle(currentTask) : plan,
      sub: "Is the agent waiting on you? Check its pane",
      bar,
      barTone: hasSteps ? "waiting" : "disabled",
      stages:
        work.stepsTicked > 0
          ? ["filled", "filled", "current", "open", "open"]
          : totalTasks > 0
            ? ["filled", "filled", "open", "open", "open"]
            : ["filled", "open", "open", "open", "open"],
      stageTone: "waiting",
      rows: buildRows(work, "quiet", opts.now, quietAfter),
    };
  }

  // 7. In progress
  if (work.stepsTicked > 0) {
    const extra = phaseExtra(logActiveTask?.phase);
    return {
      ...baseHeader,
      key: "in-progress",
      stroke: "border",
      pill: {
        icon: { name: "progress_activity" },
        word: "IN PROGRESS",
        ...(extra === undefined ? {} : { extra }),
        tone: "accent",
        bg: "tintAccent",
        stroke: "border",
      },
      ...(hasCount ? { count: { done: work.tasksTicked, total: totalTasks, tone: "accent" as const } } : {}),
      ...logCountField,
      title: currentTask !== undefined ? taskTitle(currentTask) : plan,
      sub: `${work.stepsTicked} of ${work.steps} steps ticked`,
      bar,
      barTone: hasSteps ? "accent" : "disabled",
      stages: ["filled", "filled", "current", "open", "open"],
      stageTone: "accent",
      rows: buildRows(work, "in-progress", opts.now, quietAfter),
    };
  }

  // 8. Ready
  const first = work.tasks[0];
  return {
    ...baseHeader,
    key: "ready",
    stroke: "border",
    pill: {
      icon: { name: "stop_circle" },
      word: "READY",
      tone: "muted",
      bg: "raised",
      stroke: "border",
    },
    ...(hasCount ? { count: { done: 0, total: totalTasks, tone: "muted" as const } } : {}),
    ...logCountField,
    title: first !== undefined ? taskTitle(first) : "No tasks yet",
    sub: `0 of ${work.steps} steps ticked`,
    bar: 0,
    barTone: hasSteps ? "muted" : "disabled",
    stages: totalTasks > 0 ? ["filled", "filled", "open", "open", "open"] : ["filled", "open", "open", "open", "open"],
    stageTone: "muted",
    rows: buildRows(work, "ready", opts.now, quietAfter),
  };
}
