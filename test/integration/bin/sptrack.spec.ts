#!/usr/bin/env bun
import { describe, expect, it } from "bun:test";
import { parseLedger, parsePlan } from "../../../config/bin/src/sptrack/parse";
import { clean, fit, width, wrap } from "../../../config/bin/src/sptrack/text";
import { read } from "./support/paths";

describe("parse", () => {
  it("reads task headings at levels 2-4 with ids like 12, 3a, A1", () => {
    const p = parsePlan("## Task 1: One\n#### Task 3a: Two\n### Task A1: Three\n### Not a task\n");
    expect(p.tasks).toEqual([
      { id: "1", name: "One" },
      { id: "3a", name: "Two" },
      { id: "A1", name: "Three" },
    ]);
  });
  it("reads the spec from **Spec:** (plain or link) and spec:", () => {
    expect(parsePlan("**Spec:** `docs/superpowers/specs/2026-12-04-x-design.md`").spec).toBe("2026-12-04-x-design");
    expect(parsePlan("**Spec:** [d](../specs/2026-12-04-y-design.md)").spec).toBe("2026-12-04-y-design");
    expect(parsePlan("spec: docs/superpowers/specs/z-design.md").spec).toBe("z-design");
  });
  it("names the plan by base name from any dash and an absolute path", () => {
    expect(parseLedger(read("ledgers/grouped.md")).plan).toBe("2026-01-01-demo");
  });
  it("maps ledger lines to states, unfolding groups, never guessing", () => {
    const l = parseLedger(read("ledgers/grouped.md"));
    expect(l.tasks["1"]?.state).toBe("active");
    expect(l.tasks["2"]?.state).toBe("done");
    expect(l.tasks["3"]?.state).toBe("done");
    expect(l.tasks["4"]).toMatchObject({ state: "fixing", round: "2/5" });
    expect(l.tasks["5"]?.state).toBe("blocked");
    expect(l.tasks["6"]).toBeUndefined(); // journal word
    expect(l).toMatchObject({ rulings: 1, fixes: 1, unknown: 1 }); // "wibble"
  });
  it("keeps done final", () => {
    expect(parseLedger("Task 1: complete\nTask 1: fix round 1/2\n").tasks["1"]?.state).toBe("done");
  });
  it("reads the real rex-leftovers ledger: tasks 1, 2, 3, 5 done", () => {
    const l = parseLedger(read("ledgers/rex-leftovers.md"));
    expect(["1", "2", "3", "5"].map((n) => l.tasks[n]?.state)).toEqual(["done", "done", "done", "done"]);
    expect(l.rulings).toBeGreaterThan(0);
  });
  it("does not read the older '## Task 1 — <sha>' format", () => {
    expect(Object.keys(parseLedger(read("ledgers/shell-ux-theme.md")).tasks)).toEqual([]);
  });
});

describe("text", () => {
  it("strips escape sequences and controls", () => {
    expect(clean("a\x1b]0;pwn\x07b\x1b[2Jc\x9bd\x00e")).toBe("abcde");
  });
  it("fits by cells, never splitting a grapheme", () => {
    expect(fit("Leftover lookup and the doctor check", 12)).toBe("Leftover lo…");
    expect(width(fit("日本語のタスク名", 7))).toBeLessThanOrEqual(7);
    expect(fit("👩‍👩‍👧 family", 3)).toBe("👩‍👩‍👧…");
    expect(fit("short", 12)).toBe("short");
  });
  it("wraps to at most maxLines", () => {
    const w = wrap("Task 4, steps 2-3: log out and back in, then report back to the agent", 20, 3);
    expect(w.length).toBe(3);
    expect(w.every((l) => width(l) <= 20)).toBe(true);
    expect(w[2]!.endsWith("…")).toBe(true);
  });
});
