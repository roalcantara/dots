// Git queries for sptrack: file change times, default branch, and merged-branch detection.

import { realpathSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";

export function git(cwd: string, ...args: string[]): string | undefined {
  const r = Bun.spawnSync(["git", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "ignore",
    env: { ...Bun.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
  return r.exitCode === 0 ? new TextDecoder().decode(r.stdout) : undefined;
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

/**
 * The newer of the file's last commit time and, only when git reports uncommitted changes
 * (dirty, untracked, or ignored), its mtime; `0` when neither exists.
 */
export function changedAt(worktree: string, path: string, _now: number): number {
  const full = isAbsolute(path) ? path : join(worktree, path);
  const rel = isAbsolute(path) ? relative(canonical(worktree), canonical(path)) : path;
  const target = rel && !rel.startsWith("..") ? rel : path;

  const commitOut = git(worktree, "log", "-1", "--format=%ct", "--", target)?.trim();
  const commitSec = commitOut ? Number(commitOut) : Number.NaN;
  const commitMs = Number.isFinite(commitSec) ? commitSec * 1000 : 0;

  const status = git(worktree, "status", "--porcelain", "--ignored", "--", target);
  const dirty = status !== undefined && status.trim().length > 0;
  const mtime = dirty ? modifiedAt(full) : 0;

  return Math.max(commitMs, mtime);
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
