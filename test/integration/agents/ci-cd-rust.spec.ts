#!/usr/bin/env bun
import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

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

function withTempDir<T>(prefix: string, fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function requiredJobs(): string[] {
  const script = template(".github/ready.sh");
  const match = script.match(/^required=\(([^)]+)\)$/m);
  if (!match) {
    throw new Error("Could not find required=(...) in .github/ready.sh");
  }
  return match[1].trim().split(/\s+/);
}

function ruleRaw(rawNeeds: string, optional?: string): number {
  const script = template(".github/ready.sh");
  return withTempDir("ready-rule-", (dir) => {
    const scriptPath = join(dir, "ready.sh");
    writeFileSync(scriptPath, script, "utf8");
    const env: Record<string, string | undefined> = {
      ...process.env,
      NEEDS: rawNeeds,
    };
    if (optional === undefined) {
      delete env.BUILD_OPTIONAL;
    } else {
      env.BUILD_OPTIONAL = optional;
    }
    const res = Bun.spawnSync(["bash", scriptPath], { cwd: dir, env });
    return res.exitCode;
  });
}

function rule(results: Record<string, { result: string | null }>, optional?: string): number {
  return ruleRaw(JSON.stringify(results), optional);
}

function okResults(): Record<string, { result: string | null }> {
  return Object.fromEntries(requiredJobs().map((job) => [job, { result: "success" }]));
}

type WorkflowJob = {
  name?: string;
  needs?: string | string[];
  if?: string;
  permissions: Record<string, string>;
};

type WorkflowDoc = {
  permissions: Record<string, string>;
  jobs: Record<string, WorkflowJob>;
};

function parseWorkflow(): WorkflowDoc {
  return Bun.YAML.parse(template(".github/workflows/ci.yml")) as WorkflowDoc;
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

describe("ready rule and workflow templates", () => {
  it("the rule accepts success, and a skipped build only when allowed", () => {
    const ok = okResults();
    expect(rule(ok)).toBe(0);
    expect(rule({ ...ok, build: { result: "skipped" } }, "true")).toBe(0);
    expect(rule({ ...ok, build: { result: "skipped" } }, "false")).toBe(1);
    expect(rule({ ...ok, build: { result: "skipped" } })).toBe(1);
  });

  for (const result of ["failure", "cancelled", "skipped", "pending", null] as const) {
    it(`a ${result} check blocks`, () => {
      const ok = okResults();
      expect(rule({ ...ok, linux: { result } }, "true")).toBe(1);
    });
  }

  it("a required job that is missing blocks", () => {
    const ok = okResults();
    expect(rule({ build: ok.build }, "true")).toBe(1);
  });

  it("an added job counts", () => {
    const ok = okResults();
    expect(rule({ ...ok, extra: { result: "failure" } }, "true")).toBe(1);
  });

  for (const raw of ["", "not json", "[]", "{}"]) {
    it(`unreadable results block: ${JSON.stringify(raw)}`, () => {
      expect(ruleRaw(raw)).toBe(1);
    });
  }

  it("the rule and the workflow name the same jobs", () => {
    const ci = parseWorkflow();
    const readyNeeds = [ci.jobs.ready.needs ?? []].flat();
    expect(requiredJobs().sort()).toEqual([...readyNeeds].sort());
  });

  it("only the release waits for the checks", () => {
    const ci = parseWorkflow();
    expect(ci.jobs.release.needs).toContain("ready");
    expect(ci.jobs.plan.needs).toBeUndefined();
    expect([ci.jobs.build.needs].flat()).toEqual(["plan"]);
    expect(ci.jobs.ready.if).toBe("always()");
    expect(ci.jobs.ready.name).toBe("Ready to merge");
  });

  it("grants nothing by default and writes only where needed", () => {
    const ci = parseWorkflow();
    expect(ci.permissions).toEqual({});
    const writers = Object.entries(ci.jobs)
      .filter(([, j]) => Object.values(j.permissions).includes("write"))
      .map(([id]) => id);
    expect(writers.sort()).toEqual(["plan", "release"]);
  });

  it.skipIf(!Bun.which("shellcheck"))("every script passes shellcheck", () => {
    const scripts = [...templates().keys()].filter((p) => p.endsWith(".sh"));
    expect(scripts.length).toBeGreaterThan(0);
    withTempDir("shellcheck-", (dir) => {
      for (const path of scripts) {
        const file = join(dir, path.replaceAll("/", "_"));
        writeFileSync(file, template(path), "utf8");
        const res = Bun.spawnSync(["shellcheck", file]);
        if (res.exitCode !== 0) {
          throw new Error(`shellcheck failed for ${path}:\n${res.stdout.toString()}\n${res.stderr.toString()}`);
        }
      }
    });
  });

  it.skipIf(!Bun.which("actionlint"))("the workflow passes actionlint", () => {
    withTempDir("actionlint-", (dir) => {
      const wfDir = join(dir, ".github/workflows");
      mkdirSync(wfDir, { recursive: true });
      const wfPath = join(wfDir, "ci.yml");
      writeFileSync(wfPath, template(".github/workflows/ci.yml"), "utf8");
      const res = Bun.spawnSync(["actionlint", wfPath], { cwd: dir });
      if (res.exitCode !== 0) {
        throw new Error(`actionlint failed:\n${res.stdout.toString()}\n${res.stderr.toString()}`);
      }
    });
  });
});
