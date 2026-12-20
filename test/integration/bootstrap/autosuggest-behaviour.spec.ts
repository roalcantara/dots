#!/usr/bin/env bun
// Autosuggestion behaviour shared by zsh-autosuggestions and deja (plan 2026-12-20-deja-autosuggestions-experiment,
// Task 3): the same seeded history, the same keys, one set of assertions; the deja-only cases follow in the second
// describe. Every shell is a real login shell driven through zpty (keySession); deja runs against a fresh sandbox so
// no test reads or writes the real ~/.local/share/deja.
import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dejaSandbox, hasDeja } from "./support/deja-sandbox";
import { interactiveZsh, keySession, type KeySessionResult } from "./support/interactive-zsh";

const HISTORY = ["git status --short", "git stash list", "make build", "make test"];
// Both engines pick the most recent history line starting with the typed prefix.
const SUGGESTION = "git stash list";
const TAIL = SUGGESTION.slice("git sta".length);
// 30 characters, so its 21-character prefix is over the 20-character buffer cutoff.
const LONG = "echo 1234567890123456789012345";

type Step = string | { wait: number };

describe.each([
  ["zsh-autosuggestions", false],
  ["deja", true],
] as const)("%s behaviour", (name, sandbox) => {
  const run = (steps: Step[], history: string[] = HISTORY): KeySessionResult => {
    if (!sandbox) return keySession({ history, steps });
    const sb = dejaSandbox(history);
    try {
      return keySession({ env: sb.env, history, steps });
    } finally {
      sb.stop();
    }
  };
  // ESC must stand alone for longer than KEYTIMEOUT (0.4 s) to enter vi command mode, not be read as a meta prefix.
  const vi = (key: string): Step[] => ["\x1b", { wait: 600 }, key];

  it("a history prefix shows the rest as ghost text in the theme's style", () => {
    const styleVar = name === "deja" ? "DEJA_HIGHLIGHT_STYLE" : "ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE";
    const style = interactiveZsh(`print -r -- $${styleVar}`).trim();
    expect(style.length).toBeGreaterThan(0);
    const r = run(["git sta", { wait: 300 }]);
    expect(r.buffer).toBe("git sta");
    expect(r.postdisplay).toBe(TAIL);
    expect(r.buffer + r.postdisplay).toBe(SUGGESTION);
    expect(r.highlights.join(" ").toLowerCase()).toContain(style.toLowerCase());
  }, 20_000);

  it("→, End and vi l, $, A accept the whole suggestion", () => {
    const cases: [string, Step[]][] = [
      ["→", ["\x1b[C"]],
      // End is terminfo's kend (^[OF); zle puts the terminal in application cursor mode.
      ["End", ["\x1bOF"]],
      ["vi l", vi("l")],
      ["vi $", vi("$")],
      ["vi A", vi("A")],
    ];
    for (const [label, keys] of cases) {
      const r = run(["git sta", { wait: 300 }, ...keys, { wait: 150 }]);
      expect({ key: label, buffer: r.buffer, postdisplay: r.postdisplay }).toEqual({
        key: label,
        buffer: SUGGESTION,
        postdisplay: "",
      });
    }
  }, 30_000);

  it("Shift+→, Ctrl+→, vi w, e and f<char> accept part of the suggestion", () => {
    const partial = (label: string, steps: Step[], history = HISTORY, full = SUGGESTION) => {
      const r = run(steps, history);
      expect({ key: label, starts: r.buffer.startsWith("git sta") }).toEqual({ key: label, starts: true });
      expect({ key: label, grew: r.buffer.length > "git sta".length }).toEqual({ key: label, grew: true });
      expect({ key: label, left: r.postdisplay.length > 0 }).toEqual({ key: label, left: true });
      expect(r.buffer + r.postdisplay).toBe(full);
    };
    // Shift+→ is the one that reaches zsh on macOS: Ctrl+→ switches Spaces there.
    partial("Shift+→", ["git sta", { wait: 300 }, "\x1b[1;2C", { wait: 150 }]);
    partial("Ctrl+→", ["git sta", { wait: 300 }, "\x1b[1;5C", { wait: 150 }]);
    partial("vi w", ["git sta", { wait: 300 }, ...vi("w"), { wait: 150 }]);
    partial("vi e", ["git sta", { wait: 300 }, ...vi("e"), { wait: 150 }]);
    // `f<char>` needs a char in the suggestion: `git stat` matches only git status --short.
    partial(
      "vi f-",
      ["git stat", { wait: 300 }, ...vi("f-"), { wait: 150 }],
      ["git status --short", "make build", "make test"],
      "git status --short",
    );
  }, 30_000);

  it("↑ history search and a bracketed paste clear the suggestion", () => {
    const up = run(["git sta", { wait: 300 }, "\x1b[A", { wait: 200 }]);
    expect(up.postdisplay).toBe("");
    const paste = run(["git sta", { wait: 300 }, "\x1b[200~x\x1b[201~", { wait: 200 }]);
    expect(paste.buffer).toBe("git stax");
    expect(paste.postdisplay).toBe("");
  }, 20_000);

  // deja's empty-prompt suggestion is on by default: after Enter at a fresh prompt it paints a new ghost (the finding
  // is recorded in the spec's Results). Everything else about the case matches zsh-autosuggestions.
  const enterIt = name === "deja" ? it.failing : it;
  enterIt("Enter clears the suggestion", () => {
    const r = run(["git sta", { wait: 300 }, "\r", { wait: 600 }]);
    expect(r.buffer).toBe("");
    expect(r.postdisplay).toBe("");
  }, 20_000);

  it("a buffer over 20 characters gets no suggestion", () => {
    expect(LONG.length).toBe(30);
    const prefix = LONG.slice(0, 21);
    const r = run([prefix, { wait: 300 }], [LONG]);
    expect(r.buffer).toBe(prefix);
    expect(r.postdisplay).toBe("");
  }, 20_000);

  it("Alt+/ shows the hint on an empty line, and typing replaces it with a suggestion", () => {
    const hint = run(["\x1b/", { wait: 300 }]);
    expect(hint.buffer).toBe("");
    for (const label of ["Back", "Up", "Into", "Forward", "Jump"]) expect(hint.screen).toContain(label);
    const typed = run(["\x1b/", { wait: 250 }, "g", { wait: 300 }]);
    expect(typed.buffer).toBe("g");
    expect(typed.buffer + typed.postdisplay).toBe(SUGGESTION);
    expect(typed.postdisplay).not.toContain("Back");
  }, 20_000);
});

describe.skipIf(!hasDeja)("deja-only runtime", () => {
  it("Shift+Tab cycles the suggestion", () => {
    const sb = dejaSandbox(HISTORY);
    try {
      const first = keySession({ env: sb.env, history: HISTORY, steps: ["git sta", { wait: 300 }] });
      const next = keySession({
        env: sb.env,
        history: HISTORY,
        steps: ["git sta", { wait: 300 }, "\x1b[Z", { wait: 300 }],
      });
      expect(first.postdisplay).not.toBe("");
      expect(next.postdisplay).not.toBe("");
      expect(next.postdisplay).not.toBe(first.postdisplay);
    } finally {
      sb.stop();
    }
  }, 20_000);

  it("secret and leading-space commands never reach deja.db", () => {
    const dir = mkdtempSync(join(tmpdir(), "dots-deja-secrets-"));
    const sb = dejaSandbox(HISTORY);
    try {
      keySession({
        env: sb.env,
        history: HISTORY,
        steps: [
          "echo visible-control\r",
          { wait: 350 },
          `export GITHUB_TOKEN=x; touch ${dir}/token\r`,
          { wait: 300 },
          `echo a | GITHUB_TOKEN=y true; touch ${dir}/pipe\r`,
          { wait: 300 },
          ` echo spaced; touch ${dir}/spaced\r`,
          { wait: 400 },
        ],
      });
      for (const marker of ["token", "pipe", "spaced"]) expect(existsSync(join(dir, marker))).toBe(true);
      let recorded = "";
      const until = Date.now() + 2000;
      do {
        const p = spawnSync("sqlite3", [sb.db, "select command from commands"], { encoding: "utf8" });
        expect(p.status).toBe(0);
        recorded = p.stdout;
        if (recorded.includes("visible-control")) break;
        Bun.sleepSync(50);
      } while (Date.now() < until);
      expect(recorded).toContain("visible-control");
      expect(recorded).not.toContain("GITHUB_TOKEN");
      expect(recorded).not.toContain("spaced");
    } finally {
      sb.stop();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it("deja off hides suggestions and deja on brings them back", () => {
    const sb = dejaSandbox(HISTORY);
    try {
      const off = keySession({
        env: sb.env,
        history: HISTORY,
        steps: ["deja off\r", { wait: 300 }, "git sta", { wait: 300 }],
      });
      expect(off.buffer).toBe("git sta");
      expect(off.postdisplay).toBe("");
      const on = keySession({
        env: sb.env,
        history: HISTORY,
        steps: ["deja off\r", { wait: 250 }, "deja on\r", { wait: 250 }, "git sta", { wait: 300 }],
      });
      expect(on.buffer).toBe("git sta");
      expect(on.postdisplay).toBe(TAIL);
    } finally {
      sb.stop();
    }
  }, 20_000);
});
