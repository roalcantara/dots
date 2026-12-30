// A PATH entry for specs that run with the system's commands but must not see some of them: a temp folder linking
// every command in /usr/bin, /bin, /usr/sbin and /sbin except those `hide` matches. On Omarchy `omarchy`, `gum`
// and `fzf` live in /usr/bin, so a spec that puts /usr/bin on PATH to mean "a plain host" would find them; one that
// tests the off-Omarchy path (or a fallback for a missing tool) puts this folder there instead.
import { existsSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SYSTEM_DIRS = ["/usr/bin", "/bin", "/usr/sbin", "/sbin"];
const made = new Map<string, string>();

process.on("exit", () => {
  for (const dir of made.values()) rmSync(dir, { recursive: true, force: true });
});

export function systemPathWithout(hide: RegExp): string {
  const key = hide.toString();
  const cached = made.get(key);
  if (cached) return cached;
  const dir = mkdtempSync(join(tmpdir(), "dots-system-path-"));
  const linked = new Set<string>();
  for (const sys of SYSTEM_DIRS) {
    if (!existsSync(sys)) continue;
    for (const name of readdirSync(sys)) {
      if (hide.test(name) || linked.has(name)) continue;
      symlinkSync(join(sys, name), join(dir, name));
      linked.add(name);
    }
  }
  made.set(key, dir);
  return dir;
}

// The system's commands as on a host without Omarchy: no `omarchy` and none of its `omarchy-*` helpers.
export const offOmarchyPath = (): string => systemPathWithout(/^omarchy(-|$)/);
