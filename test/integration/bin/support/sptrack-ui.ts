import type { Grid, Screen } from "../../../../config/bin/src/sptrack/layout";
import type { Measure } from "../../../../config/bin/src/sptrack/measure";
import type { Task, View, Work } from "../../../../config/bin/src/sptrack/repo";
import { width } from "../../../../config/bin/src/sptrack/text";

export const fixedMeasure: Measure = (text, font) => width(text) * 0.6 * font.size;

/** Checks layout invariants: no Box edges inside Line rows, valid Line bounds, and ImageText widths within maxW. */
export function checkGrid(screen: Screen, grid: Grid, measure: Measure = fixedMeasure): string[] {
  const violations: string[] = [];
  const lineRows = new Set<number>();

  for (const line of screen.lines) {
    const spanWidth = width(line.spans.map((s) => s.t).join(""));
    if (!Number.isInteger(line.row) || line.row < 0 || line.row >= grid.rows) {
      violations.push(`line row ${line.row} outside [0, ${grid.rows})`);
    } else {
      lineRows.add(line.row);
    }
    if (line.col < 0) {
      violations.push(`line col ${line.col} < 0`);
    }
    if (spanWidth > line.maxCols) {
      violations.push(`line width ${spanWidth} > maxCols ${line.maxCols} at row ${line.row}`);
    }
    if (line.col + spanWidth > grid.cols) {
      violations.push(`line col ${line.col} + width ${spanWidth} > grid.cols ${grid.cols} at row ${line.row}`);
    }
  }

  if (grid.cw > 0 && grid.ch > 0 && lineRows.size > 0) {
    const s = grid.cw / (13 * 0.586);
    const rowH = grid.ch / s;
    for (const r of lineRows) {
      const top = r * rowH;
      const bottom = (r + 1) * rowH;
      for (const box of screen.boxes) {
        const y0 = box.y;
        const y1 = box.y + box.h;
        if (y0 > top + 1e-6 && y0 < bottom - 1e-6) {
          violations.push(`box top ${y0.toFixed(3)} strictly inside line row ${r} (${top.toFixed(3)}..${bottom.toFixed(3)})`);
        }
        if (y1 > top + 1e-6 && y1 < bottom - 1e-6) {
          violations.push(`box bottom ${y1.toFixed(3)} strictly inside line row ${r} (${top.toFixed(3)}..${bottom.toFixed(3)})`);
        }
      }
    }
  }

  for (const t of screen.texts) {
    const w = measure(t.text, t.font);
    if (w > t.maxW + 0.5) {
      violations.push(`text "${t.text}" width ${w.toFixed(2)} > maxW ${t.maxW.toFixed(2)}`);
    }
  }

  return violations;
}

const DEFAULT_NAMES = [
  "Parser",
  "Text safety and width",
  "Repo model, stages and seen memory",
  "Agent state from Rex",
  "Theme and renderer",
  "The sptrack command",
  "The ⌥⌘S Rex action, and a live check",
  "Quality gate",
];

function defaultTasks(stage: Work["stage"], doneCount: number, totalCount: number): Task[] {
  if (stage === "spec") return [];
  if (stage === "done") {
    return Array.from({ length: totalCount }, (_, i) => ({
      id: String(i + 1),
      name: DEFAULT_NAMES[i] ?? `Task ${i + 1}`,
      state: i < doneCount ? ("done" as const) : ("todo" as const),
    }));
  }
  if (stage === "plan") {
    return Array.from({ length: totalCount }, (_, i) => ({
      id: String(i + 1),
      name: DEFAULT_NAMES[i] ?? `Task ${i + 1}`,
      state: "todo" as const,
    }));
  }
  if (stage === "review") {
    return Array.from({ length: totalCount }, (_, i) => ({
      id: String(i + 1),
      name: DEFAULT_NAMES[i] ?? `Task ${i + 1}`,
      state: "done" as const,
    }));
  }
  return Array.from({ length: totalCount }, (_, i) => {
    const id = String(i + 1);
    const name = DEFAULT_NAMES[i] ?? `Task ${id}`;
    if (i < doneCount) return { id, name, state: "done" as const };
    if (i === doneCount) return { id, name, state: "fixing" as const, round: "1/2", phase: { step: "fixing", round: "1/2" } };
    return { id, name, state: "todo" as const };
  });
}

export function work(overrides: Partial<Work> = {}): Work {
  const stage =
    overrides.stage ??
    (overrides.tasks !== undefined &&
    overrides.tasks.length > 0 &&
    overrides.tasks.every((t) => t.state === "done")
      ? "review"
      : overrides.total !== undefined && overrides.done !== undefined && overrides.total > 0 && overrides.done === overrides.total
        ? "review"
        : "tasks");

  const total =
    overrides.total ??
    (overrides.tasks !== undefined
      ? overrides.tasks.length
      : overrides.recorded !== undefined
        ? overrides.recorded.total
        : stage === "spec"
          ? 0
          : 8);

  const done =
    overrides.done ??
    (overrides.tasks !== undefined
      ? overrides.tasks.filter((t) => t.state === "done").length
      : overrides.recorded !== undefined
        ? overrides.recorded.done
        : stage === "done" || stage === "review"
          ? total
          : stage === "plan" || stage === "spec"
            ? 0
            : Math.min(4, Math.max(0, total - 1)));

  const tasks =
    overrides.tasks ??
    (overrides.recorded !== undefined ? [] : defaultTasks(stage, done, total));

  const live = tasks.find((t) => t.state === "active" || t.state === "fixing" || t.state === "blocked");
  const firstTodo = tasks.find((t) => t.state === "todo");
  const current = overrides.current ?? (live ?? firstTodo)?.id;

  return {
    name: "2026-12-05-rex-superpowers-tracker",
    worktree: "/repo",
    branch: "fix/lig-alias-rex",
    stage,
    tasks,
    ...(current === undefined ? {} : { current }),
    done,
    total,
    rulings: 0,
    minors: 0,
    fixes: 0,
    unknown: 0,
    changedAt: Date.parse("2026-12-07T12:00:00Z") - 2 * 60_000,
    ...overrides,
  };
}

export function view(top?: Work, overrides: Partial<View> = {}): View {
  return {
    repo: "dots",
    ...(top === undefined ? {} : { top }),
    other: [],
    ...overrides,
  };
}
