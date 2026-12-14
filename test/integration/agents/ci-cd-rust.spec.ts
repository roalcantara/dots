#!/usr/bin/env bun
import { describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const COMMAND_PATH = resolve(import.meta.dir, "../../../config/agents/commands/setup/ci-cd-rust.md");
const command: string = readFileSync(COMMAND_PATH, "utf8");

const PLACEHOLDERS: Record<string, string> = {
  __BIN__: "demo",
  __CRATE__: "demo-cli",
  __VERSION_VAR__: "DEMO_VERSION",
  __REPO__: "o/demo",
  __TRIAL__: "list",
};

function templates(): Map<string, string> {
  const map = new Map<string, string>();
  const re = /^### `([^`]+)`\n+```[^\n]*\n([\s\S]*?)^```$/gm;
  for (const match of command.matchAll(re)) {
    const [, path, body] = match;
    map.set(path, body);
  }
  return map;
}

function template(path: string): string {
  const raw = templates().get(path);
  if (raw === undefined) {
    throw new Error(`Missing template: ${path}`);
  }
  let filled = raw;
  for (const [token, value] of Object.entries(PLACEHOLDERS)) {
    filled = filled.replaceAll(token, value);
  }
  return filled;
}

function withTempDir<T>(prefix: string, fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function requiredJobs(): string[] {
  const script = template(".github/ready.sh");
  const match = script.match(/^required=\(([^)]+)\)$/m);
  if (!match) {
    throw new Error("Could not find required=(...) in .github/ready.sh");
  }
  return match[1].trim().split(/\s+/);
}

function ruleRaw(rawNeeds: string, optional?: string): number {
  const script = template(".github/ready.sh");
  return withTempDir("ready-rule-", (dir) => {
    const scriptPath = join(dir, "ready.sh");
    writeFileSync(scriptPath, script, "utf8");
    const env: Record<string, string | undefined> = {
      ...process.env,
      NEEDS: rawNeeds,
    };
    if (optional === undefined) {
      delete env.BUILD_OPTIONAL;
    } else {
      env.BUILD_OPTIONAL = optional;
    }
    const res = Bun.spawnSync(["bash", scriptPath], { cwd: dir, env });
    return res.exitCode;
  });
}

function rule(results: Record<string, { result: string | null }>, optional?: string): number {
  return ruleRaw(JSON.stringify(results), optional);
}

function okResults(): Record<string, { result: string | null }> {
  return Object.fromEntries(requiredJobs().map((job) => [job, { result: "success" }]));
}

type WorkflowJob = {
  name?: string;
  needs?: string | string[];
  if?: string;
  permissions: Record<string, string>;
};

type WorkflowDoc = {
  permissions: Record<string, string>;
  jobs: Record<string, WorkflowJob>;
};

function parseWorkflow(): WorkflowDoc {
  return Bun.YAML.parse(template(".github/workflows/ci.yml")) as WorkflowDoc;
}

describe("setup:ci-cd-rust command structure", () => {
  it("starts with its frontmatter", () => {
    expect(command).toMatch(/^---\ndescription: .+\nargument-hint: .+\n---\n/);
  });

  it("has the five steps in order", () => {
    expect([...command.matchAll(/^## Step \d: (\w+)/gm)].map((m) => m[1])).toEqual([
      "Inspect",
      "Decide",
      "Build",
      "Prove",
      "Hand",
    ]);
  });

  it("ends every step with a checkable result", () => {
    expect(command.match(/^\*\*Done when:\*\* /gm)).toHaveLength(5);
  });

  it("depends on no other project", () => {
    expect(command).not.toMatch(/xcheck|toma|lida|\.local\/share\/dots/i);
  });

  it("templates hold no argument Claude Code replaces", () => {
    for (const text of templates().values()) {
      expect(text).not.toMatch(/\$ARGUMENTS|\$\{?\d/);
    }
  });

  it("command holds no positional argument Claude Code replaces", () => {
    expect(command).not.toMatch(/\$\{?\d/);
    expect(command.match(/\$ARGUMENTS/g)).toHaveLength(1);
  });

  it("covers omitted rust-version and locked node prerequisites", () => {
    expect(command).toMatch(/no `rust-version` is declared/i);
    expect(command).toMatch(/`node`.*`mise\.toml`.*`mise\.lock`/i);
  });

  it("runs no shell command while loading", () => {
    expect(command).not.toContain("!`");
  });

  it("leaves no unknown placeholder", () => {
    for (const path of templates().keys()) {
      expect(template(path)).not.toMatch(/__[A-Z_]+__/);
    }
  });
});

describe("ready rule and workflow templates", () => {
  it("the rule accepts success, and a skipped build only when allowed", () => {
    const ok = okResults();
    expect(rule(ok)).toBe(0);
    expect(rule({ ...ok, build: { result: "skipped" } }, "true")).toBe(0);
    expect(rule({ ...ok, build: { result: "skipped" } }, "false")).toBe(1);
    expect(rule({ ...ok, build: { result: "skipped" } })).toBe(1);
  });

  for (const result of ["failure", "cancelled", "skipped", "pending", null] as const) {
    it(`a ${result} check blocks`, () => {
      const ok = okResults();
      expect(rule({ ...ok, linux: { result } }, "true")).toBe(1);
    });
  }

  it("a required job that is missing blocks", () => {
    const ok = okResults();
    expect(rule({ build: ok.build }, "true")).toBe(1);
  });

  it("an added job counts", () => {
    const ok = okResults();
    expect(rule({ ...ok, extra: { result: "failure" } }, "true")).toBe(1);
  });

  for (const raw of ["", "not json", "[]", "{}"]) {
    it(`unreadable results block: ${JSON.stringify(raw)}`, () => {
      expect(ruleRaw(raw)).toBe(1);
    });
  }

  it("the rule and the workflow name the same jobs", () => {
    const ci = parseWorkflow();
    const readyNeeds = [ci.jobs.ready.needs ?? []].flat();
    expect(requiredJobs().sort()).toEqual([...readyNeeds].sort());
  });

  it("only the release waits for the checks", () => {
    const ci = parseWorkflow();
    expect(ci.jobs.release.needs).toContain("ready");
    expect(ci.jobs.plan.needs).toBeUndefined();
    expect([ci.jobs.build.needs].flat()).toEqual(["plan"]);
    expect(ci.jobs.ready.if).toBe("always()");
    expect(ci.jobs.ready.name).toBe("Ready to merge");
  });

  it("grants nothing by default and writes only where needed", () => {
    const ci = parseWorkflow();
    expect(ci.permissions).toEqual({});
    const writers = Object.entries(ci.jobs)
      .filter(([, j]) => Object.values(j.permissions).includes("write"))
      .map(([id]) => id);
    expect(writers.sort()).toEqual(["plan", "release"]);
  });

  it("installs mise tools with --locked and narrows plan/release to node", () => {
    type Step = { uses?: string; with?: Record<string, string> };
    const ci = Bun.YAML.parse(template(".github/workflows/ci.yml")) as {
      jobs: Record<string, { steps: Step[] }>;
    };
    const miseStep = (job: string) => ci.jobs[job].steps.find((s) => s.uses?.startsWith("jdx/mise-action@"));
    expect(miseStep("linux")?.with?.install_args).toBe("--locked");
    expect(miseStep("macos")?.with?.install_args).toBe("--locked");
    expect(miseStep("plan")?.with?.install_args).toBe("--locked node");
    expect(miseStep("release")?.with?.install_args).toBe("--locked node");
  });

  it("names an exact release of every action, for the agent to update and pin", () => {
    const uses = [...template(".github/workflows/ci.yml").matchAll(/uses: (\S+)/g)].map((m) => m[1]);
    expect(uses.length).toBeGreaterThan(0);
    for (const action of uses) expect(action).toMatch(/@v\d+\.\d+\.\d+$/);
  });

  it("keeps mise run from installing every other tool in plan and release", () => {
    const ci = Bun.YAML.parse(template(".github/workflows/ci.yml")) as {
      env?: Record<string, string>;
      jobs: Record<string, { env?: Record<string, string> }>;
    };
    expect(ci.env?.MISE_LOCKED).toBe("true");
    expect(ci.jobs.plan.env?.MISE_ENABLE_TOOLS).toBe("node");
    expect(ci.jobs.release.env?.MISE_ENABLE_TOOLS).toBe("node");
  });

  it("installs the toolchain explicitly, not through rustup's deprecated auto-install", () => {
    expect(template(".github/workflows/ci.yml")).not.toContain("rustup show");
  });

  it("keeps the archives long enough to repair a release by hand", () => {
    const days = template(".github/workflows/ci.yml").match(/retention-days: (\d+)/);
    expect(Number(days?.[1])).toBeGreaterThanOrEqual(7);
  });

  it("asks for the programs the tests need on a runner", () => {
    expect(command).toMatch(/programs the tests start/i);
  });

  it.skipIf(!Bun.which("shellcheck"))("every script passes shellcheck", () => {
    const scripts = [...templates().keys()].filter((p) => p.endsWith(".sh"));
    expect(scripts.length).toBeGreaterThan(0);
    withTempDir("shellcheck-", (dir) => {
      for (const path of scripts) {
        const file = join(dir, path.replaceAll("/", "_"));
        writeFileSync(file, template(path), "utf8");
        const res = Bun.spawnSync(["shellcheck", file]);
        if (res.exitCode !== 0) {
          throw new Error(`shellcheck failed for ${path}:\n${res.stdout.toString()}\n${res.stderr.toString()}`);
        }
      }
    });
  });

  it.skipIf(!Bun.which("actionlint"))("the workflow passes actionlint", () => {
    withTempDir("actionlint-", (dir) => {
      const wfDir = join(dir, ".github/workflows");
      mkdirSync(wfDir, { recursive: true });
      const wfPath = join(wfDir, "ci.yml");
      writeFileSync(wfPath, template(".github/workflows/ci.yml"), "utf8");
      const res = Bun.spawnSync(["actionlint", wfPath], { cwd: dir });
      if (res.exitCode !== 0) {
        throw new Error(`actionlint failed:\n${res.stdout.toString()}\n${res.stderr.toString()}`);
      }
    });
  });
});

type PackOptions = {
  target?: string;
  version?: string;
  program?: string;
  cwdSubdir?: string;
};

function pack({ target, version, program, cwdSubdir }: PackOptions) {
  const script = template(".github/package.sh");
  return withTempDir("package-sh-", (dir) => {
    const ghDir = join(dir, ".github");
    const binDir = join(dir, "fake-bin");
    mkdirSync(ghDir, { recursive: true });
    mkdirSync(binDir, { recursive: true });

    writeFileSync(join(dir, "README.md"), "# Demo\n", "utf8");
    writeFileSync(join(dir, "LICENSE"), "MIT\n", "utf8");
    const scriptPath = join(ghDir, "package.sh");
    writeFileSync(scriptPath, script, "utf8");

    const defaultProgram = [
      "#!/usr/bin/env bash",
      'case "${1:-}" in',
      '  --version) echo "demo __BAKED_VERSION__" ;;',
      '  list) echo "one task" ;;',
      "  *) exit 2 ;;",
      "esac",
      "",
    ].join("\n");

    const programSource = program ?? defaultProgram;
    const templateBin = join(binDir, "program.tmpl");
    writeFileSync(templateBin, programSource, "utf8");

    const fakeCargo = [
      "#!/usr/bin/env bash",
      "set -euo pipefail",
      'target=""',
      'while [ "$#" -gt 0 ]; do',
      '  if [ "$1" = "--target" ]; then',
      '    target="$2"',
      "    shift 2",
      "  else",
      "    shift",
      "  fi",
      "done",
      'out_dir="target/$target/release"',
      'mkdir -p "$out_dir"',
      `baked="\${DEMO_VERSION:-0.0.0}"`,
      `sed "s/__BAKED_VERSION__/$baked/g" "${templateBin}" > "$out_dir/demo"`,
      'chmod +x "$out_dir/demo"',
      "",
    ].join("\n");
    const cargoPath = join(binDir, "cargo");
    writeFileSync(cargoPath, fakeCargo, "utf8");
    chmodSync(cargoPath, 0o755);

    const env: Record<string, string | undefined> = {
      ...process.env,
      PATH: `${binDir}:${process.env.PATH ?? ""}`,
    };
    if (target === undefined) {
      delete env.TARGET;
    } else {
      env.TARGET = target;
    }
    if (version === undefined) {
      delete env.VERSION;
    } else {
      env.VERSION = version;
    }

    let runCwd = dir;
    if (cwdSubdir) {
      runCwd = join(dir, cwdSubdir);
      mkdirSync(runCwd, { recursive: true });
    }

    const res = Bun.spawnSync(["bash", scriptPath], {
      cwd: runCwd,
      env,
      stdin: new TextEncoder().encode("unexpected\n"),
      timeout: 5000,
    });
    const distDir = join(dir, "dist");
    const files = existsSync(distDir) ? readdirSync(distDir).sort() : [];
    const output = `${res.stdout.toString()}${res.stderr.toString()}`;
    return { code: res.exitCode, output, files };
  });
}

describe("packaging script and version source templates", () => {
  it("packages a program that works", () => {
    const run = pack({ target: "aarch64-apple-darwin", version: "1.2.3" });
    expect(run.code).toBe(0);
    expect(run.files).toEqual([
      "demo-v1.2.3-aarch64-apple-darwin.tar.gz",
      "demo-v1.2.3-aarch64-apple-darwin.tar.gz.sha256",
    ]);
  });

  it("works when invoked from a subdirectory", () => {
    const run = pack({ target: "aarch64-apple-darwin", version: "1.2.3", cwdSubdir: "nested/dir" });
    expect(run.code).toBe(0);
    expect(run.files).toEqual([
      "demo-v1.2.3-aarch64-apple-darwin.tar.gz",
      "demo-v1.2.3-aarch64-apple-darwin.tar.gz.sha256",
    ]);
  });

  it("a wrong version fails", () => {
    const program = [
      "#!/usr/bin/env bash",
      'case "${1:-}" in',
      '  --version) echo "demo 0.0.0" ;;',
      '  list) echo "one task" ;;',
      "esac",
      "",
    ].join("\n");
    const run = pack({ target: "aarch64-apple-darwin", version: "1.2.3", program });
    expect(run.code).toBe(1);
    expect(run.output).toContain("expected 'demo 1.2.3'");
  });

  it("a silent trial run fails", () => {
    const program = [
      "#!/usr/bin/env bash",
      'case "${1:-}" in',
      '  --version) echo "demo __BAKED_VERSION__" ;;',
      "  list) exit 0 ;;",
      "esac",
      "",
    ].join("\n");
    const run = pack({ target: "aarch64-apple-darwin", version: "1.2.3", program });
    expect(run.code).toBe(1);
  });

  it("a failing trial run fails", () => {
    const program = [
      "#!/usr/bin/env bash",
      'case "${1:-}" in',
      '  --version) echo "demo __BAKED_VERSION__" ;;',
      "  list) echo 'boom'; exit 3 ;;",
      "esac",
      "",
    ].join("\n");
    const run = pack({ target: "aarch64-apple-darwin", version: "1.2.3", program });
    expect(run.code).toBe(1);
  });

  it("the trial run gets no input", () => {
    const program = [
      "#!/usr/bin/env bash",
      'case "${1:-}" in',
      '  --version) echo "demo __BAKED_VERSION__" ;;',
      '  list) data="$(cat)"; [ -z "$data" ] || exit 1; echo "done" ;;',
      "esac",
      "",
    ].join("\n");
    const run = pack({ target: "aarch64-apple-darwin", version: "1.2.3", program });
    expect(run.code).toBe(0);
  });

  it("a musl program must be static", () => {
    const run = pack({ target: "x86_64-unknown-linux-musl", version: "1.2.3" });
    expect(run.code).toBe(1);
    expect(run.output).toContain("not statically linked");
  });

  it("needs a target and a version", () => {
    expect(pack({ version: "1.2.3" }).code).not.toBe(0);
    expect(pack({ target: "aarch64-apple-darwin" }).code).not.toBe(0);
  });

  it("provides the build-time version source", () => {
    const src = template("src/version.rs");
    expect(src).toContain('option_env!("DEMO_VERSION")');
    expect(src).toContain('env!("CARGO_PKG_VERSION")');
  });
});

function checkReleases(tags: string[], released: string[], ghFail = false): number {
  const script = template(".github/check-releases.sh");
  return withTempDir("check-releases-", (dir) => {
    const binDir = join(dir, "fake-bin");
    const ghDir = join(dir, ".github");
    mkdirSync(binDir, { recursive: true });
    mkdirSync(ghDir, { recursive: true });

    const scriptPath = join(ghDir, "check-releases.sh");
    writeFileSync(scriptPath, script, "utf8");

    const releasesFile = join(binDir, "releases.txt");
    writeFileSync(releasesFile, released.map((r) => `${r}\n`).join(""), "utf8");
    const fakeGh = ghFail
      ? "#!/usr/bin/env bash\necho 'gh error' >&2\nexit 1\n"
      : `#!/usr/bin/env bash\ncat "${releasesFile}"\n`;
    const ghPath = join(binDir, "gh");
    writeFileSync(ghPath, fakeGh, "utf8");
    chmodSync(ghPath, 0o755);

    const gitEnv = {
      ...process.env,
      GIT_CONFIG_GLOBAL: "/dev/null",
      GIT_CONFIG_NOSYSTEM: "1",
      GIT_AUTHOR_NAME: "test",
      GIT_AUTHOR_EMAIL: "test@local",
      GIT_COMMITTER_NAME: "test",
      GIT_COMMITTER_EMAIL: "test@local",
    };
    const git = (...args: string[]) => {
      const r = Bun.spawnSync(["git", "-c", "filter.sops.clean=cat", "-c", "filter.sops.smudge=cat", ...args], {
        cwd: dir,
        env: gitEnv,
      });
      if (r.exitCode !== 0) {
        throw new Error(`git ${args.join(" ")} failed: ${r.stderr.toString()}`);
      }
    };

    git("init", "-q", "-b", "main");
    git("commit", "-q", "--allow-empty", "-m", "chore: Init");
    for (const tag of tags) {
      git("tag", tag);
    }

    const res = Bun.spawnSync(["bash", scriptPath], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH ?? ""}`,
      },
    });
    return res.exitCode;
  });
}

type ReleaseConfig = {
  branches: string[];
  plugins: (string | [string, Record<string, unknown>])[];
};

describe("release configuration templates", () => {
  it("pins the tested release tools", () => {
    expect(JSON.parse(template(".github/release/package.json")).dependencies).toEqual({
      "@semantic-release/exec": "7.1.0",
      "conventional-changelog-conventionalcommits": "9.3.1",
      "semantic-release": "25.0.9",
    });
  });

  it("commits nothing back", () => {
    expect(template(".releaserc.yml")).not.toMatch(/semantic-release\/(git|changelog)\b/);
  });

  it("verifyReleaseCmd uses no bash brace expansion that breaks Lodash templates", () => {
    const cfg = Bun.YAML.parse(template(".releaserc.yml")) as ReleaseConfig;
    const execEntry = cfg.plugins.find(
      (p): p is [string, Record<string, unknown>] => Array.isArray(p) && p[0] === "@semantic-release/exec",
    );
    expect(execEntry).toBeDefined();
    const cmd = String(execEntry?.[1].verifyReleaseCmd ?? "");
    const braceVars = [...cmd.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1]);
    expect(braceVars).toEqual(["nextRelease.version"]);
  });

  it("hides every type that does not release", () => {
    const cfg = Bun.YAML.parse(template(".releaserc.yml")) as ReleaseConfig;
    const notesEntry = cfg.plugins.find(
      (p): p is [string, Record<string, unknown>] => Array.isArray(p) && p[0] === "@semantic-release/release-notes-generator",
    );
    expect(notesEntry).toBeDefined();
    const presetConfig = notesEntry?.[1].presetConfig as { types: Array<{ type: string; section?: string; hidden?: boolean }> };
    const byType = new Map(presetConfig.types.map((t) => [t.type, t]));
    for (const hiddenType of ["ref", "refactor", "docs", "chore", "test", "ci", "build", "style", "revert"]) {
      expect(byType.get(hiddenType)?.hidden).toBe(true);
    }
    expect(byType.get("feat")).toEqual({ type: "feat", section: "Features" });
    expect(byType.get("fix")).toEqual({ type: "fix", section: "Bug Fixes" });
    expect(byType.get("perf")).toEqual({ type: "perf", section: "Performance" });
  });

  it("the baseline tag needs no release", () => {
    expect(checkReleases(["v0.0.1"], [])).toBe(0);
  });

  it("a later tag without a release blocks", () => {
    expect(checkReleases(["v0.0.1", "v0.1.0"], [])).toBe(1);
  });

  it("tags that all have releases pass", () => {
    expect(checkReleases(["v0.0.1", "v0.1.0"], ["v0.1.0"])).toBe(0);
  });

  it("an unreadable release list blocks", () => {
    expect(checkReleases(["v0.0.1", "v0.1.0"], [], true)).toBe(1);
  });

  it("provides the mise release task", () => {
    const miseTask = template("mise.toml");
    expect(miseTask).toContain("npm ci --ignore-scripts --prefix .github/release");
    expect(miseTask).toContain(".github/release/node_modules/.bin/semantic-release");
  });
});
