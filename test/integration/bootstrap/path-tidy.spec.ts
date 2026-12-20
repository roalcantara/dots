// Who removes the PATH repeats an installer's line in .zprofile leaves (a scalar PATH assignment skips typeset -U),
// and who must not: in interactive login shells mise prepends its tools in .zshrc, after .zprofile, and a cleanup in
// .zlogin (which runs last) would push them back behind brew. Each case runs the file alone in a clean zsh (-f).
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const ZDOT = join(import.meta.dir, "../../../config/zsh");
const ENV_PATHS = readFileSync(join(ZDOT, "opt/rc.d/env.zsh"), "utf8").match(/^env::paths\(\) \{\n[\s\S]*?^\}\n/m)?.[0] ?? "";

// /c was already in PATH, and a scalar assignment (an installer's line, mise's hook) prepends it again.
const PREPEND = "typeset -U path; path=(/a /b /c); PATH=/c:$PATH";
const run = (flags: string[], script: string) =>
  Bun.spawnSync(["zsh", "-f", ...flags, "-c", `${PREPEND}; ${script}; print -r -- \${(j: :)path}`], {
    env: { HOME: process.env.HOME as string },
    stdout: "pipe",
    stderr: "pipe",
  }).stdout.toString().trim();

describe("PATH repeats", () => {
  it(".zlogin removes them in a non-interactive login shell (zsh -lc), keeping .zprofile's order", () => {
    expect(run(["-l"], `source ${ZDOT}/.zlogin`)).toBe("/a /b /c");
  });

  it(".zlogin leaves an interactive login shell's PATH as mise left it", () => {
    expect(run(["-l", "-i"], `source ${ZDOT}/.zlogin`)).toBe("/c /a /b /c");
  });

  it("env::paths removes them in an interactive login shell, before zim loads mise", () => {
    expect(run(["-l", "-i"], `${ENV_PATHS}\nenv::paths`)).toBe("/a /b /c");
  });
});
