#!/usr/bin/env bun
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const COMMAND_PATH = resolve(import.meta.dir, "../../../config/agents/commands/setup/ci-cd-rust.md");
const command: string = readFileSync(COMMAND_PATH, "utf8");

const PLACEHOLDERS: Record<string, string> = {
  __BIN__: "demo",
  __CRATE__: "demo-cli",
  __VERSION_VAR__: "DEMO_VERSION",
  __REPO__: "o/demo",
  __TRIAL__: "list",
};

function templates(): Map<string, string> {
  const map = new Map<string, string>();
  const re = /^### `([^`]+)`\n+```[^\n]*\n([\s\S]*?)^```$/gm;
  for (const match of command.matchAll(re)) {
    const [, path, body] = match;
    map.set(path, body);
  }
  return map;
}

function template(path: string): string {
  const raw = templates().get(path);
  if (raw === undefined) {
    throw new Error(`Missing template: ${path}`);
  }
  let filled = raw;
  for (const [token, value] of Object.entries(PLACEHOLDERS)) {
    filled = filled.replaceAll(token, value);
  }
  return filled;
}

describe("setup:ci-cd-rust command structure", () => {
  it("starts with its frontmatter", () => {
    expect(command).toMatch(/^---\ndescription: .+\nargument-hint: .+\n---\n/);
  });

  it("has the five steps in order", () => {
    expect([...command.matchAll(/^## Step \d: (\w+)/gm)].map((m) => m[1])).toEqual([
      "Inspect",
      "Decide",
      "Build",
      "Prove",
      "Hand",
    ]);
  });

  it("ends every step with a checkable result", () => {
    expect(command.match(/^\*\*Done when:\*\* /gm)).toHaveLength(5);
  });

  it("depends on no other project", () => {
    expect(command).not.toMatch(/xcheck|toma|lida|\.local\/share\/dots/i);
  });

  it("templates hold no argument Claude Code replaces", () => {
    for (const text of templates().values()) {
      expect(text).not.toMatch(/\$ARGUMENTS|\$\{?\d/);
    }
  });

  it("runs no shell command while loading", () => {
    expect(command).not.toContain("!`");
  });

  it("leaves no unknown placeholder", () => {
    for (const path of templates().keys()) {
      expect(template(path)).not.toMatch(/__[A-Z_]+__/);
    }
  });
});
