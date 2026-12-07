#!/usr/bin/env bun
import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { MissingFont, fontFiles, iconPath } from "../../../config/bin/src/sptrack/assets";
import { inlineSpans } from "../../../config/bin/src/sptrack/inline";
import { MIN_W, layout, type Grid, type Screen } from "../../../config/bin/src/sptrack/layout";
import { ageText, deriveLook, type Empty, type Look } from "../../../config/bin/src/sptrack/look";
import { T, createMeasure, fitPx } from "../../../config/bin/src/sptrack/measure";
import { fitSpans, width, wrapSpans } from "../../../config/bin/src/sptrack/text";
import { STITCH, type Tone } from "../../../config/bin/src/sptrack/theme";
import { binRoot } from "./support/paths";
import { checkGrid, fixedMeasure, view, work } from "./support/sptrack-ui";

const temps: string[] = [];

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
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
  const now = Date.parse("2026-12-07T12:00:00Z");

  function lookOf(w: ReturnType<typeof work>, extra: Partial<Parameters<typeof deriveLook>[1]> = {}): Look {
    const res = deriveLook(view(w), { now, ownWorktree: true, ...extra });
    if ("message" in res) {
      throw new Error(`Expected Look, got ${res.key}: ${res.message}`);
    }
    return res;
  }

  it("defines STITCH entries for every semantic Tone", () => {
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
      "tintDone",
      "tintWaiting",
      "tintAccent",
    ];
    for (const tone of tones) expect(STITCH[tone].length).toBeGreaterThan(0);
  });

  it("formats ageText across seconds, minutes, hours, and days", () => {
    expect(ageText(now - 20_000, now)).toBe("just now");
    expect(ageText(now - 2 * 60_000, now)).toBe("2m ago");
    expect(ageText(now - 3 * 3_600_000, now)).toBe("3h ago");
    expect(ageText(now - 3 * 86_400_000, now)).toBe("3d ago");
  });

  it("derives needs-you from a blocked task or own-worktree blocked agent", () => {
    const blockedTasks = work().tasks.map((t) =>
      t.id === "5" ? { ...t, state: "blocked" as const } : t,
    );
    const fromLedger = lookOf(
      work({
        tasks: blockedTasks,
        blocked: { task: "5", text: "Task 5: implementer BLOCKED: missing API key" },
      }),
    );
    expect(fromLedger.key).toBe("needs-you");
    expect(fromLedger.stroke).toBe("waiting");
    expect(fromLedger.pill).toEqual({
      icon: { name: "warning", fill: 1 },
      text: "NEEDS YOU · TASK 5",
      tone: "waiting",
      bg: "tintWaiting",
      stroke: "waiting",
    });
    expect(fromLedger.headline).toBe("Task 5 is waiting on you");
    expect(fromLedger.headTone).toBe("waiting");
    expect(fromLedger.sub).toBe("Next: your answer, then Task 5 goes on");
    expect(fromLedger.extra).toEqual({
      bg: "tintWaiting",
      stroke: "waiting",
      icon: { name: "error", fill: 1 },
      title: "Needs you · Task 5 asks",
      tone: "waiting",
      question: [{ t: "Task 5: implementer BLOCKED: missing API key", tone: "text" }],
      wellImage: "▸ Answer in the agent's pane",
    });
    expect(fromLedger.summary).toBe("4 done · 1 blocked");
    expect(fromLedger.summaryTone).toBe("waiting");
    expect(fromLedger.rows[4]).toMatchObject({
      icon: { name: "warning", fill: 1 },
      tone: "waiting",
      label: "blocked",
      labelTone: "waiting",
      tint: "tintWaiting",
    });
    expect(fromLedger.rows[4]?.well).toBeUndefined();
    expect(fromLedger.rows[4]!.name[0]!.bold).toBe(true);
    expect(fromLedger.rows[5]).toMatchObject({ label: "next", labelTone: "muted" });
    expect(fromLedger.rows[5]?.chip).toBeUndefined();

    const fromAgent = lookOf(
      work({
        tasks: blockedTasks,
        blocked: { task: "5", text: "Task 5: blocked in ledger" },
      }),
      { agent: { blocked: true, text: "Approve rm?" }, ownWorktree: true },
    );
    expect(fromAgent.key).toBe("needs-you");
    expect(fromAgent.extra?.question).toEqual([{ t: "Approve rm?", tone: "text" }]);

    const agentOnActiveTaskNoText = lookOf(work(), {
      agent: { blocked: true },
      ownWorktree: true,
    });
    expect(agentOnActiveTaskNoText.key).toBe("needs-you");
    expect(agentOnActiveTaskNoText.pill.text).toBe("NEEDS YOU · TASK 5");
    expect(agentOnActiveTaskNoText.extra?.question).toBeUndefined();

    const ledgerBlockedOtherWorktree = lookOf(
      work({
        tasks: blockedTasks,
        blocked: { task: "5", text: "Task 5: ledger reason" },
      }),
      { agent: { blocked: true, text: "Other worktree question" }, ownWorktree: false },
    );
    expect(ledgerBlockedOtherWorktree.key).toBe("needs-you");
    expect(ledgerBlockedOtherWorktree.extra?.question).toEqual([{ t: "Task 5: ledger reason", tone: "text" }]);
  });

  it("derives rework when all tasks are done in a ledger and critical + important >= 1", () => {
    const l = lookOf(
      work({
        stage: "review",
        review: {
          critical: 1,
          important: 4,
          minor: 10,
          fixed: 3,
          lastFix: "single concurrency group for PR and main",
        },
      }),
    );
    expect(l.key).toBe("rework");
    expect(l.stroke).toBe("waiting");
    expect(l.pill).toEqual({
      icon: { name: "replay" },
      text: "REWORK · FINAL REVIEW",
      tone: "waiting",
      bg: "tintWaiting",
      stroke: "waiting",
    });
    expect(l.headline).toBe("Final review found 5 issues");
    expect(l.headTone).toBe("text");
    expect(l.sub).toBe("Next: fix them, then finish the branch");
    expect(l.stage).toBe(3);
    expect(l.cur).toEqual({ bg: "tintWaiting", stroke: "waiting", tone: "waiting", icon: { name: "replay" } });
    expect(l.extra).toEqual({
      bg: "tintWaiting",
      stroke: "waiting",
      icon: { name: "replay" },
      title: "Final review · 1 critical · 4 important",
      tone: "waiting",
      right: "3 fixed",
      wellLines: [
        [
          { t: "▸ last fix: ", tone: "wellText" },
          { t: "single concurrency group for PR and main", tone: "wellText", bold: true },
        ],
        [{ t: "· next: the remaining findings", tone: "muted" }],
      ],
    });
    expect(l.summary).toBe("8 done");
    expect(l.summaryTone).toBe("done");

    const importantOnly = lookOf(
      work({
        stage: "review",
        review: { critical: 0, important: 2, minor: 1, fixed: 0 },
      }),
    );
    expect(importantOnly.extra?.title).toBe("Final review · 2 important");
    expect(importantOnly.extra?.wellLines).toEqual([[{ t: "· next: the remaining findings", tone: "muted" }]]);
  });

  it("derives review when all tasks are done in a ledger without actionable findings", () => {
    const l = lookOf(work({ stage: "review" }));
    expect(l.key).toBe("review");
    expect(l.stroke).toBe("border");
    expect(l.pill).toEqual({
      icon: { name: "fact_check" },
      text: "REVIEW · FINAL",
      tone: "accent",
      bg: "tintAccent",
      stroke: "border",
    });
    expect(l.headline).toBe("All 8 tasks done · final review");
    expect(l.sub).toBe("Next: the review's findings");
    expect(l.count).toBe("8/8");
    expect(l.countTone).toBe("done");
    expect(l.pct).toBe(1);
    expect(l.pctLabel).toBe("100%");
    expect(l.stage).toBe(3);
    expect(l.extra).toEqual({
      bg: "tintAccent",
      stroke: "border",
      icon: { name: "progress_activity", spin: true },
      title: "Final review",
      tone: "accent",
      right: "running",
      wellLines: [
        [
          { t: "▸ now: ", tone: "wellText" },
          { t: "final review", tone: "wellText", bold: true },
        ],
        [{ t: "· next: findings, then fixes", tone: "muted" }],
      ],
    });
    expect(l.summary).toBe("8 done");
  });

  it("derives quiet when a live task has not changed within quietAfter", () => {
    const l = lookOf(work({ changedAt: now - 15 * 60_000 }), { quietAfter: 60_000 });
    expect(l.key).toBe("quiet");
    expect(l.stroke).toBe("waiting");
    expect(l.pill).toEqual({
      icon: { name: "pause_circle", fill: 1 },
      text: "QUIET · 15M",
      tone: "waiting",
      bg: "tintWaiting",
      stroke: "waiting",
    });
    expect(l.headline).toBe("No change for 15 minutes");
    expect(l.headTone).toBe("waiting");
    expect(l.sub).toBe("Last: Task 5 · fix round 1/2");
    expect(l.extra).toBeUndefined();
    expect(l.summary).toBe("4 done · 1 quiet");
    expect(l.summaryTone).toBe("waiting");
    expect(l.rows[4]).toMatchObject({
      icon: { name: "pause_circle", fill: 1 },
      tone: "waiting",
      label: "quiet · 15m",
      labelTone: "waiting",
      tint: "tintWaiting",
      well: [
        [
          { t: "▸ last: ", tone: "wellText" },
          { t: "fix round 1/2", tone: "wellText", bold: true },
        ],
        [{ t: "· next: re-review", tone: "muted" }],
      ],
    });
    expect(l.rows[5]).toMatchObject({ label: "next", labelTone: "muted" });
    expect(l.rows[5]?.chip).toBeUndefined();

    const hours = lookOf(work({ changedAt: now - 125 * 60_000 }), { quietAfter: 60_000 });
    expect(hours.pill.text).toBe("QUIET · 2H");
    expect(hours.rows[4]?.label).toBe("quiet · 2h");

    const quietNoPhase = lookOf(
      work({
        tasks: [{ id: "1", name: "One", state: "active" }],
        changedAt: now - 5 * 60_000,
      }),
      { quietAfter: 60_000 },
    );
    expect(quietNoPhase.sub).toBe("Last: Task 1");
    expect(quietNoPhase.rows[0]?.well).toBeUndefined();
  });

  it("derives running from a ledger with a live task and renders phase words", () => {
    const l = lookOf(work({ changedAt: now - 2 * 60_000 }), { quietAfter: 600_000 });
    expect(l.key).toBe("running");
    expect(l.stroke).toBe("border");
    expect(l.pill).toEqual({
      icon: { name: "progress_activity" },
      text: "RUNNING · TASK 5",
      tone: "accent",
      bg: "tintAccent",
      stroke: "border",
    });
    expect(l.headline).toBe("Fix round 1/2");
    expect(l.headTone).toBe("text");
    expect(l.sub).toBe("Next: re-review · then Task 6");
    expect(l.count).toBe("4/8");
    expect(l.pct).toBe(0.5);
    expect(l.pctLabel).toBe("50%");
    expect(l.stage).toBe(2);
    expect(l.extra).toBeUndefined();
    expect(l.summary).toBe("4 done · 1 running");
    expect(l.summaryTone).toBe("done");
    expect(l.rows[4]).toMatchObject({
      icon: { name: "progress_activity", spin: true },
      tone: "accent",
      label: "running",
      labelTone: "accent",
      tint: "tintAccent",
      well: [
        [
          { t: "▸ now: ", tone: "wellText" },
          { t: "fix round 1/2", tone: "wellText", bold: true },
        ],
        [{ t: "· next: re-review", tone: "muted" }],
      ],
    });
    expect(l.rows[4]!.name[0]!.bold).toBe(true);
    expect(l.rows[5]).toMatchObject({ label: "next", labelTone: "accent", chip: true });

    const implementing = lookOf(
      work({
        tasks: [
          { id: "1", name: "One", state: "active", phase: { step: "implementing" } },
          { id: "2", name: "Two", state: "todo" },
        ],
      }),
      { quietAfter: 600_000 },
    );
    expect(implementing.headline).toBe("Implementing");
    expect(implementing.sub).toBe("Next: review · then Task 2");

    const inReview = lookOf(
      work({
        tasks: [
          { id: "1", name: "One", state: "active", phase: { step: "review" } },
          { id: "2", name: "Two", state: "todo" },
        ],
      }),
      { quietAfter: 600_000 },
    );
    expect(inReview.headline).toBe("In review");
    expect(inReview.sub).toBe("Next: complete · then Task 2");

    const reReviewLast = lookOf(
      work({
        tasks: [
          { id: "1", name: "One", state: "done" },
          { id: "2", name: "Two", state: "active", phase: { step: "re-review" } },
        ],
      }),
      { quietAfter: 600_000 },
    );
    expect(reReviewLast.headline).toBe("Re-review");
    expect(reReviewLast.sub).toBe("Next: final review");
    expect(reReviewLast.rows[1]?.well?.[1]).toEqual([{ t: "· next: final review", tone: "muted" }]);

    const noPhase = lookOf(
      work({
        tasks: [
          { id: "1", name: "One", state: "active" },
          { id: "2", name: "Two", state: "todo" },
        ],
      }),
      { quietAfter: 600_000 },
    );
    expect(noPhase.headline).toBe("Task 1");
    expect(noPhase.sub).toBe("Next: Task 2");
    expect(noPhase.rows[0]?.well).toBeUndefined();

    const noPhaseLast = lookOf(
      work({
        tasks: [{ id: "1", name: "One", state: "active" }],
      }),
      { quietAfter: 600_000 },
    );
    expect(noPhaseLast.headline).toBe("Task 1");
    expect(noPhaseLast.sub).toBe("");
  });

  it("derives ready for stage plan", () => {
    const l = lookOf(work({ stage: "plan" }));
    expect(l.key).toBe("ready");
    expect(l.stroke).toBe("border");
    expect(l.pill).toEqual({
      icon: { name: "stop_circle" },
      text: "READY · NOT STARTED",
      tone: "muted",
      bg: "raised",
      stroke: "border",
    });
    expect(l.headline).toBe("8 tasks planned · not started");
    expect(l.sub).toBe("Next: Task 1 · Parser");
    expect(l.count).toBe("0/8");
    expect(l.pct).toBe(0);
    expect(l.pctLabel).toBe("0%");
    expect(l.stage).toBe(2);
    expect(l.cur).toEqual({ bg: "raised", stroke: "border", tone: "text", icon: { name: "radio_button_unchecked" } });
    expect(l.extra).toBeUndefined();
    expect(l.summary).toBe("8 open");
    expect(l.rows[0]).toMatchObject({ label: "next", labelTone: "accent", chip: true });
    expect(l.rows[1]).toMatchObject({ label: "open", labelTone: "muted" });
    expect(l.rows[1]?.chip).toBeUndefined();
  });

  it("derives spec for stage spec", () => {
    const l = lookOf(work({ stage: "spec" }));
    expect(l.key).toBe("spec");
    expect(l.stroke).toBe("border");
    expect(l.pill).toEqual({
      icon: { name: "edit_note" },
      text: "SPEC · WRITTEN",
      tone: "accent",
      bg: "tintAccent",
      stroke: "border",
    });
    expect(l.headline).toBe("Spec written · no plan yet");
    expect(l.sub).toBe("Next: write the implementation plan");
    expect(l.count).toBe("0/0");
    expect(l.pct).toBe(0);
    expect(l.pctLabel).toBe("no plan");
    expect(l.stage).toBe(0);
    expect(l.extra).toBeUndefined();
    expect(l.tasksTitle).toBe("Phase checklist");
    expect(l.summary).toBe("spec written");
    expect(l.summaryTone).toBe("accent");
    expect(l.rows).toEqual([
      {
        icon: { name: "check_circle", fill: 1 },
        tone: "done",
        name: [{ t: "Specification", tone: "text" }],
        label: "written",
        labelTone: "done",
      },
      {
        icon: { name: "radio_button_unchecked" },
        tone: "text",
        name: [{ t: "Implementation plan", tone: "text" }],
        label: "next",
        labelTone: "accent",
        chip: true,
      },
      {
        icon: { name: "radio_button_unchecked" },
        tone: "muted",
        name: [{ t: "Tasks", tone: "muted" }],
        label: "after the plan",
        labelTone: "muted",
      },
    ]);
  });

  it("derives done with verdict when reviewed, and without extra when unreviewed", () => {
    const reviewed = lookOf(
      work({
        stage: "done",
        changedAt: now - 10_000,
        reviewed: true,
        review: { critical: 1, important: 4, minor: 10, fixed: 5 },
      }),
    );
    expect(reviewed.key).toBe("done");
    expect(reviewed.age).toBe("closed just now");
    expect(reviewed.stroke).toBe("done");
    expect(reviewed.pill).toEqual({
      icon: { name: "check_circle", fill: 1 },
      text: "DONE · COMPLETE",
      tone: "done",
      bg: "tintDone",
      stroke: "done",
    });
    expect(reviewed.headline).toBe("All 8 tasks done · reviewed");
    expect(reviewed.headTone).toBe("done");
    expect(reviewed.sub).toBe("The ledger closed just now");
    expect(reviewed.stage).toBe(4);
    expect(reviewed.extra).toEqual({
      bg: "tintDone",
      stroke: "done",
      icon: { name: "verified", fill: 1 },
      title: "VERDICT · PASS",
      tone: "done",
      right: "5 fixed",
      body: "Final review: 1 critical, 4 important, 10 minor.",
      wellImage: "▸ Next: open the pull request",
    });
    expect(reviewed.summary).toBe("8 done");

    const plainDone = lookOf(work({ stage: "done", changedAt: now - 60_000 }));
    expect(plainDone.key).toBe("done");
    expect(plainDone.headline).toBe("All 8 tasks done");
    expect(plainDone.extra).toBeUndefined();
  });

  it("derives partly recorded done in the waiting tone with no extra card", () => {
    const l = lookOf(
      work({
        stage: "done",
        recorded: { done: 6, total: 8 },
        review: { critical: 0, important: 1, minor: 2, fixed: 0 },
        changedAt: now - 120_000,
      }),
    );
    expect(l.key).toBe("done");
    expect(l.stroke).toBe("waiting");
    expect(l.pill.tone).toBe("waiting");
    expect(l.pill.bg).toBe("tintWaiting");
    expect(l.headline).toBe("6 of 8 recorded before the ledger closed");
    expect(l.headTone).toBe("waiting");
    expect(l.count).toBe("6/8");
    expect(l.countTone).toBe("waiting");
    expect(l.pct).toBe(0.75);
    expect(l.pctLabel).toBe("75%");
    expect(l.trackTone).toBe("waiting");
    expect(l.cur.tone).toBe("waiting");
    expect(l.extra).toBeUndefined();
  });

  it("enforces precedence across blocked, rework, review, quiet, running, and ownWorktree", () => {
    const blockedAndReviewed = lookOf(
      work({
        done: 8,
        total: 8,
        tasks: [
          { id: "1", name: "One", state: "done" },
          { id: "8", name: "Eight", state: "blocked" },
        ],
        blocked: { task: "8", text: "Task 8: blocked" },
        review: { critical: 2, important: 1, minor: 0, fixed: 0 },
      }),
    );
    expect(blockedAndReviewed.key).toBe("needs-you");

    const zeroActionableFindings = lookOf(
      work({
        stage: "review",
        review: { critical: 0, important: 0, minor: 4, fixed: 0 },
      }),
    );
    expect(zeroActionableFindings.key).toBe("review");

    const beforeQuiet = lookOf(work({ changedAt: now - 59_000 }), { quietAfter: 60_000 });
    expect(beforeQuiet.key).toBe("running");

    const pastQuiet = lookOf(work({ changedAt: now - 61_000 }), { quietAfter: 60_000 });
    expect(pastQuiet.key).toBe("quiet");

    const otherWorktreeAgentBlocked = lookOf(work({ changedAt: now - 5_000 }), {
      agent: { blocked: true, text: "Other pane question" },
      ownWorktree: false,
      quietAfter: 60_000,
    });
    expect(otherWorktreeAgentBlocked.key).toBe("running");
  });

  it("derives empty and error states from view", () => {
    const empty = deriveLook(view(), { now, ownWorktree: true }) as Empty;
    expect(empty).toEqual({
      key: "empty",
      plan: "dots",
      branch: "",
      message: "No Superpowers plan in dots",
    });

    const err = deriveLook(view(undefined, { error: "not a git repository" }), {
      now,
      ownWorktree: true,
    }) as Empty;
    expect(err).toEqual({
      key: "error",
      plan: "dots",
      branch: "",
      message: "not a git repository",
    });
  });

  it("never uses passing, rate limit, or auto-resume in any look", () => {
    const blockedTasks = work().tasks.map((t) =>
      t.id === "5" ? { ...t, state: "blocked" as const } : t,
    );
    const all = [
      deriveLook(view(), { now, ownWorktree: true }),
      deriveLook(view(undefined, { error: "not a git repository" }), { now, ownWorktree: true }),
      lookOf(work({ stage: "spec" })),
      lookOf(work({ stage: "plan" })),
      lookOf(work({ changedAt: now - 5_000 }), { quietAfter: 60_000 }),
      lookOf(work({ changedAt: now - 90_000 }), { quietAfter: 60_000 }),
      lookOf(work({ tasks: blockedTasks, blocked: { task: "5", text: "Task 5: needs decision" } })),
      lookOf(work({ stage: "review" })),
      lookOf(
        work({
          stage: "review",
          review: { critical: 1, important: 2, minor: 3, fixed: 1, lastFix: "fix something" },
        }),
      ),
      lookOf(
        work({
          stage: "done",
          reviewed: true,
          review: { critical: 1, important: 2, minor: 3, fixed: 3 },
        }),
      ),
      lookOf(work({ stage: "done", recorded: { done: 6, total: 8 } })),
    ];
    for (const item of all) {
      const json = JSON.stringify(item);
      expect(json).not.toMatch(/passing|rate limit|auto-resume/i);
    }
  });

  it("routes task names, blocked questions, and well lines through inlineSpans while keeping live rows bold", () => {
    const tasks = [
      { id: "1", name: "Fix `split` in **bold**", state: "done" as const },
      {
        id: "2",
        name: "Deploy `v2` [runbook](https://x.y)",
        state: "active" as const,
        phase: { step: "implementing" as const },
      },
      { id: "3", name: "Plain open", state: "todo" as const },
    ];
    const running = lookOf(work({ tasks, done: 1, total: 3, changedAt: now - 1_000 }), {
      quietAfter: 60_000,
    });
    expect(running.rows[0]?.name).toEqual([
      { t: "1. Fix ", tone: "text" },
      { t: "split", tone: "text", code: true },
      { t: " in ", tone: "text" },
      { t: "bold", tone: "text", bold: true },
    ]);
    const liveName = running.rows[1]?.name ?? [];
    expect(liveName.map((s) => s.t).join("")).toBe("2. Deploy v2 runbook");
    expect(liveName.every((s) => s.bold === true && s.tone === "accent")).toBe(true);
    expect(liveName.some((s) => s.code === true && s.t === "v2")).toBe(true);
    expect(liveName.some((s) => s.href === "https://x.y" && s.t === "runbook")).toBe(true);

    const needsYou = lookOf(
      work({
        tasks: tasks.map((t) => (t.id === "2" ? { ...t, state: "blocked" as const } : t)),
        blocked: { task: "2", text: "Approve `rm` in **prod**?" },
      }),
    );
    expect(needsYou.extra?.question).toEqual([
      { t: "Approve ", tone: "text" },
      { t: "rm", tone: "text", code: true },
      { t: " in ", tone: "text" },
      { t: "prod", tone: "text", bold: true },
      { t: "?", tone: "text" },
    ]);

    const rework = lookOf(
      work({
        stage: "review",
        review: { critical: 1, important: 0, minor: 0, fixed: 1, lastFix: "pin `action` to **SHA**" },
      }),
    );
    expect(rework.extra?.wellLines?.[0]).toEqual([
      { t: "▸ last fix: ", tone: "wellText" },
      { t: "pin ", tone: "wellText", bold: true },
      { t: "action", tone: "wellText", bold: true, code: true },
      { t: " to ", tone: "wellText", bold: true },
      { t: "SHA", tone: "wellText", bold: true },
    ]);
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

describe("layout", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const cells = [
    { cw: 14, ch: 28 },
    { cw: 18, ch: 45 },
  ] as const;
  const colW = 13 * 0.586;
  const compactCol = Math.floor((MIN_W + 16 - 1e-9) / colW);
  const fullEdgeCol = compactCol + 1;

  function allLooks(): (Look | Empty)[] {
    const blockedTasks = work().tasks.map((t) => (t.id === "5" ? { ...t, state: "blocked" as const } : t));
    return [
      deriveLook(view(), { now, ownWorktree: true }),
      deriveLook(view(undefined, { error: "not a git repository" }), { now, ownWorktree: true }),
      deriveLook(workView(work({ stage: "spec" })), { now, ownWorktree: true }),
      deriveLook(workView(work({ stage: "plan" })), { now, ownWorktree: true }),
      deriveLook(workView(work({ changedAt: now - 2 * 60_000 })), { now, ownWorktree: true, quietAfter: 600_000 }),
      deriveLook(workView(work({ changedAt: now - 15 * 60_000 })), { now, ownWorktree: true, quietAfter: 60_000 }),
      deriveLook(
        workView(work({ tasks: blockedTasks, blocked: { task: "5", text: "Approve `rm` in **prod**?" } })),
        { now, ownWorktree: true },
      ),
      deriveLook(workView(work({ stage: "review" })), { now, ownWorktree: true }),
      deriveLook(
        workView(
          work({
            stage: "review",
            review: { critical: 1, important: 4, minor: 10, fixed: 3, lastFix: "pin `action` to **SHA**" },
          }),
        ),
        { now, ownWorktree: true },
      ),
      deriveLook(
        workView(
          work({
            stage: "done",
            changedAt: now - 10_000,
            reviewed: true,
            review: { critical: 1, important: 4, minor: 10, fixed: 5 },
          }),
        ),
        { now, ownWorktree: true },
      ),
    ];
  }

  function workView(w: ReturnType<typeof work>) {
    return view(w);
  }

  it("satisfies checkGrid and compact edge across every look key, cell size, and width", () => {
    const widths = [compactCol, fullEdgeCol, 62, 105];
    for (const look of allLooks()) {
      for (const cell of cells) {
        for (const cols of widths) {
          const grid: Grid = { cols, rows: 80, ...cell };
          const screen = layout(look, grid, fixedMeasure);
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
            const screen = layout(look, grid, measure);
            expect(checkGrid(screen, grid, measure), `${look.key} real w=${cols}`).toEqual([]);
          }
        }
      }
      for (const look of [looks[6]!, looks[7]!]) {
        const screen = layout(look, { cols: 62, rows: 80, cw: 14, ch: 28 }, measure);
        const png = new Resvg(screen.svg, {
          font: { loadSystemFonts: false, fontFiles: installedFonts, defaultFontFamily: "Inter" },
        })
          .render()
          .asPng();
        expect(png.length).toBeGreaterThan(0);
      }
    },
  );

  it("places plan on the header's first row, branch on the next, and hides age when plan would get < 12 cols", () => {
    const running = deriveLook(workView(work({ changedAt: now - 15 * 60_000 })), {
      now,
      ownWorktree: true,
      quietAfter: 60_000,
    }) as Look;

    const wide: Grid = { cols: 62, rows: 80, cw: 14, ch: 28 };
    const wideScreen = layout(running, wide, fixedMeasure);
    const planWide = wideScreen.lines.find((l) => l.spans.some((s) => s.t.includes(running.plan.slice(0, 8))));
    const branchWide = wideScreen.lines.find((l) => l.spans.some((s) => s.t.includes(running.branch.slice(0, 8))));
    const ageWide = wideScreen.lines.find((l) => l.spans.some((s) => s.t === running.age));
    expect(planWide).toBeDefined();
    expect(branchWide).toBeDefined();
    expect(ageWide).toBeDefined();
    expect(branchWide!.row).toBe(planWide!.row + 1);
    expect(ageWide!.row).toBe(planWide!.row);

    // At 34 cols: margin=8, nameX=48 (~col 6), right limit ~col 30 -> room=24; ageCols=15 -> 24 - 15 - 2 = 7 < 12.
    const narrow: Grid = { cols: 34, rows: 80, cw: 14, ch: 28 };
    const narrowScreen = layout(running, narrow, fixedMeasure);
    expect(narrowScreen.lines.some((l) => l.spans.some((s) => s.t === running.age))).toBe(false);
    const planNarrow = narrowScreen.lines.find((l) => l.spans.some((s) => s.t.includes(running.plan.slice(0, 8))));
    const branchNarrow = narrowScreen.lines.find((l) => l.spans.some((s) => s.t.includes(running.branch.slice(0, 8))));
    expect(planNarrow).toBeDefined();
    expect(branchNarrow?.row).toBe(planNarrow!.row + 1);
  });

  it("shows all five stepper labels at 105 cols and only the current stage label at the narrowest non-compact width", () => {
    const stageNames = ["spec", "plan", "tasks", "review", "done"];
    const looks = allLooks().filter((l): l is Look => l.key !== "empty" && l.key !== "error");

    for (const look of looks) {
      const wideScreen = layout(look, { cols: 105, rows: 80, cw: 14, ch: 28 }, fixedMeasure);
      const wideLabels = wideScreen.texts.map((t) => t.text).filter((t) => stageNames.includes(t));
      expect(wideLabels).toEqual(stageNames);

      const narrowScreen = layout(look, { cols: fullEdgeCol, rows: 80, cw: 14, ch: 28 }, fixedMeasure);
      const narrowLabels = narrowScreen.texts.map((t) => t.text).filter((t) => stageNames.includes(t));
      expect(narrowLabels).toEqual([stageNames[look.stage] as string]);
    }
  });

  it("XML-escapes &, <, >, quotes, and apostrophes in SVG text without leaving raw <b", () => {
    const ready = deriveLook(
      workView(
        work({
          name: "a<b&c",
          stage: "plan",
          tasks: [{ id: "1", name: `Fix x<b&c > "q" 'z'`, state: "todo" }],
        }),
      ),
      { now, ownWorktree: true },
    ) as Look;
    const readyScreen = layout(ready, { cols: 80, rows: 80, cw: 14, ch: 28 }, fixedMeasure);
    expect(readyScreen.svg).toContain("&amp;");
    expect(readyScreen.svg).toContain("&lt;");
    expect(readyScreen.svg).toContain("&gt;");
    expect(readyScreen.svg).toContain("&quot;");
    expect(readyScreen.svg).toContain("&apos;");
    expect(readyScreen.svg).not.toContain("<b");

    const empty = deriveLook(view(undefined, { repo: "a<b&c" }), { now, ownWorktree: true }) as Empty;
    const emptyScreen = layout(empty, { cols: 80, rows: 80, cw: 14, ch: 28 }, fixedMeasure);
    expect(emptyScreen.svg).toContain("a&lt;b&amp;c");
    expect(emptyScreen.svg).not.toContain("<b");
  });

  it("handles 1x1 and 0x0 grids without throwing or emitting Lines outside the grid", () => {
    for (const look of allLooks()) {
      for (const cell of cells) {
        const oneByOne: Grid = { cols: 1, rows: 1, ...cell };
        const s1 = layout(look, oneByOne, fixedMeasure);
        expect(checkGrid(s1, oneByOne, fixedMeasure)).toEqual([]);
        expect(s1.lines.every((l) => l.row >= 0 && l.row < 1 && l.col >= 0)).toBe(true);

        const zeroByZero: Grid = { cols: 0, rows: 0, ...cell };
        const s0 = layout(look, zeroByZero, fixedMeasure);
        expect(checkGrid(s0, zeroByZero, fixedMeasure)).toEqual([]);
        expect(s0.lines).toEqual([]);
        expect(s0.boxes).toEqual([]);
        expect(s0.texts).toEqual([]);
        expect(s0.height).toBe(0);
        expect(s0.compact).toBe(true);
      }
    }
  });

  it("renders Empty and Error with header and message only, and no pill or stepper text", () => {
    const pillWords = ["SPEC", "READY", "RUNNING", "NEEDS YOU", "QUIET", "REVIEW", "REWORK", "DONE"];
    const stageNames = ["spec", "plan", "tasks", "review", "done"];
    const emptyLooks = [
      deriveLook(view(), { now, ownWorktree: true }) as Empty,
      deriveLook(view(undefined, { error: "not a git repository" }), { now, ownWorktree: true }) as Empty,
    ];

    for (const emp of emptyLooks) {
      for (const cols of [compactCol, fullEdgeCol, 62, 105]) {
        const grid: Grid = { cols, rows: 80, cw: 14, ch: 28 };
        const screen = layout(emp, grid, fixedMeasure);
        expect(checkGrid(screen, grid, fixedMeasure)).toEqual([]);
        expect(screen.texts.map((t) => t.text)).toEqual([emp.message]);
        for (const t of screen.texts) {
          for (const pw of pillWords) expect(t.text).not.toContain(pw);
          expect(stageNames).not.toContain(t.text);
        }
        expect(screen.lines).toHaveLength(1);
        expect(screen.lines[0]!.spans.map((s) => s.t).join("")).toBe(emp.plan);
      }
    }
  });

  it("draws a raised Box behind inline code spans on emitted Lines and sets spinner only on spinning extras", () => {
    const blockedTasks = work().tasks.map((t) => (t.id === "5" ? { ...t, state: "blocked" as const } : t));
    const needsYou = deriveLook(
      workView(work({ tasks: blockedTasks, blocked: { task: "5", text: "Approve `rm` in **prod**?" } })),
      { now, ownWorktree: true },
    ) as Look;
    const grid: Grid = { cols: 62, rows: 80, cw: 14, ch: 28 };
    const nyScreen = layout(needsYou, grid, fixedMeasure);
    const s = grid.cw / (13 * 0.586);
    const rowH = grid.ch / s;
    const qLine = nyScreen.lines.find((l) => l.spans.some((sp) => sp.code && sp.t === "rm"));
    expect(qLine).toBeDefined();
    expect(
      nyScreen.boxes.some(
        (b) =>
          Math.abs(b.y - qLine!.row * rowH) < 1e-6 &&
          Math.abs(b.h - rowH) < 1e-6 &&
          Math.abs(b.w - 2 * colW) < 1e-6,
      ),
    ).toBe(true);
    expect(nyScreen.spinner).toBeUndefined();

    const review = deriveLook(workView(work({ stage: "review" })), { now, ownWorktree: true }) as Look;
    const revScreen = layout(review, grid, fixedMeasure);
    expect(revScreen.spinner).toBeDefined();
    expect(revScreen.spinner?.tone).toBe("accent");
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
    expect(errs.some((e) => e.includes("box top"))).toBe(true);
    expect(errs.some((e) => e.includes("box bottom"))).toBe(true);
    expect(errs.some((e) => e.includes("maxW"))).toBe(true);
    expect(errs.some((e) => e.includes("< 0"))).toBe(true);
    expect(errs.some((e) => e.includes("maxCols"))).toBe(true);
    expect(errs.some((e) => e.includes("grid.cols"))).toBe(true);
    expect(errs.some((e) => e.includes("outside [0,"))).toBe(true);
    expect(errs).toHaveLength(8);
  });
});
