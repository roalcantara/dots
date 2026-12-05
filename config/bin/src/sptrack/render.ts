// View + agent state -> the tracker column, exactly `height` rows of `width` cells.

import type { AgentState } from "./agent";
import type { Stage, Task, View, Work } from "./repo";
import { type Paint, type Slot, theme } from "./theme";
import { clean, fit, width, wrap } from "./text";

export type RenderOptions = {
  width: number;
  height: number;
  color: boolean;
  now: number;
  agent?: AgentState;
  ownWorktree: boolean;
};

type Span = { text: string; slot: Slot; bold: boolean };

class Row {
  private spans: Span[] = [];
  private used = 0;
  private readonly edge: number;

  constructor(
    private readonly cells: number,
    edgeSlot: Slot = "muted",
  ) {
    this.edge = cells > 0 ? 1 : 0;
    if (this.edge === 1) this.push("▏", edgeSlot);
  }

  push(text: string, slot: Slot = "fg", bold = false): this {
    if (this.used >= this.cells) return this;
    const value = clean(text);
    if (value === "") return this;
    const room = this.cells - this.used;
    const cut = width(value) > room ? fit(value, room) : value;
    if (cut === "") return this;
    this.spans.push({ text: cut, slot, bold });
    this.used += width(cut);
    return this;
  }

  space(n = 1): this {
    if (n <= 0) return this;
    const room = this.cells - this.used;
    const count = Math.min(n, Math.max(0, room));
    return count === 0 ? this : this.push(" ".repeat(count), "bg");
  }

  usedCells(): number {
    return this.used;
  }

  isBlank(): boolean {
    return this.used <= this.edge;
  }

  render(paint: Paint): string {
    const parts = this.spans.map((span) => paint(span.slot, span.text, span.bold));
    const pad = this.cells - this.used;
    if (pad > 0) parts.push(paint("bg", " ".repeat(pad)));
    return parts.join("");
  }
}

const STAGES: Stage[] = ["spec", "plan", "tasks", "review", "done"];

function blank(cells: number): Row {
  return new Row(cells);
}

function header(rows: Row[], view: View, cells: number): void {
  rows.push(new Row(cells).push("✦ SUPERPOWERS", "accent", true));
  const repo = new Row(cells).push(view.repo, "muted");
  if (view.top) {
    repo.push(" · ", "muted");
    repo.push(view.top.branch, "muted");
  }
  rows.push(repo);
}

function stageRow(cells: number, stage: Stage): Row {
  const row = new Row(cells);
  const at = STAGES.indexOf(stage);
  STAGES.forEach((name, index) => {
    if (index > 0) row.space(2);
    if (index < at) row.push(`✓ ${name}`, "done");
    else if (index === at) row.push(name.toUpperCase(), "accent", true);
    else row.push(name, "muted");
  });
  return row;
}

function countsRow(cells: number, top: Work): Row {
  const row = new Row(cells);
  if (top.stage === "done" && top.recorded) {
    row.push(`${top.recorded.done} of ${top.recorded.total} recorded`, "done", true);
    return row;
  }
  row.push(`${top.current ?? String(top.done)} of ${top.total}`, "done", true);
  row.space(2);
  row.push(`${top.done} done · ${Math.max(0, top.total - top.done)} `, "muted");
  row.push("waits", "waiting");
  return row;
}

function barRow(cells: number, top: Work): Row {
  const row = new Row(cells);
  const track = Math.max(0, cells - 1);
  const filled = top.total > 0 ? Math.min(track, Math.round((top.done / top.total) * track)) : 0;
  row.push("█".repeat(filled), "accent");
  row.push("░".repeat(Math.max(0, track - filled)), "muted");
  return row;
}

function taskRow(cells: number, task: Task, current: string | undefined): Row {
  const isCurrent = task.id === current;
  const mark =
    task.state === "done" ? "✓" : task.state === "blocked" || task.state === "active" || task.state === "fixing" ? "●" : "·";
  const markSlot: Slot =
    task.state === "done"
      ? "done"
      : task.state === "blocked"
        ? "waiting"
        : task.state === "active" || task.state === "fixing"
          ? "active"
          : "muted";
  const row = new Row(cells);
  row.push(mark, markSlot, isCurrent);
  row.space(1);
  row.push(task.id, "muted", isCurrent);
  row.space(2);
  row.push(task.name, task.state === "todo" ? "muted" : "fg", isCurrent);
  return row;
}

function markerRow(cells: number, text: string): Row {
  return new Row(cells).push(text, "muted");
}

function taskWindow(cells: number, tasks: Task[], slots: number, current: string | undefined): Row[] {
  const count = tasks.length;
  if (slots <= 0) return [];
  if (slots >= count) return tasks.map((task) => taskRow(cells, task, current));

  const at = Math.max(0, current === undefined ? 0 : tasks.findIndex((task) => task.id === current));
  // too short for markers around the current task: show tasks from the current one, no markers
  if (slots < 3) return tasks.slice(at, at + slots).map((task) => taskRow(cells, task, current));
  let usable = Math.max(1, slots - 2);
  let start = Math.min(Math.max(0, at - Math.floor(usable / 2)), Math.max(0, count - usable));
  let end = start + usable;
  let before = start > 0;
  let after = end < count;

  usable = Math.max(1, slots - (before ? 1 : 0) - (after ? 1 : 0));
  start = Math.min(Math.max(0, at - Math.floor(usable / 2)), Math.max(0, count - usable));
  end = start + usable;
  before = start > 0;
  after = end < count;

  const rows: Row[] = [];
  if (before) rows.push(markerRow(cells, `… ${start} more`));
  for (let i = start; i < end; i++) rows.push(taskRow(cells, tasks[i] as Task, current));
  if (after) rows.push(markerRow(cells, `… ${count - end} more`));
  return rows.slice(0, slots);
}

function needsRows(cells: number, text: string | undefined): Row[] {
  const rows = [new Row(cells, "waiting").push("NEEDS YOU", "waiting", true)];
  if (text !== undefined) {
    for (const line of wrap(clean(text), Math.max(1, cells - 1), 3)) {
      rows.push(new Row(cells, "waiting").push(line, "fg"));
    }
  }
  return rows;
}

function needsFor(view: View, opts: RenderOptions): { show: boolean; text?: string } {
  const top = view.top;
  if (top === undefined) return { show: false };

  if (opts.agent?.blocked && opts.ownWorktree) {
    return opts.agent.text === undefined ? { show: true } : { show: true, text: opts.agent.text };
  }
  if (top.blocked !== undefined) {
    const { task, text } = top.blocked;
    return { show: true, text: /^Tasks?\s+[^:]+:/i.test(text) ? text : `Task ${task}: ${text}` };
  }
  return { show: false };
}

function ledgerRows(cells: number, top: Work): Row[] {
  const rows = [new Row(cells).push("LEDGER", "heading", true)];
  const line = new Row(cells).push(`rulings ${top.rulings}   minors ${top.minors}   fixes ${top.fixes}`, "muted");
  rows.push(line);
  // on its own line: it doesn't fit beside the counts at 40 columns
  if (top.unknown > 0) rows.push(new Row(cells).push(`? ${top.unknown} task lines not understood`, "waiting"));
  return rows;
}

function shortName(name: string): string {
  return name.replace(/^\d{4}-\d{2}-\d{2}-/, "");
}

function otherRows(cells: number, other: Work[]): Row[] {
  const rows = [new Row(cells).push("OTHER WORK", "heading", true)];
  for (const work of other) {
    const row = new Row(cells);
    row.push(shortName(work.name), "fg");
    row.space(2);
    const slot: Slot = work.stage === "review" ? "done" : work.stage === "done" ? "muted" : "active";
    row.push(work.stage, slot);
    rows.push(row);
  }
  return rows;
}

function ageOf(from: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - from) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function footerRow(cells: number, top: Work | undefined, now: number): Row {
  const row = new Row(cells);
  row.push("⌥⌘S", "key");
  row.space(1);
  row.push("hide", "muted");
  if (top?.changedAt !== undefined) {
    const age = clean(ageOf(top.changedAt, now));
    const gap = cells - row.usedCells() - width(age);
    if (gap >= 1) {
      row.space(gap);
      row.push(age, "muted");
    }
  }
  return row;
}

function dropLastBlock(rows: Row[]): void {
  while (rows.length > 0 && (rows[rows.length - 1] as Row).isBlank()) rows.pop();
  while (rows.length > 0 && !(rows[rows.length - 1] as Row).isBlank()) rows.pop();
}

export function render(view: View, opts: RenderOptions): string[] {
  const { width: cells, height, now } = opts;
  if (height <= 0) return [];
  if (cells <= 0) return Array.from({ length: height }, () => "");

  const paint = theme(opts.color);
  const compact = cells < 28;
  const top = view.top;
  const footer = footerRow(cells, top, now);

  const before: Row[] = [];
  header(before, view, cells);
  before.push(blank(cells));

  const special =
    view.error !== undefined
      ? new Row(cells).push(`✗ ${view.error}`, "error")
      : top === undefined
        ? new Row(cells).push(`No Superpowers plan in ${view.repo}`, "muted")
        : undefined;

  if (compact) {
    if (top !== undefined) {
      before.push(countsRow(cells, top));
      before.push(barRow(cells, top));
    }
    if (special !== undefined) before.push(special);
    const content = before.slice(0, Math.max(0, height - 1));
    const padding = Math.max(0, height - 1 - content.length);
    return [...content, ...Array.from({ length: padding }, () => blank(cells)), footer]
      .map((row) => row.render(paint))
      .slice(0, height);
  }

  if (top !== undefined) {
    before.push(stageRow(cells, top.stage));
    before.push(blank(cells));
  }

  if (special !== undefined) {
    before.push(special);
  } else if (top !== undefined) {
    if (top.stage === "spec") {
      before.push(new Row(cells).push("No plan yet", "muted"));
    } else {
      before.push(new Row(cells).push("task", "muted"));
      before.push(countsRow(cells, top));
      before.push(barRow(cells, top));
      before.push(blank(cells));
    }
  }

  const after: Row[] = [];
  if (special === undefined && top !== undefined && top.stage !== "spec") {
    const needs = needsFor(view, opts);
    after.push(blank(cells)); // a gap between the task list and what follows it, as in the mockup
    if (needs.show) {
      after.push(...needsRows(cells, needs.text));
      after.push(blank(cells));
    }
    after.push(...ledgerRows(cells, top));
    after.push(blank(cells));
  }
  if (special === undefined && view.other.length > 0) {
    after.push(...otherRows(cells, view.other));
    after.push(blank(cells));
  }

  const tasks: Task[] =
    special === undefined && top !== undefined && top.stage !== "spec" ? top.tasks : [];

  let slots = height - 1 - before.length - after.length;
  while (slots < (tasks.length > 0 ? 1 : 0) && after.length > 0) {
    dropLastBlock(after);
    slots = height - 1 - before.length - after.length;
  }
  while (height - 1 - before.length - after.length < 0 && after.length > 0) {
    dropLastBlock(after);
  }
  while (height - 1 - before.length - after.length < 0 && before.length > 1) {
    before.pop();
  }

  const taskRows =
    tasks.length === 0 || slots <= 0 ? [] : taskWindow(cells, tasks, Math.min(slots, tasks.length), top?.current);

  const content = [...before, ...taskRows, ...after];
  const visible = content.slice(0, Math.max(0, height - 1));
  const padding = Math.max(0, height - 1 - visible.length);
  const rows = [...visible, ...Array.from({ length: padding }, () => blank(cells)), footer];
  return rows.map((row) => row.render(paint)).slice(0, height);
}
