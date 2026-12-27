#!/usr/bin/env bun
// On Omarchy install leaves out mise's --update, so it moves the checkout itself on a rerun: DOTS_BRANCH when set,
// else the checkout's own branch, fast-forwarded. Dirty, detached or diverged checkouts are kept; off Omarchy the
// block does nothing (mise --update does it).
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { offOmarchyPath } from "../support/system-path";

const REPO = join(import.meta.dir, "../../..");
const INSTALL = readFileSync(join(REPO, "install"), "utf8");
const SNIPPET = INSTALL.match(/# omarchy-checkout: begin\n[\s\S]*?# omarchy-checkout: end\n/)?.[0] ?? "";

let t: string;
let originDir: string;
let seedDir: string;
let dotsDir: string;
let bin: string;

function git(cwd: string, ...args: string[]) {
  const p = Bun.spawnSync(
    [
      "git",
      "-c", "filter.sops.clean=cat",
      "-c", "filter.sops.smudge=cat",
      "-c", "user.name=Test",
      "-c", "user.email=test@example.com",
      ...args,
    ],
    { cwd, env: { PATH: "/usr/bin:/bin:/opt/homebrew/bin", HOME: t }, stdout: "pipe", stderr: "pipe" },
  );
  if (p.exitCode !== 0) throw new Error(`git ${args.join(" ")} failed (${p.exitCode}): ${p.stderr.toString()}`);
  return p.stdout.toString().trim();
}

function advanceOrigin(file: string, content: string, msg: string, branch = "main") {
  git(seedDir, "checkout", "-B", branch);
  writeFileSync(join(seedDir, file), content);
  git(seedDir, "add", file);
  git(seedDir, "commit", "-m", msg);
  git(seedDir, "push", "origin", branch);
  return git(seedDir, "rev-parse", "HEAD");
}

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-omarchy-checkout-"));
  originDir = join(t, "origin.git");
  seedDir = join(t, "seed");
  dotsDir = join(t, "dots");
  bin = join(t, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "omarchy"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "omarchy"), 0o755);
  git(t, "init", "--bare", "--initial-branch=main", originDir);
  git(t, "clone", originDir, seedDir);
  advanceOrigin("README.md", "v1\n", "Initial commit");
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(opts: { branch?: string; omarchy?: boolean } = {}) {
  expect(SNIPPET).not.toBe("");
  const path = `${offOmarchyPath()}:/opt/homebrew/bin`;
  const p = Bun.spawnSync(["bash", "-c", `set -euo pipefail\n${SNIPPET}`], {
    env: {
      PATH: opts.omarchy === false ? path : `${bin}:${path}`,
      HOME: t,
      DOTS: dotsDir,
      ...(opts.branch === undefined ? {} : { DOTS_BRANCH: opts.branch }),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, err: p.stderr.toString() };
}

describe("install omarchy-checkout", () => {
  it("fast-forwards a clean checkout on its own branch", () => {
    advanceOrigin("README.md", "other v1\n", "Other branch", "other");
    git(t, "clone", "--branch", "other", originDir, dotsDir);
    const latest = advanceOrigin("README.md", "other v2\n", "Other again", "other");
    const r = run();
    expect(r.code, r.err).toBe(0);
    expect(r.err).toBe("");
    expect(git(dotsDir, "branch", "--show-current")).toBe("other");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(latest);
  });

  it("switches to DOTS_BRANCH and fast-forwards it", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    const latest = advanceOrigin("README.md", "fix v1\n", "Fix branch", "fix");
    const r = run({ branch: "fix" });
    expect(r.code, r.err).toBe(0);
    expect(git(dotsDir, "branch", "--show-current")).toBe("fix");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(latest);
  });

  it("keeps a dirty checkout", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    const before = git(dotsDir, "rev-parse", "HEAD");
    advanceOrigin("README.md", "v2\n", "Second commit");
    writeFileSync(join(dotsDir, "README.md"), "local edit\n");
    const r = run();
    expect(r.code).toBe(0);
    expect(r.err).toContain("install: kept the checkout");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(before);
    expect(readFileSync(join(dotsDir, "README.md"), "utf8")).toBe("local edit\n");
  });

  it("keeps a detached checkout when DOTS_BRANCH is unset", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    git(dotsDir, "checkout", "--detach");
    const before = git(dotsDir, "rev-parse", "HEAD");
    advanceOrigin("README.md", "v2\n", "Second commit");
    const r = run();
    expect(r.code).toBe(0);
    expect(r.err).toContain("install: kept the checkout");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(before);
  });

  it("keeps a diverged checkout", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    writeFileSync(join(dotsDir, "local.txt"), "mine\n");
    git(dotsDir, "add", "local.txt");
    git(dotsDir, "commit", "-m", "Local commit");
    const before = git(dotsDir, "rev-parse", "HEAD");
    advanceOrigin("README.md", "v2\n", "Upstream commit");
    const r = run({ branch: "main" });
    expect(r.code).toBe(0);
    expect(r.err).toContain("install: kept the checkout");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(before);
  });

  it("does nothing off Omarchy", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    const before = git(dotsDir, "rev-parse", "HEAD");
    advanceOrigin("README.md", "v2\n", "Second commit");
    const r = run({ omarchy: false });
    expect(r.code, r.err).toBe(0);
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(before);
  });
});
