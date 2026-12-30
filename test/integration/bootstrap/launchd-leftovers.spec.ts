#!/usr/bin/env bun
// LaunchAgents the config no longer declares: `doctor:launchd-leftovers` reports them and `launchd:prune` stops and
// trashes them. A stub mise (DOTS_MISE) stands in for `mise bootstrap macos launchd-agents status`; stub launchctl
// and gomi on PATH record their calls. Nothing touches the real ~/Library/LaunchAgents or launchd.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tasksToml } from "./parts";

const REPO = join(import.meta.dir, "../../..");
const MISE = Bun.which("mise");

let t: string;
let agents: string;

beforeEach(() => {
  t = realpathSync(mkdtempSync(join(tmpdir(), "launchd-leftovers-")));
  agents = join(t, "Library", "LaunchAgents");
  mkdirSync(join(t, "cfg"), { recursive: true });
  // Every repo task loads with the config, and some extend this template (doctor-checks.spec.ts does the same).
  const { usage, env } = tasksToml().task_templates.bootstrap_step;
  writeFileSync(
    join(t, "cfg", "config.toml"),
    `[task_templates.bootstrap_step]\nenv = { DOTS_ENV_PROFILES = '${env.DOTS_ENV_PROFILES}' }\nusage = '''\n${usage}'''\n`,
  );
  stub(
    "mise",
    [
      // `mise bootstrap services status`: the history watcher is a service, not a launchd-agents entry.
      'if [[ " $* " == *" services "* ]]; then printf "%s" "${SERVICES_OUT:-}"; exit "${SERVICES_RC:-0}"; fi',
      'printf "%s" "${STATUS_OUT:-}"',
      'exit "${STATUS_RC:-0}"',
    ].join("\n"),
  );
  stub("launchctl", 'echo "launchctl $*" >> "$CALLS"\nexit "${BOOTOUT_RC:-0}"');
  stub("gomi", 'echo "gomi $*" >> "$CALLS"');
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function stub(name: string, body: string) {
  const dir = join(t, "stub");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(dir, name), 0o755);
}

function plists(...names: string[]) {
  mkdirSync(agents, { recursive: true });
  for (const n of names) writeFileSync(join(agents, n), "");
}

// What `mise bootstrap services status` prints for these configured user services (launchd label dev.mise.<name>).
function services(...names: string[]) {
  return names.map((n) => `unchanged  user-service:${n}  running  running\n`).join("");
}

// What `mise bootstrap macos launchd-agents status` prints for these configured agent names.
function status(...names: string[]) {
  return names.map((n) => `${n}  dev.mise.${n}  ${join(agents, `dev.mise.${n}.plist`)}  loaded\n`).join("");
}

function run(task: string[], env: Record<string, string> = {}) {
  const p = Bun.spawnSync([MISE as string, "run", "-C", REPO, ...task], {
    cwd: REPO,
    env: {
      HOME: t,
      PATH: `${join(t, "stub")}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      MISE_CONFIG_DIR: join(t, "cfg"),
      MISE_GLOBAL_CONFIG_FILE: join(t, "cfg", "config.toml"),
      MISE_CEILING_PATHS: join(REPO, ".."),
      MISE_TRUSTED_CONFIG_PATHS: REPO,
      DOTS_MISE: join(t, "stub", "mise"),
      DOTS_UNAME: "Darwin",
      CALLS: join(t, "calls"),
      ...env,
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode ?? 1, out: p.stdout.toString() + p.stderr.toString() };
}

const calls = () => (existsSync(join(t, "calls")) ? readFileSync(join(t, "calls"), "utf8").trim().split("\n") : []);

describe.skipIf(!MISE)("doctor:launchd-leftovers", () => {
  const check = (env: Record<string, string> = {}) => run(["doctor:launchd-leftovers"], env);

  it("passes when every dev.mise agent is configured", () => {
    plists("dev.mise.ghostty.plist", "dev.mise.yabai.plist");
    expect(check({ STATUS_OUT: status("ghostty", "yabai") }).code).toBe(0);
  });

  it("fails and names each leftover", () => {
    plists("dev.mise.ghostty.plist", "dev.mise.yabai.plist", "dev.mise.rex.plist");
    const r = check({ STATUS_OUT: status("ghostty", "yabai") });
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("dev.mise.rex");
    expect(r.out).toContain("mise run launchd:prune");
    expect(r.out).not.toContain("dev.mise.ghostty");
  });

  it("passes for the plist of a configured user service (the history watcher)", () => {
    plists("dev.mise.ghostty.plist", "dev.mise.mise-history.plist");
    const r = check({ STATUS_OUT: status("ghostty"), SERVICES_OUT: services("mise-history") });
    expect(r.code, r.out).toBe(0);
  });

  it("fails without listing when the services status fails", () => {
    plists("dev.mise.ghostty.plist", "dev.mise.mise-history.plist");
    const r = check({ STATUS_OUT: status("ghostty"), SERVICES_RC: "1" });
    expect(r.code).not.toBe(0);
    expect(r.out).not.toContain("leftover LaunchAgent: dev.mise.mise-history");
  });

  it("ignores plists that are not dev.mise", () => {
    plists("com.google.keystone.agent.plist");
    expect(check({ STATUS_OUT: status("ghostty") }).code).toBe(0);
  });

  it("no LaunchAgents folder", () => {
    expect(check({ STATUS_OUT: status("ghostty") }).code).toBe(0);
  });

  it("fails without listing when status fails", () => {
    plists("dev.mise.ghostty.plist");
    const r = check({ STATUS_RC: "1" });
    expect(r.code).not.toBe(0);
    expect(r.out).not.toContain("leftover LaunchAgent: dev.mise.ghostty");
  });

  it("does not apply off macOS", () => {
    plists("dev.mise.rex.plist");
    const r = check({ DOTS_UNAME: "Linux" });
    expect(r.code).toBe(0);
    expect(r.out).toContain("does not apply");
  });
});

describe.skipIf(!MISE)("launchd:prune", () => {
  const prune = (args: string[] = [], env: Record<string, string> = {}) =>
    run(["launchd:prune", ...args], { STATUS_OUT: status("ghostty"), ...env });
  const uid = String(process.getuid?.() ?? "");

  beforeEach(() => plists("dev.mise.ghostty.plist", "dev.mise.rex.plist"));

  it("boots out and trashes each leftover", () => {
    const r = prune();
    expect(r.code).toBe(0);
    expect(calls()).toEqual([`launchctl bootout gui/${uid}/dev.mise.rex`, `gomi ${join(agents, "dev.mise.rex.plist")}`]);
    expect(r.out).toContain("removed dev.mise.rex");
  });

  it("never removes a configured service's plist", () => {
    plists("dev.mise.mise-history.plist");
    const r = prune([], { SERVICES_OUT: services("mise-history") });
    expect(r.code).toBe(0);
    expect(calls().some((c) => c.includes("mise-history"))).toBe(false);
  });

  it("trashes an agent launchd no longer has loaded", () => {
    const r = prune([], { BOOTOUT_RC: "3" });
    expect(r.code).toBe(0);
    expect(calls()).toContain(`gomi ${join(agents, "dev.mise.rex.plist")}`);
  });

  it("--dry-run changes nothing", () => {
    const r = prune(["--dry-run"]);
    expect(r.code).toBe(0);
    expect(r.out).toContain("dev.mise.rex");
    expect(calls()).toEqual([]);
  });

  it("nothing to do", () => {
    const r = prune([], { STATUS_OUT: status("ghostty", "rex") });
    expect(r.code).toBe(0);
    expect(r.out).toContain("no leftover LaunchAgents");
    expect(calls()).toEqual([]);
  });

  it("removes nothing when status fails", () => {
    const r = prune([], { STATUS_RC: "1" });
    expect(r.code).not.toBe(0);
    expect(calls()).toEqual([]);
  });

  it("removes nothing when status lists no agents", () => {
    const r = prune([], { STATUS_OUT: "" });
    expect(r.code).not.toBe(0);
    expect(calls()).toEqual([]);
  });

  it("does not apply off macOS", () => {
    const r = prune([], { DOTS_UNAME: "Linux" });
    expect(r.code).toBe(0);
    expect(r.out).toContain("does not apply");
    expect(calls()).toEqual([]);
  });
});
