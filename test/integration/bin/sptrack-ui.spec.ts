#!/usr/bin/env bun
import { afterEach, describe, expect, it } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { MissingFont, fontFiles, iconPath } from "../../../config/bin/src/sptrack/assets";
import { createChrome } from "../../../config/bin/src/sptrack/chrome";
import { inlineSpans } from "../../../config/bin/src/sptrack/inline";
import { createTokenizer, type Token } from "../../../config/bin/src/sptrack/input";
import { deleteAll, deleteImage, place, transmit } from "../../../config/bin/src/sptrack/kitty";
import { MIN_W, layout, type Grid, type Screen } from "../../../config/bin/src/sptrack/layout";
import { ageText, deriveLook, type Look } from "../../../config/bin/src/sptrack/look";
import { runLive } from "../../../config/bin/src/sptrack/live";
import { openPlan } from "../../../config/bin/src/sptrack/open";
import { T, createMeasure, fitPx } from "../../../config/bin/src/sptrack/measure";
import { createOutput, createReplies } from "../../../config/bin/src/sptrack/term";
import { fitSpans, width, wrapSpans } from "../../../config/bin/src/sptrack/text";
import { STITCH, type Tone } from "../../../config/bin/src/sptrack/theme";
import { binRoot } from "./support/paths";
import { checkGrid, fixedMeasure, makeTask, makeTasks, view, work } from "./support/sptrack-ui";

const temps: string[] = [];
const liveStops: Array<() => void> = [];

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (liveStops.length > 0) liveStops.pop()!();
  while (temps.length > 0) rmSync(temps.pop() as string, { recursive: true, force: true });
});

describe("assets", () => {
  it("resolves filled and outlined Material Symbols paths that differ", () => {
    const filled = iconPath("check_circle", 1);
    const outlined = iconPath("check_circle", 0);
    expect(filled).toMatch(/^m/i);
    expect(outlined).toMatch(/^m/i);
    expect(filled).not.toBe(outlined);
  });

  it("resolves mdi_* paths regardless of fill", () => {
    const a = iconPath("mdi_source_branch", 0);
    const b = iconPath("mdi_source_branch", 1);
    expect(a.length).toBeGreaterThan(0);
    expect(a).toBe(b);
  });

  it("resolves every icon and fill variant the prototype uses", () => {
    const dualFill = [
      "architecture",
      "check_circle",
      "edit_note",
      "error",
      "fact_check",
      "pause_circle",
      "play_arrow",
      "progress_activity",
      "radio_button_unchecked",
      "replay",
      "stop_circle",
      "verified",
      "warning",
    ];
    for (const name of dualFill) {
      expect(iconPath(name, 0).length, `${name}_0`).toBeGreaterThan(0);
      expect(iconPath(name, 1).length, `${name}_1`).toBeGreaterThan(0);
    }
    expect(iconPath("checklist", 0).length).toBeGreaterThan(0);
    expect(iconPath("mdi_source_branch", 0).length).toBeGreaterThan(0);
    expect(iconPath("mdi_source_merge", 0).length).toBeGreaterThan(0);
    expect(iconPath("radio_button_checked", 1).length).toBeGreaterThan(0);
    expect(iconPath("contrast", 1).length).toBeGreaterThan(0);
  });

  it("throws MissingFont naming the missing Cascadia font in an empty home", () => {
    const home = temp("sptrack-empty-home-");
    let caught: unknown;
    try {
      fontFiles(home);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(MissingFont);
    const missing = caught as MissingFont;
    expect(missing.file.endsWith("CaskaydiaMonoNerdFont-Regular.ttf")).toBe(true);
    expect(missing.message).toContain(missing.file);
  });

  it("returns Inter assets followed by the three Cascadia fonts when installed", () => {
    const home = temp("sptrack-fonts-home-");
    const fontsDir = join(home, "Library", "Fonts");
    mkdirSync(fontsDir, { recursive: true });
    for (const weight of ["Regular", "SemiBold", "Bold"]) {
      writeFileSync(join(fontsDir, `CaskaydiaMonoNerdFont-${weight}.ttf`), "");
    }
    const files = fontFiles(home);
    expect(files).toHaveLength(6);
    expect(files.map((f) => f.split("/").pop())).toEqual([
      "Inter-Regular.ttf",
      "Inter-SemiBold.ttf",
      "Inter-Bold.ttf",
      "CaskaydiaMonoNerdFont-Regular.ttf",
      "CaskaydiaMonoNerdFont-SemiBold.ttf",
      "CaskaydiaMonoNerdFont-Bold.ttf",
    ]);
    for (const file of files) expect(existsSync(file)).toBe(true);
  });

  it("resolves @resvg/resvg-js and fontkit from config/bin/src/sptrack", async () => {
    const sptrackDir = join(binRoot, "src", "sptrack");
    const resvg = await import(Bun.resolveSync("@resvg/resvg-js", sptrackDir));
    const fontkit = await import(Bun.resolveSync("fontkit", sptrackDir));
    expect(typeof resvg.Resvg).toBe("function");
    expect(typeof fontkit.openSync).toBe("function");
  });
});

describe("look", () => {
  it("drops inline Markdown from the task title", () => {
    const tasks = [
      { id: "1", name: "Done", line: 1, steps: 1, ticked: 1, plan: "ticked" as const },
      { id: "2", name: "The `o` key and **docs**", line: 5, steps: 2, ticked: 1, plan: "partial" as const },
    ];
    const look = deriveLook(view(work({ tasks, current: "2" })), { now: Date.now(), ownWorktree: true });
    expect(look.title).toBe("Task 2 · The o key and docs");
  });

  const now = Date.parse("2026-12-07T12:00:00Z");
  const HOUR = 3_600_000;
  const DAY = 86_400_000;

  function lookOf(w: ReturnType<typeof work>, extra: Partial<Parameters<typeof deriveLook>[1]> = {}): Look {
    return deriveLook(view(w), { now, ownWorktree: true, ...extra });
  }

  it("defines STITCH entries for every semantic Tone including note, disabled, and dim", () => {
    const tones: Tone[] = [
      "canvas",
      "surface",
      "raised",
      "well",
      "border",
      "text",
      "wellText",
      "muted",
      "accent",
      "heading",
      "done",
      "waiting",
      "error",
      "note",
      "disabled",
      "dim",
      "tintDone",
      "tintWaiting",
      "tintAccent",
      "tintError",
      "tintNote",
    ];
    for (const tone of tones) expect(STITCH[tone].length).toBeGreaterThan(0);
    expect(STITCH.note).toBe("#D2A8FF");
    expect(STITCH.disabled).toBe("#3A4152");
    expect(STITCH.dim).toBe("#4B5263");
  });

  it("formats ageText across seconds, minutes, hours, and days", () => {
    expect(ageText(now - 20_000, now)).toBe("just now");
    expect(ageText(now - 2 * 60_000, now)).toBe("2m ago");
    expect(ageText(now - 3 * HOUR, now)).toBe("3h ago");
    expect(ageText(now - 3 * DAY, now)).toBe("3d ago");
  });

  it("derives in-progress with phase extra, counts, steps sub, and stages", () => {
    const tasks = makeTasks(11, 7, { stepsPerTask: 5, partial: 4, logDone: 7, logActive: "8" });
    tasks[10] = makeTask("11", "Pane width, docs and the live check", { steps: 11, ticked: 0 });
    const l = lookOf(
      work({
        tasks,
        log: { changedAt: now - 2 * 60_000, done: 7, active: "8" },
      }),
    );
    expect(l.key).toBe("in-progress");
    expect(l.pill).toMatchObject({ word: "IN PROGRESS", extra: "IMPLEMENTING", tone: "accent" });
    expect(l.count).toEqual({ done: 7, total: 11, tone: "accent" });
    expect(l.logCount).toBe(7);
    expect(l.title).toBe("Task 8 · Kitty encoding and cached chrome");
    expect(l.sub).toBe("39 of 61 steps ticked");
    expect(l.bar).toBeCloseTo(39 / 61);
    expect(l.barTone).toBe("accent");
    expect(l.stages).toEqual(["filled", "filled", "current", "open", "open"]);
    expect(l.stageTone).toBe("accent");
    expect(l.rows[7]).toMatchObject({ id: "8", plan: "partial", log: "active", current: true, tint: "tintAccent" });
  });

  it("keeps the current row's tint when its plan and log marks differ", () => {
    const tasks = makeTasks(11, 7, { stepsPerTask: 5, partial: 4, logDone: 8, logActive: "9" });
    const l = lookOf(work({ tasks, log: { changedAt: now - 2 * 60_000, done: 8, active: "9" } }));
    expect(l.rows[7]).toMatchObject({ id: "8", plan: "partial", log: "complete", current: true, tint: "tintAccent" });
    expect(l.rows[8]?.tint).toBeUndefined();
  });

  it("omits logCount and pill extra when there is no ledger", () => {
    const tasks = makeTasks(6, 2, { stepsPerTask: 4, partial: 1 });
    const l = lookOf(work({ tasks, log: undefined }));
    expect(l.key).toBe("in-progress");
    expect(l.pill.word).toBe("IN PROGRESS");
    expect(l.pill.extra).toBeUndefined();
    expect(l.logCount).toBeUndefined();
    expect(l.sub).toBe("9 of 24 steps ticked");
    expect(l.rows.every((r) => r.log === undefined)).toBe(true);
  });

  it("done with no log says only what the plan says", () => {
    const tasks = makeTasks(8, 8, { stepsPerTask: 5 });
    const l = lookOf(work({ tasks }));
    expect(l.key).toBe("done");
    expect(l.logCount).toBeUndefined();
    expect(l.sub).toBe("40 of 40 steps ticked");
    expect(l.stages).toEqual(["filled", "filled", "filled", "outlined", "filled"]);
  });

  it("derives done when all ticked even if the log never closed", () => {
    const tasks = makeTasks(11, 11, { stepsPerTask: 5, logDone: 10, logActive: "11" });
    const l = lookOf(
      work({
        tasks,
        log: { changedAt: now - 5 * HOUR, done: 10, active: "11" },
      }),
    );
    expect(l.key).toBe("done");
    expect(l.pill).toMatchObject({ icon: { name: "check_circle", fill: 1 }, word: "DONE", tone: "done" });
    expect(l.count).toEqual({ done: 11, total: 11, tone: "done" });
    expect(l.logCount).toBe(10);
    expect(l.title).toBe("All 11 tasks ticked");
    expect(l.sub).toBe("No final review recorded");
    expect(l.bar).toBe(1);
    expect(l.barTone).toBe("done");
    expect(l.stages).toEqual(["filled", "filled", "filled", "outlined", "filled"]);
    expect(l.rows[10]).toMatchObject({ id: "11", plan: "ticked", log: "stopped", current: false });
    expect(l.rows[10]?.tint).toBeUndefined();
  });

  it("derives done with verdict when final review passed", () => {
    const tasks = makeTasks(11, 11, { stepsPerTask: 5, logDone: 11 });
    const l = lookOf(
      work({
        tasks,
        log: {
          changedAt: now - HOUR,
          done: 11,
          review: { critical: 0, important: 0, minor: 3, fixed: 0 },
        },
      }),
    );
    expect(l.key).toBe("done");
    expect(l.sub).toBe("Review passed · Critical 0 · Important 0 · Minor 3");
    expect(l.stages).toEqual(["filled", "filled", "filled", "filled", "filled"]);
  });

  it("derives review and rework when all ticked and log changed within 24 h", () => {
    const tasks = makeTasks(11, 11, { stepsPerTask: 5, logDone: 11 });
    const review = lookOf(work({ tasks, log: { changedAt: now - 4 * 60_000, done: 11 } }));
    expect(review.key).toBe("review");
    expect(review.pill).toMatchObject({ icon: { name: "fact_check" }, word: "REVIEW", tone: "accent" });
    expect(review.title).toBe("Final review");
    expect(review.sub).toBe("55 of 55 steps ticked");
    expect(review.stages).toEqual(["filled", "filled", "filled", "current", "open"]);

    const rework = lookOf(
      work({
        tasks,
        log: {
          changedAt: now - 8 * 60_000,
          done: 11,
          review: { critical: 0, important: 2, minor: 1, fixed: 1 },
        },
      }),
    );
    expect(rework.key).toBe("rework");
    expect(rework.stroke).toBe("note");
    expect(rework.pill).toMatchObject({ icon: { name: "replay" }, word: "REWORK", tone: "note" });
    expect(rework.title).toBe("Final review findings");
    expect(rework.sub).toBe("Critical 0 · Important 2 · 1 fixed");
    expect(rework.barTone).toBe("note");
    expect(rework.stages).toEqual(["filled", "filled", "filled", "current", "open"]);
    expect(rework.stageTone).toBe("note");
  });

  it("derives ready with no current stage", () => {
    const tasks = makeTasks(11, 0, { stepsPerTask: 5 });
    const l = lookOf(work({ tasks, log: undefined }));
    expect(l.key).toBe("ready");
    expect(l.pill).toMatchObject({ icon: { name: "stop_circle" }, word: "READY", tone: "muted" });
    expect(l.title).toBe("Task 1 · Dependencies, assets and install");
    expect(l.sub).toBe("0 of 55 steps ticked");
    expect(l.count).toEqual({ done: 0, total: 11, tone: "muted" });
    expect(l.bar).toBe(0);
    expect(l.barTone).toBe("muted");
    expect(l.stages).toEqual(["filled", "filled", "open", "open", "open"]);
    expect(l.rows[0]?.tint).toBeUndefined();
  });

  it("derives quiet after 15 minutes with uppercase duration extra", () => {
    const tasks = makeTasks(11, 7, { stepsPerTask: 5, partial: 2, logDone: 7, logActive: "8" });
    const l = lookOf(
      work({
        tasks,
        log: { changedAt: now - 5 * HOUR, done: 7, active: "8" },
      }),
    );
    expect(l.key).toBe("quiet");
    expect(l.stroke).toBe("waiting");
    expect(l.pill).toMatchObject({ icon: { name: "pause_circle", fill: 1 }, word: "QUIET", extra: "5H", tone: "waiting" });
    expect(l.title).toBe("Task 8 · Kitty encoding and cached chrome");
    expect(l.sub).toBe("Is the agent waiting on you? Check its pane");
    expect(l.barTone).toBe("waiting");
    expect(l.rows[7]).toMatchObject({ log: "quiet", current: true, tint: "tintWaiting" });
  });

  it("derives needs-you from Rex only in own worktree and not done, or from log-blocked < 24h", () => {
    const tasks = makeTasks(5, 2, { stepsPerTask: 4, partial: 1, logDone: 2, logActive: "3" });
    const rexOwn = lookOf(work({ tasks, log: { changedAt: now - 60_000, done: 2, active: "3" } }), {
      agent: { blocked: true, text: "Which theme file should the pane read?" },
      ownWorktree: true,
    });
    expect(rexOwn.key).toBe("needs-you");
    expect(rexOwn.pill).toMatchObject({ icon: { name: "warning", fill: 1 }, word: "NEEDS YOU", tone: "waiting" });
    expect(rexOwn.title).toBe("Task 3 · Phase, review and saved verdict");
    expect(rexOwn.sub).toBe("Which theme file should the pane read?");
    expect(rexOwn.rows[2]).toMatchObject({ current: true, tint: "tintWaiting" });

    // Other worktree: Rex blocked ignored
    const rexOther = lookOf(work({ tasks, log: { changedAt: now - 60_000, done: 2, active: "3" } }), {
      agent: { blocked: true, text: "Ignore me" },
      ownWorktree: false,
    });
    expect(rexOther.key).toBe("in-progress");

    // Done plan: Rex blocked ignored
    const doneTasks = makeTasks(3, 3, { stepsPerTask: 2 });
    const rexDone = lookOf(work({ tasks: doneTasks, log: undefined }), {
      agent: { blocked: true, text: "Ignore me" },
      ownWorktree: true,
    });
    expect(rexDone.key).toBe("done");

    // Log blocked fresh (< 24h) vs expired (25h → quiet)
    const blockedTasks = tasks.map((t) =>
      t.id === "3" ? { ...t, log: "blocked" as const, blockedText: "Need API key" } : t,
    );
    const logBlocked = lookOf(work({ tasks: blockedTasks, log: { changedAt: now - HOUR, done: 2, active: "3" } }));
    expect(logBlocked.key).toBe("needs-you");
    expect(logBlocked.sub).toBe("Need API key");
    expect(logBlocked.rows[2]).toMatchObject({ log: "blocked", current: true, tint: "tintWaiting" });

    const logBlockedOld = lookOf(
      work({ tasks: blockedTasks, log: { changedAt: now - 25 * HOUR, done: 2, active: "3" } }),
    );
    expect(logBlockedOld.key).toBe("quiet");
  });

  it("derives spec, idle, empty, and error with verbatim titles, subs, and disabled bar", () => {
    const spec = lookOf(work({ kind: "spec", name: "2026-12-09-new-design" }));
    expect(spec.key).toBe("spec");
    expect(spec.pill).toMatchObject({ icon: { name: "edit_note" }, word: "SPEC", tone: "accent" });
    expect(spec.title).toBe("No plan yet");
    expect(spec.sub).toBe("Next: write the plan");
    expect(spec.count).toBeUndefined();
    expect(spec.barTone).toBe("disabled");
    expect(spec.stages).toEqual(["current", "open", "open", "open", "open"]);

    const idle = deriveLook(
      view(undefined, { newest: { name: "2026-12-01-old-plan", done: true, at: now - 6 * DAY } }),
      { now, ownWorktree: true },
    );
    expect(idle.key).toBe("idle");
    expect(idle.pill).toMatchObject({ icon: { name: "radio_button_unchecked" }, word: "IDLE", tone: "muted" });
    expect(idle.title).toBe("No plan in progress");
    expect(idle.sub).toBe("Newest plan: 2026-12-01-old-plan · done 6 days ago");
    expect(idle.count).toBeUndefined();
    expect(idle.barTone).toBe("disabled");

    const empty = deriveLook(view(), { now, ownWorktree: true });
    expect(empty.key).toBe("empty");
    expect(empty.pill).toMatchObject({ icon: { name: "radio_button_unchecked" }, word: "EMPTY", tone: "muted" });
    expect(empty.title).toBe("No spec or plan found");
    expect(empty.sub).toBe("Looked in docs/superpowers/specs and plans");
    expect(empty.count).toBeUndefined();
    expect(empty.barTone).toBe("disabled");

    const err = deriveLook(view(undefined, { error: "not a git repository" }), { now, ownWorktree: true });
    expect(err.key).toBe("error");
    expect(err.stroke).toBe("error");
    expect(err.pill).toMatchObject({ icon: { name: "error", fill: 1 }, word: "ERROR", tone: "error" });
    expect(err.title).toBe("Not a git repository");
    expect(err.sub).toBe("sptrack reads plans from a git repo");
    expect(err.count).toBeUndefined();
    expect(err.barTone).toBe("disabled");
  });

  it("distinguishes stopped vs active on ticked tasks and omits tint on disagreeing rows", () => {
    const activeOnTicked = lookOf(
      work({
        tasks: [
          makeTask("1", "One", { steps: 2, ticked: 2, log: "active", phase: { step: "review" } }),
          makeTask("2", "Two", { steps: 2, ticked: 0 }),
        ],
        log: { changedAt: now - 60_000, done: 0, active: "1" },
      }),
    );
    expect(activeOnTicked.rows[0]).toMatchObject({ id: "1", plan: "ticked", log: "active", current: false });
    expect(activeOnTicked.rows[0]?.tint).toBeUndefined();
    expect(activeOnTicked.rows[1]).toMatchObject({ id: "2", plan: "open", current: true, tint: "tintAccent" });

    const stoppedOnTicked = lookOf(
      work({
        tasks: [
          makeTask("1", "One", { steps: 2, ticked: 2, log: "active" }),
          makeTask("2", "Two", { steps: 2, ticked: 0, log: "active" }),
        ],
        log: { changedAt: now - 60_000, done: 0, active: "2" },
      }),
    );
    expect(stoppedOnTicked.rows[0]).toMatchObject({ id: "1", plan: "ticked", log: "stopped" });

    const lastTickedUnderReview = lookOf(
      work({
        tasks: [
          makeTask("1", "One", { steps: 2, ticked: 2, log: "done" }),
          makeTask("2", "Two", { steps: 2, ticked: 2, log: "active", phase: { step: "review" } }),
        ],
        log: { changedAt: now - 60_000, done: 1, active: "2" },
      }),
    );
    expect(lastTickedUnderReview.rows[1]).toMatchObject({ id: "2", plan: "ticked", log: "active" });
    expect(stoppedOnTicked.rows[0]?.tint).toBeUndefined();

    const ahead = lookOf(
      work({
        tasks: [
          makeTask("1", "One", { steps: 2, ticked: 0, log: "done" }),
          makeTask("2", "Two", { steps: 2, ticked: 0, log: "active" }),
        ],
        log: { changedAt: now - 60_000, done: 1, active: "2" },
      }),
    );
    expect(ahead.key).toBe("ready");
    expect(ahead.logCount).toBe(1);
    expect(ahead.rows[0]).toMatchObject({ plan: "open", log: "complete" });
    expect(ahead.rows[0]?.tint).toBeUndefined();
    expect(ahead.rows[1]).toMatchObject({ plan: "open", log: "active" });
    expect(ahead.rows[1]?.tint).toBeUndefined();
  });
});

let installedFonts: string[] | undefined;
try {
  installedFonts = fontFiles(homedir());
} catch (err) {
  if (!(err instanceof MissingFont)) throw err;
}

describe("measure", () => {
  it.skipIf(!installedFonts)(
    "measures Inter wider for wider text and matches resvg getBBox within 3 px for Tasks at title",
    async () => {
      const measure = createMeasure(installedFonts as string[]);
      expect(measure("", T.body)).toBe(0);
      expect(measure("wwww", T.body)).toBeGreaterThan(measure("iiii", T.body));
      expect(measure("Hello world", T.headline)).toBeGreaterThan(measure("Hello", T.headline));
      expect(measure("Tasks", T.label)).toBeGreaterThan(0);
      expect(measure("Tasks", { family: "Inter", size: 14, weight: 500 })).toBeGreaterThan(0);
      expect(measure("4/8", T.display)).toBeGreaterThan(measure("4/8", T.monoSm));
      expect(measure("日本語", T.display)).toBeGreaterThan(measure("abc", T.display));

      const { Resvg } = await import(Bun.resolveSync("@resvg/resvg-js", join(binRoot, "src", "sptrack")));
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="100"><text x="0" y="50" font-family="${T.title.family}" font-size="${T.title.size}" font-weight="${T.title.weight}">Tasks</text></svg>`;
      const bbox = new Resvg(svg, {
        font: { loadSystemFonts: false, fontFiles: installedFonts, defaultFontFamily: "Inter" },
      }).getBBox();
      expect(bbox).not.toBeNull();
      expect(Math.abs(measure("Tasks", T.title) - (bbox?.width ?? 0))).toBeLessThanOrEqual(3);
    },
  );

  it("cuts text with fitPx at grapheme boundaries, leaves fitting text unchanged, and returns empty if ellipsis fails to fit", () => {
    const font = T.title;
    expect(fitPx(fixedMeasure, "Short", font, 100)).toBe("Short");

    const cut = fitPx(fixedMeasure, "A much longer task title", font, 70);
    expect(cut.endsWith("…")).toBe(true);
    expect(fixedMeasure(cut, font)).toBeLessThanOrEqual(70);

    const combined = "abce\u0301def";
    expect(fitPx(fixedMeasure, combined, font, fixedMeasure("abce\u0301…", font))).toBe("abce\u0301…");
    expect(fitPx(fixedMeasure, combined, font, fixedMeasure("abc…", font))).toBe("abc…");

    const family = "👩‍👩‍👧 family";
    expect(fitPx(fixedMeasure, family, font, fixedMeasure("👩‍👩‍👧…", font))).toBe("👩‍👩‍👧…");

    expect(fitPx(fixedMeasure, "hello", font, fixedMeasure("…", font))).toBe("…");
    expect(fitPx(fixedMeasure, "hello", font, 2)).toBe("");
    expect(fitPx(fixedMeasure, "hello", font, 0)).toBe("");
  });

  it.skipIf(!installedFonts)("fits real Inter text within maxW via fitPx", () => {
    const measure = createMeasure(installedFonts as string[]);
    const cut = fitPx(measure, "Leftover lookup and the doctor check", T.headline, 120);
    expect(cut.endsWith("…")).toBe(true);
    expect(measure(cut, T.headline)).toBeLessThanOrEqual(120);
  });
});

describe("inline", () => {
  it("renders inline code, bold, and safe links while keeping unsafe link text without href", () => {
    const spans = inlineSpans("Fix `split` in **bold** [docs](<https://x.y>) [x](javascript:alert(1))", "text");
    const joined = spans.map((s) => s.t).join("");
    expect(joined).not.toContain("`");
    expect(joined).not.toContain("*");
    expect(joined).toBe("Fix split in bold docs x");
    expect(spans.some((s) => s.code === true && s.t === "split")).toBe(true);
    expect(spans.some((s) => s.bold === true && s.t === "bold")).toBe(true);
    expect(spans.some((s) => s.href === "https://x.y" && s.t === "docs")).toBe(true);
    expect(spans.find((s) => s.t === "x")).toEqual({ t: "x", tone: "text" });
  });

  it("allows only http:, https:, and file: link protocols", () => {
    const spans = inlineSpans(
      "[a](http://a.test) [b](https://b.test/p) [c](file:///tmp/x) [d](data:text/plain,hi) [e](mailto:a@b.c) [f](/rel)",
      "text",
    );
    expect(spans.find((s) => s.t === "a")?.href).toBe("http://a.test");
    expect(spans.find((s) => s.t === "b")?.href).toBe("https://b.test/p");
    expect(spans.find((s) => s.t === "c")?.href).toBe("file:///tmp/x");
    expect(spans.find((s) => s.t === "d")?.href).toBeUndefined();
    expect(spans.find((s) => s.t === "e")?.href).toBeUndefined();
    expect(spans.find((s) => s.t === "f")?.href).toBeUndefined();
  });

  it("strips CSI, OSC, and HTML-decoded escape sequences", () => {
    const spans = inlineSpans("a\x1b[31mred\x1b[0m b\x1b]0;title\x07c &#x1b;[31md", "text");
    const joined = spans.map((s) => s.t).join("");
    expect(joined).not.toContain("\x1b");
    expect(joined).not.toContain("\x07");
    expect(joined).toBe("ared bc d");
  });

  it("round-trips plain characters, escapes, and nested formatting without entity corruption", () => {
    const spans = inlineSpans(
      "a < b && c > d & \"q\" \\*lit\\* **`nested`** [`linkcode`](https://x.y)",
      "wellText",
    );
    expect(spans.map((s) => s.t).join("")).toBe("a < b && c > d & \"q\" *lit* nested linkcode");
    expect(spans.some((s) => s.bold === true && s.code === true && s.t === "nested")).toBe(true);
    expect(spans.some((s) => s.code === true && s.href === "https://x.y" && s.t === "linkcode")).toBe(true);
  });

  it("strips incoming private-use sentinel characters so untrusted text cannot spoof spans", () => {
    const spoof =
      "\uE000a\uE001 \u{10FF00}b\u{10FF01} &#x10ff02;c&#x10ff03; \u{10FF04}0\u{10FF05}d\u{10FF06} \u{10FF07}# e &#x10ff07;f";
    const spans = inlineSpans(spoof, "text");
    expect(spans.every((s) => !s.bold && !s.code && s.href === undefined)).toBe(true);
    expect(spans.map((s) => s.t).join("")).not.toContain("\u{10FF07}");
  });

  it("preserves block-level Markdown prefixes verbatim while still rendering inline spans", () => {
    for (const raw of [
      "# Fix bug",
      "## Sub",
      "> quote",
      "---",
      "***",
      "___",
      "```foo",
      "~~~foo",
      "+ item",
      "* item",
      "1) item",
    ]) {
      expect(inlineSpans(raw, "text")).toEqual([{ t: raw, tone: "text" }]);
    }

    expect(inlineSpans("# Fix `bug` in **core**", "text")).toEqual([
      { t: "# Fix ", tone: "text" },
      { t: "bug", tone: "text", code: true },
      { t: " in ", tone: "text" },
      { t: "core", tone: "text", bold: true },
    ]);
  });

  it("replaces newlines with spaces before cleaning so multiline input does not concatenate words", () => {
    expect(inlineSpans("line1\nline2", "text")).toEqual([{ t: "line1 line2", tone: "text" }]);
    expect(inlineSpans("line1\r\n\r\nline2", "text")).toEqual([{ t: "line1 line2", tone: "text" }]);
  });

  it("keeps image alt text or safe src without dropping content", () => {
    expect(inlineSpans("see ![alt](https://x.y/a.png) and ![](https://x.y/b.png)", "text")).toEqual([
      { t: "see alt and https://x.y/b.png", tone: "text" },
    ]);
  });
});

describe("text spans", () => {
  it("fits spans by cell width at grapheme boundaries without splitting CJK, emoji, or combining marks", () => {
    const res = fitSpans([{ t: "名前の長いタスク 🚀 e\u0301", tone: "text" }], 9);
    const joined = res.map((s) => s.t).join("");
    expect(width(joined)).toBeLessThanOrEqual(9);
    expect(joined.endsWith("…")).toBe(true);
    expect(joined).toBe("名前の長…");

    const multi = fitSpans(
      [
        { t: "ab", tone: "text" },
        { t: "ce\u0301fg", tone: "text", bold: true },
      ],
      5,
    );
    expect(multi).toEqual([
      { t: "ab", tone: "text" },
      { t: "ce\u0301…", tone: "text", bold: true },
    ]);

    const spaceTrim = fitSpans(
      [
        { t: "foo", tone: "text" },
        { t: "   bar", tone: "text", bold: true },
      ],
      5,
    );
    expect(spaceTrim).toEqual([{ t: "foo…", tone: "text" }]);

    expect(fitSpans([{ t: "short", tone: "text" }], 10)).toEqual([{ t: "short", tone: "text" }]);
    expect(fitSpans([{ t: "short", tone: "text" }], 1)).toEqual([{ t: "…", tone: "text" }]);
    expect(fitSpans([{ t: "short", tone: "text" }], 0)).toEqual([]);
  });

  it("wraps spans to at most maxLines, ellipsizing the last line when text remains and keeping bold across lines", () => {
    const lines = wrapSpans(
      [{ t: "one two three four five six seven eight nine ten eleven", tone: "text", bold: true }],
      14,
      4,
    );
    expect(lines.length).toBe(4);
    expect(lines[3]!.map((s) => s.t).join("").endsWith("…")).toBe(true);
    for (const line of lines) {
      expect(width(line.map((s) => s.t).join(""))).toBeLessThanOrEqual(14);
      for (const s of line) expect(s.bold).toBe(true);
    }

    const withPunct = wrapSpans(
      [
        { t: "Check ", tone: "text" },
        { t: "docs", tone: "text", href: "https://x.y" },
        { t: ".", tone: "text" },
      ],
      8,
      4,
    );
    expect(withPunct).toEqual([
      [{ t: "Check", tone: "text" }],
      [
        { t: "docs", tone: "text", href: "https://x.y" },
        { t: ".", tone: "text" },
      ],
    ]);

    const overlong = wrapSpans([{ t: "supercalifragilistic", tone: "text", code: true }], 8, 4);
    expect(overlong).toEqual([[{ t: "superca…", tone: "text", code: true }]]);
  });
});

const LAYOUT_NOW = Date.parse("2026-12-07T12:00:00Z");
const LAYOUT_CELLS = [
  { cw: 14, ch: 28 },
  { cw: 18, ch: 45 },
] as const;
const LAYOUT_COL_W = 13 * 0.586;

function workView(w: ReturnType<typeof work>) {
  return view(w);
}

function layoutRowH(grid: Pick<Grid, "cw" | "ch">): number {
  const s = grid.cw / LAYOUT_COL_W;
  return grid.ch / s;
}

function firstCardBottom(screen: Screen): number {
  const topY = Math.min(...screen.boxes.map((b) => b.y));
  return Math.max(...screen.boxes.filter((b) => Math.abs(b.y - topY) < 1e-6).map((b) => b.y + b.h));
}

const REX_KEYS = { open: true, hide: "rex" as const };
const QUIT_KEYS = { open: false, hide: "quit" as const };

function allLooks(opts: { longText?: boolean } = {}): Look[] {
  const now = LAYOUT_NOW;
  const HOUR = 3_600_000;
  const DAY = 86_400_000;
  const longName = opts.longText ? "A".repeat(60) : "Kitty encoding and cached chrome";
  const longQ = opts.longText ? "Q".repeat(200) : "Which theme file should the pane read?";

  const inProgTasks = makeTasks(11, 7, { stepsPerTask: 5, partial: 4, logDone: 7, logActive: "8" });
  inProgTasks[7] = makeTask("8", longName, { steps: 5, ticked: 4, log: "active", phase: { step: "implementing" } });

  const blockedTasks = makeTasks(11, 4, { stepsPerTask: 5, partial: 2, logDone: 4, logActive: "5" });
  blockedTasks[4] = makeTask("5", longName, { steps: 5, ticked: 2, log: "blocked", blockedText: longQ });

  const doneTasks = makeTasks(11, 11, { stepsPerTask: 5, logDone: 10, logActive: "11" });
  const reviewTasks = makeTasks(11, 11, { stepsPerTask: 5, logDone: 11 });
  const readyTasks = makeTasks(11, 0, { stepsPerTask: 5 });
  readyTasks[0] = makeTask("1", longName, { steps: 5, ticked: 0 });

  return [
    deriveLook(view(undefined, { error: "not a git repository" }), { now, ownWorktree: true }),
    deriveLook(workView(work({ tasks: blockedTasks, log: { changedAt: now - 60_000, done: 4, active: "5" } })), {
      now,
      ownWorktree: true,
      agent: { blocked: true, text: longQ },
    }),
    deriveLook(
      workView(
        work({
          tasks: reviewTasks,
          log: {
            changedAt: now - 8 * 60_000,
            done: 11,
            review: { critical: 1, important: 4, minor: 10, fixed: 3 },
          },
        }),
      ),
      { now, ownWorktree: true },
    ),
    deriveLook(workView(work({ tasks: reviewTasks, log: { changedAt: now - 4 * 60_000, done: 11 } })), {
      now,
      ownWorktree: true,
    }),
    deriveLook(
      workView(work({ tasks: doneTasks, log: { changedAt: now - 5 * HOUR, done: 10, active: "11" } })),
      { now, ownWorktree: true },
    ),
    deriveLook(
      workView(work({ tasks: inProgTasks, log: { changedAt: now - 5 * HOUR, done: 7, active: "8" } })),
      { now, ownWorktree: true },
    ),
    deriveLook(
      workView(work({ tasks: inProgTasks, log: { changedAt: now - 2 * 60_000, done: 7, active: "8" } })),
      { now, ownWorktree: true },
    ),
    deriveLook(workView(work({ tasks: readyTasks, log: undefined })), { now, ownWorktree: true }),
    deriveLook(workView(work({ kind: "spec", name: "2026-12-09-spec-design" })), { now, ownWorktree: true }),
    deriveLook(view(undefined, { newest: { name: "2026-12-01-old-plan", done: true, at: now - 10 * DAY } }), {
      now,
      ownWorktree: true,
    }),
    deriveLook(view(), { now, ownWorktree: true }),
  ];
}

describe("layout", () => {
  const now = LAYOUT_NOW;
  const cells = LAYOUT_CELLS;
  const colW = LAYOUT_COL_W;
  const compactCol = Math.floor((MIN_W + 16 - 1e-9) / colW);
  const fullEdgeCol = compactCol + 1;

  it("top panel height is the same in every look and width", () => {
    const looks = allLooks({ longText: true });
    expect(looks.map((l) => l.key).sort()).toEqual([
      "done",
      "empty",
      "error",
      "idle",
      "in-progress",
      "needs-you",
      "quiet",
      "ready",
      "review",
      "rework",
      "spec",
    ]);

    for (const targetPx of [300, 360, 450]) {
      const cols = Math.ceil((targetPx + 32) / colW);
      const grid: Grid = { cols, rows: 80, cw: 14, ch: 28 };
      const heights = new Set<number>();
      for (const look of looks) {
        const screen = layout(look, grid, fixedMeasure, REX_KEYS);
        expect(checkGrid(screen, grid, fixedMeasure), `${look.key} @ ${targetPx}px`).toEqual([]);
        expect(screen.compact, `${look.key} @ ${targetPx}px`).toBe(false);
        const topBottom = firstCardBottom(screen);
        heights.add(Math.round(topBottom * 100) / 100);
        // Pill text never measured wider than its pill box
        const pillText = screen.texts.find((t) => t.font.size === T.label.size && t.anchor === "start");
        expect(pillText, `pill text for ${look.key}`).toBeDefined();
        const pillBox = screen.boxes.find(
          (b) => Math.abs(b.h - 24) < 1e-6 && pillText!.x >= b.x && pillText!.x <= b.x + b.w,
        );
        expect(pillBox, `pill box for ${look.key}`).toBeDefined();
        expect(fixedMeasure(pillText!.text, pillText!.font)).toBeLessThanOrEqual(pillBox!.w);
      }
      expect(heights.size, `equal top panel height at ${targetPx}px: ${[...heights]}`).toBe(1);
    }
  });

  it("count draws the log figure first, smaller, in note", () => {
    const grid: Grid = { cols: 62, rows: 80, cw: 14, ch: 28 };
    const tasks = makeTasks(11, 11, { stepsPerTask: 5, logDone: 10, logActive: "11" });
    const withLog = deriveLook(
      workView(work({ tasks, log: { changedAt: now - 5 * 3_600_000, done: 10, active: "11" } })),
      { now, ownWorktree: true },
    );
    const sLog = layout(withLog, grid, fixedMeasure, REX_KEYS);
    const logIdx = sLog.texts.findIndex((t) => t.text === "10/11" && t.font.size === T.monoSm.size);
    const mainIdx = sLog.texts.findIndex((t) => t.text === "11/11" && t.font.size === T.display.size);
    expect(logIdx).toBeGreaterThanOrEqual(0);
    expect(mainIdx).toBeGreaterThan(logIdx);
    expect(sLog.svg).toContain(`fill="${STITCH.note}"`);

    const noLog = deriveLook(workView(work({ tasks: makeTasks(11, 11, { stepsPerTask: 5 }), log: undefined })), {
      now,
      ownWorktree: true,
    });
    const sNoLog = layout(noLog, grid, fixedMeasure, REX_KEYS);
    expect(sNoLog.texts.some((t) => t.text === "11/11" && t.font.size === T.display.size)).toBe(true);
    expect(sNoLog.texts.some((t) => t.text === "⋅")).toBe(false);

    const empty = deriveLook(view(), { now, ownWorktree: true });
    const sEmpty = layout(empty, grid, fixedMeasure, QUIT_KEYS);
    expect(sEmpty.texts.some((t) => t.text === "0/0" && t.font.size === T.display.size)).toBe(true);
    expect(sEmpty.svg).toContain(`fill="${STITCH.disabled}"`);
  });

  it("stepper uses outlined check for an unrecorded review and radio_button_checked for current", () => {
    const grid: Grid = { cols: 105, rows: 80, cw: 14, ch: 28 };
    const doneNoReview = allLooks().find((l) => l.key === "done")!;
    const sDone = layout(doneNoReview, grid, fixedMeasure, REX_KEYS);
    expect(sDone.svg).toContain(iconPath("check_circle", 0));

    const inProg = allLooks().find((l) => l.key === "in-progress")!;
    const sInProg = layout(inProg, grid, fixedMeasure, REX_KEYS);
    expect(sInProg.svg).toContain(iconPath("radio_button_checked", 1));
  });

  it('merged branch shows the merge icon and "→ main · merged"', () => {
    const grid: Grid = { cols: 80, rows: 80, cw: 14, ch: 28 };
    const mergedLook = deriveLook(
      workView(work({ tasks: makeTasks(3, 3), branch: "feat/done", merged: true, defaultBranch: "main" })),
      { now, ownWorktree: true },
    );
    const screen = layout(mergedLook, grid, fixedMeasure, REX_KEYS);
    expect(screen.svg).toContain(iconPath("mdi_source_merge", 0));
    expect(screen.lines.some((l) => l.spans.map((s) => s.t).join("").includes("→ main · merged"))).toBe(true);
  });

  it("rows draw the plan mark left and the log mark right, with no label text", () => {
    const grid: Grid = { cols: 62, rows: 80, cw: 14, ch: 28 };
    const tasks = [
      makeTask("1", "Ticked stopped", { steps: 2, ticked: 2, log: "active" }),
      makeTask("2", "Partial active", { steps: 2, ticked: 1, log: "active", phase: { step: "implementing" } }),
      makeTask("3", "Open", { steps: 2, ticked: 0 }),
    ];
    const inProg = deriveLook(workView(work({ tasks, log: { changedAt: now - 60_000, done: 0, active: "2" } })), {
      now,
      ownWorktree: true,
    });
    const sInProg = layout(inProg, grid, fixedMeasure, REX_KEYS);
    expect(sInProg.svg).toContain(`fill="${STITCH.dim}"`);
    expect(sInProg.svg).toContain(iconPath("contrast", 1));
    expect(sInProg.spinner).toBeDefined();
    expect(sInProg.spinner!.cx).toBeGreaterThan(200); // right side, not left side
    const taskCardTexts = sInProg.texts.filter((t) => t.cy > firstCardBottom(sInProg)).map((t) => t.text);
    expect(taskCardTexts).toEqual(["Tasks"]);

    const quiet = deriveLook(
      workView(work({ tasks, log: { changedAt: now - 3 * 3_600_000, done: 0, active: "2" } })),
      { now, ownWorktree: true },
    );
    const sQuiet = layout(quiet, grid, fixedMeasure, REX_KEYS);
    expect(sQuiet.svg).toContain(iconPath("pause_circle", 1));

    const blockedTasks = tasks.map((t) =>
      t.id === "2" ? { ...t, log: "blocked" as const, blockedText: "Need input" } : t,
    );
    const blocked = deriveLook(
      workView(work({ tasks: blockedTasks, log: { changedAt: now - 60_000, done: 0, active: "2" } })),
      { now, ownWorktree: true },
    );
    const sBlocked = layout(blocked, grid, fixedMeasure, REX_KEYS);
    expect(sBlocked.svg).toContain(iconPath("warning", 1));
  });

  it('key line reads "o open plan · ⌥⌘S hide" in Rex and "q quit" elsewhere; no "o" without a plan', () => {
    const grid: Grid = { cols: 62, rows: 80, cw: 14, ch: 28 };
    const inProg = allLooks().find((l) => l.key === "in-progress")!;
    const sRex = layout(inProg, grid, fixedMeasure, REX_KEYS);
    expect(sRex.lines.some((l) => l.spans.map((s) => s.t).join("") === "o open plan · ⌥⌘S hide")).toBe(true);

    const sQuit = layout(inProg, grid, fixedMeasure, QUIT_KEYS);
    expect(sQuit.lines.some((l) => l.spans.map((s) => s.t).join("") === "q quit")).toBe(true);

    const empty = allLooks().find((l) => l.key === "empty")!;
    const sNoPlan = layout(empty, grid, fixedMeasure, REX_KEYS);
    expect(sNoPlan.lines.some((l) => l.spans.map((s) => s.t).join("") === "⌥⌘S hide")).toBe(true);
    expect(sNoPlan.lines.some((l) => l.spans.map((s) => s.t).join("").includes("o open"))).toBe(false);

    const specNeedsYou = deriveLook(
      view(work({ kind: "spec", tasks: [], steps: 0, stepsTicked: 0, tasksTicked: 0 })),
      { now: Date.parse("2026-12-07T12:00:00Z"), ownWorktree: true, agent: { blocked: true, text: "Which API?" } },
    );
    expect(specNeedsYou.key).toBe("needs-you");
    const sSpec = layout(specNeedsYou, grid, fixedMeasure, REX_KEYS);
    expect(sSpec.lines.some((l) => l.spans.map((s) => s.t).join("").includes("o open"))).toBe(false);
  });

  it('compact card drops only the supporting line and the pill extra; its key line reads "o open · ⌥⌘S hide"', () => {
    const inProg = allLooks().find((l) => l.key === "in-progress")!;
    const grid: Grid = { cols: compactCol, rows: 80, cw: 14, ch: 28 };
    const s = layout(inProg, grid, fixedMeasure, REX_KEYS);
    expect(s.compact).toBe(true);
    expect(checkGrid(s, grid, fixedMeasure)).toEqual([]);
    expect(s.texts.some((t) => t.text === inProg.sub)).toBe(false);
    expect(s.texts.some((t) => t.text.includes("IMPLEMENTING"))).toBe(false);
    expect(s.texts.some((t) => t.text === "IN PROGRESS")).toBe(true);
    expect(s.texts.some((t) => t.text.startsWith("Task 8"))).toBe(true);
    expect(s.lines.some((l) => l.spans.map((sp) => sp.t).join("") === "o open · ⌥⌘S hide")).toBe(true);
  });

  it('other plans draw one line each under Tasks: "<plan> · <branch> · n/N"', () => {
    const grid: Grid = { cols: 80, rows: 80, cw: 14, ch: 28 };
    const mainWork = work({ tasks: makeTasks(4, 2, { partial: 1 }) });
    const otherWork = work({
      name: "2026-12-08-verdict",
      branch: "feat/review-verdict",
      tasks: makeTasks(5, 3, { partial: 1 }),
    });
    const l = deriveLook(view(mainWork, { other: [otherWork] }), { now, ownWorktree: true });
    const s = layout(l, grid, fixedMeasure, REX_KEYS);
    expect(checkGrid(s, grid, fixedMeasure)).toEqual([]);
    expect(s.lines.some((ln) => ln.spans.map((sp) => sp.t).join("") === "2026-12-08-verdict · feat/review-verdict · 3/5")).toBe(
      true,
    );
  });

  it("satisfies checkGrid and compact edge across every look key, cell size, and width", () => {
    const widths = [compactCol, fullEdgeCol, 62, 105];
    for (const look of allLooks()) {
      for (const cell of cells) {
        for (const cols of widths) {
          const grid: Grid = { cols, rows: 80, ...cell };
          const screen = layout(look, grid, fixedMeasure, REX_KEYS);
          expect(checkGrid(screen, grid, fixedMeasure), `${look.key} ${cell.cw}x${cell.ch} w=${cols}`).toEqual([]);
          expect(screen.compact, `${look.key} w=${cols}`).toBe(cols === compactCol);
        }
      }
    }
  });

  it.skipIf(!installedFonts)(
    "satisfies checkGrid with real font metrics and renders valid SVG with resvg",
    async () => {
      const measure = createMeasure(installedFonts as string[]);
      const { Resvg } = await import(Bun.resolveSync("@resvg/resvg-js", join(binRoot, "src", "sptrack")));
      const looks = allLooks();
      for (const look of looks) {
        for (const cell of cells) {
          for (const cols of [compactCol, fullEdgeCol, 62, 105]) {
            const grid: Grid = { cols, rows: 80, ...cell };
            const screen = layout(look, grid, measure, REX_KEYS);
            expect(checkGrid(screen, grid, measure), `${look.key} real w=${cols}`).toEqual([]);
          }
        }
      }
      for (const look of [looks[1]!, looks[6]!]) {
        const screen = layout(look, { cols: 62, rows: 80, cw: 14, ch: 28 }, measure, REX_KEYS);
        const png = new Resvg(screen.svg, {
          font: { loadSystemFonts: false, fontFiles: installedFonts, defaultFontFamily: "Inter" },
        })
          .render()
          .asPng();
        expect(png.length).toBeGreaterThan(0);
      }
    },
  );

  it("handles 1x1 and 0x0 grids without throwing or emitting Lines outside the grid", () => {
    for (const look of allLooks()) {
      for (const cell of cells) {
        const oneByOne: Grid = { cols: 1, rows: 1, ...cell };
        const s1 = layout(look, oneByOne, fixedMeasure, REX_KEYS);
        expect(checkGrid(s1, oneByOne, fixedMeasure)).toEqual([]);

        const zeroByZero: Grid = { cols: 0, rows: 0, ...cell };
        const s0 = layout(look, zeroByZero, fixedMeasure, REX_KEYS);
        expect(checkGrid(s0, zeroByZero, fixedMeasure)).toEqual([]);
        expect(s0.lines).toEqual([]);
        expect(s0.height).toBe(0);
        expect(s0.compact).toBe(true);
      }
    }
  });

  it("checkGrid reports box edges inside line rows, out-of-bounds lines, and overflowing ImageTexts", () => {
    const grid: Grid = { cols: 40, rows: 20, cw: 14, ch: 28 };
    const s = grid.cw / (13 * 0.586);
    const rowH = grid.ch / s;
    const base: Screen = {
      svg: "",
      boxes: [{ x: 0, y: 2 * rowH, w: 10, h: rowH }],
      texts: [{ x: 0, cy: 10, text: "hi", font: T.body, maxW: 50, anchor: "start" }],
      lines: [{ row: 2, col: 0, spans: [{ t: "ok", tone: "text" }], maxCols: 10 }],
      height: 100,
      compact: false,
    };
    expect(checkGrid(base, grid)).toEqual([]);

    const bad: Screen = {
      ...base,
      boxes: [
        { x: 0, y: 2 * rowH + 3, w: 10, h: rowH },
        { x: 0, y: rowH, w: 10, h: rowH + 4 },
      ],
      texts: [{ x: 0, cy: 10, text: "too wide text", font: T.body, maxW: 10, anchor: "start" }],
      lines: [
        { row: 2, col: -1, spans: [{ t: "abcdef", tone: "text" }], maxCols: 3 },
        { row: 2, col: 36, spans: [{ t: "abcdef", tone: "text" }], maxCols: 10 },
        { row: 20, col: 0, spans: [{ t: "x", tone: "text" }], maxCols: 1 },
        { row: 1.5, col: 0, spans: [{ t: "x", tone: "text" }], maxCols: 1 },
      ],
    };
    const errs = checkGrid(bad, grid);
    expect(errs).toHaveLength(8);
  });
});

describe("layout tasks", () => {
  function lineText(line: Screen["lines"][number]): string {
    return line.spans.map((sp) => sp.t).join("");
  }

  function findLine(screen: Screen, prefix: string): Screen["lines"][number] | undefined {
    return screen.lines.find((l) => lineText(l).startsWith(prefix));
  }

  it("folding keeps the current row and only folds rows whose marks agree", () => {
    const now = LAYOUT_NOW;
    const tasks = [
      makeTask("1", "One", { steps: 2, ticked: 2, log: "done" }),
      makeTask("2", "Two", { steps: 2, ticked: 2, log: "done" }),
      makeTask("3", "Three", { steps: 2, ticked: 2, log: "done" }),
      makeTask("4", "Four disagree", { steps: 2, ticked: 2, log: "active" }), // stopped -> disagrees!
      makeTask("5", "Five current", { steps: 2, ticked: 1, log: "active", phase: { step: "implementing" } }),
      makeTask("6", "Six disagree", { steps: 2, ticked: 0, log: "done" }), // open + complete -> disagrees!
      makeTask("7", "Seven", { steps: 2, ticked: 0 }),
      makeTask("8", "Eight", { steps: 2, ticked: 0 }),
      makeTask("9", "Nine", { steps: 2, ticked: 0 }),
    ];
    const look = deriveLook(workView(work({ tasks, log: { changedAt: now - 60_000, done: 4, active: "5" } })), {
      now,
      ownWorktree: true,
    });

    // Short enough to force folding, tall enough to stay full (not compact)
    const cell = LAYOUT_CELLS[0];
    const rowH = layoutRowH(cell);
    const full = layout(look, { cols: 62, rows: 80, ...cell }, fixedMeasure, REX_KEYS);
    const fullRows = Math.ceil(full.height / rowH);
    const folded = layout(look, { cols: 62, rows: fullRows - 6, ...cell }, fixedMeasure, REX_KEYS);

    expect(folded.compact).toBe(false);
    expect(checkGrid(folded, { cols: 62, rows: fullRows - 6, ...cell }, fixedMeasure)).toEqual([]);
    // Agreeing ticked rows 1-3 folded
    expect(findLine(folded, "1–3 · three tasks ✓")).toBeDefined();
    expect(findLine(folded, "1. ")).toBeUndefined();
    // Disagreeing row 4 stays unfolded!
    expect(findLine(folded, "4. Four disagree")).toBeDefined();
    // Current row 5 never folds!
    expect(findLine(folded, "5. Five current")).toBeDefined();
    // Disagreeing row 6 stays unfolded!
    expect(findLine(folded, "6. Six disagree")).toBeDefined();
    // Agreeing open rows 7-9 fold when needed
    const evenShorter = layout(look, { cols: 62, rows: fullRows - 12, ...cell }, fixedMeasure, REX_KEYS);
    expect(evenShorter.compact).toBe(false);
    expect(findLine(evenShorter, "7–9 · three to do")).toBeDefined();
    expect(findLine(evenShorter, "4. Four disagree")).toBeDefined();
    expect(findLine(evenShorter, "5. Five current")).toBeDefined();
    expect(findLine(evenShorter, "6. Six disagree")).toBeDefined();
  });

  it("satisfies Math.ceil(height / rowH) <= rows whenever not compact across heights", () => {
    const heights = [1, 5, 10, 12, 20, 25, 30, 35, 40, 48, 60, 80];
    for (const look of allLooks()) {
      for (const cell of LAYOUT_CELLS) {
        const rowH = layoutRowH(cell);
        for (const rows of heights) {
          const grid: Grid = { cols: 62, rows, ...cell };
          const screen = layout(look, grid, fixedMeasure, REX_KEYS);
          expect(checkGrid(screen, grid, fixedMeasure), `${look.key} ${cell.cw}x${cell.ch} r=${rows}`).toEqual([]);
          if (!screen.compact) {
            expect(Math.ceil(screen.height / rowH), `${look.key} ${cell.cw}x${cell.ch} r=${rows}`).toBeLessThanOrEqual(
              rows,
            );
          }
        }
      }
    }
  });
});

describe("kitty", () => {
  const parseChunks = (seq: string): Array<{ header: string; payload: string }> => {
    const chunks: Array<{ header: string; payload: string }> = [];
    const re = /\x1b_G([^;]*);([^\x1b]*)\x1b\\/g;
    for (const match of seq.matchAll(re)) {
      chunks.push({ header: match[1] ?? "", payload: match[2] ?? "" });
    }
    return chunks;
  };

  it("chunks 10 000 bytes into <= 4096 base64 payloads with m=1 then m=0 and round-trips", () => {
    const bytes = new Uint8Array(10_000);
    for (let i = 0; i < bytes.length; i++) bytes[i] = i & 0xff;

    const seq = transmit(bytes, 1, { display: true, z: -1 });
    const chunks = parseChunks(seq);
    expect(chunks.length).toBe(4);
    expect(chunks[0]!.header).toContain("a=T");
    expect(chunks[0]!.header).toContain("f=100");
    expect(chunks[0]!.header).toContain("i=1");
    expect(chunks[0]!.header).toContain("z=-1");
    expect(chunks[0]!.header).toContain("C=1");
    expect(chunks[0]!.header).toContain("q=2");

    for (let i = 0; i < chunks.length; i++) {
      const c = chunks[i]!;
      expect(c.payload.length).toBeLessThanOrEqual(4096);
      if (i < chunks.length - 1) {
        expect(c.header).toContain("m=1");
        expect(c.header).not.toContain("m=0");
      } else {
        expect(c.header).toContain("m=0");
        expect(c.header).not.toContain("m=1");
      }
      if (i > 0) {
        expect(c.header).toMatch(/^m=[01]$/);
      }
    }

    const decoded = Buffer.from(chunks.map((c) => c.payload).join(""), "base64");
    expect(new Uint8Array(decoded)).toEqual(bytes);
  });

  it("supports transmit without display, empty buffers, place, deleteAll, and deleteImage", () => {
    const stored = transmit(new Uint8Array([1, 2, 3]), 100, { display: false });
    expect(stored).toContain("a=t,");
    expect(stored).toContain("i=100,");
    expect(stored).not.toContain("z=");
    expect(stored).toContain("m=0;");

    const empty = transmit(new Uint8Array(0), 7, { display: false });
    expect(empty).toBe("\x1b_Ga=t,f=100,i=7,C=1,q=2,m=0;\x1b\\");

    expect(place(100, 12, 5, 1)).toBe("\x1b_Ga=p,i=100,p=1,X=12,Y=5,z=1,C=1,q=2\x1b\\");
    expect(deleteAll()).toContain("a=d");
    expect(deleteAll()).toContain("d=A");
    expect(deleteAll()).toBe("\x1b_Ga=d,d=A,q=2\x1b\\");
    expect(deleteImage(100)).toBe("\x1b_Ga=d,d=i,i=100,p=1,q=2\x1b\\");
  });
});

describe("chrome", () => {
  const interOnlyFonts = ["Inter-Regular.ttf", "Inter-SemiBold.ttf", "Inter-Bold.ttf"].map((name) =>
    join(binRoot, "src", "sptrack", "assets", "fonts", name),
  );
  const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it("renders a PNG once per SVG hash with Inter-only fontFiles and skips unchanged frames", () => {
    const chrome = createChrome(interOnlyFonts);
    const grid: Grid = { cols: 62, rows: 48, cw: 14, ch: 28 };
    const now = Date.parse("2026-12-07T12:00:00Z");

    const lookA = deriveLook(view(work({ changedAt: now - 1_000 })), { now, ownWorktree: true, quietAfter: 600_000 });
    const lookB = deriveLook(view(work({ tasks: makeTasks(8, 8), log: undefined, changedAt: now - 1_000 })), {
      now,
      ownWorktree: true,
      quietAfter: 600_000,
    });
    const screenA = layout(lookA, grid, fixedMeasure);
    const screenB = layout(lookB, grid, fixedMeasure);

    const first = chrome.frame(screenA, grid);
    expect(first).toBeDefined();
    expect(first).toContain("a=T");
    expect(first).toContain("i=1");
    expect(first).toContain("z=-1");
    expect(first).toContain("iVBORw0KGgo");

    expect(chrome.frame(screenA, grid)).toBeUndefined();

    const second = chrome.frame(screenB, grid);
    expect(second).toBeDefined();
    expect(second).toContain("iVBORw0KGgo");

    expect(chrome.frame({ ...screenB, svg: "" }, grid)).toBeUndefined();
  });

  it("renders 12 spinner PNG frames once per (size, tone, s) and returns the cached array reference", () => {
    const chrome = createChrome(interOnlyFonts);
    const frames1 = chrome.spinnerFrames(20, "accent", 1.84);
    expect(frames1).toHaveLength(12);
    for (const png of frames1) {
      expect(png).toBeInstanceOf(Uint8Array);
      expect(png.subarray(0, 8)).toEqual(PNG_SIG);
    }

    const frames2 = chrome.spinnerFrames(20, "accent", 1.84);
    expect(frames2).toBe(frames1);
  });
});

describe("input", () => {
  it("recognises cell size, kitty status, DA1, other replies without leaking keys, and plain keys including Ctrl+C", () => {
    const tokenize = createTokenizer();

    expect(tokenize("\x1b[6;28;14t")).toEqual([{ kind: "cell", cw: 14, ch: 28 }]);
    expect(tokenize("\x1b[6;0;14t")).toEqual([{ kind: "reply" }]);
    expect(tokenize("\x1b[6;28;0t")).toEqual([{ kind: "reply" }]);
    expect(tokenize("\x1b[8;24;80t")).toEqual([{ kind: "reply" }]);

    expect(tokenize("\x1b_Gi=31;OK\x1b\\")).toEqual([{ kind: "kitty", ok: true }]);
    expect(tokenize("\x1b_Gi=31;EINVAL:bad\x1b\\")).toEqual([{ kind: "kitty", ok: false }]);
    expect(tokenize("\x1b_G;ENOTSUP\x1b\\")).toEqual([{ kind: "kitty", ok: false }]);

    expect(tokenize("x\x1b[?62;4c")).toEqual([{ kind: "key", key: "x" }, { kind: "da1" }]);
    expect(tokenize("\x1b[>0;10;1c")).toEqual([{ kind: "reply" }]);

    expect(tokenize("\x1b]11;rgb:qq\x07")).toEqual([{ kind: "reply" }]);
    expect(tokenize("\x1b]0;title q\x1b\\")).toEqual([{ kind: "reply" }]);
    expect(tokenize("\x1b_other q\x1b\\")).toEqual([{ kind: "reply" }]);
    expect(tokenize("\x1bP1$rq\x1b\\")).toEqual([{ kind: "reply" }]);
    expect(tokenize("\x1b[31m")).toEqual([{ kind: "reply" }]);
    expect(tokenize("\x1b[1 q")).toEqual([{ kind: "reply" }]);
    expect(tokenize("\x1bM")).toEqual([{ kind: "key", key: "M" }]);
    expect(tokenize("\x1bq")).toEqual([{ kind: "key", key: "q" }]);

    expect(tokenize("q\x03🚀")).toEqual([
      { kind: "key", key: "q" },
      { kind: "key", key: "\x03" },
      { kind: "key", key: "🚀" },
    ]);
    expect(tokenize("")).toEqual([]);
  });

  it("buffers incomplete CSI, OSC, APC, DCS, and ESC sequences across chunks including split ST", () => {
    const tokenize = createTokenizer();

    expect(tokenize("\x1b[6;2")).toEqual([]);
    expect(tokenize("8;14tq")).toEqual([
      { kind: "cell", cw: 14, ch: 28 },
      { kind: "key", key: "q" },
    ]);

    expect(tokenize("\x1b_Gi=31;OK\x1b")).toEqual([]);
    expect(tokenize("\\q")).toEqual([
      { kind: "kitty", ok: true },
      { kind: "key", key: "q" },
    ]);

    expect(tokenize("\x1b]11;rgb:qq\x1b")).toEqual([]);
    expect(tokenize("\\")).toEqual([{ kind: "reply" }]);

    expect(tokenize("\x1bPq\x1b")).toEqual([]);
    expect(tokenize("\\")).toEqual([{ kind: "reply" }]);

    expect(tokenize("\x1b")).toEqual([]);
    expect(tokenize("[?62;4c")).toEqual([{ kind: "da1" }]);

    const streamed = "\x1b[6;45;18t\x1b_Gi=31;OK\x1b\\\x03";
    const tokens: Token[] = [];
    for (const ch of streamed) tokens.push(...tokenize(ch));
    expect(tokens).toEqual([
      { kind: "cell", cw: 18, ch: 45 },
      { kind: "kitty", ok: true },
      { kind: "key", key: "\x03" },
    ]);
  });

  it("recovers safely from interrupted or oversized malformed sequences without leaking keys", () => {
    const tokenize = createTokenizer();

    expect(tokenize("\x1b[6;\x03")).toEqual([
      { kind: "reply" },
      { kind: "key", key: "\x03" },
    ]);
    expect(tokenize("\x1b[6;\x1b[6;28;14t")).toEqual([
      { kind: "reply" },
      { kind: "cell", cw: 14, ch: 28 },
    ]);
    expect(tokenize("\x1b_Gi=31\x1b[?62;4c")).toEqual([
      { kind: "reply" },
      { kind: "da1" },
    ]);

    expect(tokenize(`\x1b[${"1".repeat(500)}qa`)).toEqual([
      { kind: "reply" },
      { kind: "key", key: "a" },
    ]);
    expect(tokenize(`\x1b]${"q".repeat(10000)}`)).toEqual([{ kind: "reply" }]);
    expect(tokenize("more\x07a")).toEqual([{ kind: "key", key: "a" }]);
  });
});

describe("term", () => {
  it("writes in order one at a time, including re-entrant sends", () => {
    const written: string[] = [];
    let active = 0;
    let maxActive = 0;
    let closed = 0;

    const out = createOutput(
      (s) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        written.push(s);
        if (s === "first") {
          out.send("second");
          out.send("third");
        }
        active -= 1;
      },
      () => {
        closed += 1;
      },
    );

    out.send("first");
    expect(written).toEqual(["first", "second", "third"]);
    expect(maxActive).toBe(1);
    expect(closed).toBe(0);
  });

  it("calls onClosed once and drops later sends on EIO or EPIPE, while rethrowing other errors", () => {
    for (const code of ["EIO", "EPIPE"] as const) {
      const written: string[] = [];
      let closed = 0;
      const out = createOutput(
        (s) => {
          if (s === "two") throw Object.assign(new Error(code), { code });
          written.push(s);
        },
        () => {
          closed += 1;
        },
      );

      out.send("one");
      out.send("two");
      out.send("three");
      out.send("four");
      expect(written).toEqual(["one"]);
      expect(closed).toBe(1);
    }

    let unexpectedClosed = 0;
    const out = createOutput(
      () => {
        throw new Error("boom");
      },
      () => {
        unexpectedClosed += 1;
      },
    );
    expect(() => out.send("x")).toThrow("boom");
    expect(unexpectedClosed).toBe(0);
  });

  it("resolves matching tokens, drops unawaited or late tokens, and supports concurrent waiters", async () => {
    const replies = createReplies();

    expect(await replies.wait(["cell"], 20)).toBeUndefined();

    // Late token fed while nobody is waiting must be dropped.
    replies.feed({ kind: "cell", cw: 14, ch: 28 });

    const nextWait = replies.wait(["cell"], 20);
    // Unmatched tokens must not resolve nextWait.
    replies.feed({ kind: "reply" });
    replies.feed({ kind: "da1" });
    replies.feed({ kind: "cell", cw: 18, ch: 45 });
    expect(await nextWait).toEqual({ kind: "cell", cw: 18, ch: 45 });

    // Concurrent waiters (e.g., startup cell + kitty/da1 queries).
    const p1 = Promise.all([replies.wait(["cell"], 50), replies.wait(["kitty", "da1"], 50)]);
    replies.feed({ kind: "da1" });
    replies.feed({ kind: "cell", cw: 14, ch: 28 });
    expect(await p1).toEqual([{ kind: "cell", cw: 14, ch: 28 }, { kind: "da1" }]);

    const p2 = Promise.all([replies.wait(["cell"], 50), replies.wait(["kitty", "da1"], 50)]);
    replies.feed({ kind: "kitty", ok: true });
    replies.feed({ kind: "cell", cw: 16, ch: 32 });
    expect(await p2).toEqual([{ kind: "cell", cw: 16, ch: 32 }, { kind: "kitty", ok: true }]);

    // Two concurrent waiters on the same kind resolve in FIFO order; second times out if only one token arrives.
    const wA = replies.wait(["cell"], 20);
    const wB = replies.wait(["cell"], 20);
    replies.feed({ kind: "cell", cw: 10, ch: 20 });
    expect(await wA).toEqual({ kind: "cell", cw: 10, ch: 20 });
    expect(await wB).toBeUndefined();
  });
});

describe("live", () => {
  const baseNow = Date.parse("2026-12-07T12:00:00Z");

  function liveFontHome(): string {
    if (installedFonts !== undefined) return homedir();
    const home = temp("sptrack-fonts-home-");
    const fontsDir = join(home, "Library", "Fonts");
    mkdirSync(fontsDir, { recursive: true });
    const fallbackTtf = join(binRoot, "src", "sptrack", "assets", "fonts", "Inter-Regular.ttf");
    for (const weight of ["Regular", "SemiBold", "Bold"]) {
      copyFileSync(fallbackTtf, join(fontsDir, `CaskaydiaMonoNerdFont-${weight}.ttf`));
    }
    return home;
  }

  function fakeTerm(
    opts: {
      cols?: number;
      rows?: number;
      onWrite?: (s: string, ctrl: { emit: (chunk: string) => void; writes: string[] }) => void;
    } = {},
  ) {
    const writes: string[] = [];
    let onDataCb: ((chunk: string) => void) | undefined;
    const state = { cols: opts.cols ?? 62, rows: opts.rows ?? 48 };
    const emit = (chunk: string) => {
      onDataCb?.(chunk);
    };
    return {
      writes,
      emit,
      setSize(cols: number, rows: number) {
        state.cols = cols;
        state.rows = rows;
      },
      term: {
        write(s: string) {
          writes.push(s);
          opts.onWrite?.(s, { emit, writes });
        },
        onData(cb: (chunk: string) => void) {
          onDataCb = cb;
        },
        size() {
          return { cols: state.cols, rows: state.rows };
        },
      },
    };
  }

  function kittyCapableTerm(cols = 62, rows = 48, cellReply = "\x1b[6;28;14t") {
    let reply = cellReply;
    const ft = fakeTerm({
      cols,
      rows,
      onWrite(s, ctrl) {
        if (s.includes("\x1b[16t")) ctrl.emit(reply);
        if (s.includes("\x1b_Gi=31")) ctrl.emit("\x1b_Gi=31;OK\x1b\\");
      },
    });
    return Object.assign(ft, {
      setCellReply(next: string) {
        reply = next;
      },
    });
  }

  function countMatches(text: string, needle: string): number {
    if (needle === "") return 0;
    return text.split(needle).length - 1;
  }

  it("keeps the chrome placed on a redraw with an unchanged picture: no ED 2, only text rows erased", async () => {
    const ft = kittyCapableTerm();
    const currentView = view(work({ tasks: [makeTask("1", "One", { steps: 2, ticked: 0 })], log: undefined }));
    const live = runLive({
      snapshot: () => ({ view: currentView, ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: () => {},
      queryTimeoutMs: 50,
    });
    liveStops.push(() => live.stop());
    await Bun.sleep(60);
    const before = ft.writes.length;
    expect(ft.writes.join("")).toContain("\x1b_Ga=T");
    live.redraw();
    const after = ft.writes.slice(before).join("");
    expect(after).not.toContain("\x1b[2J");
    expect(after).not.toContain("\x1b_Ga=T");
    expect(after).toContain("\x1b[2K");
  });

  it("enters image mode on cell + kitty OK, emits synced chrome and OSC 8 truecolor text without background", async () => {
    const ft = kittyCapableTerm();
    const exitCodes: number[] = [];
    const currentView = view(
      work({
        tasks: [
          makeTask("1", "Read [runbook](https://x.y) and **deploy**", { steps: 2, ticked: 0 }),
          makeTask("2", "Verify", { steps: 2, ticked: 0 }),
        ],
        log: undefined,
      }),
    );

    const live = runLive({
      snapshot: () => ({ view: currentView, ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: (code) => exitCodes.push(code),
      queryTimeoutMs: 50,
    });
    liveStops.push(() => live.stop());

    await Bun.sleep(20);
    const joined = ft.writes.join("");
    expect(joined.startsWith("\x1b[?1049h\x1b[?25l")).toBe(true);
    expect(joined).toContain("\x1b_Ga=T");
    expect(joined).toContain("\x1b[?2026h");
    expect(joined).toContain("\x1b[?2026l");
    expect(joined).toContain("\x1b[2J");
    expect(joined).toContain("\x1b]8;;https://x.y\x1b\\runbook\x1b]8;;\x1b\\");
    expect(joined).toMatch(/\x1b\[0;(?:1;)?38;2;\d+;\d+;\d+m/);
    expect(joined).not.toMatch(/\x1b\[(?:[0-9]*;)*48;/);
    expect(exitCodes).toEqual([]);
  });

  it("falls back to cell renderer on query timeout, DA1-before-kitty, or kitty error", async () => {
    // 1) No answers at all -> timeout fallback
    const silent = fakeTerm({ cols: 40, rows: 30 });
    const silentExits: number[] = [];
    const sample = view(work());
    const liveSilent = runLive({
      snapshot: () => ({ view: sample, ownWorktree: true }),
      term: silent.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: (code) => silentExits.push(code),
      queryTimeoutMs: 25,
    });
    liveStops.push(() => liveSilent.stop());

    await Bun.sleep(50);
    const silentOut = silent.writes.join("");
    const queryIdx = silent.writes.findIndex((w) => w.includes("\x1b[16t"));
    expect(queryIdx).toBeGreaterThanOrEqual(0);
    const afterQuery = silent.writes.slice(queryIdx + 1).join("");
    expect(afterQuery).not.toContain("\x1b_G");
    expect(silentOut).not.toContain("\x1b_Ga=T");
    expect(silentOut).toContain("IN PROGRESS");
    expect(silentOut).toContain("\x1b[H");
    expect(silentExits).toEqual([]);

    // 2) DA1 arrives before Kitty -> fallback immediately
    const da1First = fakeTerm({
      cols: 40,
      rows: 30,
      onWrite(s, ctrl) {
        if (s.includes("\x1b[16t")) {
          ctrl.emit("\x1b[6;28;14t\x1b[?62;4c");
        }
      },
    });
    const liveDa1 = runLive({
      snapshot: () => ({ view: sample, ownWorktree: true }),
      term: da1First.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: () => {},
      queryTimeoutMs: 50,
    });
    liveStops.push(() => liveDa1.stop());
    await Bun.sleep(20);
    expect(da1First.writes.join("")).not.toContain("\x1b_Ga=T");
    expect(da1First.writes.join("")).toContain("IN PROGRESS");

    // 3) Kitty error -> fallback
    const kittyErr = fakeTerm({
      cols: 40,
      rows: 30,
      onWrite(s, ctrl) {
        if (s.includes("\x1b[16t")) {
          ctrl.emit("\x1b[6;28;14t\x1b_Gi=31;ENOTSUP\x1b\\");
        }
      },
    });
    const liveErr = runLive({
      snapshot: () => ({ view: sample, ownWorktree: true }),
      term: kittyErr.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: () => {},
      queryTimeoutMs: 50,
    });
    liveStops.push(() => liveErr.stop());
    await Bun.sleep(20);
    expect(kittyErr.writes.join("")).not.toContain("\x1b_Ga=T");
    expect(kittyErr.writes.join("")).toContain("IN PROGRESS");
  });

  it("goes straight to fallback when NO_COLOR is set without sending any query", () => {
    const ft = fakeTerm({ cols: 40, rows: 30 });
    const exitCodes: number[] = [];
    const live = runLive({
      snapshot: () => ({ view: view(work()), ownWorktree: true }),
      term: ft.term,
      env: { NO_COLOR: "1" },
      home: liveFontHome(),
      now: () => baseNow,
      exit: (code) => exitCodes.push(code),
    });
    liveStops.push(() => live.stop());

    const joined = ft.writes.join("");
    expect(joined).not.toContain("\x1b[16t");
    expect(joined).not.toContain("\x1b[c");
    expect(joined).not.toContain("\x1b_G");
    expect(joined).toContain("IN PROGRESS");
    expect(exitCodes).toEqual([]);
  });

  it("ignores q inside replies, restores in order and exits 0 on q or Ctrl+C, and keeps stop idempotent", async () => {
    const ft = kittyCapableTerm();
    const exitCodes: number[] = [];
    const live = runLive({
      snapshot: () => ({ view: view(work({ tasks: makeTasks(4, 0), log: undefined })), ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: (code) => exitCodes.push(code),
      queryTimeoutMs: 50,
    });
    liveStops.push(() => live.stop());
    await Bun.sleep(20);

    ft.emit("\x1b]11;rgb:qq\x07");
    ft.emit("\x1b]0;title ");
    ft.emit("q\x1b\\");
    expect(exitCodes).toEqual([]);

    const beforeQuit = ft.writes.length;
    ft.emit("q");
    expect(exitCodes).toEqual([0]);
    const tail = ft.writes.slice(beforeQuit).join("");
    const idxDelete = tail.indexOf("a=d");
    const idxCursor = tail.indexOf("\x1b[?25h");
    const idxAltOff = tail.indexOf("\x1b[?1049l");
    expect(idxDelete).toBeGreaterThanOrEqual(0);
    expect(idxCursor).toBeGreaterThan(idxDelete);
    expect(idxAltOff).toBeGreaterThan(idxCursor);

    const lenAfterQuit = ft.writes.length;
    live.stop();
    expect(ft.writes.length).toBe(lenAfterQuit);

    // Ctrl+C during startup probe quits and restores immediately
    const probingTerm = fakeTerm();
    const probeExits: number[] = [];
    const liveProbe = runLive({
      snapshot: () => ({ view: view(work({ tasks: makeTasks(4, 0), log: undefined })), ownWorktree: true }),
      term: probingTerm.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: (code) => probeExits.push(code),
      queryTimeoutMs: 200,
    });
    liveStops.push(() => liveProbe.stop());
    probingTerm.emit("\x03");
    expect(probeExits).toEqual([0]);
    expect(probingTerm.writes.join("")).toContain("\x1b[?1049l");
  });

  it("writes no second a=T on redraw when chrome is unchanged, even when age changes", async () => {
    const ft = kittyCapableTerm();
    let clock = baseNow;
    let currentView = view(work({ tasks: makeTasks(4, 0), log: undefined, changedAt: baseNow - 2 * 60_000 }));
    const live = runLive({
      snapshot: () => ({ view: currentView, ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => clock,
      exit: () => {},
      queryTimeoutMs: 50,
    });
    liveStops.push(() => live.stop());
    await Bun.sleep(20);

    expect(countMatches(ft.writes.join(""), "a=T")).toBe(1);

    // Unchanged view redraw
    live.redraw();
    expect(countMatches(ft.writes.join(""), "a=T")).toBe(1);

    // Age-only change: terminal text updates, chrome is NOT resent
    clock += 60_000;
    const beforeAge = ft.writes.length;
    live.redraw();
    const ageWrites = ft.writes.slice(beforeAge).join("");
    expect(ageWrites).toContain("updated 3m ago");
    expect(ageWrites).not.toContain("a=T");
    expect(ageWrites).not.toContain("a=d");

    // Material state change: new chrome IS sent
    currentView = view(work({ tasks: makeTasks(4, 4), log: undefined, changedAt: baseNow - 2 * 60_000 }));
    live.redraw();
    expect(countMatches(ft.writes.join(""), "a=T")).toBe(2);
  });

  it("handles EIO and EPIPE from write by stopping and calling exit(0) without throwing", async () => {
    for (const code of ["EIO", "EPIPE"] as const) {
      let count = 0;
      const exitCodes: number[] = [];
      const ft = fakeTerm({
        onWrite() {
          count += 1;
          if (count >= 2) {
            throw Object.assign(new Error(code), { code });
          }
        },
      });
      let live: ReturnType<typeof runLive> | undefined;
      expect(() => {
        live = runLive({
          snapshot: () => ({ view: view(work()), ownWorktree: true }),
          term: ft.term,
          env: { NO_COLOR: "1" },
          home: liveFontHome(),
          now: () => baseNow,
          exit: (c) => exitCodes.push(c),
        });
      }).not.toThrow();
      if (live) liveStops.push(() => live!.stop());
      expect(exitCodes).toEqual([0]);
    }
  });

  it("restores terminal, writes error naming missing font to stderr, and exits 1 when Cascadia is missing", async () => {
    const emptyHome = temp("sptrack-empty-home-");
    const ft = kittyCapableTerm();
    const exitCodes: number[] = [];
    const stderrChunks: string[] = [];

    const live = runLive({
      snapshot: () => ({ view: view(work()), ownWorktree: true }),
      term: ft.term,
      env: {},
      home: emptyHome,
      now: () => baseNow,
      exit: (code) => exitCodes.push(code),
      stderr: (s) => stderrChunks.push(s),
      queryTimeoutMs: 50,
    });
    liveStops.push(() => live.stop());

    await Bun.sleep(20);
    expect(exitCodes).toEqual([1]);
    expect(stderrChunks.join("")).toContain("CaskaydiaMonoNerdFont-Regular.ttf");
    const out = ft.writes.join("");
    const idxDelete = out.indexOf("a=d");
    const idxCursor = out.indexOf("\x1b[?25h");
    const idxAltOff = out.indexOf("\x1b[?1049l");
    expect(idxDelete).toBeGreaterThanOrEqual(0);
    expect(idxCursor).toBeGreaterThan(idxDelete);
    expect(idxAltOff).toBeGreaterThan(idxCursor);
  });

  it("transmits and ticks spinner frames on spinIntervalMs and stops ticking when spinner disappears", async () => {
    const ft = kittyCapableTerm();
    let clock = baseNow;
    let currentView = view(
      work({
        tasks: makeTasks(8, 4, { partial: 2, logDone: 4, logActive: "5" }),
        log: { changedAt: baseNow - 2 * 60_000, done: 4, active: "5" },
        changedAt: baseNow - 2 * 60_000,
      }),
    );
    const live = runLive({
      snapshot: () => ({ view: currentView, ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => clock,
      exit: () => {},
      queryTimeoutMs: 50,
      spinIntervalMs: 15,
    });
    liveStops.push(() => live.stop());

    await Bun.sleep(15);
    const initial = ft.writes.join("");
    for (let f = 0; f < 12; f++) {
      expect(initial).toContain(`a=t,f=100,i=${100 + f},`);
    }
    expect(initial).toContain("a=p,i=100,p=1,");
    expect(initial).toContain(",z=1,");

    await Bun.sleep(30);
    const ticked = ft.writes.join("");
    expect(ticked).toContain("\x1b7");
    expect(ticked).toContain("a=p,i=101,p=1,");
    expect(ticked).toContain("a=d,d=i,i=100,p=1,");
    expect(ticked).toContain("\x1b8");

    // Age-only redraw does not retransmit the 12 spinner frames
    clock += 60_000;
    const beforeAge = ft.writes.length;
    live.redraw();
    expect(ft.writes.slice(beforeAge).join("")).not.toContain("a=t,");

    // Transition to done removes spinner and clears its timer
    currentView = view(work({ tasks: makeTasks(8, 8), log: undefined, changedAt: baseNow - 2 * 60_000 }));
    live.redraw();
    const afterDone = ft.writes.length;
    await Bun.sleep(40);
    expect(ft.writes.slice(afterDone).join("")).not.toContain("a=p,");
  });

  it("debounces resize, re-queries cell size, and redraws with updated dimensions", async () => {
    const ft = kittyCapableTerm(62, 48, "\x1b[6;28;14t");
    const live = runLive({
      snapshot: () => ({ view: view(work({ tasks: makeTasks(4, 0), log: undefined })), ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: () => {},
      queryTimeoutMs: 50,
      resizeDebounceMs: 25,
    });
    liveStops.push(() => live.stop());

    await Bun.sleep(15);
    const writesAfterStart = ft.writes.length;
    expect(countMatches(ft.writes.join(""), "\x1b[16t")).toBe(1);

    ft.setCellReply("\x1b[6;45;18t");
    ft.setSize(80, 48);
    live.resize();
    live.resize();
    live.resize();

    // Debounced: no immediate query right after burst
    expect(countMatches(ft.writes.slice(writesAfterStart).join(""), "\x1b[16t")).toBe(0);

    await Bun.sleep(50);
    const resizeWrites = ft.writes.slice(writesAfterStart).join("");
    expect(countMatches(resizeWrites, "\x1b[16t")).toBe(1);
    expect(resizeWrites).toContain("a=T");
  });

  it("ignores non-quit keys during startup timeout, drops late query replies after fallback, and still exits cleanly on q", async () => {
    const ft = fakeTerm({ cols: 40, rows: 30 });
    const exitCodes: number[] = [];
    const live = runLive({
      snapshot: () => ({ view: view(work()), ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: (code) => exitCodes.push(code),
      queryTimeoutMs: 25,
    });
    liveStops.push(() => live.stop());

    // Non-quit keys and a partial reply typed during the timeout window
    ft.emit("abc");
    ft.emit("\x1b]0;part");
    expect(exitCodes).toEqual([]);

    // Wait past queryTimeoutMs so fallback renders
    await Bun.sleep(45);
    const fallbackOut = ft.writes.join("");
    expect(fallbackOut).toContain("IN PROGRESS");
    expect(fallbackOut).not.toContain("a=T");
    expect(exitCodes).toEqual([]);

    // Late replies arrive after fallback has already drawn (including a q inside an OSC reply)
    const beforeLate = ft.writes.length;
    ft.emit("1;qq\x07\x1b[6;28;14t\x1b_Gi=31;OK\x1b\\\x1b]11;rgb:qq\x07");
    await Bun.sleep(10);
    live.redraw();
    const afterLate = ft.writes.slice(beforeLate).join("");
    expect(afterLate).not.toContain("a=T");
    expect(afterLate).toContain("IN PROGRESS");
    expect(exitCodes).toEqual([]);

    // Real q key still exits cleanly afterward
    const beforeQuit = ft.writes.length;
    ft.emit("q");
    expect(exitCodes).toEqual([0]);
    const tail = ft.writes.slice(beforeQuit).join("");
    const idxDelete = tail.indexOf("a=d");
    const idxCursor = tail.indexOf("\x1b[?25h");
    const idxAltOff = tail.indexOf("\x1b[?1049l");
    expect(idxDelete).toBeGreaterThanOrEqual(0);
    expect(idxCursor).toBeGreaterThan(idxDelete);
    expect(idxAltOff).toBeGreaterThan(idxCursor);
  });

  it("o runs rex split with the plan file and its current task line", () => {
    const calls: { argv: string[]; opts: unknown }[] = [];
    let unrefed = false;
    const fakeSpawn = ((argv: string[], opts: unknown) => {
      calls.push({ argv, opts });
      return { unref: () => { unrefed = true; } };
    }) as unknown as typeof Bun.spawn;

    const ok = openPlan({
      rex: "/usr/local/bin/rex",
      block: "block:42",
      file: "/repo/docs/superpowers/plans/2026-12-09-plan.md",
      line: 72,
      spawn: fakeSpawn,
      env: {},
    });
    expect(ok).toBe(true);
    expect(unrefed).toBe(true);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.argv).toEqual([
      "/usr/local/bin/rex",
      "split",
      "-b",
      "block:42",
      "--",
      "sh",
      "-c",
      'exec "${VISUAL:-${EDITOR:-vi}}" +"$1" "$2"',
      "sh",
      "72",
      "/repo/docs/superpowers/plans/2026-12-09-plan.md",
    ]);
  });

  it("o copies VISUAL and EDITOR into the split when they are set", () => {
    const calls: string[][] = [];
    const fakeSpawn = ((argv: string[]) => {
      calls.push(argv);
      return { unref: () => {} };
    }) as unknown as typeof Bun.spawn;
    openPlan({ rex: "rex", block: "b", file: "/p.md", line: 3, spawn: fakeSpawn, env: { EDITOR: "nvim", VISUAL: "" } });
    expect(calls[0]!.slice(0, 7)).toEqual(["rex", "split", "-b", "b", "--env", "EDITOR", "--"]);
  });

  it("o is a no-op without rex or a plan", () => {
    let called = 0;
    const fakeSpawn = (() => {
      called++;
      return { unref: () => {} };
    }) as unknown as typeof Bun.spawn;

    expect(openPlan({ block: "block:1", file: "/repo/plan.md", line: 10, spawn: fakeSpawn })).toBe(false);
    expect(openPlan({ rex: "/bin/rex", file: "/repo/plan.md", line: 10, spawn: fakeSpawn })).toBe(false);
    expect(openPlan({ rex: "/bin/rex", block: "block:1", line: 10, spawn: fakeSpawn })).toBe(false);
    expect(called).toBe(0);
  });

  it('live calls onOpen on "o" and ignores it while probing', async () => {
    let opens = 0;
    const ft = fakeTerm({ cols: 62, rows: 48 });
    const live = runLive({
      snapshot: () => ({ view: view(work()), ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: () => {},
      queryTimeoutMs: 40,
      onOpen: () => {
        opens++;
      },
    });
    liveStops.push(() => live.stop());

    // While probing: "o" is ignored
    ft.emit("o");
    expect(opens).toBe(0);

    // After probe finishes (timeout -> fallback): "o" fires onOpen
    await Bun.sleep(60);
    ft.emit("o");
    expect(opens).toBe(1);
  });

  it("live never enables mouse reporting", async () => {
    const ft = kittyCapableTerm();
    const live = runLive({
      snapshot: () => ({ view: view(work()), ownWorktree: true }),
      term: ft.term,
      env: {},
      home: liveFontHome(),
      now: () => baseNow,
      exit: () => {},
      queryTimeoutMs: 50,
    });
    liveStops.push(() => live.stop());
    await Bun.sleep(20);
    const out = ft.writes.join("");
    expect(out).not.toContain("\x1b[?1000h");
    expect(out).not.toContain("\x1b[?1002h");
    expect(out).not.toContain("\x1b[?1003h");
    expect(out).not.toContain("\x1b[?1006h");
  });
});

describe("review follow-ups", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");

  it("leaves Rework once the recorded fixes cover every critical and important finding", () => {
    const tasks = makeTasks(3, 3, { logDone: 3 });
    const open = deriveLook(
      view(work({ tasks, log: { changedAt: now - 60_000, done: 3, review: { critical: 0, important: 2, minor: 1, fixed: 1 } } })),
      { now, ownWorktree: true },
    );
    expect(open.key).toBe("rework");
    const covered = deriveLook(
      view(work({ tasks, log: { changedAt: now - 60_000, done: 3, review: { critical: 0, important: 2, minor: 1, fixed: 2 } } })),
      { now, ownWorktree: true },
    );
    expect(covered.key).toBe("done");
  });

  it("shows no Review passed verdict when an expired review still had open findings", () => {
    const tasks = makeTasks(3, 3, { logDone: 3 });
    const look = deriveLook(
      view(work({ tasks, log: { changedAt: now - 25 * 3_600_000, done: 3, review: { critical: 2, important: 1, minor: 0, fixed: 0 } } })),
      { now, ownWorktree: true },
    );
    expect(look.key).toBe("done");
    expect(look.sub).not.toContain("Review passed");
    expect(look.stages[3]).toBe("outlined");
  });

  it("reads Esc then q, in separate chunks, as the q key", () => {
    const tokenize = createTokenizer();
    const tokens = [...tokenize("\x1b"), ...tokenize("q")];
    expect(tokens.some((t) => t.kind === "key" && t.key === "q")).toBe(true);
  });

  it("finds Cascadia in a system font folder too", () => {
    const home = temp("sptrack-nohome-");
    const system = temp("sptrack-sysfonts-");
    const inter = join(binRoot, "src", "sptrack", "assets", "fonts", "Inter-Regular.ttf");
    for (const weight of ["Regular", "SemiBold", "Bold"]) {
      copyFileSync(inter, join(system, `CaskaydiaMonoNerdFont-${weight}.ttf`));
    }
    const files = fontFiles(home, [system]);
    expect(files.filter((f) => f.startsWith(system))).toHaveLength(3);
    expect(() => fontFiles(home, [])).toThrow(MissingFont);
  });

  it("keeps XML-forbidden characters out of the SVG", () => {
    const look = deriveLook(
      view(work({ tasks: [makeTask("1", "Bad\uFFFEname\u0001", { steps: 1, ticked: 0 })], log: undefined })),
      { now, ownWorktree: true },
    );
    const screen = layout(look, { cols: 62, rows: 60, cw: 14, ch: 28 }, fixedMeasure);
    expect(screen.svg).not.toMatch(/[\uFFFE\uFFFF\u0000-\u0008]/);
  });

  it("prints --once without config/bin's modules installed", () => {
    const root = temp("sptrack-nomods-");
    const bin = join(root, "bin");
    mkdirSync(join(bin, "src"), { recursive: true });
    copyFileSync(join(binRoot, "sptrack"), join(bin, "sptrack"));
    Bun.spawnSync(["cp", "-R", join(binRoot, "src", "sptrack"), join(bin, "src", "sptrack")]);
    const r = Bun.spawnSync(["bun", "--no-install", join(bin, "sptrack"), "--once", "--repo", root], {
      stdout: "pipe",
      stderr: "pipe",
      env: { ...Bun.env, NO_COLOR: "1" },
    });
    expect(new TextDecoder().decode(r.stderr)).not.toContain("Cannot find");
    expect(r.exitCode).toBe(0);
  });
});
