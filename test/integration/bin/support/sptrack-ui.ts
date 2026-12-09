import type { Grid, Screen } from "../../../../config/bin/src/sptrack/layout";
import type { Measure } from "../../../../config/bin/src/sptrack/measure";
import type { PlanMark, Task, View, Work } from "../../../../config/bin/src/sptrack/repo";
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
  "Dependencies, assets and install",
  "Final review facts and phase",
  "Phase, review and saved verdict",
  "The eight looks",
  "Measuring, cutting and Markdown",
  "Layout — status, state, compact",
  "Layout — task card and folding",
  "Kitty encoding and cached chrome",
  "Input tokenizer and output queue",
  "The live loop",
  "Pane width, docs and the live check",
];

export function makeTask(
  id: string,
  name: string,
  opts: Partial<Omit<Task, "id" | "name">> = {},
): Task {
  const steps = opts.steps ?? 5;
  const ticked = opts.ticked ?? 0;
  const plan: PlanMark =
    opts.plan ?? (steps > 0 && ticked === steps ? "ticked" : ticked > 0 ? "partial" : "open");
  return {
    id,
    name,
    line: opts.line ?? Number(id) * 10,
    steps,
    ticked,
    plan,
    ...(opts.log === undefined ? {} : { log: opts.log }),
    ...(opts.phase === undefined ? {} : { phase: opts.phase }),
    ...(opts.blockedText === undefined ? {} : { blockedText: opts.blockedText }),
  };
}

export function makeTasks(
  total: number,
  tickedCount: number,
  opts: { stepsPerTask?: number; partial?: number; logDone?: number; logActive?: string } = {},
): Task[] {
  const s = opts.stepsPerTask ?? 5;
  return Array.from({ length: total }, (_, i) => {
    const id = String(i + 1);
    const name = DEFAULT_NAMES[i] ?? `Task ${id}`;
    const ticked = i < tickedCount ? s : i === tickedCount && opts.partial ? opts.partial : 0;
    const log =
      opts.logDone !== undefined && i < opts.logDone
        ? ("done" as const)
        : opts.logActive === id
          ? ("active" as const)
          : undefined;
    return makeTask(id, name, {
      line: (i + 1) * 10,
      steps: s,
      ticked,
      ...(log === undefined ? {} : { log }),
      ...(opts.logActive === id ? { phase: { step: "implementing" as const } } : {}),
    });
  });
}

export function work(overrides: Partial<Work> = {}): Work {
  const kind = overrides.kind ?? "plan";
  const tasks =
    overrides.tasks ?? (kind === "spec" ? [] : makeTasks(8, 4, { partial: 2, logDone: 4, logActive: "5" }));
  const tasksTicked = overrides.tasksTicked ?? tasks.filter((t) => t.plan === "ticked").length;
  const steps = overrides.steps ?? tasks.reduce((sum, t) => sum + t.steps, 0);
  const stepsTicked = overrides.stepsTicked ?? tasks.reduce((sum, t) => sum + t.ticked, 0);
  const current =
    "current" in overrides ? overrides.current : tasks.find((t) => t.plan !== "ticked")?.id;
  const changedAt = overrides.changedAt ?? Date.parse("2026-12-07T12:00:00Z") - 2 * 60_000;
  const name = overrides.name ?? "2026-12-07-sptrack-ui";

  return {
    name,
    file: overrides.file ?? `/repo/docs/superpowers/plans/${name}.md`,
    worktree: "/repo",
    branch: "fix/lig-alias-rex",
    merged: false,
    tasks,
    ...(current === undefined ? {} : { current }),
    tasksTicked,
    steps,
    stepsTicked,
    changedAt,
    kind,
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
