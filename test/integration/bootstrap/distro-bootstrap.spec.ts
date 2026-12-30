#!/usr/bin/env bun
// distros/bootstrap.sh: shared strict container runner that invokes `install` with DOTS_PROFILE=container
// and DOTS_STRICT=1 from $HOME and verifies miserc.local.toml saved the container profile.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const SCRIPT = join(REPO, "distros/bootstrap.sh");
const DEBIAN_DOCKERFILE = join(REPO, "distros/debian/Dockerfile");
const ARCH_DOCKERFILE = join(REPO, "distros/arch/Dockerfile");

let t: string;
let stubInstall: string;
let logFile: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "distro-bootstrap-"));
  logFile = join(t, "install.log");
  stubInstall = join(t, "stub-install");
  mkdirSync(join(t, ".config/mise"), { recursive: true });
  mkdirSync(join(t, "caller"), { recursive: true });

  writeFileSync(
    stubInstall,
    [
      "#!/usr/bin/env bash",
      `printf 'DOTS_PROFILE=%s DOTS_STRICT=%s PWD=%s PATH=%s\\n' "\${DOTS_PROFILE:-}" "\${DOTS_STRICT:-}" "$PWD" "$PATH" >> "${logFile}"`,
      '[ -z "${STUB_NO_SAVE:-}" ] && printf \'env = ["container"]\\n\' > "$HOME/.config/mise/miserc.local.toml"',
      'exit "${STUB_INSTALL_EXIT:-0}"',
      "",
    ].join("\n"),
  );
  chmodSync(stubInstall, 0o755);
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(env: Record<string, string> = {}, cwd = join(t, "caller")) {
  const p = Bun.spawnSync(["bash", SCRIPT], {
    cwd,
    env: {
      PATH: "/usr/bin:/bin",
      HOME: t,
      DOTS_INSTALL: stubInstall,
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("distros/bootstrap.sh", () => {
  it("runs install strictly for the container profile from HOME with ~/.local/bin and linuxbrew on PATH", () => {
    const r = run();
    expect(r.code, r.err).toBe(0);
    const line = readFileSync(logFile, "utf8").trim();
    expect(line).toContain("DOTS_PROFILE=container");
    expect(line).toContain("DOTS_STRICT=1");
    expect(line).toContain(`PWD=${t} `);
    expect(line).toContain(`${join(t, ".local/bin")}:/home/linuxbrew/.linuxbrew/bin:`);
  });

  it("a failing install fails the script", () => {
    const r = run({ STUB_INSTALL_EXIT: "3" });
    expect(r.code).toBe(3);
  });

  it("fails when install did not save the container profile, so doctor cannot pass vacuously", () => {
    const r = run({ STUB_NO_SAVE: "1" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("did not save the container profile");
  });

  it("both Dockerfiles' local and remote stages call distros/bootstrap.sh and carry no MISE_VERSION", () => {
    for (const df of [DEBIAN_DOCKERFILE, ARCH_DOCKERFILE]) {
      const src = readFileSync(df, "utf8");
      expect(src).not.toContain("MISE_VERSION");
      const localStage = src.split(/^FROM base AS local$/m)[1]?.split(/^FROM /m)[0] ?? "";
      const remoteStage = src.split(/^FROM base AS remote$/m)[1]?.split(/^FROM /m)[0] ?? "";
      expect(localStage).toContain("distros/bootstrap.sh");
      expect(remoteStage).toContain("distros/bootstrap.sh");
    }
  });

  // Older hadolint (2.9.3, which CI ran until hadolint-action v3.5.0) reads a stage's RUN as /bin/sh unless that stage
  // sets SHELL: it does not follow `FROM base`. Process substitution there is SC3001, a warning that fails the lint job.
  it("both Dockerfiles' RUN lines use no bash-only process substitution", () => {
    for (const df of [DEBIAN_DOCKERFILE, ARCH_DOCKERFILE]) {
      expect(readFileSync(df, "utf8")).not.toMatch(/<\(/);
    }
  });
});
