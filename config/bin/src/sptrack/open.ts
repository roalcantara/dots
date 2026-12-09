// Opens the active Superpowers plan in a new Rex split running $EDITOR at the current task's line.

export type OpenPlanOptions = {
  rex?: string;
  block?: string;
  file?: string;
  line?: number;
  spawn?: typeof Bun.spawn;
};

/**
 * Spawns `rex split -b <block> -- sh -c 'exec "${VISUAL:-${EDITOR:-vi}}" +"$1" "$2"' sh <line> <file>`,
 * detached. Returns false without spawning when `rex`, `block` or `file` is missing.
 */
export function openPlan(opts: OpenPlanOptions): boolean {
  const { rex, block, file } = opts;
  if (!rex || !block || !file) return false;
  const line = opts.line !== undefined && Number.isFinite(opts.line) && opts.line > 0 ? Math.floor(opts.line) : 1;
  const spawn = opts.spawn ?? Bun.spawn;
  try {
    const proc = spawn(
      [rex, "split", "-b", block, "--", "sh", "-c", 'exec "${VISUAL:-${EDITOR:-vi}}" +"$1" "$2"', "sh", String(line), file],
      { stdin: "ignore", stdout: "ignore", stderr: "ignore" },
    );
    if (typeof proc?.unref === "function") proc.unref();
    return true;
  } catch {
    return false;
  }
}
