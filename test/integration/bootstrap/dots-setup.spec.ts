#!/usr/bin/env bun
// The `dots` front door (`config/mise/conf.d/tasks.toml`): `dots setup` runs the parts given as arguments in fixed
// order (or all parts when none are given), followed by the Brewfile reminder, rejects unknown parts or profiles
// before any part runs, and forwards the parsed profile as DOTS_PROFILE.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parts } from "./parts";

const REPO = join(import.meta.dir, "../../..");
const MISE = Bun.which("mise");
const TASKS_TOML = join(REPO, "config/mise/conf.d/tasks.toml");

// The order itself is pinned by part-order.spec.ts and bootstrap-structure.spec.ts.
const ALL_PARTS = parts().map((p) => p.name);

let t: string;
beforeEach(() => {
  t = realpathSync(mkdtempSync(join(tmpdir(), "dots-setup-")));
  mkdirSync(join(t, "cfg", "conf.d"), { recursive: true });
  mkdirSync(join(t, "dots"), { recursive: true });
  mkdirSync(join(t, "cwd"), { recursive: true });

  writeFileSync(join(t, "cfg", "config.toml"), "");
  writeFileSync(join(t, "cfg", "conf.d", "vars.yaml"), "dots_dir: dots\n");
  writeFileSync(
    join(t, "cfg", "conf.d", "bootstrap.toml"),
    '[vars]\n_.file = "{{ mise_config_dir }}/conf.d/vars.yaml"\ndots = "{{ env.HOME }}/{{ vars.dots_dir }}"\n',
  );
  writeFileSync(join(t, "cfg", "conf.d", "tasks.toml"), readFileSync(TASKS_TOML, "utf8"));

  // Stub repo: each step named in vars.dots_setup_parts (and the Brewfile reminder) logs "<part>:<DOTS_PROFILE>"
  // to $t/ran and its own name to $t/steps.
  const stubTasks = [...parts().flatMap((p) => p.steps.map((step) => [p.name, step])), ["remind", "bootstrap:brew:remind"]]
    .map(
      ([p, step]) =>
        `[tasks."${step}"]\nhide = true\nrun = 'printf "%s:%s\\n" "${p}" "\${DOTS_PROFILE:-<unset>}" >> "${join(t, "ran")}"; echo ${step} >> "${join(t, "steps")}"'\n`,
    )
    .join("\n");
  writeFileSync(join(t, "dots", "mise.toml"), stubTasks);
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

function runDots(args: string[], extraEnv: Record<string, string> = {}) {
  const p = Bun.spawnSync([MISE as string, "run", "-q", "dots", ...args], {
    cwd: join(t, "cwd"),
    env: {
      HOME: t,
      PATH: process.env.PATH ?? "/usr/bin:/bin",
      MISE_CONFIG_DIR: join(t, "cfg"),
      MISE_TRUSTED_CONFIG_PATHS: t,
      ...extraEnv,
    },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  // One line per part: a part's steps all log the same "<part>:<profile>", so consecutive repeats collapse.
  const ran = (existsSync(join(t, "ran")) ? readFileSync(join(t, "ran"), "utf8").trim().split("\n") : []).filter(
    (line, i, all) => line !== all[i - 1],
  );
  return { code: p.exitCode ?? 1, out: p.stdout.toString(), err: p.stderr.toString(), ran };
}

describe.skipIf(!MISE)("mise run dots setup", () => {
  it("no parts runs every part in order, then remind", () => {
    const r = runDots(["setup"]);
    expect(r.code, r.err).toBe(0);
    expect(r.ran.map((l) => l.split(":")[0])).toEqual([...ALL_PARTS, "remind"]);
  });

  it("runs a part's steps in table order", () => {
    const r = runDots(["setup", "secrets"]);
    expect(r.code, r.err).toBe(0);
    const steps = readFileSync(join(t, "steps"), "utf8").trim().split("\n");
    expect(steps).toEqual([...parts().find((p) => p.name === "secrets")!.steps, "bootstrap:brew:remind"]);
  });

  it("git brew runs brew then git then remind (fixed order, not argument order)", () => {
    const r = runDots(["setup", "git", "brew"]);
    expect(r.code, r.err).toBe(0);
    expect(r.ran.map((l) => l.split(":")[0])).toEqual(["brew", "git", "remind"]);
  });

  it("brw (a typo) and --brew (the old flag) exit before any part runs", () => {
    const r = runDots(["setup", "brw", "git"]);
    expect(r.code).toBe(2);
    expect(r.err).toContain("unknown part: brw");
    expect(r.ran).toEqual([]);
    const old = runDots(["setup", "--brew"]);
    expect(old.code).not.toBe(0);
    expect(old.ran).toEqual([]);
    expect(r.ran).toEqual([]);
  });

  it("--profile dev and --profile devops exit 2 before any part runs", () => {
    for (const bad of ["dev", "devops"]) {
      const r = runDots(["setup", "--profile", bad, "brew"]);
      expect(r.code).toBe(2);
      expect(r.err).toContain(`unknown profile: ${bad}`);
      expect(r.ran).toEqual([]);
    }
  });

  it("DOTS_PROFILE=desktop,container is accepted by dots setup", () => {
    const r = runDots(["setup", "bat"], { DOTS_PROFILE: "desktop,container" });
    expect(r.code, r.err).toBe(0);
    expect(r.ran).toEqual(["bat:desktop,container", "remind:desktop,container"]);
  });

  it("DOTS_PROFILE=desktop,dev exits 2 before any part runs", () => {
    const r = runDots(["setup", "bat"], { DOTS_PROFILE: "desktop,dev" });
    expect(r.code).toBe(2);
    expect(r.err).toContain("unknown profile: dev");
    expect(r.ran).toEqual([]);
  });

  it("an empty DOTS_PROFILE falls back like an unset one, as the steps do", () => {
    const r = runDots(["setup", "bat"], { DOTS_PROFILE: "" });
    expect(r.code, r.err).toBe(0);
    expect(r.ran).toEqual(["bat:desktop", "remind:desktop"]);
  });

  it("when neither --profile nor DOTS_PROFILE is given, uses mise_env from miserc.local.toml (filtered) or defaults to desktop", () => {
    // No miserc -> defaults to desktop
    const def = runDots(["setup", "bat"]);
    expect(def.code, def.err).toBe(0);
    expect(def.ran).toEqual(["bat:desktop", "remind:desktop"]);

    // miserc with container -> DOTS_PROFILE=container
    rmSync(join(t, "ran"), { force: true });
    writeFileSync(join(t, "cfg", "miserc.local.toml"), 'env = ["container"]\n');
    const container = runDots(["setup", "bat"]);
    expect(container.code, container.err).toBe(0);
    expect(container.ran).toEqual(["bat:container", "remind:container"]);

    // miserc with non-profile env (a stale dev included) -> filters to known profiles only
    rmSync(join(t, "ran"), { force: true });
    writeFileSync(join(t, "cfg", "miserc.local.toml"), 'env = ["desktop", "dev", "macos"]\n');
    const filtered = runDots(["setup", "bat"]);
    expect(filtered.code, filtered.err).toBe(0);
    expect(filtered.ran).toEqual(["bat:desktop", "remind:desktop"]);
  });

  it("--profile container reaches the parts as DOTS_PROFILE=container, and multiple --profile join with commas", () => {
    const single = runDots(["setup", "brew", "--profile", "container"]);
    expect(single.code, single.err).toBe(0);
    expect(single.ran).toEqual(["brew:container", "remind:container"]);

    rmSync(join(t, "ran"), { force: true });
    const multi = runDots(["setup", "brew", "--profile", "desktop", "--profile", "container"]);
    expect(multi.code, multi.err).toBe(0);
    expect(multi.ran).toEqual(["brew:desktop,container", "remind:desktop,container"]);
  });

  it("--no-remind skips the Brewfile reminder (used by bootstrap hooks)", () => {
    const r = runDots(["setup", "--no-remind", "brew"]);
    expect(r.code, r.err).toBe(0);
    expect(r.ran).toEqual(["brew:desktop"]);
  });

  it("Tab after `mise run dots setup ` lists every part with its help, in order", () => {
    const p = Bun.spawnSync([MISE as string, "__complete_word__", "--shell", "zsh", "--line", "mise run dots setup "], {
      cwd: join(t, "cwd"),
      env: { HOME: t, PATH: process.env.PATH ?? "/usr/bin:/bin", MISE_CONFIG_DIR: join(t, "cfg"), MISE_TRUSTED_CONFIG_PATHS: t },
      stdout: "pipe",
      stderr: "pipe",
    });
    const rows = p.stdout.toString().trim().split("\n").map((l) => l.split("\t"));
    expect(rows.map((r) => r[0])).toEqual(ALL_PARTS);
    for (const [name, help] of rows) expect(help, `${name} help`).toBeTruthy();
  });

  it("mise run dots setup --help shows the [part] argument and --profile", () => {
    const r = runDots(["setup", "--help"]);
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("[part]");
    expect(r.out).toContain("--profile");
  });
});

// `install` is also the way to resume (a failed run, the Omarchy reboot, a mise move): one command from any folder.
describe.skipIf(!MISE)("mise run dots install", () => {
  const fakeInstall = (rc: number) =>
    writeFileSync(join(t, "dots", "install"), `echo "install ran in $PWD" >> "${join(t, "ran")}"\nexit ${rc}\n`);

  it("runs the install script of the repo vars.dots names, from any folder", () => {
    fakeInstall(0);
    const r = runDots(["install"]);
    expect(r.code, r.err).toBe(0);
    expect(r.ran).toHaveLength(1);
    expect(r.ran[0]).toStartWith("install ran in "); // from HOME, as mise runs global tasks
  });

  it("exits with install's status", () => {
    fakeInstall(3);
    expect(runDots(["install"]).code).toBe(3);
  });
});

// What the first setup leaves out: the rest of the Brewfile, the steps that wait for it, and the agent skills.
describe.skipIf(!MISE)("mise run dots finish", () => {
  const done = () => existsSync(join(t, ".local", "state", "dots", "finished"));
  const steps = () => readFileSync(join(t, "steps"), "utf8").trim().split("\n");
  function stub(fail = "") {
    const extra = ["bootstrap:brew:rest", "skills:restore"]
      .map((name) => `[tasks."${name}"]\nrun = 'echo ${name} >> "${join(t, "steps")}"; ${name === fail ? "exit 1" : "true"}'\n`)
      .join("\n");
    const file = join(t, "dots", "mise.toml");
    writeFileSync(file, `${readFileSync(file, "utf8")}\n${extra}`);
  }

  it("installs the rest of the Brewfile first, then reruns the late steps, then restores the skills", () => {
    stub();
    const r = runDots(["finish"]);
    expect(r.code, r.err).toBe(0);
    expect(steps()[0]).toBe("bootstrap:brew:rest");
    expect(steps()).toContain("bootstrap:nvim:providers");
    expect(steps()).toContain("bootstrap:omlx:models");
    expect(steps().at(-1)).toBe("skills:restore");
    expect(steps()).not.toContain("bootstrap:omarchy:update");
    expect(done()).toBe(true);
  });

  it("goes on after a failure, names it, and stays unfinished", () => {
    stub("bootstrap:brew:rest");
    const r = runDots(["finish"]);
    expect(r.code).toBe(1);
    expect(steps().at(-1)).toBe("skills:restore");
    expect(r.err).toContain("brew");
    expect(r.err).toContain("mise run dots finish");
    expect(done()).toBe(false);
  });

  it("--dry-run runs nothing", () => {
    stub();
    expect(runDots(["finish", "--dry-run"]).code).toBe(0);
    expect(existsSync(join(t, "steps"))).toBe(false);
    expect(done()).toBe(false);
  });
});
