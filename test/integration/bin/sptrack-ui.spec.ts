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
import { ageText, deriveLook, type Empty, type Look } from "../../../config/bin/src/sptrack/look";
import { runLive } from "../../../config/bin/src/sptrack/live";
import { T, createMeasure, fitPx } from "../../../config/bin/src/sptrack/measure";
import { createOutput, createReplies } from "../../../config/bin/src/sptrack/term";
import { fitSpans, width, wrapSpans } from "../../../config/bin/src/sptrack/text";
import { STITCH, type Tone } from "../../../config/bin/src/sptrack/theme";
import { binRoot } from "./support/paths";
import { checkGrid, fixedMeasure, view, work } from "./support/sptrack-ui";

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
        review: { critical: 2, important: 0, minor: 0, fixed: 1, lastFix: "pin `action` to **SHA**" },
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

function allLooks(): (Look | Empty)[] {
  const now = LAYOUT_NOW;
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

describe("layout", () => {
  const now = LAYOUT_NOW;
  const cells = LAYOUT_CELLS;
  const colW = LAYOUT_COL_W;
  const compactCol = Math.floor((MIN_W + 16 - 1e-9) / colW);
  const fullEdgeCol = compactCol + 1;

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
    const stepperLabels = (screen: Screen) => {
      const bottom = firstCardBottom(screen);
      return screen.texts
        .filter((t) => t.cy < bottom)
        .map((t) => t.text)
        .filter((t) => stageNames.includes(t));
    };

    for (const look of looks) {
      const wideScreen = layout(look, { cols: 105, rows: 80, cw: 14, ch: 28 }, fixedMeasure);
      expect(stepperLabels(wideScreen)).toEqual(stageNames);

      const narrowScreen = layout(look, { cols: fullEdgeCol, rows: 80, cw: 14, ch: 28 }, fixedMeasure);
      expect(stepperLabels(narrowScreen)).toEqual([stageNames[look.stage] as string]);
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

describe("layout tasks", () => {
  function lineText(line: Screen["lines"][number]): string {
    return line.spans.map((sp) => sp.t).join("");
  }

  function findLine(screen: Screen, prefix: string): Screen["lines"][number] | undefined {
    return screen.lines.find((l) => lineText(l).startsWith(prefix));
  }

  function cardGap(screen: Screen): number {
    const firstBottom = firstCardBottom(screen);
    const nextTop = Math.min(...screen.boxes.filter((b) => b.y > firstBottom + 1e-6).map((b) => b.y));
    return nextTop - firstBottom;
  }

  function runningLook(): Look {
    return deriveLook(workView(work({ changedAt: LAYOUT_NOW - 2 * 60_000 })), {
      now: LAYOUT_NOW,
      ownWorktree: true,
      quietAfter: 600_000,
    }) as Look;
  }

  it("satisfies checkGrid across every look at both cell sizes in a 62x80 pane", () => {
    for (const look of allLooks()) {
      for (const cell of LAYOUT_CELLS) {
        const grid: Grid = { cols: 62, rows: 80, ...cell };
        const screen = layout(look, grid, fixedMeasure);
        expect(checkGrid(screen, grid, fixedMeasure), `${look.key} ${cell.cw}x${cell.ch}`).toEqual([]);
        expect(screen.compact).toBe(false);
        if ("rows" in look) {
          expect(screen.texts.some((t) => t.text === look.tasksTitle)).toBe(true);
          expect(screen.texts.some((t) => t.text === look.summary)).toBe(true);
        }
      }
    }
  });

  it("pitches task rows at P rows (3 on 14x28, 2 on 18x45) and sets the row spinner when running", () => {
    const look = runningLook();
    const expectedP = [3, 2] as const;
    LAYOUT_CELLS.forEach((cell, idx) => {
      const p = expectedP[idx]!;
      const grid: Grid = { cols: 62, rows: 80, ...cell };
      const screen = layout(look, grid, fixedMeasure);
      expect(checkGrid(screen, grid, fixedMeasure)).toEqual([]);

      const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => findLine(screen, `${n}. `));
      for (const r of rows) expect(r).toBeDefined();

      // Consecutive non-well rows are spaced by P rows.
      expect(rows[1]!.row - rows[0]!.row).toBe(p);
      expect(rows[2]!.row - rows[1]!.row).toBe(p);
      expect(rows[3]!.row - rows[2]!.row).toBe(p);
      expect(rows[4]!.row - rows[3]!.row).toBe(p);
      expect(rows[6]!.row - rows[5]!.row).toBe(p);
      expect(rows[7]!.row - rows[6]!.row).toBe(p);

      // Well lines sit below the running row; row 6 sits below the well.
      const nowWell = findLine(screen, "▸ now:");
      const nextWell = findLine(screen, "· next:");
      expect(nowWell?.row).toBe(rows[4]!.row + 2);
      expect(nextWell?.row).toBe(rows[4]!.row + 3);
      expect(rows[5]!.row).toBeGreaterThan(nextWell!.row);

      expect(screen.spinner).toBeDefined();
      expect(screen.spinner?.tone).toBe("accent");
      expect(screen.texts.some((t) => t.text === "running")).toBe(true);
      expect(screen.texts.some((t) => t.text === "next")).toBe(true);
    });
  });

  it("folds in order (gaps -> done rows -> open rows -> compact) preserving live row, well, next, status and extra cards", () => {
    const look = runningLook();

    // 14x28 cell geometry: unfolded=50 rows, step2(done fold)=41 rows, step3(open fold)=38 rows, step4(compact)<=37
    const cell14 = LAYOUT_CELLS[0];
    const rowH14 = layoutRowH(cell14);
    const s80 = layout(look, { cols: 62, rows: 80, ...cell14 }, fixedMeasure);
    expect(s80.compact).toBe(false);
    const gap80 = cardGap(s80);
    expect(findLine(s80, "1. ")).toBeDefined();
    expect(findLine(s80, "8. ")).toBeDefined();
    expect(findLine(s80, "1–4 done")).toBeUndefined();
    expect(findLine(s80, "2 more")).toBeUndefined();

    // Step 2: 42 rows fits after shrinking gaps and folding done rows 1..4 without folding open rows 7..8
    const s42 = layout(look, { cols: 62, rows: 42, ...cell14 }, fixedMeasure);
    expect(s42.compact).toBe(false);
    expect(checkGrid(s42, { cols: 62, rows: 42, ...cell14 }, fixedMeasure)).toEqual([]);
    expect(Math.ceil(s42.height / rowH14)).toBeLessThanOrEqual(42);
    expect(cardGap(s42)).toBeLessThan(gap80);
    const doneFold42 = findLine(s42, "1–4 done");
    expect(doneFold42).toBeDefined();
    expect(lineText(doneFold42!)).toBe("1–4 done");
    expect(doneFold42!.spans.every((sp) => sp.tone === "muted")).toBe(true);
    expect(s42.svg).toContain(`<path d="${iconPath("check_circle", 1)}" fill="${STITCH.muted}"/>`);
    expect(findLine(s42, "1. ")).toBeUndefined();
    expect(findLine(s42, "5. ")).toBeDefined();
    expect(findLine(s42, "▸ now:")).toBeDefined();
    expect(findLine(s42, "· next:")).toBeDefined();
    expect(findLine(s42, "6. ")).toBeDefined();
    expect(findLine(s42, "7. ")).toBeDefined();
    expect(findLine(s42, "8. ")).toBeDefined();
    expect(findLine(s42, "2 more")).toBeUndefined();

    // Step 3 on 14x28 (rows 40 and 38): also folds open rows 7..8 into "2 more"
    for (const rows of [40, 38]) {
      const sFold = layout(look, { cols: 62, rows, ...cell14 }, fixedMeasure);
      expect(sFold.compact, `14x28 rows=${rows}`).toBe(false);
      expect(checkGrid(sFold, { cols: 62, rows, ...cell14 }, fixedMeasure)).toEqual([]);
      expect(Math.ceil(sFold.height / rowH14)).toBeLessThanOrEqual(rows);
      expect(cardGap(sFold)).toBeLessThan(gap80);
      expect(findLine(sFold, "1–4 done")).toBeDefined();
      const openFold = findLine(sFold, "2 more");
      expect(openFold).toBeDefined();
      expect(lineText(openFold!)).toBe("2 more");
      expect(openFold!.spans.every((sp) => sp.tone === "muted")).toBe(true);
      expect(sFold.svg).toContain(`<path d="${iconPath("radio_button_unchecked", 0)}" fill="${STITCH.muted}"/>`);
      expect(findLine(sFold, "5. ")).toBeDefined();
      expect(findLine(sFold, "▸ now:")).toBeDefined();
      expect(findLine(sFold, "· next:")).toBeDefined();
      expect(findLine(sFold, "6. ")).toBeDefined();
      expect(findLine(sFold, "7. ")).toBeUndefined();
      expect(findLine(sFold, "8. ")).toBeUndefined();
    }

    // Step 4 on 14x28 (rows 30 and 12): still > rows after step 3, falls back to compact card
    for (const rows of [30, 12]) {
      const sCompact = layout(look, { cols: 62, rows, ...cell14 }, fixedMeasure);
      expect(sCompact.compact, `14x28 rows=${rows}`).toBe(true);
      expect(checkGrid(sCompact, { cols: 62, rows, ...cell14 }, fixedMeasure)).toEqual([]);
      expect(sCompact.texts.some((t) => t.text === "Widen the pane to see the tasks")).toBe(true);
    }

    // 18x45 cell geometry exercises every single stage in sequence:
    // unfolded=40 rows, step1(gap only)=39 rows, step2(done fold)=33 rows, step3(open fold)=31 rows, step4(compact)<=30
    const cell18 = LAYOUT_CELLS[1];
    const rowH18 = layoutRowH(cell18);
    const g80 = layout(look, { cols: 62, rows: 80, ...cell18 }, fixedMeasure);
    const gap80_18 = cardGap(g80);

    // Step 1 only: gaps shrink without folding any task rows
    const g39 = layout(look, { cols: 62, rows: 39, ...cell18 }, fixedMeasure);
    expect(g39.compact).toBe(false);
    expect(checkGrid(g39, { cols: 62, rows: 39, ...cell18 }, fixedMeasure)).toEqual([]);
    expect(Math.ceil(g39.height / rowH18)).toBeLessThanOrEqual(39);
    expect(cardGap(g39)).toBeLessThan(gap80_18);
    expect(findLine(g39, "1. ")).toBeDefined();
    expect(findLine(g39, "8. ")).toBeDefined();
    expect(findLine(g39, "1–4 done")).toBeUndefined();
    expect(findLine(g39, "2 more")).toBeUndefined();

    // Step 2 only: 35 rows folds done rows 1..4, keeps open rows 7..8
    const g35 = layout(look, { cols: 62, rows: 35, ...cell18 }, fixedMeasure);
    expect(g35.compact).toBe(false);
    expect(Math.ceil(g35.height / rowH18)).toBeLessThanOrEqual(35);
    expect(findLine(g35, "1–4 done")).toBeDefined();
    expect(findLine(g35, "7. ")).toBeDefined();
    expect(findLine(g35, "8. ")).toBeDefined();
    expect(findLine(g35, "2 more")).toBeUndefined();

    // Step 3: 31 rows folds open rows 7..8 as well
    const g31 = layout(look, { cols: 62, rows: 31, ...cell18 }, fixedMeasure);
    expect(g31.compact).toBe(false);
    expect(Math.ceil(g31.height / rowH18)).toBeLessThanOrEqual(31);
    expect(findLine(g31, "1–4 done")).toBeDefined();
    expect(findLine(g31, "2 more")).toBeDefined();
    expect(findLine(g31, "5. ")).toBeDefined();
    expect(findLine(g31, "6. ")).toBeDefined();

    // Step 4: 30 and 12 rows go compact
    for (const rows of [30, 12]) {
      const gCompact = layout(look, { cols: 62, rows, ...cell18 }, fixedMeasure);
      expect(gCompact.compact).toBe(true);
      expect(checkGrid(gCompact, { cols: 62, rows, ...cell18 }, fixedMeasure)).toEqual([]);
    }
  });

  it("satisfies Math.ceil(height / rowH) <= rows whenever not compact and handles edge cases cleanly", () => {
    const heights = [1, 5, 10, 12, 20, 25, 30, 35, 38, 40, 42, 48, 60, 80];
    for (const look of allLooks()) {
      for (const cell of LAYOUT_CELLS) {
        const rowH = layoutRowH(cell);
        for (const rows of heights) {
          const grid: Grid = { cols: 62, rows, ...cell };
          const screen = layout(look, grid, fixedMeasure);
          expect(checkGrid(screen, grid, fixedMeasure), `${look.key} ${cell.cw}x${cell.ch} r=${rows}`).toEqual([]);
          if ("rows" in look && !screen.compact) {
            expect(Math.ceil(screen.height / rowH), `${look.key} ${cell.cw}x${cell.ch} r=${rows}`).toBeLessThanOrEqual(
              rows,
            );
          }
        }
      }
    }

    // States with no live row (review / done) fold all done rows when >= 2, keeping the extra card intact
    const review = allLooks().find((l): l is Look => l.key === "review")!;
    const reviewShort = layout(review, { cols: 62, rows: 35, ...LAYOUT_CELLS[0] }, fixedMeasure);
    expect(reviewShort.compact).toBe(false);
    expect(findLine(reviewShort, "1–8 done")).toBeDefined();
    expect(reviewShort.texts.some((t) => t.text === "Final review")).toBe(true);
    expect(findLine(reviewShort, "▸ now:")).toBeDefined();

    // Needs-you keeps extra card and blocked row while folding done and open rows
    const needsYou = allLooks().find((l): l is Look => l.key === "needs-you")!;
    const needsYouShort = layout(needsYou, { cols: 62, rows: 45, ...LAYOUT_CELLS[0] }, fixedMeasure);
    expect(needsYouShort.compact).toBe(false);
    expect(findLine(needsYouShort, "1–4 done")).toBeDefined();
    expect(findLine(needsYouShort, "5. ")).toBeDefined();
    expect(findLine(needsYouShort, "6. ")).toBeDefined();
    expect(needsYouShort.texts.some((t) => t.text === "▸ Answer in the agent's pane")).toBe(true);

    // Ready folds open rows after next while preserving row 1 ("next")
    const ready = allLooks().find((l): l is Look => l.key === "ready")!;
    const readyShort = layout(ready, { cols: 62, rows: 32, ...LAYOUT_CELLS[0] }, fixedMeasure);
    expect(readyShort.compact).toBe(false);
    expect(findLine(readyShort, "1. ")).toBeDefined();
    expect(findLine(readyShort, "7 more")).toBeDefined();

    // < 2 done rows before live stay unfolded in step 2 while step 3 still folds open rows
    const oneDoneLook = deriveLook(
      workView(
        work({
          done: 1,
          total: 6,
          tasks: [
            { id: "1", name: "One", state: "done" },
            { id: "2", name: "Two", state: "active", phase: { step: "implementing" } },
            { id: "3", name: "Three", state: "todo" },
            { id: "4", name: "Four", state: "todo" },
            { id: "5", name: "Five", state: "todo" },
            { id: "6", name: "Six", state: "todo" },
          ],
          changedAt: LAYOUT_NOW - 1_000,
        }),
      ),
      { now: LAYOUT_NOW, ownWorktree: true, quietAfter: 600_000 },
    ) as Look;
    const oneDoneShort = layout(oneDoneLook, { cols: 62, rows: 40, ...LAYOUT_CELLS[0] }, fixedMeasure);
    expect(oneDoneShort.compact).toBe(false);
    expect(findLine(oneDoneShort, "1. ")).toBeDefined();
    expect(findLine(oneDoneShort, "3 more")).toBeDefined();

    // Fallback "<count> done" when done rows have no "<id>. " prefix, plus inline code spans in task rows
    const noPrefixLook: Look = {
      ...runningLook(),
      rows: [
        { icon: { name: "check_circle", fill: 1 }, tone: "done", name: [{ t: "First", tone: "text" }], label: "done", labelTone: "done" },
        { icon: { name: "check_circle", fill: 1 }, tone: "done", name: [{ t: "Second", tone: "text" }], label: "done", labelTone: "done" },
        { icon: { name: "check_circle", fill: 1 }, tone: "done", name: [{ t: "Third", tone: "text" }], label: "done", labelTone: "done" },
        { icon: { name: "check_circle", fill: 1 }, tone: "done", name: [{ t: "Fourth", tone: "text" }], label: "done", labelTone: "done" },
        {
          icon: { name: "progress_activity", spin: true },
          tone: "accent",
          name: [{ t: "5. Run ", tone: "accent", bold: true }, { t: "cmd", tone: "accent", bold: true, code: true }],
          label: "running",
          labelTone: "accent",
          tint: "tintAccent",
        },
      ],
    };
    const noPrefixFolded = layout(noPrefixLook, { cols: 62, rows: 35, ...LAYOUT_CELLS[0] }, fixedMeasure);
    expect(noPrefixFolded.compact).toBe(false);
    expect(findLine(noPrefixFolded, "4 done")).toBeDefined();
    const codeTask = findLine(noPrefixFolded, "5. Run ");
    expect(codeTask).toBeDefined();
    expect(noPrefixFolded.boxes.some((b) => Math.abs(b.y - codeTask!.row * layoutRowH(LAYOUT_CELLS[0])) < 1e-6)).toBe(true);

    // Empty rows[] inside a Look renders cleanly without throwing
    const noRowsLook: Look = { ...ready, rows: [] };
    const noRowsScreen = layout(noRowsLook, { cols: 62, rows: 80, ...LAYOUT_CELLS[0] }, fixedMeasure);
    expect(checkGrid(noRowsScreen, { cols: 62, rows: 80, ...LAYOUT_CELLS[0] }, fixedMeasure)).toEqual([]);

    // 0-column and 10-row panes never throw or emit out-of-bounds lines
    const zeroCols = layout(runningLook(), { cols: 0, rows: 10, ...LAYOUT_CELLS[0] }, fixedMeasure);
    expect(zeroCols.lines).toEqual([]);
    expect(zeroCols.compact).toBe(true);
    const tenRows = layout(runningLook(), { cols: 62, rows: 10, ...LAYOUT_CELLS[0] }, fixedMeasure);
    expect(tenRows.compact).toBe(true);
    expect(checkGrid(tenRows, { cols: 62, rows: 10, ...LAYOUT_CELLS[0] }, fixedMeasure)).toEqual([]);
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
    const lookB = deriveLook(view(work({ stage: "done", changedAt: now - 1_000 })), {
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
    const currentView = view(work({ stage: "plan", tasks: [{ id: "1", name: "One", state: "todo" }], done: 0, total: 1 }));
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
        stage: "plan",
        tasks: [
          { id: "1", name: "Read [runbook](https://x.y) and **deploy**", state: "todo" },
          { id: "2", name: "Verify", state: "todo" },
        ],
        done: 0,
        total: 2,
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
    expect(silentOut).toContain("SUPERPOWERS");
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
    expect(da1First.writes.join("")).toContain("SUPERPOWERS");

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
    expect(kittyErr.writes.join("")).toContain("SUPERPOWERS");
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
    expect(joined).toContain("SUPERPOWERS");
    expect(exitCodes).toEqual([]);
  });

  it("ignores q inside replies, restores in order and exits 0 on q or Ctrl+C, and keeps stop idempotent", async () => {
    const ft = kittyCapableTerm();
    const exitCodes: number[] = [];
    const live = runLive({
      snapshot: () => ({ view: view(work({ stage: "plan" })), ownWorktree: true }),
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
      snapshot: () => ({ view: view(work({ stage: "plan" })), ownWorktree: true }),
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
    let currentView = view(work({ stage: "plan", changedAt: baseNow - 2 * 60_000 }));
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
    currentView = view(work({ stage: "done", changedAt: baseNow - 2 * 60_000 }));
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
    let currentView = view(work({ changedAt: baseNow - 2 * 60_000 }));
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
    currentView = view(work({ stage: "done", changedAt: baseNow - 2 * 60_000 }));
    live.redraw();
    const afterDone = ft.writes.length;
    await Bun.sleep(40);
    expect(ft.writes.slice(afterDone).join("")).not.toContain("a=p,");
  });

  it("debounces resize, re-queries cell size, and redraws with updated dimensions", async () => {
    const ft = kittyCapableTerm(62, 48, "\x1b[6;28;14t");
    const live = runLive({
      snapshot: () => ({ view: view(work({ stage: "plan" })), ownWorktree: true }),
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
    expect(fallbackOut).toContain("SUPERPOWERS");
    expect(fallbackOut).not.toContain("a=T");
    expect(exitCodes).toEqual([]);

    // Late replies arrive after fallback has already drawn (including a q inside an OSC reply)
    const beforeLate = ft.writes.length;
    ft.emit("1;qq\x07\x1b[6;28;14t\x1b_Gi=31;OK\x1b\\\x1b]11;rgb:qq\x07");
    await Bun.sleep(10);
    live.redraw();
    const afterLate = ft.writes.slice(beforeLate).join("");
    expect(afterLate).not.toContain("a=T");
    expect(afterLate).toContain("SUPERPOWERS");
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
});

describe("review follow-ups", () => {
  const now = Date.parse("2026-12-07T12:00:00Z");
  const allDone = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ id: String(i + 1), name: `Task ${i + 1}`, state: "done" as const }));

  it("leaves Rework once the recorded fixes cover every critical and important finding", () => {
    const open = deriveLook(
      view(work({ stage: "review", tasks: allDone(3), done: 3, total: 3, review: { critical: 0, important: 2, minor: 1, fixed: 1 } })),
      { now, ownWorktree: true },
    );
    expect(open.key).toBe("rework");
    const covered = deriveLook(
      view(work({ stage: "review", tasks: allDone(3), done: 3, total: 3, review: { critical: 0, important: 2, minor: 1, fixed: 2 } })),
      { now, ownWorktree: true },
    );
    expect(covered.key).toBe("review");
  });

  it("says 1 issue, not 1 issues", () => {
    const look = deriveLook(
      view(work({ stage: "review", tasks: allDone(2), done: 2, total: 2, review: { critical: 0, important: 1, minor: 0, fixed: 0 } })),
      { now, ownWorktree: true },
    ) as Look;
    expect(look.headline).toBe("Final review found 1 issue");
  });

  it("shows no PASS verdict when the review's findings were not all fixed", () => {
    const look = deriveLook(
      view(work({ stage: "done", tasks: allDone(3), done: 3, total: 3, reviewed: true, review: { critical: 2, important: 1, minor: 0, fixed: 0 } })),
      { now, ownWorktree: true },
    ) as Look;
    expect(look.key).toBe("done");
    expect(look.extra).toBeUndefined();
  });

  it("counts every blocked task in the Needs-you summary", () => {
    const look = deriveLook(
      view(
        work({
          tasks: [
            { id: "1", name: "One", state: "done" },
            { id: "2", name: "Two", state: "blocked" },
            { id: "3", name: "Three", state: "blocked" },
          ],
          done: 1,
          total: 3,
        }),
      ),
      { now, ownWorktree: true },
    ) as Look;
    expect(look.key).toBe("needs-you");
    expect(look.summary).toBe("1 done · 2 blocked");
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
      view(work({ stage: "plan", tasks: [{ id: "1", name: "Bad\uFFFEname\u0001", state: "todo" }], done: 0, total: 1 })),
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
      env: { ...Bun.env, NO_COLOR: "1", SPTRACK_STATE_DIR: temp("sptrack-state-") },
    });
    expect(new TextDecoder().decode(r.stderr)).not.toContain("Cannot find");
    expect(r.exitCode).toBe(0);
  });
});
