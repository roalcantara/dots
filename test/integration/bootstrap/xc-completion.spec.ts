#!/usr/bin/env bun
// Lazy zsh completions (config/zsh/opt/zim/lazy-completion): the first Tab evaluates what the tool prints, or says why it cannot.
// xc completes by calling back `xc __complete_word__`, so task IDs and tags come from the TODO file in the directory.
import { describe, expect, it } from "bun:test";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ROOT = join(import.meta.dir, "../../..");
const FIXTURE = join(ROOT, "test/integration/blog/fixtures/TODO.yaml");
const MODULE = join(ROOT, "config/zsh/opt/zim/lazy-completion");
const HOME = process.env.HOME as string;
const XC = Bun.which("xc", {
  PATH: `${process.env.PATH ?? ""}:${process.env.CARGO_HOME ?? join(HOME, ".local/share/cargo")}/bin`,
});

// Press "Tab" on a fake `tool` whose `completion zsh` runs `body` (null: not installed). Loads the
// ZIM module as init.zsh does; compadd prints its message.
const tab = (body: string | null) => {
  const bin = mkdtempSync(join(tmpdir(), "lazy-completion-"));
  if (body !== null) writeFileSync(join(bin, "tool"), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const r = Bun.spawnSync(["zsh", "-fc", `
    fpath=(${MODULE}/functions $fpath); autoload -Uz lazy-completion compinit; compinit -D -u
    lazy-completion 'tool completion zsh'
    path=(${bin} $path); compadd() { print -r -- "$2" }; service=tool
    eval "$_comps[tool]"; print -r -- "bound: $_comps[tool]"`]);
  return r.stdout.toString() + r.stderr.toString();
};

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

describe.skipIf(!Bun.which("zsh"))("lazy zsh completion", () => {
  it("hands over to the completion the tool prints", () => {
    expect(tab(`echo '_tool() { print candidates }; compdef _tool tool'`)).toBe("candidates\nbound: _tool\n");
  });

  it("runs the tool with SHELL=zsh, which bun reads instead of its argument", () => {
    expect(tab(`echo "_tool() { print $SHELL }; compdef _tool tool"`)).toBe("zsh\nbound: _tool\n");
  });

  it("does nothing, silently, without compdef (TERM=dumb)", () => {
    const r = Bun.spawnSync(["zsh", "-fc",
      `fpath=(${MODULE}/functions $fpath); autoload -Uz lazy-completion; lazy-completion 'tool completion zsh'`]);
    expect([r.exitCode, r.stdout.toString(), r.stderr.toString()]).toEqual([0, "", ""]);
  });

  const failures: [string, string | null, string][] = [
    ["a missing tool", null, "not on PATH"],
    ["a failing command", "exit 1", "failed: run it"],
    ["output that is no completion", "echo usage", "printed no zsh completion"],
    ["a script with a syntax error", `echo '_tool() { case x in'; echo 'compdef _tool tool'`, "did not load"],
    ["a script that binds a missing function", `echo 'compdef _nope tool'`, "did not load"],
  ];
  it.each(failures)("reports %s and stays bound for the next Tab", (_, body, message) => {
    const out = tab(body);
    expect(out).toContain(message);
    expect(out).toEndWith("bound: _lazy_completion tool completion zsh\n");
  });
});

describe.skipIf(!Bun.which("zsh"))("_pass", () => {
  it("completes as gopass on the first Tab", () => {
    const r = Bun.spawnSync(["zsh", "-fc", `
      fpath=(${join(ROOT, "config/zsh/opt/completions")} $fpath); autoload -Uz compinit; compinit -D -u
      _fake() { print -r -- "$service: $words" }; compdef _fake gopass
      service=pass words=(pass show '') CURRENT=3; eval "$_comps[pass]"`]);
    expect(r.stdout.toString()).toBe("gopass: gopass show \n");
  });

  it("loads gopass's lazy completion when gopass has none yet", () => {
    const bin = mkdtempSync(join(tmpdir(), "pass-gopass-"));
    writeFileSync(join(bin, "gopass"), `#!/bin/sh\necho '_fake() { print -r -- "$service: $words" }; compdef _fake gopass'\n`, { mode: 0o755 });
    const r = Bun.spawnSync(["zsh", "-fc", `
      fpath=(${join(ROOT, "config/zsh/opt/completions")} ${MODULE}/functions $fpath); autoload -Uz compinit lazy-completion
      compinit -D -u; lazy-completion 'gopass completion zsh'; path=(${bin} $path)
      service=pass words=(pass show '') CURRENT=3; eval "$_comps[pass]"`]);
    expect(r.stdout.toString() + r.stderr.toString()).toBe("gopass: gopass show \n");
  });
});

describe("xc zsh completion", () => {
  describe.skipIf(!XC)("with xc installed", () => {
    it("xc prints a script that binds itself", () => {
      const p = Bun.spawnSync([XC as string, "completion", "zsh"], { stdout: "pipe" });
      expect(p.exitCode).toBe(0);
      expect(p.stdout.toString()).toContain("compdef _xc");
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
