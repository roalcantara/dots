#!/usr/bin/env bun
// Every bootstrap step is a hidden task that takes `--profile <list>` (backed by DOTS_PROFILE; else mise_env, else desktop)
// via the shared `bootstrap_step` task template (config/mise/conf.d/tasks.toml), and rejects unknown profile
// names before doing any work.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { tasksToml } from "./parts";

const REPO = join(import.meta.dir, "../../..");
const MISE = Bun.which("mise");

let t: string;
beforeEach(() => {
  t = realpathSync(mkdtempSync(join(tmpdir(), "step-profile-")));
  mkdirSync(join(t, "cfg"), { recursive: true });
  // The shared template is global (config/mise/conf.d/tasks.toml); without it the steps do not load. Copy that table.
  const { usage, env } = tasksToml().task_templates.bootstrap_step;
  writeFileSync(
    join(t, "cfg", "config.toml"),
    `[task_templates.bootstrap_step]\nenv = { DOTS_ENV_PROFILES = '${env.DOTS_ENV_PROFILES}' }\nusage = '''\n${usage}'''\n`,
  );
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

function runMiseStep(step: string, args: string[] = [], extraEnv: Record<string, string> = {}) {
  const p = Bun.spawnSync([MISE as string, "run", "-C", REPO, step, ...args], {
    cwd: REPO,
    env: {
      HOME: t,
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      MISE_CONFIG_DIR: join(t, "cfg"),
      MISE_GLOBAL_CONFIG_FILE: join(t, "cfg", "config.toml"),
      MISE_CEILING_PATHS: join(REPO, ".."),
      MISE_TRUSTED_CONFIG_PATHS: REPO,
      ...extraEnv,
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode ?? 1, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe.skipIf(!MISE)("step --profile flag through real mise run", () => {
  it("a hidden step takes --profile container", () => {
    writeFileSync(join(t, ".gitconfig"), "[user]\nname = test\n");
    const r = runMiseStep("bootstrap:git:home-config", ["--profile", "container"]);
    expect(r.code, r.err).toBe(0);
    expect(r.err).toContain("~/.gitconfig overrides the dots git config");
  });

  it("a hidden step takes DOTS_PROFILE=desktop,container", () => {
    writeFileSync(join(t, ".gitconfig"), "[user]\nname = test\n");
    const r = runMiseStep("bootstrap:git:home-config", [], { DOTS_PROFILE: "desktop,container" });
    expect(r.code, r.err).toBe(0);
    expect(r.err).toContain("~/.gitconfig overrides the dots git config");
  });

  it("a hidden step defaults to desktop", () => {
    writeFileSync(join(t, ".gitconfig"), "[user]\nname = test\n");
    const r = runMiseStep("bootstrap:git:home-config");
    expect(r.code, r.err).toBe(0);
    expect(r.err).toContain("~/.gitconfig overrides the dots git config");
  });

  it("a hidden step with no --profile and no (or an empty) DOTS_PROFILE uses mise_env from miserc.local.toml", () => {
    mkdirSync(join(t, "bin"), { recursive: true });
    // Stub brew: bootstrap_init does not prepend real Homebrew, and `brew bundle` records the tier it gets.
    const log = join(t, "brew.log");
    writeFileSync(join(t, "bin", "brew"), `#!/bin/sh\n[ "$1" = bundle ] && echo "$HOMEBREW_DOTS_PROFILE" >> "${log}"\nexit 0\n`);
    chmodSync(join(t, "bin", "brew"), 0o755);
    const stubPath = `${join(t, "bin")}:/usr/bin:/bin`;
    const tiers = () => readFileSync(log, "utf8").trim().split("\n");

    writeFileSync(join(t, "cfg", "miserc.local.toml"), 'env = ["container"]\n');
    const r = runMiseStep("bootstrap:brew:bundle", [], { PATH: stubPath });
    expect(r.code, r.err).toBe(0);
    expect(tiers()).toEqual(["container"]);

    // An empty DOTS_PROFILE counts as unset, as in `dots setup`.
    rmSync(log, { force: true });
    const empty = runMiseStep("bootstrap:brew:bundle", [], { PATH: stubPath, DOTS_PROFILE: "" });
    expect(empty.code, empty.err).toBe(0);
    expect(tiers()).toEqual(["container"]);

    // Non-profile env in miserc.local.toml (a stale dev included) is ignored: desktop runs both tiers.
    rmSync(log, { force: true });
    writeFileSync(join(t, "cfg", "miserc.local.toml"), 'env = ["desktop", "dev", "macos"]\n');
    const desktop = runMiseStep("bootstrap:brew:bundle", [], { PATH: stubPath });
    expect(desktop.code, desktop.err).toBe(0);
    expect(tiers()).toEqual(["container", "desktop"]);
  });

  it("an invalid --profile fails before the step runs", () => {
    writeFileSync(join(t, ".gitconfig"), "[user]\nname = test\n");
    const r = runMiseStep("bootstrap:git:home-config", ["--profile", "dev"]);
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("unknown profile");
    expect(r.err).not.toContain("~/.gitconfig overrides");
  });

  it("an invalid DOTS_PROFILE fails before the step runs", () => {
    writeFileSync(join(t, ".gitconfig"), "[user]\nname = test\n");
    const r = runMiseStep("bootstrap:git:home-config", [], { DOTS_PROFILE: "desktop,bogus" });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("unknown profile");
    expect(r.err).not.toContain("~/.gitconfig overrides");
  });
});
