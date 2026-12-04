#!/usr/bin/env bun
// README.md's Quick reference lists every dots command in one block. It names only commands that exist: each task is
// one `mise tasks ls` knows, each `mise run dots` part and backup action is one tasks.toml accepts, and each terminal
// helper is a script in config/bin. A rename or removal fails here instead of leaving a dead line in the README.
import { describe, expect, it } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parts as setupParts } from "./parts";

const REPO = join(import.meta.dir, "../../..");
const read = (rel: string) => readFileSync(join(REPO, rel), "utf8");
const maybe = Bun.which("mise") ? describe : describe.skip;

const section = read("README.md").match(/^## Quick reference\n[\s\S]*?(?=^## )/m)?.[0] ?? "";
const block = section.match(/```sh\n([\s\S]*?)```/)?.[1] ?? "";
// Commands only: the part of each line before its comment.
const command = (line: string) => line.replace(/(^|\s+)#.*$/, "").trim();
const commands = block.split("\n").map(command).filter(Boolean);

function tasks(): string[] {
  const p = Bun.spawnSync(["mise", "tasks", "ls", "--json"], {
    cwd: REPO,
    env: { ...process.env, MISE_TRUSTED_CONFIG_PATHS: REPO },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  if (p.exitCode !== 0) throw new Error(p.stderr.toString());
  return (JSON.parse(p.stdout.toString()) as { name: string }[]).map((t) => t.name);
}

describe("README quick reference", () => {
  it("is one sh block", () => {
    expect(commands.length).toBeGreaterThan(50);
  });

  maybe("with mise", () => {
    it("names only tasks that exist", () => {
      const known = new Set(tasks());
      // `mise run <task>`, and tasks after a `|` on the same line (`blog:stats | blog:record`).
      const named = new Set<string>();
      for (const c of commands) {
        for (const m of c.matchAll(/mise run (\S+)/g)) named.add(m[1]);
        for (const m of c.matchAll(/\|\s+([a-z]+:[\w:-]+)/g)) named.add(m[1]);
      }
      expect(named.size).toBeGreaterThan(30);
      for (const name of named) expect(known.has(name), `${name} is a task`).toBe(true);
    });
  });

  it("lists every setup part, and only those", () => {
    const line = block.split("\n").findIndex((l) => l.startsWith("mise run dots setup <part>"));
    expect(line).toBeGreaterThan(-1);
    // The parts are the comment of that line and of the continuation line under it.
    const listed = block
      .split("\n")
      .slice(line, line + 2)
      .map((l) => l.replace(/^.*?#\s*/, ""))
      .join(" ")
      .split(/\s+/)
      .filter(Boolean);
    expect(listed.sort()).toEqual(setupParts().map((p) => p.name).sort());
  });

  it("names only backup actions that exist", () => {
    const actions = [...read("config/mise/conf.d/tasks.toml").matchAll(/^\s+'([a-z]+):/gm)].map((m) => m[1]);
    expect(actions).toContain("audit");
    for (const c of commands) {
      const m = c.match(/^mise run dots backup (\w+)/);
      if (m) expect(actions, `backup ${m[1]}`).toContain(m[1]);
    }
  });

  it("names only terminal helpers that are in config/bin", () => {
    const start = block.split("\n").findIndex((l) => l.includes("Terminal helpers (config/bin"));
    expect(start).toBeGreaterThan(-1);
    const helpers = block
      .split("\n")
      .slice(start + 1)
      .map(command)
      .filter(Boolean)
      .flatMap((c) => {
        const words = c.split("|").map((part) => part.trim().split(/\s+/)[0]);
        // `dots env | path | …`: after the first `|` come dots' own subcommands, not other helpers.
        return words[0] === "dots" ? [words[0]] : words;
      });
    expect(helpers).toContain("dots");
    for (const name of helpers) expect(existsSync(join(REPO, "config/bin", name)), `config/bin/${name}`).toBe(true);
  });
});
