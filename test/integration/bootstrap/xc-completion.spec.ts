#!/usr/bin/env bun
// zsh completion for xc: the committed _xc is `xc completion zsh`, and it completes by calling back
// `xc __complete_word__`, so task IDs and tags come from the TODO file in the current directory.
import { describe, expect, it } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const FIXTURE = join(ROOT, "test/integration/blog/fixtures/TODO.yaml");
const COMPLETIONS = join(ROOT, "config/zsh/opt/completions");
const HOME = process.env.HOME as string;
const XC = Bun.which("xc", {
  PATH: `${process.env.PATH ?? ""}:${process.env.CARGO_HOME ?? join(HOME, ".local/share/cargo")}/bin`,
});
const committed = () => readFileSync(join(COMPLETIONS, "_xc"), "utf8");

const fixtureDir = () => {
  const dir = mkdtempSync(join(tmpdir(), "xc-fixture-"));
  copyFileSync(FIXTURE, join(dir, "TODO.yaml"));
  mkdirSync(join(dir, ".xc"));
  writeFileSync(join(dir, ".xc/config"), "yaml\n");
  return dir;
};

// The first column of each candidate line `xc __complete_word__` prints, sorted.
const complete = (line: string) => {
  const p = Bun.spawnSync([XC as string, "__complete_word__", "--shell", "zsh", "--line", line], {
    cwd: fixtureDir(), stdout: "pipe", stderr: "pipe",
  });
  expect(p.exitCode).toBe(0);
  return p.stdout.toString().split("\n").filter(Boolean).map((l) => l.split("\t")[0]).sort();
};

describe("xc zsh completion", () => {
  it("_xc is xc's own script, with nothing left of todo-cli", () => {
    expect(committed().startsWith("#compdef xc\n")).toBe(true);
    expect(committed()).not.toContain("todo");
  });

  it.skipIf(!Bun.which("zsh"))("compinit binds xc to _xc", () => {
    const r = Bun.spawnSync(["zsh", "-fc",
      `fpath=(${COMPLETIONS} $fpath); autoload -Uz compinit; compinit -D -u; print $_comps[xc]`]);
    expect(r.stdout.toString().trim()).toBe("_xc");
  });

  describe.skipIf(!XC)("with xc installed", () => {
    it("the committed _xc is what `xc completion zsh` writes (mise run zsh:completions:xc)", () => {
      const p = Bun.spawnSync([XC as string, "completion", "zsh"], { stdout: "pipe" });
      expect(p.stdout.toString()).toBe(committed());
    });
    it("task IDs come from the TODO file", () => {
      const ids = (Bun.YAML.parse(readFileSync(FIXTURE, "utf8")) as { tasks: { id: string }[] }).tasks.map((t) => t.id);
      expect(complete("xc done ")).toEqual(ids.sort());
    });
    it("tags come from the TODO file", () => {
      expect(complete("xc list -t ")).toEqual(["post", "series", "topic-1"]);
    });
    it("priorities are fixed", () => {
      expect(complete("xc add -p ")).toEqual(["high", "low", "medium", "none"]);
    });
  });
});
