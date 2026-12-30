#!/usr/bin/env bun
// install unlocks sudo once on the terminal before mise bootstrap and keeps the ticket fresh until install exits.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const INSTALL = readFileSync(join(REPO, "install"), "utf8");
const SNIPPET = INSTALL.match(/# sudo-unlock: begin\n[\s\S]*?# sudo-unlock: end\n/)?.[0] ?? "";

let t: string;
let stubDir: string;
let sudoLog: string;
let ttyFile: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-sudo-unlock-"));
  stubDir = join(t, "stub");
  sudoLog = join(t, "sudo.log");
  ttyFile = join(t, "tty");
  mkdirSync(stubDir, { recursive: true });
  writeFileSync(ttyFile, "");
  writeFileSync(
    join(stubDir, "sudo"),
    `#!/bin/sh
printf '%s\\n' "$*" >> "${sudoLog}"
if [ "$1" = "-n" ] && [ "$2" = "true" ]; then
  [ "\${SUDO_NOPASS:-0}" = "1" ] && exit 0
  [ -e "${t}/ticket" ] && exit 0
  exit 1
fi
if [ "$1" = "-v" ]; then
  [ "\${SUDO_FAIL:-0}" = "1" ] && exit 1
  : > "${t}/ticket"
  exit 0
fi
exit 0
`,
    { mode: 0o755 },
  );
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(extraScript = "", extraEnv: Record<string, string> = {}) {
  expect(SNIPPET).not.toBe("");
  const p = Bun.spawnSync(["bash", "-c", `set -euo pipefail\n${SNIPPET}\n${extraScript}`], {
    env: {
      PATH: `${stubDir}:/usr/bin:/bin`,
      HOME: t,
      DOTS_TTY: ttyFile,
      DOTS_SUDO_REFRESH: "1",
      ...extraEnv,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("install sudo-unlock", () => {
  it("skips as root", () => {
    writeFileSync(join(stubDir, "id"), "#!/bin/sh\necho 0\n", { mode: 0o755 });
    expect(run().code).toBe(0);
    expect(existsSync(sudoLog)).toBe(false);
  });

  it("asks nothing when sudo needs no password", () => {
    expect(run("", { SUDO_NOPASS: "1" }).code).toBe(0);
    expect(readFileSync(sudoLog, "utf8")).not.toContain("-v");
  });

  it("keeps a ticket that was already there fresh", () => {
    writeFileSync(join(t, "ticket"), "");
    expect(run("sleep 2.5").code).toBe(0);
    const calls = readFileSync(sudoLog, "utf8").trim().split("\n");
    expect(calls).not.toContain("-v");
    expect(calls.length).toBeGreaterThanOrEqual(3); // the check, then refreshes
  });

  it("keeps refreshing after a step drops the ticket and asks for a new one", () => {
    const lost = `rm "${t}/ticket"; sleep 1.5; : > "${t}/ticket"; : > "${sudoLog}"; sleep 2.5`;
    expect(run(lost).code).toBe(0);
    expect(readFileSync(sudoLog, "utf8")).toContain("-n true");
  });

  it("unlocks on the terminal and refreshes until install exits", async () => {
    const r = run("sleep 2.5");
    expect(r.code).toBe(0);
    const afterExit = readFileSync(sudoLog, "utf8").trim().split("\n");
    expect(afterExit).toContain("-v");
    expect(afterExit.filter((l) => l === "-n true").length).toBeGreaterThanOrEqual(2);
    const countAfterExit = afterExit.length;
    await Bun.sleep(2000);
    const later = readFileSync(sudoLog, "utf8").trim().split("\n");
    expect(later.length).toBe(countAfterExit);
  });

  it("exits 2 when unlocking fails", () => {
    const r = run("", { SUDO_FAIL: "1" });
    expect(r.code).toBe(2);
    expect(r.err.toLowerCase()).toContain("sudo");
  });

  it("warns and continues without a terminal", () => {
    const r = run("", { DOTS_TTY: join(t, "no-tty") });
    expect(r.code).toBe(0);
    expect(r.err.trim()).not.toBe("");
    const lines = readFileSync(sudoLog, "utf8").trim().split("\n");
    expect(lines).not.toContain("-v");
  });

  it("runs after mise-own and before mise bootstrap --from", () => {
    const miseEnd = INSTALL.indexOf("# mise-own: end");
    const begin = INSTALL.indexOf("# sudo-unlock: begin");
    const handover = INSTALL.indexOf("mise bootstrap \\");
    expect(begin).toBeGreaterThan(miseEnd);
    expect(begin).toBeLessThan(handover);
  });
});
