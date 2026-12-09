// THROWAWAY prototype: the Stitch concept at full fidelity in a terminal pane, all eight states, any pane width.
// One Kitty image (SVG -> resvg -> PNG, z=-1) draws every surface, border, icon and every FIXED word in Stitch's own
// fonts (Inter, Cascadia) and palette. Only dynamic text (plan, branch, age, task names, now/next lines, the agent's
// question) is terminal text, on the rows the layout snaps it to. Every text is cut to its container.
// The cards fill the pane's width; below MIN_W the compact card replaces them. The spinner is a separate small image.
// Keys: 1–8 the states · 0 long names on/off · q quit.      Run:  bun hifi.ts   (in Rex and in Ghostty)
// Offline: HIFI_OFFLINE=cw,ch,cols,rows bun hifi.ts   renders every state to out/ as the terminal would compose it.
import { Resvg } from "@resvg/resvg-js";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";

const HERE = import.meta.dir, ASSETS = HERE; // symbols/ committed; fonts/ downloaded (see README.md)
const term = (process.env.TERM_PROGRAM ?? process.env.TERM ?? "unknown").replace(/\W+/g, "_");
const LOG = `${HERE}/hifi-${term}.log`; writeFileSync(LOG, `terminal ${term}\n`);
const log = (s: string) => appendFileSync(LOG, s + "\n");

// ---- Stitch tokens (docs/design/sptrack/stitch_01/rex_superpowers_tracker_tui_design_system.md) ----
const C = {
  canvas: "#0A0D14", surface: "#111520", raised: "#181D2B", well: "#0B0E16", border: "#262D3F",
  text: "#E6EDF3", wellText: "#C9D1D9", muted: "#8B949E", accent: "#56D4DD", heading: "#79C0FF",
  done: "#3FB950", waiting: "#E3B341", error: "#F85149",
  tintDone: "#12261E", tintWaiting: "#261F10", tintAccent: "#10242B",
};
const INTER = "Inter", MONO = "CaskaydiaMono Nerd Font";
const FONT_FILES = [
  `${ASSETS}/fonts/Inter-Regular.ttf`, `${ASSETS}/fonts/Inter-SemiBold.ttf`, `${ASSETS}/fonts/Inter-Bold.ttf`,
  `${process.env.HOME}/Library/Fonts/CaskaydiaMonoNerdFont-Regular.ttf`,
  `${process.env.HOME}/Library/Fonts/CaskaydiaMonoNerdFont-SemiBold.ttf`,
  `${process.env.HOME}/Library/Fonts/CaskaydiaMonoNerdFont-Bold.ttf`,
];
const RESVG = { font: { loadSystemFonts: false, fontFiles: FONT_FILES, defaultFontFamily: INTER } };
type Font = { family: string; size: number; weight: number; ls?: number };
const T = {
  display: { family: MONO, size: 28, weight: 700, ls: -0.5 }, headline: { family: INTER, size: 18, weight: 600, ls: -0.2 },
  title: { family: INTER, size: 14, weight: 600 }, body: { family: INTER, size: 13, weight: 400 },
  bodySm: { family: INTER, size: 12, weight: 400 }, label: { family: INTER, size: 11, weight: 600, ls: 0.4 },
  monoSm: { family: MONO, size: 11, weight: 400 },
} satisfies Record<string, Font>;
// Below this card width (css px) the full layout does not fit: the compact card replaces it.
const MIN_W = 300;

// Material Symbols (Stitch's icon family, viewBox 0 -960 960 960); mdi_* from Material Design Icons (0 0 24 24)
const iconPath = (name: string, fill: 0 | 1) =>
  readFileSync(`${ASSETS}/symbols/${name.startsWith("mdi_") ? name : `${name}_${fill}`}.svg`, "utf8").match(/<path d="([^"]+)"/)![1];

// ---- terminal plumbing ----
const E = "\x1b", out = (s: string) => process.stdout.write(s);
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(";");
const OFF = process.env.HIFI_OFFLINE?.split(",").map(Number); // cw,ch,cols,rows: render PNGs only
if (!OFF) { process.stdin.setRawMode(true); process.stdin.resume(); }
let inbuf = ""; const keys: ((k: string) => void)[] = [];
process.stdin.on("data", (d) => { const s = d.toString("latin1"); inbuf += s; keys.forEach((f) => f(s)); });
async function ask(q: string, until: RegExp, ms = 800) {
  inbuf = ""; out(q); const t0 = Date.now();
  while (Date.now() - t0 < ms && !until.test(inbuf)) await Bun.sleep(10);
  return inbuf;
}
const m = OFF ? ["", String(OFF[1]), String(OFF[0])] : (await ask(`${E}[16t`, /\[6;\d+;\d+t/)).match(/\[6;(\d+);(\d+)t/);
if (!m) { console.error("no cell size reply"); process.exit(1); }
const ch = Number(m[1]), cw = Number(m[2]);
// Scale: one terminal cell is one Cascadia advance at Stitch's 13px mono size, so terminal text matches mono-md.
const s = cw / (13 * 0.586);
log(`cell ${cw}x${ch}px · scale ${s.toFixed(3)} css->device`);

// ---- text drawn in the image: measuring (cached) and fitting ----
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const fontAttrs = (f: Font) => `font-family="${f.family}" font-size="${f.size}" font-weight="${f.weight}"${f.ls ? ` letter-spacing="${f.ls}"` : ""}`;
const widths = new Map<string, number>();
function measure(text: string, f: Font) {
  const k = `${text}|${f.family}|${f.size}|${f.weight}|${f.ls ?? 0}`;
  if (!widths.has(k)) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="3000" height="100"><text x="0" y="50" ${fontAttrs(f)}>${esc(text)}</text></svg>`;
    widths.set(k, new Resvg(svg, RESVG).getBBox()?.width ?? text.length * f.size * 0.6);
  }
  return widths.get(k)!;
}
// Every text is cut to its container: image text by measured width, terminal text by columns, with an ellipsis.
function fitPx(t: string, f: Font, maxW: number) {
  if (measure(t, f) <= maxW) return t;
  const g = [...t]; let lo = 0, hi = g.length;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (measure(g.slice(0, mid).join("").trimEnd() + "…", f) <= maxW) lo = mid; else hi = mid - 1; }
  return lo === 0 ? "" : g.slice(0, lo).join("").trimEnd() + "…";
}
type Span = { t: string; c: string; b?: boolean };
function fitCols(spans: Span[], max: number): Span[] {
  const total = spans.reduce((n, p) => n + [...p.t].length, 0);
  if (total <= max) return spans;
  if (max <= 0) return [];
  const res: Span[] = []; let left = max - 1;
  for (const p of spans) { const g = [...p.t]; if (left <= 0) break; res.push({ ...p, t: g.slice(0, left).join("") }); left -= Math.min(left, g.length); }
  if (!res.length) res.push({ ...spans[0], t: "" });
  res[res.length - 1].t = res[res.length - 1].t.trimEnd() + "…";
  return res;
}
// Word wrap to columns, at most maxLines (the last one cut with an ellipsis).
function wrapCols(text: string, width: number, maxLines: number): string[] {
  const lines: string[] = []; let cur = "";
  for (const w of text.split(/\s+/)) {
    if (!cur) cur = w; else if ([...cur].length + 1 + [...w].length <= width) cur += " " + w; else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) { const keep = lines.slice(0, maxLines); keep[maxLines - 1] = fitCols([{ t: keep[maxLines - 1] + " " + lines[maxLines], c: "" }], width)[0].t; return keep; }
  return lines.map((l) => fitCols([{ t: l, c: "" }], width)[0]?.t ?? "");
}

// ---- the states: Stitch's look (docs/design/sptrack/stitch_01/*/code.html), the data's words ----
type Row = { icon: string; fill?: 0 | 1; spin?: boolean; tone: string; name: string; nameTone: string; bold?: boolean;
  label: string; labelTone: string; chip?: boolean; tint?: string; well?: Span[][] };
type Extra = { bg: string; stroke: string; icon: string; fill?: 0 | 1; spin?: boolean; title: string; tone: string; right?: string;
  body?: string; question?: string; wellImage?: string; wellLines?: Span[][] };
type State = { key: string; age: string; stroke: string;
  pill: { icon: string; fill?: 0 | 1; text: string; tone: string; bg: string; stroke: string };
  headline: string; headTone: string; sub: string; count: string; countTone: string;
  pct: number; pctLabel: string; pctTone: string; trackTone: string;
  stage: number; cur: { bg: string; stroke: string; tone: string; icon: string; fill?: 0 | 1 };
  extra?: Extra; tasksTitle: string; summary: string; summaryTone: string; rows: Row[] };

const NAMES = ["Parser", "Text safety and width", "Repo model, stages and seen memory", "Agent state from Rex",
  "Theme and renderer", "The sptrack command", "The ⌥⌘S Rex action, and a live check", "Quality gate"];
const LONG_NAMES: Record<number, string> = {
  0: "Parser for grouped ids like 3+4 and ranges like 2-4 in the ledger",
  2: "Repo model, stages and the seen memory across every worktree",
  4: "Migrate the session store to a write-ahead log without losing in-flight uploads",
};
const now = (verb: string, what: string): Span[] => [{ t: `▸ ${verb}: `, c: C.wellText }, { t: what, c: C.wellText, b: true }];
const nxt = (what: string): Span[] => [{ t: `· next: ${what}`, c: C.muted }];
const doneRow = (i: number): Row => ({ icon: "check_circle", fill: 1, tone: C.done, name: `${i + 1}. ${NAMES[i]}`, nameTone: C.text, label: "done", labelTone: C.done });
const openRow = (i: number, label = "open"): Row => ({ icon: "radio_button_unchecked", tone: C.muted, name: `${i + 1}. ${NAMES[i]}`, nameTone: C.muted, label, labelTone: C.muted });
const nextChip = (i: number): Row => ({ icon: "radio_button_unchecked", tone: C.text, name: `${i + 1}. ${NAMES[i]}`, nameTone: C.text, label: "next", labelTone: C.accent, chip: true });
const done4 = [0, 1, 2, 3].map(doneRow);
const pillAccent = { tone: C.accent, bg: C.tintAccent, stroke: C.border }, pillWaiting = { tone: C.waiting, bg: C.tintWaiting, stroke: C.waiting };
const curAccent = { bg: C.raised, stroke: C.border, tone: C.accent, icon: "play_arrow", fill: 1 as const };
const curWaiting = (icon: string, fill: 0 | 1 = 0) => ({ bg: C.tintWaiting, stroke: C.waiting, tone: C.waiting, icon, fill });

// The eight states. Look from Stitch; every word follows from a file or the agent's status (design § States).
const STATES: State[] = [
  { key: "spec", age: "updated 1m ago", stroke: C.border, pill: { icon: "edit_note", text: "SPEC · WRITTEN", ...pillAccent },
    headline: "Spec written · no plan yet", headTone: C.text, sub: "Next: write the implementation plan", count: "0/0", countTone: C.muted,
    pct: 0, pctLabel: "no plan", pctTone: C.muted, trackTone: C.accent, stage: 0, cur: curAccent,
    tasksTitle: "Phase checklist", summary: "spec written", summaryTone: C.accent, rows: [
      { icon: "check_circle", fill: 1, tone: C.done, name: "Specification", nameTone: C.text, label: "written", labelTone: C.done },
      { icon: "radio_button_unchecked", tone: C.text, name: "Implementation plan", nameTone: C.text, label: "next", labelTone: C.accent, chip: true },
      { icon: "radio_button_unchecked", tone: C.muted, name: "Tasks", nameTone: C.muted, label: "after the plan", labelTone: C.muted }] },
  { key: "ready", age: "updated 1m ago", stroke: C.border, pill: { icon: "stop_circle", text: "READY · NOT STARTED", tone: C.muted, bg: C.raised, stroke: C.border },
    headline: "8 tasks planned · not started", headTone: C.text, sub: "Next: Task 1 · Parser", count: "0/8", countTone: C.text,
    pct: 0, pctLabel: "0%", pctTone: C.muted, trackTone: C.accent, stage: 2, cur: { bg: C.raised, stroke: C.border, tone: C.text, icon: "radio_button_unchecked" },
    tasksTitle: "Tasks", summary: "8 open", summaryTone: C.muted, rows: [nextChip(0), ...[1, 2, 3, 4, 5, 6, 7].map((i) => openRow(i))] },
  { key: "running", age: "updated 2m ago", stroke: C.border, pill: { icon: "progress_activity", text: "RUNNING · TASK 5", ...pillAccent },
    headline: "Fix round 1/2", headTone: C.text, sub: "Next: re-review · then Task 6", count: "4/8", countTone: C.accent,
    pct: 0.5, pctLabel: "50%", pctTone: C.accent, trackTone: C.accent, stage: 2, cur: curAccent,
    tasksTitle: "Tasks", summary: "4 done · 1 running", summaryTone: C.done, rows: [...done4,
      { icon: "progress_activity", spin: true, tone: C.accent, name: `5. ${NAMES[4]}`, nameTone: C.accent, bold: true, label: "running", labelTone: C.accent, tint: C.tintAccent, well: [now("now", "fix round 1/2"), nxt("re-review")] },
      nextChip(5), openRow(6), openRow(7)] },
  { key: "needs you", age: "updated 2m ago", stroke: C.waiting, pill: { icon: "warning", fill: 1, text: "NEEDS YOU · TASK 5", ...pillWaiting },
    headline: "Task 5 is waiting on you", headTone: C.waiting, sub: "Next: your answer, then Task 5 goes on", count: "4/8", countTone: C.waiting,
    pct: 0.5, pctLabel: "50%", pctTone: C.waiting, trackTone: C.waiting, stage: 2, cur: curWaiting("warning", 1),
    extra: { bg: C.tintWaiting, stroke: C.waiting, icon: "error", fill: 1, title: "Needs you · Task 5 asks", tone: C.waiting,
      question: "Which width should the column take when Autobalance Splits is on? Rex ignores the ratio there.",
      wellImage: "▸ Answer in the agent's pane" },
    tasksTitle: "Tasks", summary: "4 done · 1 blocked", summaryTone: C.waiting, rows: [...done4,
      { icon: "warning", fill: 1, tone: C.waiting, name: `5. ${NAMES[4]}`, nameTone: C.waiting, bold: true, label: "blocked", labelTone: C.waiting, tint: C.tintWaiting },
      openRow(5, "next"), openRow(6), openRow(7)] },
  { key: "quiet", age: "updated 15m ago", stroke: C.waiting, pill: { icon: "pause_circle", fill: 1, text: "QUIET · 15M", ...pillWaiting },
    headline: "No change for 15 minutes", headTone: C.waiting, sub: "Last: Task 5 · fix round 1/2", count: "4/8", countTone: C.waiting,
    pct: 0.5, pctLabel: "50%", pctTone: C.waiting, trackTone: C.waiting, stage: 2, cur: curWaiting("pause_circle", 1),
    tasksTitle: "Tasks", summary: "4 done · 1 quiet", summaryTone: C.waiting, rows: [...done4,
      { icon: "pause_circle", fill: 1, tone: C.waiting, name: `5. ${NAMES[4]}`, nameTone: C.waiting, bold: true, label: "quiet · 15m", labelTone: C.waiting, tint: C.tintWaiting, well: [now("last", "fix round 1/2"), nxt("re-review")] },
      openRow(5, "next"), openRow(6), openRow(7)] },
  { key: "review", age: "updated 1m ago", stroke: C.border, pill: { icon: "fact_check", text: "REVIEW · FINAL", ...pillAccent },
    headline: "All 8 tasks done · final review", headTone: C.text, sub: "Next: the review's findings", count: "8/8", countTone: C.done,
    pct: 1, pctLabel: "100%", pctTone: C.done, trackTone: C.done, stage: 3, cur: curAccent,
    extra: { bg: C.tintAccent, stroke: C.border, icon: "progress_activity", spin: true, title: "Final review", tone: C.accent, right: "running",
      wellLines: [now("now", "final review of the whole branch"), nxt("findings, then fixes")] },
    tasksTitle: "Tasks", summary: "8 done", summaryTone: C.done, rows: [0, 1, 2, 3, 4, 5, 6, 7].map(doneRow) },
  { key: "rework", age: "updated 1m ago", stroke: C.waiting, pill: { icon: "replay", text: "REWORK · FINAL REVIEW", ...pillWaiting },
    headline: "Final review found 5 issues", headTone: C.text, sub: "Next: fix them, then finish the branch", count: "8/8", countTone: C.waiting,
    pct: 1, pctLabel: "100%", pctTone: C.waiting, trackTone: C.waiting, stage: 3, cur: curWaiting("replay"),
    extra: { bg: C.tintWaiting, stroke: C.waiting, icon: "replay", title: "Final review · 1 critical · 4 important", tone: C.waiting, right: "3 fixed",
      wellLines: [now("last fix", "single concurrency group for PR and main"), nxt("the remaining findings")] },
    tasksTitle: "Tasks", summary: "8 done", summaryTone: C.done, rows: [0, 1, 2, 3, 4, 5, 6, 7].map(doneRow) },
  { key: "done", age: "closed just now", stroke: C.done, pill: { icon: "check_circle", fill: 1, text: "DONE · COMPLETE", tone: C.done, bg: C.tintDone, stroke: C.done },
    headline: "All 8 tasks done · reviewed", headTone: C.done, sub: "The ledger closed just now", count: "8/8", countTone: C.done,
    pct: 1, pctLabel: "100%", pctTone: C.done, trackTone: C.done, stage: 4, cur: { bg: C.tintDone, stroke: C.done, tone: C.done, icon: "check_circle", fill: 1 },
    extra: { bg: C.tintDone, stroke: C.done, icon: "verified", fill: 1, title: "VERDICT · PASS", tone: C.done, right: "5 fixed",
      body: "Final review: 1 critical, 4 important, 10 minor.", wellImage: "▸ Next: open the pull request" },
    tasksTitle: "Tasks", summary: "8 done", summaryTone: C.done, rows: [0, 1, 2, 3, 4, 5, 6, 7].map(doneRow) },
];

let LONG = false;
const PLAN = () => LONG ? "2026-12-05-session-store-write-ahead-log-migration-and-upload-retry" : "rex-superpowers-tracker";
const BRANCH = () => LONG ? "feat/session-store-wal-migration-with-a-very-long-branch-name" : "fix/lig-alias-rex";
function withLong(st: State): State {
  if (!LONG) return st;
  const rows = st.rows.map((r) => {
    const i = Number(r.name.match(/^(\d+)\./)?.[1]) - 1;
    const name = LONG_NAMES[i] ? `${i + 1}. ${LONG_NAMES[i]}` : r.name;
    const well = r.well?.map((l, k) => k === 0 ? [l[0], { ...l[1], t: l[1].t + ": recompute the split-width ratio from the pane's real cell size" }] : l);
    return { ...r, name, well };
  });
  return { ...st, rows, headline: st.headline + " after the reviewer asked for a different split-width ratio",
    extra: st.extra?.question ? { ...st.extra, question: st.extra.question + " Should the ratio come from the pane's real cell size, from the window's width, or from a fixed number of columns that the user sets in the Rex config?" } : st.extra };
}

// ---- the layout: SVG in css px; terminal text snapped to rows ----
type Line = { row: number; col: number; spans: Span[] };
type Screen = { svg: string[]; lines: Line[]; spinner?: { cx: number; cy: number; size: number; color: string }; height: number };
let cols = OFF ? OFF[2] : process.stdout.columns, rows = OFF ? OFF[3] : process.stdout.rows;

function layout(st0: State): Screen {
  const st = withLong(st0);
  const S: Screen = { svg: [], lines: [], height: 0 };
  const rowH = ch / s, colW = cw / s;                                   // one cell, in css px
  const rowOf = (y: number) => Math.ceil(y / rowH - 1e-6), rowTop = (r: number) => r * rowH;
  const colOf = (x: number) => Math.round(x / colW), colX = (c: number) => c * colW;
  // The cards fill the pane: 16px margins, 8px when the pane is narrow.
  const paneW = cols * colW, margin = paneW < MIN_W + 32 ? 8 : 16;
  const x0 = margin, x1 = paneW - margin, inner = x1 - 16 - (x0 + 16), compact = x1 - x0 < MIN_W;
  const add = (x: string) => S.svg.push(x);
  const text = (x: number, cy: number, t: string, f: Font, fill: string, anchor = "start", maxW = Infinity) =>
    add(`<text x="${x}" y="${cy + f.size * 0.36}" ${fontAttrs(f)} fill="${fill}" text-anchor="${anchor}">${esc(fitPx(t, f, maxW))}</text>`);
  const icon = (name: string, fill: 0 | 1 | undefined, x: number, cy: number, size: number, color: string) => name.startsWith("mdi_")
    ? add(`<g transform="translate(${x} ${cy - size / 2}) scale(${size / 24})"><path d="${iconPath(name, 0)}" fill="${color}"/></g>`)
    : add(`<g transform="translate(${x} ${cy + size / 2}) scale(${size / 960})"><path d="${iconPath(name, fill ?? 0)}" fill="${color}"/></g>`);
  const rect = (x: number, y: number, w: number, h: number, r: number, fill: string, stroke?: string) =>
    add(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${w - 1}" height="${h - 1}" rx="${r}" fill="${fill}"${stroke ? ` stroke="${stroke}" stroke-width="1"` : ""}/>`);
  const band = (y: number, h: number, fill: string) => add(`<rect x="${x0}" y="${y}" width="${x1 - x0}" height="${h}" fill="${fill}"/>`);
  const hline = (y: number) => add(`<rect x="${x0}" y="${y - 0.5}" width="${x1 - x0}" height="1" fill="${C.border}"/>`);
  const padRow = (y: number, minPad: number) => { const row = rowOf(y + minPad); return { row, pad: rowTop(row) - y }; };
  const termLine = (row: number, x: number, spans0: Span[], maxRight = x1 - 16, right = false) => {
    const col0 = colOf(x), spans = right ? spans0 : fitCols(spans0, Math.floor(maxRight / colW) - col0);
    const len = spans.reduce((n, p) => n + [...p.t].length, 0), col = right ? col0 - len : col0;
    if (spans.length) S.lines.push({ row, col, spans });
    return { col, cy: rowTop(row) + rowH / 2, bottom: rowTop(row) + rowH };
  };
  // A card: its height is known only after its body, so the body is drawn first, then wrapped (fill, clip, border).
  const card = (top: number, body: () => number, fill: string, stroke: string) => {
    const mark = S.svg.length, bottom = body(), drawn = S.svg.splice(mark), id = `c${S.svg.length}`;
    add(`<clipPath id="${id}"><rect x="${x0}" y="${top}" width="${x1 - x0}" height="${bottom - top}" rx="12"/></clipPath>`);
    add(`<g clip-path="url(#${id})">`); band(top, bottom - top, fill); S.svg.push(...drawn); add(`</g>`);
    rect(x0, top, x1 - x0, bottom - top, 12, "none", stroke);
    return bottom;
  };
  const P = Math.max(2, Math.ceil((rowH + 16) / rowH)), pad = (P - 1) * rowH / 2;   // task row pitch, in rows
  add(`<rect width="100%" height="100%" fill="${C.canvas}"/>`);

  // The header: the plan, the age at the right (hidden when there is no room), the branch under it.
  const header = (top: number) => {
    const hp = padRow(top, 10), nameX = x0 + 16 + 16 + 8;
    const ageCols = [...st.age].length, room = Math.floor((x1 - 16) / colW) - colOf(nameX);
    const showAge = room - ageCols - 2 >= 12;
    const age = showAge ? termLine(hp.row, x1 - 16, [{ t: st.age, c: C.muted }], x1, true) : undefined;
    const plan = termLine(hp.row, nameX, [{ t: PLAN(), c: C.heading }], age ? colX(age.col) - 2 * colW : x1 - 16);
    const br = termLine(hp.row + 1, nameX, [{ t: BRANCH(), c: C.muted }]);
    const hb = br.bottom + hp.pad;
    band(top, hb - top, C.raised); icon("checklist", 0, x0 + 16, plan.cy, 16, C.heading); icon("mdi_source_branch", 0, x0 + 16, br.cy, 16, C.muted); hline(hb);
    return hb;
  };
  // The pill, with the count beside it.
  const pillRow = (y: number) => {
    const countW = measure(st.count, T.display), p = st.pill;
    const pt = fitPx(p.text, T.label, inner - countW - 16 - 8 - 12 - 4 - 8), pw = 8 + 12 + 4 + measure(pt, T.label) + 8, ph = 24;
    rect(x0 + 16, y, pw, ph, ph / 2, p.bg, p.stroke);
    icon(p.icon, p.fill, x0 + 16 + 8, y + ph / 2, 12, p.tone);
    text(x0 + 16 + 8 + 12 + 4, y + ph / 2, pt, T.label, p.tone);
    text(x1 - 16, y + 18, st.count, T.display, st.countTone, "end");
    return y + ph;
  };

  // ===== compact: below MIN_W, one card with the header, the pill, the count and the headline =====
  if (compact) {
    const bottom = card(16, () => {
      let y = header(16) + 12;
      y = pillRow(y) + 16;
      text(x0 + 16, y + 12, st.headline, T.headline, st.headTone, "start", inner); y += 24 + 4;
      text(x0 + 16, y + 8, "Widen the pane to see the tasks", T.bodySm, C.muted, "start", inner);
      return y + 16 + 16;
    }, C.surface, st.stroke);
    S.height = bottom + 16;
    log(`${st.key}: compact, card ${Math.round(x1 - x0)} px < ${MIN_W}`);
    return S;
  }

  // ===== status card =====
  let y = card(16, () => {
    let y = header(16) + 16;
    y = pillRow(y) + 16;                                                 // the breathing row
    text(x0 + 16, y + 12, st.headline, T.headline, st.headTone, "start", inner); y += 24 + 4;
    text(x0 + 16, y + 8, st.sub, T.bodySm, C.muted, "start", inner); y += 16 + 16;
    // track and its label
    const lw = measure(st.pctLabel, T.monoSm), tw = inner - 12 - lw;
    rect(x0 + 16, y + 4, tw, 8, 4, C.well, C.border);
    if (st.pct > 0) add(`<rect x="${x0 + 16}" y="${y + 4}" width="${Math.max(8, tw * st.pct)}" height="8" rx="4" fill="${st.trackTone}"/>`);
    text(x1 - 16, y + 8, st.pctLabel, T.monoSm, st.pctTone, "end"); y += 16 + 16;
    // stepper: five equal slots; when the longest label does not fit a slot, only the current slot keeps its label
    const top = y, sx = x0 + 12, sw = (x1 - 12 - sx - 16) / 5, sy = top + 8, sh = 24;
    const names = ["spec", "plan", "tasks", "review", "done"];
    const allLabels = sw >= 12 + 4 + Math.max(...names.map((n) => measure(n, T.monoSm))) + 12;
    band(top, 8 + sh + 8, C.well); hline(top);
    names.forEach((name, i) => {
      const isCur = i === st.stage, isDone = i < st.stage, color = isCur ? st.cur.tone : isDone ? C.done : C.muted;
      const showLabel = allLabels || isCur;
      // without all labels the current slot widens to hold its label and the others share what is left
      const curW = 12 + 4 + measure(name, T.monoSm) + 16, otherW = allLabels ? sw : (x1 - 12 - sx - 16 - Math.max(sw, curW)) / 4;
      const widthOf = (k: number) => allLabels ? sw : k === st.stage ? Math.max(sw, curW) : otherW;
      let cx = sx; for (let k = 0; k < i; k++) cx += widthOf(k) + 4;
      const w = widthOf(i);
      if (isCur) rect(cx, sy, w, sh, 8, st.cur.bg, st.cur.stroke);
      const gw = showLabel ? 12 + 4 + measure(name, T.monoSm) : 12, gx = cx + (w - gw) / 2;
      icon(isCur ? st.cur.icon : isDone ? "check_circle" : "radio_button_unchecked", isCur ? st.cur.fill : isDone ? 1 : 0, gx, sy + sh / 2, 12, color);
      if (showLabel) text(gx + 16, sy + sh / 2, name, T.monoSm, color);
    });
    return top + 8 + sh + 8;
  }, C.surface, st.stroke) + 16;

  // ===== the state's own card: needs you, review, verdict =====
  const ex = st.extra;
  if (ex) y = card(y, () => {
    let yy = y + 16; const cy = yy + 12;
    if (ex.spin) S.spinner = { cx: x0 + 16 + 10, cy, size: 20, color: ex.tone }; else icon(ex.icon, ex.fill, x0 + 16, cy, 20, ex.tone);
    const rw = ex.right ? measure(ex.right, T.monoSm) + 12 : 0;
    text(x0 + 16 + 28, cy, ex.title, { ...T.title, weight: 700 }, ex.tone, "start", inner - 28 - rw);
    if (ex.right) text(x1 - 16, cy, ex.right, T.monoSm, ex.tone, "end");
    yy += 24 + 8;
    if (ex.body) { text(x0 + 16, yy + 10, ex.body, T.body, C.text, "start", inner); yy += 20 + 8; }
    if (ex.question) {                                                   // the agent's words: terminal text, wrapped
      const r0 = rowOf(yy), qcols = Math.floor((x1 - 16) / colW) - colOf(x0 + 16);
      const ql = wrapCols(ex.question, qcols, 4);
      ql.forEach((l, k) => termLine(r0 + k, x0 + 16, [{ t: l, c: C.text }]));
      yy = rowTop(r0 + ql.length) + 8;
    }
    if (ex.wellImage) {
      rect(x0 + 16, yy, inner, 32, 8, C.well, C.border);
      text(x0 + 16 + 12, yy + 16, ex.wellImage, T.monoSm, ex.tone, "start", inner - 24); yy += 32;
    }
    if (ex.wellLines) {
      const wp = padRow(yy, 6), n = ex.wellLines.length, bottom = rowTop(wp.row + n) + wp.pad;
      rect(x0 + 16, yy, inner, bottom - yy, 8, C.well, C.border);
      ex.wellLines.forEach((l, k) => termLine(wp.row + k, x0 + 16 + 12, l, x1 - 16 - 12));
      yy = bottom;
    }
    return yy + 16;
  }, ex.bg, ex.stroke) + 16;

  // ===== tasks card =====
  // Fixed pitch: every row takes P whole terminal rows (the count closest to Stitch's 12+20+12 px), the name on the
  // middle row, dividers through the middle of the empty rows between names.
  const tTop = y;
  const bottom = card(tTop, () => {
    let r = rowOf(tTop + 36 + pad); const hb = rowTop(r) - pad, hcy = (tTop + hb) / 2;
    band(tTop, hb - tTop, C.raised);
    const tw = Math.min(measure(st.tasksTitle, T.title), inner / 2);
    text(x0 + 16, hcy, st.tasksTitle, T.title, C.text, "start", tw + 1);
    text(x1 - 16, hcy, st.summary, T.monoSm, st.summaryTone, "end", inner - tw - 12);
    hline(hb); let yy = hb;
    const nameX = x0 + 16 + 18 + 8;
    st.rows.forEach((row, i) => {
      const n = row.well?.length ?? 0, roomy = pad >= 14;
      const last = n ? (roomy ? r + 1 + n : r + 2 + n) : r, end = rowTop(last + 1) + pad;
      if (row.tint) band(yy, end - yy, row.tint);
      const lw = row.chip ? measure(row.label, T.monoSm) + 16 : measure(row.label, T.monoSm);
      const t = termLine(r, nameX, [{ t: row.name, c: row.nameTone, b: row.bold }], x1 - 16 - lw - 12);
      if (row.spin) S.spinner ??= { cx: x0 + 16 + 9, cy: t.cy, size: 18, color: row.tone }; else icon(row.icon, row.fill, x0 + 16, t.cy, 18, row.tone);
      if (row.chip) { rect(x1 - 16 - lw, t.cy - 11, lw, 22, 8, C.raised, C.border); text(x1 - 16 - 8, t.cy, row.label, T.monoSm, row.labelTone, "end"); }
      else text(x1 - 16, t.cy, row.label, T.monoSm, row.labelTone, "end");
      if (n) {
        const wt = rowTop(r + 1) + rowH / 2, wb = roomy ? rowTop(r + 2 + n) + pad / 2 : rowTop(r + 2 + n) + rowH / 2;
        rect(x0 + 16, wt, inner, wb - wt, 8, C.well, C.border);
        row.well!.forEach((l, k) => termLine(r + 2 + k, x0 + 16 + 12, l, x1 - 16 - 12));
      }
      yy = end; r = last + P;
      if (i < st.rows.length - 1) hline(yy);
    });
    return yy;
  }, C.surface, C.border);
  S.height = bottom + 16;
  log(`${st.key}: content ${Math.round(S.height)} css px = ${(S.height / rowH).toFixed(1)} rows; pane ${cols}x${rows}`);
  return S;
}

// ---- Kitty output ----
function transmit(png: Uint8Array, id: number, action: "T" | "t", extra = "") {
  const b64 = Buffer.from(png).toString("base64"); let seq = "";
  for (let i = 0; i < b64.length; i += 4096) {
    const more = i + 4096 < b64.length ? 1 : 0, chunk = b64.slice(i, i + 4096);
    seq += i === 0 ? `${E}_Ga=${action},f=100,i=${id}${extra},C=1,q=2,m=${more};${chunk}${E}\\` : `${E}_Gm=${more};${chunk}${E}\\`;
  }
  return seq;
}
const spinPng = (size: number, color: string, f: number) => new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 -960 960 960"><g transform="rotate(${f * 30} 480 -480)"><path d="${iconPath("progress_activity", 0)}" fill="${color}"/></g></svg>`, RESVG).render().asPng();
let spinAt = { col: 0, row: 0, X: 0, Y: 0 }, spinOn = false, current = 3;
function draw() {
  if (!OFF) { cols = process.stdout.columns; rows = process.stdout.rows; }
  const S = layout(STATES[current]), Wd = cols * cw, Hd = rows * ch;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Wd}" height="${Hd}" viewBox="0 0 ${Wd / s} ${Hd / s}">${S.svg.join("")}</svg>`;
  const t0 = performance.now(), png = new Resvg(svg, RESVG).render().asPng(); const ms = performance.now() - t0;
  log(`${STATES[current].key}: rendered ${Wd}x${Hd}px in ${ms.toFixed(0)} ms, png ${(png.length / 1024).toFixed(0)} KiB`);
  let seq = `${E}[?2026h${E}_Ga=d,d=A,q=2${E}\\${E}[2J${E}[H` + transmit(png, 1, "T", ",z=-1");
  for (const l of S.lines) {
    if (l.row >= rows) continue;
    seq += `${E}[${l.row + 1};${l.col + 1}H` + l.spans.map((p) => `${E}[0;${p.b ? "1;" : ""}38;2;${rgb(p.c)}m${p.t}`).join("") + `${E}[0m`;
  }
  spinOn = !!S.spinner;
  if (S.spinner) {
    const { cx, cy, size, color } = S.spinner, px = Math.round(size * s);
    for (let f = 0; f < 12; f++) seq += transmit(spinPng(px, color, f), 100 + f, "t");
    const xd = (cx - size / 2) * s, yd = (cy - size / 2) * s;
    spinAt = { col: Math.floor(xd / cw), row: Math.floor(yd / ch), X: Math.round(xd % cw), Y: Math.round(yd % ch) };
  }
  out(seq + `${E}[?2026l`);
}
let frame = 0;
function spin() {
  if (!spinOn) return;
  const { col, row, X, Y } = spinAt, prev = 100 + ((frame + 11) % 12), cur = 100 + (frame % 12);
  out(`${E}7${E}[${row + 1};${col + 1}H${E}_Ga=p,i=${cur},p=1,X=${X},Y=${Y},z=1,C=1,q=2${E}\\${E}_Ga=d,d=i,i=${prev},p=1,q=2${E}\\${E}8`);
  frame++;
}

// Offline check: the image with the terminal text drawn in, as the terminal will compose it (Cascadia for cells).
function compose(S: Screen) {
  const Hd = Math.ceil(S.height / (ch / s)) * ch, Wd = cols * cw;
  const cells = S.lines.map((l) => { let c = l.col; return l.spans.map((p) => [...p.t].map((g) => {
    const x = c++ * cw / s, y = l.row * ch / s + ch / s / 2 + 13 * 0.36;
    return `<text x="${x}" y="${y}" font-family="${MONO}" font-size="13" font-weight="${p.b ? 700 : 400}" fill="${p.c}">${esc(g)}</text>`; }).join("")).join(""); }).join("");
  const sp = S.spinner ? `<g transform="translate(${S.spinner.cx - S.spinner.size / 2} ${S.spinner.cy + S.spinner.size / 2}) scale(${S.spinner.size / 960})"><path d="${iconPath("progress_activity", 0)}" fill="${S.spinner.color}"/></g>` : "";
  return new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${Wd}" height="${Hd}" viewBox="0 0 ${Wd / s} ${Hd / s}">${S.svg.join("")}${cells}${sp}</svg>`, RESVG).render().asPng();
}
function offline() {
  const tag = `${cw}x${ch}-w${cols}`, only = process.env.HIFI_STATES?.split(",").map(Number);
  STATES.forEach((st, i) => { if (!only || only.includes(i + 1)) writeFileSync(`${HERE}/frames/s${i + 1}-${st.key.replace(" ", "-")}-${tag}.png`, compose(layout(st))); });
  if (process.env.HIFI_LONG) { LONG = true; for (const i of [2, 3]) writeFileSync(`${HERE}/frames/s${i + 1}-${STATES[i].key.replace(" ", "-")}-long-${tag}.png`, compose(layout(STATES[i]))); }
}

if (OFF) { offline(); process.exit(0); }
out(`${E}[?1049h${E}[?25l`);
draw();
const timer = setInterval(spin, 90);
process.on("SIGWINCH", () => draw());
const quit = () => { clearInterval(timer); out(`${E}_Ga=d,d=A,q=2${E}\\${E}[?25h${E}[?1049l`); process.exit(0); };
keys.push((k) => {
  if (k === "q" || k === "\x03") quit();
  else if (/^[1-8]$/.test(k)) { current = Number(k) - 1; draw(); }
  else if (k === "0") { LONG = !LONG; draw(); }
});
