// The tracker's own memory: which plan ledgers it has seen, so a deleted ledger can be told apart
// from one it never saw. The only file `sptrack` writes, and it lives outside the repo.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type SeenEntry = { done: number; total: number; seenAt: number; goneAt?: number };

/** Keyed by repo (its worktree root), then by plan base name. */
export type Seen = Record<string, Record<string, SeenEntry>>;

const FILE = "seen.json";

export function readSeen(dir: string): Seen {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(dir, FILE), "utf8"));
    return parsed !== null && typeof parsed === "object" ? (parsed as Seen) : {};
  } catch {
    return {};
  }
}

/** Writes through a temp file and a rename, so a reader never sees half a file. */
export function writeSeen(dir: string, seen: Seen): void {
  mkdirSync(dir, { recursive: true });
  const target = join(dir, FILE);
  const temp = join(dir, `.seen.${process.pid}.${Date.now()}.json`);
  writeFileSync(temp, `${JSON.stringify(seen, null, 2)}\n`);
  renameSync(temp, target);
}
