// The tracker's own memory: which plan ledgers it has seen, so a deleted ledger can be told apart
// from one it never saw. The only file `sptrack` writes, and it lives outside the repo.

import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type SeenReview = { critical: number; important: number; minor: number; fixed: number };

export type SeenEntry = {
  done: number;
  total: number;
  seenAt: number;
  goneAt?: number;
  review?: SeenReview;
};

/** Keyed by repo (its worktree root), then by plan base name. */
export type Seen = Record<string, Record<string, SeenEntry>>;

const FILE = "seen.json";

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function validReview(raw: unknown): SeenReview | undefined {
  if (!isRecord(raw)) return undefined;
  const { critical, important, minor, fixed } = raw;
  if (
    !isFiniteNumber(critical) ||
    !isFiniteNumber(important) ||
    !isFiniteNumber(minor) ||
    !isFiniteNumber(fixed)
  ) {
    return undefined;
  }
  return { critical, important, minor, fixed };
}

export function readSeen(dir: string): Seen {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(dir, FILE), "utf8"));
    if (!isRecord(parsed)) return {};
    const out: Seen = {};
    for (const [repo, entries] of Object.entries(parsed)) {
      if (!isRecord(entries)) continue;
      const cleanEntries: Record<string, SeenEntry> = {};
      for (const [plan, rawEntry] of Object.entries(entries)) {
        if (!isRecord(rawEntry)) continue;
        const { review: rawReview, ...rest } = rawEntry;
        const review = validReview(rawReview);
        const entry = rest as Omit<SeenEntry, "review">;
        cleanEntries[plan] = review === undefined ? entry : { ...entry, review };
      }
      out[repo] = cleanEntries;
    }
    return out;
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
