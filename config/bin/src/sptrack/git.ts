// Git queries for sptrack: file change times, default branch, and merged-branch detection.

import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

export function git(cwd: string, ...args: string[]): string | undefined {
  try {
    const r = Bun.spawnSync(["git", ...args], {
      cwd,
      stdout: "pipe",
      stderr: "ignore",
      env: { ...Bun.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    });
    return r.exitCode === 0 ? new TextDecoder().decode(r.stdout) : undefined;
  } catch {
    return undefined;
  }
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function modifiedAt(path: string): number {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

function worktreeRelative(worktreeRoot: string, path: string): string {
  const rel = isAbsolute(path) ? relative(worktreeRoot, canonical(path)) : path;
  return rel && !rel.startsWith("..") ? rel.replace(/\\/g, "/") : path.replace(/\\/g, "/");
}

/**
 * The newer of the file's last commit time and, only when git reports uncommitted changes
 * (dirty, untracked, or ignored), its mtime; `0` when neither exists.
 */
export function changedAt(worktree: string, path: string, _now: number): number {
  const root = canonical(worktree);
  const full = isAbsolute(path) ? path : join(worktree, path);
  const target = worktreeRelative(root, path);

  const commitOut = git(worktree, "log", "-1", "--format=%ct", "--", target)?.trim();
  const commitSec = commitOut ? Number(commitOut) : Number.NaN;
  const commitMs = Number.isFinite(commitSec) ? commitSec * 1000 : 0;

  const status = git(worktree, "status", "--porcelain", "--ignored", "--", target);
  const dirty = status !== undefined && status.trim().length > 0;
  const mtime = dirty ? modifiedAt(full) : 0;

  return Math.max(commitMs, mtime);
}

const commitCache = new Map<string, Map<string, number>>();
const MAX_CACHE_ENTRIES = 64;

function parseDirtySet(worktree: string, prefixes: string[]): Set<string> {
  const dirty = new Set<string>();
  const out = git(worktree, "status", "--porcelain", "-uall", "--ignored", "-z", "--", ...prefixes);
  if (!out) return dirty;
  const parts = out.split("\0");
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry || entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const path = entry.slice(3).replace(/\\/g, "/");
    dirty.add(path);
    if (xy.includes("R") || xy.includes("C")) i++;
  }
  return dirty;
}

function readCommitTimes(worktree: string, root: string, prefixes: string[]): Map<string, number> {
  const head = git(worktree, "rev-parse", "--verify", "--quiet", "HEAD")?.trim();
  if (!head) return new Map();

  const key = `${root}\0${head}\0${prefixes.join("\0")}`;
  const cached = commitCache.get(key);
  if (cached !== undefined) return cached;

  const times = new Map<string, number>();
  const out = git(worktree, "-c", "core.quotepath=false", "log", "--format=%x1e%ct", "--name-only", "--", ...prefixes);
  if (out) {
    let currentMs = 0;
    for (const raw of out.split("\n")) {
      const line = raw.trimEnd();
      if (!line) continue;
      if (line.startsWith("\x1e")) {
        const sec = Number(line.slice(1));
        currentMs = Number.isFinite(sec) ? sec * 1000 : 0;
        continue;
      }
      if (currentMs > 0 && !times.has(line)) {
        times.set(line, currentMs);
      }
    }
  }

  if (commitCache.size >= MAX_CACHE_ENTRIES) commitCache.clear();
  commitCache.set(key, times);
  return times;
}

/**
 * Batched `changedAt` lookup for one worktree: runs one `git status` per call and caches clean
 * commit times per `(worktree, HEAD)` so refresh ticks do not spawn git per file.
 */
export function worktreeChangedAt(worktree: string, prefixes: string[]): (path: string) => number {
  const root = canonical(worktree);
  const dirty = parseDirtySet(worktree, prefixes);
  const commits = readCommitTimes(worktree, root, prefixes);

  return (path: string): number => {
    const full = isAbsolute(path) ? path : join(worktree, path);
    const rel = worktreeRelative(root, path);
    const commitMs = commits.get(rel) ?? 0;
    const mtime = dirty.has(rel) ? modifiedAt(full) : 0;
    return Math.max(commitMs, mtime);
  };
}

/** `origin/HEAD`'s target, else `main`, else `master`, whichever resolves. */
export function defaultBranch(repo: string): string | undefined {
  const sym = git(repo, "symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD")?.trim();
  if (sym) {
    const local = sym.replace(/^origin\//, "");
    if (git(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${local}`) !== undefined) return local;
    if (git(repo, "rev-parse", "--verify", "--quiet", `refs/remotes/${sym}`) !== undefined) return sym;
  }
  for (const name of ["main", "master"]) {
    if (git(repo, "rev-parse", "--verify", "--quiet", `refs/heads/${name}`) !== undefined) return name;
  }
  return undefined;
}

/**
 * True when `branch` != `base`, `branch` is an ancestor of `base`, and `branch` has commits of
 * its own (not a fresh branch sitting untouched at its fork point).
 */
export function isMerged(worktree: string, branch: string, base: string): boolean {
  if (!branch || !base || branch === base || branch === "detached") return false;
  const branchTip = git(worktree, "rev-parse", "--verify", "--quiet", branch)?.trim();
  const baseTip = git(worktree, "rev-parse", "--verify", "--quiet", base)?.trim();
  if (!branchTip || !baseTip) return false;
  if (git(worktree, "merge-base", "--is-ancestor", branchTip, baseTip) === undefined) return false;

  // Non-fast-forward merge: branchTip is an ancestor of base, but not on base's first-parent chain.
  if (branchTip !== baseTip) {
    const firstParent = git(worktree, "rev-list", "--first-parent", "--parents", `${branchTip}..${baseTip}`);
    const lines = firstParent?.trim().split("\n").filter(Boolean) ?? [];
    const last = lines[lines.length - 1];
    if (last) {
      const parts = last.split(/\s+/);
      if (parts[1] && parts[1] !== branchTip) return true;
    }
  }

  // Fast-forward merge (or branch tip equals base): check the branch's reflog to see if it advanced
  // past the commit it was created on via commits of its own.
  const reflog = git(worktree, "reflog", "show", "--format=%H%x09%gs", `refs/heads/${branch}`);
  if (!reflog) return false;
  const entries = reflog
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf("\t");
      return { sha: tab < 0 ? line : line.slice(0, tab), msg: tab < 0 ? "" : line.slice(tab + 1) };
    });
  if (entries.length < 2) return false;
  const created = entries[entries.length - 1]!;
  if (created.sha === branchTip) return false;
  if (git(worktree, "merge-base", "--is-ancestor", created.sha, branchTip) === undefined) return false;
  const ffBase = `merge ${base}: Fast-forward`;
  return entries.slice(0, -1).some((e) => e.msg !== ffBase);
}
