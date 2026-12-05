// The agent pane's own state, read through the Rex CLI's program_status block call.

import { existsSync } from "node:fs";
import { clean } from "./text";

export type AgentState = { blocked: boolean; text?: string };

const APP_REX = "/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex";

/** Where to find `rex`: an override, PATH, then Rex's own app bundle. */
export function rexBin(): string | undefined {
  const override = process.env.SPTRACK_REX;
  if (override) return override;
  const onPath = Bun.which("rex");
  if (onPath) return onPath;
  return existsSync(APP_REX) ? APP_REX : undefined;
}

/** Any failure (no binary, timeout, non-zero exit, non-JSON) is simply "no agent state". */
export function readAgent(block: string, rex: string | undefined = rexBin()): AgentState | undefined {
  if (rex === undefined) return undefined;

  let stdout: Uint8Array;
  try {
    const run = Bun.spawnSync([rex, "block", "call", "-b", block, "program_status"], {
      stdout: "pipe",
      stderr: "ignore",
      timeout: 2000,
    });
    if (run.exitCode !== 0) return undefined;
    stdout = run.stdout;
  } catch {
    return undefined;
  }

  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(stdout));
  } catch {
    return undefined;
  }
  if (data === null || typeof data !== "object" || !Array.isArray((data as { records?: unknown }).records)) {
    return undefined;
  }

  for (const record of (data as { records: unknown[] }).records) {
    if (record === null || typeof record !== "object") continue;
    const entry = record as { state?: unknown; msg?: unknown };
    if (entry.state !== "blocked") continue;
    return typeof entry.msg === "string" && entry.msg.length > 0
      ? { blocked: true, text: clean(entry.msg) }
      : { blocked: true };
  }
  return { blocked: false };
}
