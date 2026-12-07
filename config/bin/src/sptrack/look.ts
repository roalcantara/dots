// View + agent state -> one of the eight Stitch looks (or Empty/Error), with every word backed by files.

import type { AgentState } from "./agent";
import { inlineSpans, type Span } from "./inline";
import type { Phase } from "./parse";
import type { Task, View, Work } from "./repo";
import { clean } from "./text";
import type { Tone } from "./theme";

export type { Span };

export type Icon = { name: string; fill?: 0 | 1; spin?: boolean };

export type Row = {
  icon: Icon;
  tone: Tone;
  name: Span[];
  label: string;
  labelTone: Tone;
  chip?: boolean;
  tint?: Tone;
  well?: Span[][];
  fold?: "done" | "open";
};

export type Extra = {
  bg: Tone;
  stroke: Tone;
  icon: Icon;
  title: string;
  tone: Tone;
  right?: string;
  body?: string;
  question?: Span[];
  wellImage?: string;
  wellLines?: Span[][];
};

export type Look = {
  key: "needs-you" | "rework" | "review" | "quiet" | "running" | "ready" | "spec" | "done";
  plan: string;
  branch: string;
  age: string;
  stroke: Tone;
  pill: { icon: Icon; text: string; tone: Tone; bg: Tone; stroke: Tone };
  headline: string;
  headTone: Tone;
  sub: string;
  count: string;
  countTone: Tone;
  pct: number;
  pctLabel: string;
  pctTone: Tone;
  trackTone: Tone;
  stage: 0 | 1 | 2 | 3 | 4;
  cur: { bg: Tone; stroke: Tone; tone: Tone; icon: Icon };
  extra?: Extra;
  tasksTitle: string;
  summary: string;
  summaryTone: Tone;
  rows: Row[];
};

export type Empty = { key: "empty" | "error"; plan: string; branch: string; message: string };

export type DeriveOptions = {
  now: number;
  agent?: AgentState;
  ownWorktree: boolean;
  quietAfter?: number;
};

const DEFAULT_QUIET_AFTER = 15 * 60_000;

const CUR_ACCENT: Look["cur"] = {
  bg: "raised",
  stroke: "border",
  tone: "accent",
  icon: { name: "play_arrow", fill: 1 },
};

const PILL_ACCENT = { tone: "accent", bg: "tintAccent", stroke: "border" } as const;
const PILL_WAITING = { tone: "waiting", bg: "tintWaiting", stroke: "waiting" } as const;

function curWaiting(name: string, fill?: 0 | 1): Look["cur"] {
  return {
    bg: "tintWaiting",
    stroke: "waiting",
    tone: "waiting",
    icon: fill === undefined ? { name } : { name, fill },
  };
}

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

function nowLine(verb: string, what: string): Span[] {
  return [span(`▸ ${verb}: `, "wellText"), ...inlineSpans(what, "wellText", { bold: true })];
}

function nextLine(what: string): Span[] {
  return prependPrefix("· next: ", inlineSpans(what, "muted"), "muted");
}

function taskName(task: Task, tone: Tone, bold = false): Span[] {
  return prependPrefix(`${clean(task.id)}. `, inlineSpans(task.name, tone, { bold }), tone, bold);
}

function doneRow(task: Task): Row {
  return {
    icon: { name: "check_circle", fill: 1 },
    tone: "done",
    name: taskName(task, "text"),
    label: "done",
    labelTone: "done",
  };
}

function openRow(task: Task, label = "open"): Row {
  return {
    icon: { name: "radio_button_unchecked" },
    tone: "muted",
    name: taskName(task, "muted"),
    label,
    labelTone: "muted",
  };
}

function nextChip(task: Task): Row {
  return {
    icon: { name: "radio_button_unchecked" },
    tone: "text",
    name: taskName(task, "text"),
    label: "next",
    labelTone: "accent",
    chip: true,
  };
}

function phaseWords(
  phase: Phase | undefined,
  taskId: string,
  isLast: boolean,
): { headline: string; lower?: string; next?: string } {
  if (phase === undefined) return { headline: `Task ${taskId}` };
  switch (phase.step) {
    case "implementing":
      return { headline: "Implementing", lower: "implementing", next: "review" };
    case "review":
      return { headline: "In review", lower: "in review", next: isLast ? "final review" : "complete" };
    case "fixing":
      return {
        headline: phase.round ? `Fix round ${phase.round}` : "Fixing",
        lower: phase.round ? `fix round ${phase.round}` : "fixing",
        next: "re-review",
      };
    case "re-review":
      return { headline: "Re-review", lower: "re-review", next: isLast ? "final review" : "complete" };
  }
}

function phaseWell(verb: "now" | "last", pw: { lower?: string; next?: string }): Span[][] | undefined {
  return pw.lower !== undefined && pw.next !== undefined
    ? [nowLine(verb, pw.lower), nextLine(pw.next)]
    : undefined;
}

function taskRowsWithFocus(
  tasks: Task[],
  focus: Task | undefined,
  focusRow: (task: Task) => Row,
  chipNext: boolean,
): Row[] {
  const focusIdx = focus === undefined ? -1 : tasks.indexOf(focus);
  const nextOpen =
    focusIdx >= 0 ? tasks.find((t, idx) => idx > focusIdx && t.state === "todo") : undefined;

  return tasks.map((task) => {
    if (task === focus) return focusRow(task);
    if (task.state === "done") return doneRow(task);
    if (task === nextOpen) return chipNext ? nextChip(task) : openRow(task, "next");
    return openRow(task);
  });
}

function headerFields(work: Work, now: number, verb: "updated" | "closed") {
  const d = work.recorded?.done ?? work.done;
  const n = work.recorded?.total ?? work.total;
  const pct = n > 0 ? d / n : 0;
  return {
    plan: clean(work.name),
    branch: clean(work.branch),
    age: work.changedAt === undefined ? "" : `${verb} ${ageText(work.changedAt, now)}`,
    d,
    n,
    count: `${d}/${n}`,
    pct,
    pctLabel: `${Math.round(pct * 100)}%`,
  };
}

function needsYouLook(work: Work, opts: DeriveOptions): Look {
  const h = headerFields(work, opts.now, "updated");
  const blockedTask =
    work.tasks.find((t) => t.state === "blocked") ??
    (work.blocked === undefined ? undefined : work.tasks.find((t) => t.id === work.blocked?.task));
  const liveTask = work.tasks.find((t) => t.state === "active" || t.state === "fixing");
  const firstTodo = work.tasks.find((t) => t.state === "todo");
  const focus = blockedTask ?? liveTask ?? firstTodo;
  const k = focus?.id ?? work.blocked?.task ?? work.current;

  const agentQuestion = opts.agent?.blocked && opts.ownWorktree ? opts.agent.text : undefined;
  const rawQuestion = agentQuestion ?? work.blocked?.text;
  const question = rawQuestion === undefined ? undefined : inlineSpans(rawQuestion, "text");

  const stage: Look["stage"] =
    blockedTask !== undefined || work.blocked !== undefined
      ? 2
      : work.stage === "spec"
        ? 0
        : work.stage === "review"
          ? 3
          : work.stage === "done"
            ? 4
            : 2;

  return {
    key: "needs-you",
    plan: h.plan,
    branch: h.branch,
    age: h.age,
    stroke: "waiting",
    pill: {
      icon: { name: "warning", fill: 1 },
      text: k ? `NEEDS YOU · TASK ${k}` : "NEEDS YOU",
      ...PILL_WAITING,
    },
    headline: k ? `Task ${k} is waiting on you` : "Waiting on you",
    headTone: "waiting",
    sub: k ? `Next: your answer, then Task ${k} goes on` : "Next: your answer",
    count: h.count,
    countTone: "waiting",
    pct: h.pct,
    pctLabel: work.stage === "spec" ? "no plan" : h.pctLabel,
    pctTone: "waiting",
    trackTone: "waiting",
    stage,
    cur: curWaiting("warning", 1),
    extra: {
      bg: "tintWaiting",
      stroke: "waiting",
      icon: { name: "error", fill: 1 },
      title: k ? `Needs you · Task ${k} asks` : "Needs you",
      tone: "waiting",
      ...(question !== undefined && question.length > 0 ? { question } : {}),
      wellImage: "▸ Answer in the agent's pane",
    },
    tasksTitle: "Tasks",
    summary: `${h.d} done · ${Math.max(1, work.tasks.filter((t) => t.state === "blocked").length)} blocked`,
    summaryTone: "waiting",
    rows: taskRowsWithFocus(
      work.tasks,
      focus,
      (task) => ({
        icon: { name: "warning", fill: 1 },
        tone: "waiting",
        name: taskName(task, "waiting", true),
        label: "blocked",
        labelTone: "waiting",
        tint: "tintWaiting",
      }),
      false,
    ),
  };
}

function reworkLook(work: Work, rev: NonNullable<Work["review"]>, now: number): Look {
  const h = headerFields(work, now, "updated");
  const issues = rev.critical + rev.important;
  const titleParts = ["Final review"];
  if (rev.critical > 0) titleParts.push(`${rev.critical} critical`);
  if (rev.important > 0) titleParts.push(`${rev.important} important`);

  const wellLines: Span[][] = [];
  const lastFix = rev.lastFix === undefined ? "" : clean(rev.lastFix);
  if (lastFix !== "") wellLines.push(nowLine("last fix", lastFix));
  wellLines.push(nextLine("the remaining findings"));

  return {
    key: "rework",
    plan: h.plan,
    branch: h.branch,
    age: h.age,
    stroke: "waiting",
    pill: { icon: { name: "replay" }, text: "REWORK · FINAL REVIEW", ...PILL_WAITING },
    headline: `Final review found ${issues} ${issues === 1 ? "issue" : "issues"}`,
    headTone: "text",
    sub: "Next: fix them, then finish the branch",
    count: h.count,
    countTone: "waiting",
    pct: h.pct,
    pctLabel: h.pctLabel,
    pctTone: "waiting",
    trackTone: "waiting",
    stage: 3,
    cur: curWaiting("replay"),
    extra: {
      bg: "tintWaiting",
      stroke: "waiting",
      icon: { name: "replay" },
      title: titleParts.join(" · "),
      tone: "waiting",
      right: `${rev.fixed} fixed`,
      wellLines,
    },
    tasksTitle: "Tasks",
    summary: `${h.n} done`,
    summaryTone: "done",
    rows: work.tasks.map(doneRow),
  };
}

function reviewLook(work: Work, now: number): Look {
  const h = headerFields(work, now, "updated");
  return {
    key: "review",
    plan: h.plan,
    branch: h.branch,
    age: h.age,
    stroke: "border",
    pill: { icon: { name: "fact_check" }, text: "REVIEW · FINAL", ...PILL_ACCENT },
    headline: `All ${h.n} tasks done · final review`,
    headTone: "text",
    sub: "Next: the review's findings",
    count: h.count,
    countTone: "done",
    pct: h.pct,
    pctLabel: h.pctLabel,
    pctTone: "done",
    trackTone: "done",
    stage: 3,
    cur: CUR_ACCENT,
    extra: {
      bg: "tintAccent",
      stroke: "border",
      icon: { name: "progress_activity", spin: true },
      title: "Final review",
      tone: "accent",
      right: "running",
      wellLines: [nowLine("now", "final review"), nextLine("findings, then fixes")],
    },
    tasksTitle: "Tasks",
    summary: `${h.n} done`,
    summaryTone: "done",
    rows: work.tasks.map(doneRow),
  };
}

function quietLook(work: Work, focus: Task, now: number): Look {
  const h = headerFields(work, now, "updated");
  const minutes = Math.floor(Math.max(0, now - (work.changedAt ?? now)) / 60_000);
  const hours = Math.floor(minutes / 60);
  const pillDur = minutes < 60 ? `${minutes}M` : `${hours}H`;
  const rowDur = minutes < 60 ? `${minutes}m` : `${hours}h`;

  const focusIdx = work.tasks.indexOf(focus);
  const isLast = work.tasks.every((t, idx) => idx === focusIdx || t.state === "done");
  const pw = phaseWords(focus.phase, focus.id, isLast);
  const well = phaseWell("last", pw);

  return {
    key: "quiet",
    plan: h.plan,
    branch: h.branch,
    age: h.age,
    stroke: "waiting",
    pill: { icon: { name: "pause_circle", fill: 1 }, text: `QUIET · ${pillDur}`, ...PILL_WAITING },
    headline: `No change for ${minutes} minutes`,
    headTone: "waiting",
    sub: pw.lower ? `Last: Task ${focus.id} · ${pw.lower}` : `Last: Task ${focus.id}`,
    count: h.count,
    countTone: "waiting",
    pct: h.pct,
    pctLabel: h.pctLabel,
    pctTone: "waiting",
    trackTone: "waiting",
    stage: 2,
    cur: curWaiting("pause_circle", 1),
    tasksTitle: "Tasks",
    summary: `${h.d} done · 1 quiet`,
    summaryTone: "waiting",
    rows: taskRowsWithFocus(
      work.tasks,
      focus,
      (task) => ({
        icon: { name: "pause_circle", fill: 1 },
        tone: "waiting",
        name: taskName(task, "waiting", true),
        label: `quiet · ${rowDur}`,
        labelTone: "waiting",
        tint: "tintWaiting",
        ...(well === undefined ? {} : { well }),
      }),
      false,
    ),
  };
}

function runningLook(work: Work, focus: Task, now: number): Look {
  const h = headerFields(work, now, "updated");
  const focusIdx = work.tasks.indexOf(focus);
  const nextOpen = work.tasks.find((t, idx) => idx > focusIdx && t.state === "todo");
  const isLast = work.tasks.every((t, idx) => idx === focusIdx || t.state === "done");
  const pw = phaseWords(focus.phase, focus.id, isLast);

  const sub = pw.next
    ? nextOpen
      ? `Next: ${pw.next} · then Task ${nextOpen.id}`
      : `Next: ${pw.next}`
    : nextOpen
      ? `Next: Task ${nextOpen.id}`
      : "";

  const well = phaseWell("now", pw);

  return {
    key: "running",
    plan: h.plan,
    branch: h.branch,
    age: h.age,
    stroke: "border",
    pill: { icon: { name: "progress_activity" }, text: `RUNNING · TASK ${focus.id}`, ...PILL_ACCENT },
    headline: pw.headline,
    headTone: "text",
    sub,
    count: h.count,
    countTone: "accent",
    pct: h.pct,
    pctLabel: h.pctLabel,
    pctTone: "accent",
    trackTone: "accent",
    stage: 2,
    cur: CUR_ACCENT,
    tasksTitle: "Tasks",
    summary: `${h.d} done · 1 running`,
    summaryTone: "done",
    rows: taskRowsWithFocus(
      work.tasks,
      focus,
      (task) => ({
        icon: { name: "progress_activity", spin: true },
        tone: "accent",
        name: taskName(task, "accent", true),
        label: "running",
        labelTone: "accent",
        tint: "tintAccent",
        ...(well === undefined ? {} : { well }),
      }),
      true,
    ),
  };
}

function readyLook(work: Work, now: number): Look {
  const h = headerFields(work, now, "updated");
  const first = work.tasks[0];
  return {
    key: "ready",
    plan: h.plan,
    branch: h.branch,
    age: h.age,
    stroke: "border",
    pill: { icon: { name: "stop_circle" }, text: "READY · NOT STARTED", tone: "muted", bg: "raised", stroke: "border" },
    headline: `${h.n} tasks planned · not started`,
    headTone: "text",
    sub: first ? `Next: Task ${first.id} · ${clean(first.name)}` : "",
    count: h.count,
    countTone: "text",
    pct: h.pct,
    pctLabel: h.pctLabel,
    pctTone: "muted",
    trackTone: "accent",
    stage: 2,
    cur: { bg: "raised", stroke: "border", tone: "text", icon: { name: "radio_button_unchecked" } },
    tasksTitle: "Tasks",
    summary: `${h.n} open`,
    summaryTone: "muted",
    rows: work.tasks.map((task, idx) => (idx === 0 ? nextChip(task) : openRow(task))),
  };
}

function specLook(work: Work, now: number): Look {
  const h = headerFields(work, now, "updated");
  return {
    key: "spec",
    plan: h.plan,
    branch: h.branch,
    age: h.age,
    stroke: "border",
    pill: { icon: { name: "edit_note" }, text: "SPEC · WRITTEN", ...PILL_ACCENT },
    headline: "Spec written · no plan yet",
    headTone: "text",
    sub: "Next: write the implementation plan",
    count: "0/0",
    countTone: "muted",
    pct: 0,
    pctLabel: "no plan",
    pctTone: "muted",
    trackTone: "accent",
    stage: 0,
    cur: CUR_ACCENT,
    tasksTitle: "Phase checklist",
    summary: "spec written",
    summaryTone: "accent",
    rows: [
      {
        icon: { name: "check_circle", fill: 1 },
        tone: "done",
        name: [span("Specification", "text")],
        label: "written",
        labelTone: "done",
      },
      {
        icon: { name: "radio_button_unchecked" },
        tone: "text",
        name: [span("Implementation plan", "text")],
        label: "next",
        labelTone: "accent",
        chip: true,
      },
      {
        icon: { name: "radio_button_unchecked" },
        tone: "muted",
        name: [span("Tasks", "muted")],
        label: "after the plan",
        labelTone: "muted",
      },
    ],
  };
}

function doneLook(work: Work, now: number): Look {
  const h = headerFields(work, now, "closed");
  const closedSub = work.changedAt === undefined ? "The ledger closed" : `The ledger closed ${ageText(work.changedAt, now)}`;

  if (work.recorded !== undefined) {
    return {
      key: "done",
      plan: h.plan,
      branch: h.branch,
      age: h.age,
      stroke: "waiting",
      pill: { icon: { name: "check_circle", fill: 1 }, text: "DONE · COMPLETE", ...PILL_WAITING },
      headline: `${h.d} of ${h.n} recorded before the ledger closed`,
      headTone: "waiting",
      sub: closedSub,
      count: h.count,
      countTone: "waiting",
      pct: h.pct,
      pctLabel: h.pctLabel,
      pctTone: "waiting",
      trackTone: "waiting",
      stage: 4,
      cur: curWaiting("check_circle", 1),
      tasksTitle: "Tasks",
      summary: `${h.d} done`,
      summaryTone: "waiting",
      rows: work.tasks.map((task) => (task.state === "done" ? doneRow(task) : openRow(task))),
    };
  }

  // PASS only when the recorded fixes cover every critical and important finding: the files say no more than that.
  const reviewed = work.reviewed === true && work.review !== undefined && !findingsOpen(work.review);
  const rev = work.review;
  return {
    key: "done",
    plan: h.plan,
    branch: h.branch,
    age: h.age,
    stroke: "done",
    pill: { icon: { name: "check_circle", fill: 1 }, text: "DONE · COMPLETE", tone: "done", bg: "tintDone", stroke: "done" },
    headline: reviewed ? `All ${h.n} tasks done · reviewed` : `All ${h.n} tasks done`,
    headTone: "done",
    sub: closedSub,
    count: h.count,
    countTone: "done",
    pct: h.pct,
    pctLabel: h.pctLabel,
    pctTone: "done",
    trackTone: "done",
    stage: 4,
    cur: { bg: "tintDone", stroke: "done", tone: "done", icon: { name: "check_circle", fill: 1 } },
    ...(reviewed && rev !== undefined
      ? {
          extra: {
            bg: "tintDone",
            stroke: "done",
            icon: { name: "verified", fill: 1 },
            title: "VERDICT · PASS",
            tone: "done",
            right: `${rev.fixed} fixed`,
            body: `Final review: ${rev.critical} critical, ${rev.important} important, ${rev.minor} minor.`,
            wellImage: "▸ Next: open the pull request",
          },
        }
      : {}),
    tasksTitle: "Tasks",
    summary: `${h.n} done`,
    summaryTone: "done",
    rows: work.tasks.map(doneRow),
  };
}

/** Derives one of the eight Stitch looks (or an Empty/Error screen) from the repo view and agent state. */
/** Critical and important findings outnumber the `Final: fixed` lines recorded after the review. */
function findingsOpen(rev: { critical: number; important: number; fixed: number }): boolean {
  return rev.critical + rev.important > rev.fixed;
}

export function deriveLook(view: View, opts: DeriveOptions): Look | Empty {
  const repo = clean(view.repo);
  if (view.error !== undefined) {
    return { key: "error", plan: repo, branch: "", message: clean(view.error) };
  }
  const top = view.top;
  if (top === undefined) {
    return { key: "empty", plan: repo, branch: "", message: `No Superpowers plan in ${repo}` };
  }

  const quietAfter = opts.quietAfter ?? DEFAULT_QUIET_AFTER;
  const agentBlocked = opts.agent?.blocked === true && opts.ownWorktree;
  const hasBlocked = agentBlocked || top.tasks.some((t) => t.state === "blocked") || top.blocked !== undefined;
  if (hasBlocked) return needsYouLook(top, opts);

  const ledgerPresent = top.stage === "tasks" || top.stage === "review";
  const allTasksDone = top.total > 0 && top.done === top.total;
  if (ledgerPresent && allTasksDone) {
    const rev = top.review;
    if (rev !== undefined && findingsOpen(rev)) return reworkLook(top, rev, opts.now);
    return reviewLook(top, opts.now);
  }

  const liveTask =
    top.tasks.find((t) => t.state === "active" || t.state === "fixing") ??
    (ledgerPresent && top.done > 0 ? top.tasks.find((t) => t.state === "todo") : undefined);

  if (liveTask !== undefined) {
    if (top.changedAt !== undefined && opts.now - top.changedAt >= quietAfter) {
      return quietLook(top, liveTask, opts.now);
    }
    return runningLook(top, liveTask, opts.now);
  }

  if (top.stage === "spec") return specLook(top, opts.now);
  if (top.stage === "done") return doneLook(top, opts.now);
  return readyLook(top, opts.now);
}
