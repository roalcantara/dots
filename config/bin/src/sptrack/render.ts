// Look -> plain-cell fallback column, exactly `height` rows of `width` cells.

import type { Look, Row as LookRow, StageMark } from "./look";
import { type Paint, type Slot, type Tone, theme } from "./theme";
import { clean, fit, width } from "./text";

export type RenderOptions = {
  width: number;
  height: number;
  color: boolean;
  keys?: { open: boolean; hide: "rex" | "quit" };
};

type CellSpan = { text: string; slot: Slot; bold: boolean };

class CellRow {
  private spans: CellSpan[] = [];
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

  render(paint: Paint): string {
    const parts = this.spans.map((span) => paint(span.slot, span.text, span.bold));
    const pad = this.cells - this.used;
    if (pad > 0) parts.push(paint("bg", " ".repeat(pad)));
    return parts.join("");
  }
}

const STAGE_NAMES = ["spec", "plan", "tasks", "review", "done"] as const;

function slotOf(tone: Tone): Slot {
  switch (tone) {
    case "done":
      return "done";
    case "waiting":
      return "waiting";
    case "error":
      return "error";
    case "note":
      return "note";
    case "accent":
      return "accent";
    case "heading":
      return "heading";
    case "text":
    case "wellText":
      return "fg";
    default:
      return "muted";
  }
}

function blank(cells: number, edgeSlot: Slot = "muted"): CellRow {
  return new CellRow(cells, edgeSlot);
}

function headerRows(look: Look, cells: number, edgeSlot: Slot): CellRow[] {
  const r1 = new CellRow(cells, edgeSlot);
  const age = clean(look.age);
  const ageW = width(age);
  const inner = Math.max(0, cells - 1);
  if (age !== "" && inner - ageW - 2 >= 10) {
    const planText = fit(clean(look.plan), inner - ageW - 2);
    r1.push(planText, "heading", true);
    const gap = Math.max(1, cells - r1.usedCells() - ageW);
    r1.space(gap);
    r1.push(age, "muted");
  } else {
    r1.push(look.plan, "heading", true);
  }

  const r2 = new CellRow(cells, edgeSlot);
  if (look.branch !== "") {
    const branchText = look.merged
      ? `${look.branch} → ${look.defaultBranch ?? "main"} · merged`
      : look.branch;
    r2.push(branchText, look.merged ? "done" : "muted");
  }
  return [r1, r2];
}

function pillCountRow(look: Look, cells: number, compact: boolean, edgeSlot: Slot): CellRow {
  const row = new CellRow(cells, edgeSlot);
  const pillSlot = slotOf(look.pill.tone);
  const mainCount = look.count === undefined ? "0/0" : `${look.count.done}/${look.count.total}`;
  const hasLog = look.count !== undefined && look.logCount !== undefined;
  const logCount = hasLog ? `${look.logCount}/${look.count!.total}` : "";
  const countFull = hasLog ? `${logCount} · ${mainCount}` : mainCount;
  const countW = width(countFull);

  const fullWord = !compact && look.pill.extra ? `${look.pill.word} · ${look.pill.extra}` : look.pill.word;
  const pillRoom = Math.max(0, cells - 1 - countW - 2);
  const pillText = width(fullWord) <= pillRoom ? fullWord : look.pill.word;
  row.push(pillText, pillSlot, true);

  const gap = cells - row.usedCells() - countW;
  if (gap >= 1) {
    row.space(gap);
    if (hasLog) {
      row.push(logCount, "note");
      row.push(" · ", "muted");
    }
    row.push(mainCount, look.count === undefined ? "muted" : slotOf(look.count.tone), true);
  }
  return row;
}

function barRow(look: Look, cells: number, edgeSlot: Slot): CellRow {
  const row = new CellRow(cells, edgeSlot);
  const track = Math.max(0, cells - 1);
  if (look.barTone === "disabled") {
    row.push("░".repeat(track), "muted");
    return row;
  }
  const filled = Math.min(track, Math.round(Math.max(0, Math.min(1, look.bar)) * track));
  row.push("█".repeat(filled), slotOf(look.barTone));
  row.push("░".repeat(Math.max(0, track - filled)), "muted");
  return row;
}

function stageGlyph(mark: StageMark): string {
  switch (mark) {
    case "filled":
      return "✓";
    case "outlined":
      return "○";
    case "current":
      return "◉";
    case "open":
      return "·";
  }
}

function stepperRow(look: Look, cells: number, edgeSlot: Slot): CellRow {
  const row = new CellRow(cells, edgeSlot);
  const curSlot = slotOf(look.stageTone);
  STAGE_NAMES.forEach((name, i) => {
    if (i > 0) row.space(1);
    const mark = look.stages[i]!;
    const slot: Slot = mark === "current" ? curSlot : mark === "filled" || mark === "outlined" ? "done" : "muted";
    row.push(`${stageGlyph(mark)} ${name}`, slot, mark === "current");
  });
  return row;
}

function keyRow(look: Look, cells: number, keys: { open: boolean; hide: "rex" | "quit" }, compact: boolean): CellRow {
  const hasPlan = look.key !== "spec" && look.key !== "idle" && look.key !== "empty" && look.key !== "error";
  const showOpen = keys.open && hasPlan;
  const hideText = keys.hide === "rex" ? "⌥⌘S hide" : "q quit";
  const openText = compact ? "o open" : "o open plan";
  const text = showOpen ? `${openText} · ${hideText}` : hideText;
  const row = new CellRow(cells);
  const gap = Math.max(0, cells - 1 - width(text));
  if (gap > 0) row.space(gap);
  row.push(text, "muted");
  return row;
}

function planMarkGlyph(plan: LookRow["plan"]): { glyph: string; slot: Slot } {
  switch (plan) {
    case "ticked":
      return { glyph: "✓", slot: "done" };
    case "partial":
      return { glyph: "◐", slot: "accent" };
    case "open":
      return { glyph: "○", slot: "muted" };
  }
}

function logMarkGlyph(log: LookRow["log"]): { glyph: string; slot: Slot } | undefined {
  switch (log) {
    case "complete":
      return { glyph: "✓", slot: "done" };
    case "active":
      return { glyph: "…", slot: "accent" };
    case "quiet":
      return { glyph: "⏸", slot: "waiting" };
    case "blocked":
      return { glyph: "⚠", slot: "waiting" };
    case "stopped":
      return { glyph: "✓", slot: "muted" };
    default:
      return undefined;
  }
}

function renderTaskRow(r: LookRow, cells: number): CellRow {
  const row = new CellRow(cells);
  const p = planMarkGlyph(r.plan);
  const l = logMarkGlyph(r.log);
  const pSlot: Slot = r.plan === "partial" && r.tint === "tintWaiting" ? "waiting" : p.slot;
  row.push(p.glyph, pSlot, r.current);
  row.space(1);

  const nameText = clean(r.name.map((s) => s.t).join(""));
  const rightReserve = l === undefined ? 0 : width(l.glyph) + 1;
  const nameRoom = Math.max(0, cells - row.usedCells() - rightReserve);
  const nameSlot: Slot =
    r.tint === "tintWaiting"
      ? "waiting"
      : r.tint === "tintAccent"
        ? "accent"
        : r.plan === "ticked" || r.current
          ? "fg"
          : "muted";
  row.push(fit(nameText, nameRoom), nameSlot, r.current);

  if (l !== undefined) {
    const gap = cells - row.usedCells() - width(l.glyph);
    if (gap >= 1) {
      row.space(gap);
      row.push(l.glyph, l.slot);
    }
  }
  return row;
}

function taskWindow(rows: LookRow[], cells: number, slots: number): CellRow[] {
  const count = rows.length;
  if (slots <= 0 || count === 0) return [];
  if (slots >= count) return rows.map((r) => renderTaskRow(r, cells));

  const curIdx = Math.max(0, rows.findIndex((r) => r.current));
  if (slots < 3) return rows.slice(curIdx, curIdx + slots).map((r) => renderTaskRow(r, cells));

  let usable = Math.max(1, slots - 2);
  let start = Math.min(Math.max(0, curIdx - Math.floor(usable / 2)), Math.max(0, count - usable));
  let end = start + usable;
  let before = start > 0;
  let after = end < count;

  usable = Math.max(1, slots - (before ? 1 : 0) - (after ? 1 : 0));
  start = Math.min(Math.max(0, curIdx - Math.floor(usable / 2)), Math.max(0, count - usable));
  end = start + usable;
  before = start > 0;
  after = end < count;

  const out: CellRow[] = [];
  if (before) out.push(new CellRow(cells).push(`… ${start} more`, "muted"));
  for (let i = start; i < end; i++) out.push(renderTaskRow(rows[i]!, cells));
  if (after) out.push(new CellRow(cells).push(`… ${count - end} more`, "muted"));
  return out.slice(0, slots);
}

export function render(look: Look, opts: RenderOptions): string[] {
  const { width: cells, height, color } = opts;
  const keys = opts.keys ?? { open: false, hide: "quit" };
  if (height <= 0) return [];
  if (cells <= 0) return Array.from({ length: height }, () => "");

  const paint = theme(color);
  const compact = cells < 28;
  const edgeSlot = slotOf(look.stroke);

  const top: CellRow[] = [
    ...headerRows(look, cells, edgeSlot),
    pillCountRow(look, cells, compact, edgeSlot),
    new CellRow(cells, edgeSlot).push(look.title, "fg", true),
    ...(compact ? [] : [new CellRow(cells, edgeSlot).push(look.sub, "muted")]),
    barRow(look, cells, edgeSlot),
    stepperRow(look, cells, edgeSlot),
    keyRow(look, cells, keys, compact),
  ];

  if (compact) {
    const visible = top.slice(0, height);
    const pad = Math.max(0, height - visible.length);
    return [...visible, ...Array.from({ length: pad }, () => blank(cells))]
      .map((r) => r.render(paint))
      .slice(0, height);
  }

  const othersBlock: CellRow[] =
    look.others.length === 0
      ? []
      : [
          blank(cells),
          new CellRow(cells).push("Other plans", "heading", true),
          ...look.others.map((o) =>
            new CellRow(cells).push("◐ ", "accent").push(`${o.name} · ${o.branch} · ${o.done}/${o.total}`, "fg"),
          ),
        ];

  let out: CellRow[] = [...top];
  if (look.rows.length > 0) {
    const remaining = height - out.length;
    if (remaining >= 2) {
      const reserveOthers = remaining - (2 + othersBlock.length) >= 1 ? othersBlock.length : 0;
      const taskSlots = remaining - 2 - reserveOthers;
      if (taskSlots >= 1) {
        out.push(blank(cells));
        out.push(new CellRow(cells).push("Tasks", "heading", true));
        out.push(...taskWindow(look.rows, cells, taskSlots));
      }
      if (reserveOthers > 0) out.push(...othersBlock);
    }
  } else if (othersBlock.length > 0 && height - out.length >= othersBlock.length) {
    out.push(...othersBlock);
  }

  const visible = out.slice(0, height);
  const pad = Math.max(0, height - visible.length);
  return [...visible, ...Array.from({ length: pad }, () => blank(cells))]
    .map((r) => r.render(paint))
    .slice(0, height);
}
