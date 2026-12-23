#!/usr/bin/env bun
// On a rerun, install fast-forwards a clean checkout on its branch (DOTS_BRANCH when set, else the branch the checkout
// is on) and leaves dirty, other-branch, detached, or diverged checkouts alone. A missing checkout is cloned (main).
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const INSTALL = readFileSync(join(REPO, "install"), "utf8");
const SNIPPET = INSTALL.match(/# checkout-update: begin\n[\s\S]*?# checkout-update: end\n/)?.[0] ?? "";

let t: string;
let originDir: string;
let seedDir: string;
let dotsDir: string;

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
  if (p.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed (${p.exitCode}): ${p.stderr.toString()}`);
  }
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
  t = mkdtempSync(join(tmpdir(), "install-checkout-update-"));
  originDir = join(t, "origin.git");
  seedDir = join(t, "seed");
  dotsDir = join(t, "dots");
  git(t, "init", "--bare", "--initial-branch=main", originDir);
  git(t, "clone", originDir, seedDir);
  advanceOrigin("README.md", "v1\n", "Initial commit");
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

// branch: DOTS_BRANCH, or undefined to leave it unset.
function run(branch?: string) {
  expect(SNIPPET).not.toBe("");
  const p = Bun.spawnSync(["bash", "-c", `set -euo pipefail\n${SNIPPET}`], {
    env: {
      PATH: "/usr/bin:/bin:/opt/homebrew/bin",
      HOME: t,
      DOTS: dotsDir,
      REPO: originDir,
      ...(branch === undefined ? {} : { DOTS_BRANCH: branch }),
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("install checkout-update", () => {
  it("clones when the checkout is missing", () => {
    expect(existsSync(dotsDir)).toBe(false);
    const r = run();
    expect(r.code).toBe(0);
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(git(seedDir, "rev-parse", "HEAD"));
  });

  it("fast-forwards a clean checkout behind origin", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    const latest = advanceOrigin("README.md", "v2\n", "Second commit");
    const r = run();
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(latest);
    expect(git(dotsDir, "status", "--porcelain")).toBe("");
  });

  it("keeps a dirty checkout", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    const before = git(dotsDir, "rev-parse", "HEAD");
    advanceOrigin("README.md", "v2\n", "Second commit");
    writeFileSync(join(dotsDir, "README.md"), "local edit\n");

    const r = run();
    expect(r.code).toBe(0);
    expect(r.err).toContain("install: kept the checkout as it is (");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(before);
    expect(readFileSync(join(dotsDir, "README.md"), "utf8")).toBe("local edit\n");
  });

  it("keeps a checkout on another branch", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    git(dotsDir, "checkout", "-b", "other");
    const before = git(dotsDir, "rev-parse", "HEAD");
    advanceOrigin("README.md", "v2\n", "Second commit");

    const r = run("main");
    expect(r.code).toBe(0);
    expect(r.err).toContain("install: kept the checkout as it is (");
    expect(git(dotsDir, "branch", "--show-current")).toBe("other");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(before);
  });

  it("fast-forwards a clean checkout on its own branch when DOTS_BRANCH is unset", () => {
    advanceOrigin("README.md", "other v1\n", "Other branch", "other");
    git(t, "clone", "--branch", "other", originDir, dotsDir);
    const latest = advanceOrigin("README.md", "other v2\n", "Other branch again", "other");

    const r = run();
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(git(dotsDir, "branch", "--show-current")).toBe("other");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(latest);
  });

  it("keeps a detached checkout when DOTS_BRANCH is unset", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    git(dotsDir, "checkout", "--detach");
    const before = git(dotsDir, "rev-parse", "HEAD");
    advanceOrigin("README.md", "v2\n", "Second commit");

    const r = run();
    expect(r.code).toBe(0);
    expect(r.err).toContain("install: kept the checkout as it is (");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(before);
  });

  it("keeps a diverged checkout", () => {
    git(t, "clone", "--branch", "main", originDir, dotsDir);
    writeFileSync(join(dotsDir, "local.txt"), "mine\n");
    git(dotsDir, "add", "local.txt");
    git(dotsDir, "commit", "-m", "Local commit");
    const before = git(dotsDir, "rev-parse", "HEAD");
    advanceOrigin("README.md", "v2\n", "Upstream commit");

    const r = run("main");
    expect(r.code).toBe(0);
    expect(r.err).toContain("install: kept the checkout as it is (");
    expect(git(dotsDir, "rev-parse", "HEAD")).toBe(before);
    expect(readFileSync(join(dotsDir, "local.txt"), "utf8")).toBe("mine\n");
  });
});
