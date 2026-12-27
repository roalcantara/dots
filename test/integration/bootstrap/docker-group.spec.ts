#!/usr/bin/env bun
// The docker-group step: on Linux desktops, adds the user to the docker group the docker package created, so docker
// runs without sudo from the next login. It reads /etc/group (getent), never this process's groups, and never prompts.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stepsOf, tasksToml } from "./parts";
import { header, runStep } from "./step";

const STEP = "docker/group.sh";

let t: string;
let calls: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "docker-group-"));
  calls = join(t, "calls");
  mkdirSync(join(t, "bin"));
  // bootstrap_init's brew shellenv: a brew that prints nothing, so no real Homebrew prefix joins PATH.
  writeFileSync(join(t, "bin", "brew"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

// group: the docker line getent prints, or null for no docker group. sudo: whether `sudo -n` succeeds.
function run(opts: { group: string | null; sudo?: boolean; profile?: string; uname?: string }) {
  const getent = opts.group === null ? "exit 2" : `[ "$1 $2" = "group docker" ] && echo '${opts.group}'`;
  writeFileSync(join(t, "bin", "getent"), `#!/bin/sh\n${getent}\n`, { mode: 0o755 });
  writeFileSync(join(t, "bin", "sudo"), `#!/bin/sh\necho "sudo $*" >> "${calls}"\n${opts.sudo === false ? "exit 1" : "exit 0"}\n`, { mode: 0o755 });
  return runStep(STEP, {
    PATH: `${join(t, "bin")}:/usr/bin:/bin`,
    HOME: t,
    USER: "alice",
    DOTS_UNAME: opts.uname ?? "Linux",
    usage_profile: opts.profile ?? "desktop",
  });
}
const called = () => (existsSync(calls) ? readFileSync(calls, "utf8") : "");

describe("bootstrap docker-group", () => {
  it("is the docker part, run by the bootstrap task", () => {
    expect(stepsOf("docker")).toEqual(["bootstrap:docker:group"]);
    expect(tasksToml().tasks.bootstrap.run).toContain(" docker ");
    expect(header(STEP).hide).toBe(true);
  });

  it("adds the user when the group lists other members only", () => {
    const r = run({ group: "docker:x:963:bob" });
    expect(r.code).toBe(0);
    expect(called()).toBe("sudo -n usermod -aG docker alice\n");
    expect(r.err).toContain("applies at the next login");
  });

  it("adds the user to an empty group", () => {
    expect(run({ group: "docker:x:963:" }).code).toBe(0);
    expect(called()).toContain("usermod -aG docker alice");
  });

  it("does nothing when /etc/group already lists the user, before a new login", () => {
    expect(run({ group: "docker:x:963:bob,alice" })).toEqual({ code: 0, out: "", err: "" });
    expect(called()).toBe("");
  });

  it("matches whole names only", () => {
    run({ group: "docker:x:963:alicex,xalice" });
    expect(called()).toContain("usermod -aG docker alice");
  });

  it("does nothing without a docker group (docker not installed)", () => {
    expect(run({ group: null })).toEqual({ code: 0, out: "", err: "" });
    expect(called()).toBe("");
  });

  it("warns and carries on when sudo cannot run without a password", () => {
    const r = run({ group: "docker:x:963:", sudo: false });
    expect(r.code).toBe(0);
    expect(r.err).toContain("docker group (run: sudo usermod -aG docker alice) failed, continuing");
  });

  it("skips macOS and containers", () => {
    expect(run({ group: "docker:x:963:", uname: "Darwin" }).code).toBe(0);
    expect(run({ group: "docker:x:963:", profile: "container" }).code).toBe(0);
    expect(called()).toBe("");
  });
});
