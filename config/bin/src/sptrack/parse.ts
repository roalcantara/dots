// Plan and ledger text -> facts. Pure: no I/O.
//
// A port of shaiu/herdr-plan-progress `mods/plan-progress/parse.js`, widened with grouped task ids
// and journal words. The original's MIT notice follows.
//
// MIT License
//
// Copyright (c) 2026 Shai Ungar
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

import { clean } from "./text";

export type TaskState = "done" | "active" | "fixing" | "blocked" | "todo";

export type Phase = { step: "implementing" | "review" | "fixing" | "re-review"; round?: string };

export type PlanTask = { id: string; name: string; line: number; steps: number; ticked: number };

export type PlanFacts = { tasks: PlanTask[]; spec?: string };

/** `round` looks like `"2/5"`; `line` is the raw ledger line it came from. */
export type TaskFact = { state: Exclude<TaskState, "todo">; round?: string; phase?: Phase; line: string };

export type LedgerFacts = {
  plan?: string;
  tasks: Record<string, TaskFact>;
  rulings: number;
  minors: number;
  fixes: number;
  unknown: number;
  review?: { critical: number; important: number; minor: number; fixed: number; lastFix?: string };
};

// A task id: `12`, `A1`, `N3`, `4b`, kept as written.
const ID = "([A-Za-z]{0,3}\\d+[a-z]?)";
const ID_RE = new RegExp(`^${ID}$`);

const TASK_HEADING_RE = new RegExp(`^(#{2,4})\\s+Task\\s+${ID}\\s*:\\s*(.+?)\\s*$`);
const ANY_HEADING_RE = /^(#{1,6})\s+/;
const BOX_RE = /^\s*[-*+]\s+\[([ xX])\]\s/;
const FENCE_RE = /^\s*(`{3,}|~{3,})/;

/** `### Task <id>: <name>` headings (levels 2-4), their step boxes, plus the plan's linked spec. */
export function parsePlan(text: string): PlanFacts {
  const tasks: PlanTask[] = [];
  const seen = new Set<string>();
  let spec: string | undefined;
  let current: PlanTask | undefined;
  let currentLevel = 0;
  let fence: { ch: string; len: number } | undefined;

  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string;
    const fenceMatch = FENCE_RE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1] as string;
      if (!fence) {
        fence = { ch: marker[0] as string, len: marker.length };
      } else if (marker[0] === fence.ch && marker.length >= fence.len && line.trim() === marker) {
        fence = undefined;
      }
      continue;
    }
    if (fence) continue;

    const heading = TASK_HEADING_RE.exec(line);
    if (heading) {
      const level = (heading[1] as string).length;
      const id = heading[2] as string;
      if (!seen.has(id)) {
        seen.add(id);
        const task: PlanTask = { id, name: heading[3] ?? "", line: i + 1, steps: 0, ticked: 0 };
        tasks.push(task);
        current = task;
        currentLevel = level;
      } else {
        current = undefined;
        currentLevel = 0;
      }
      continue;
    }

    const anyHeading = ANY_HEADING_RE.exec(line);
    if (anyHeading) {
      if (current && (anyHeading[1] as string).length <= currentLevel) {
        current = undefined;
        currentLevel = 0;
      }
      continue;
    }

    if (current) {
      const box = BOX_RE.exec(line);
      if (box) {
        current.steps++;
        if (box[1] !== " ") current.ticked++;
      }
    }

    if (spec === undefined) {
      const rest = /^\s*\*\*Spec:\*\*\s*(.+?)\s*$/i.exec(line)?.[1] ?? /^\s*spec:\s*(.+?)\s*$/i.exec(line)?.[1];
      if (rest) spec = specName(rest);
    }
  }

  return spec === undefined ? { tasks } : { tasks, spec };
}

/** The path a spec line points at, reduced to a base name with no `.md`. */
function specName(rest: string): string {
  const target = /\]\(([^)\s]+)\)/.exec(rest)?.[1] ?? /`([^`]+)`/.exec(rest)?.[1] ?? rest.split(/\s+/)[0] ?? "";
  const base = target.split(/[/\\]/).pop() ?? "";
  return base.replace(/\.md$/i, "");
}

function baseName(path: string): string {
  const base = path.trim().split(/[/\\]/).pop() ?? "";
  return base.replace(/\.md$/i, "");
}

function expandIds(spec: string): string[] {
  const ids: string[] = [];
  for (const part of spec.split(/\s*,\s*/)) {
    const range = /^([A-Za-z]{0,3}\d+)\s*[-–—]\s*([A-Za-z]{0,3}\d+)$/.exec(part);
    if (range) {
      // a range shares its letter prefix (A1-A3); suffixed ids (4a-4c) are not unfolded
      const from = prefixed(range[1] as string);
      const to = prefixed(range[2] as string);
      if (from && to && from.prefix === to.prefix && to.n >= from.n && to.n - from.n < 100) {
        for (let n = from.n; n <= to.n; n++) ids.push(`${from.prefix}${n}`);
      }
      continue;
    }
    for (const single of part.split(/\s*\+\s*/)) {
      if (ID_RE.test(single)) ids.push(single);
    }
  }
  return ids;
}

function prefixed(id: string): { prefix: string; n: number } | undefined {
  const m = /^([A-Za-z]{0,3})(\d+)$/.exec(id);
  return m ? { prefix: m[1] as string, n: Number(m[2]) } : undefined;
}

type Classification =
  | { kind: "status"; state: Exclude<TaskState, "todo">; round?: string; phase?: Phase }
  | { kind: "journal" }
  | { kind: "unknown" };

/** Classify the text after `Task N:`; anything not understood is unknown, never guessed. */
function classifyTaskLine(rest: string): Classification {
  const t = rest.trim();
  if (/^complete\b/i.test(t)) return { kind: "status", state: "done" };

  const fix = /^fix round\s+(\d+)(?:\s*\/\s*(\d+))?/i.exec(t);
  if (fix) {
    const round = fix[2] === undefined ? (fix[1] as string) : `${fix[1]}/${fix[2]}`;
    return { kind: "status", state: "fixing", round, phase: { step: "fixing", round } };
  }

  if (/^implementer\b/i.test(t)) {
    if (/\b(NEEDS_CONTEXT|BLOCKED)\b/.test(t)) return { kind: "status", state: "blocked" };
    if (/\bDONE(_WITH_CONCERNS)?\b/.test(t)) return { kind: "status", state: "active", phase: { step: "review" } };
    return { kind: "unknown" };
  }

  if (/^(BLOCKED|NEEDS_CONTEXT)\b/.test(t)) return { kind: "status", state: "blocked" };
  if (/^(re-?)?dispatched\b/i.test(t)) return { kind: "status", state: "active", phase: { step: "implementing" } };
  const rev = /^(re-?)?review\b/i.exec(t);
  if (rev) return { kind: "status", state: "active", phase: { step: rev[1] ? "re-review" : "review" } };
  // journal words carry no state change
  if (/^(minor|note|parked|ruling|released|base)\b/i.test(t)) return { kind: "journal" };
  return { kind: "unknown" };
}

const FINAL_REVIEW_RE = /^Final review\b[^:]*:.*?\bCritical\s+(\d+)\s*,\s*Important\s+(\d+)\s*,\s*Minor\s+(\d+)/i;
const FINAL_FIXED_RE = /^Final:\s*fixed\b(.*)$/i;

/** Markdown structure and blank lines carry no progress. */
function isStructure(line: string): boolean {
  return line === "" || line.startsWith("#") || line.startsWith("|") || /^-{3,}$/.test(line);
}

export function parseLedger(text: string): LedgerFacts {
  const facts: LedgerFacts = { tasks: {}, rulings: 0, minors: 0, fixes: 0, unknown: 0 };

  for (const raw of text.split(/\r?\n/)) {
    const header = /^#\s*SDD ledger\s*[-–—]\s*plan:\s*(.+?)\s*$/i.exec(raw.trim());
    if (header && facts.plan === undefined) {
      facts.plan = baseName(header[1] as string);
      continue;
    }

    const line = raw.trim().replace(/^[-*+]\s+/, "");
    if (isStructure(line)) continue;

    facts.rulings += countMatches(line, /\bRuling\b[^:]{0,40}:/gi);
    facts.minors += countMatches(line, /minor\s*\(deferred\)/gi);

    const review = FINAL_REVIEW_RE.exec(line);
    if (review) {
      facts.review = {
        critical: Number(review[1]),
        important: Number(review[2]),
        minor: Number(review[3]),
        fixed: 0,
      };
      continue;
    }

    const fixed = FINAL_FIXED_RE.exec(line);
    if (fixed) {
      if (facts.review) {
        facts.review.fixed++;
        const rest = fixed[1] ?? "";
        const dash = rest.indexOf("—");
        const lastFix = clean(dash >= 0 ? rest.slice(dash + 1) : rest).trim();
        if (lastFix) facts.review.lastFix = lastFix;
        else delete facts.review.lastFix;
      }
      continue;
    }

    const task = /^Tasks?\s+(.+?)\s*:\s*(.*)$/i.exec(line);
    if (task) {
      const ids = expandIds(task[1] as string);
      if (ids.length === 0) {
        facts.unknown++;
        continue;
      }
      const ev = classifyTaskLine(task[2] ?? "");
      if (ev.kind === "status") {
        if (ev.state === "fixing") facts.fixes++;
        for (const id of ids) {
          // done is final: nothing later undoes it
          const prev = facts.tasks[id];
          if (prev?.state === "done") continue;
          const phase = ev.phase ?? (ev.state === "blocked" ? prev?.phase : undefined);
          const next: TaskFact = { state: ev.state, line };
          if (ev.round !== undefined) next.round = ev.round;
          if (phase !== undefined) next.phase = phase;
          facts.tasks[id] = next;
        }
      } else if (ev.kind === "unknown") {
        facts.unknown++;
      }
      continue;
    }

    // other prose (Pre-flight:, Base:, Final:, Ruling:) is journal: only task lines can be not understood
  }

  return facts;
}

function countMatches(text: string, re: RegExp): number {
  let n = 0;
  for (const _ of text.matchAll(re)) n++;
  return n;
}
