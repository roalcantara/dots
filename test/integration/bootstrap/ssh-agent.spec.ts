#!/usr/bin/env bun
// bootstrap:ssh:agent (Linux, desktop): starts one SSH agent (GNOME Keyring's gcr-ssh-agent when installed, else
// OpenSSH's), links ~/.ssh/agent to its socket for `IdentityAgent ~/.ssh/agent`, and loads the GitHub signing key
// when the agent lacks it. Safe to repeat; never replaces a real file.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "ssh/agent.sh";
const FP = "SHA256:testfingerprint";

let t: string;
let home: string;
let bin: string;
let units: string;
let runtime: string;
let state: string;
let log: string;

function stub(name: string, body: string[]) {
  writeFileSync(join(bin, name), ["#!/bin/sh", ...body, ""].join("\n"));
  chmodSync(join(bin, name), 0o755);
}

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "ssh-agent-"));
  home = join(t, "home");
  bin = join(t, "bin");
  units = join(t, "units");
  runtime = join(t, "run");
  state = join(t, "state");
  log = join(t, "calls.log");
  for (const d of [home, bin, units, runtime, join(state, "active"), join(state, "enabled"), join(home, ".ssh")]) {
    mkdirSync(d, { recursive: true });
  }
  writeFileSync(join(home, ".ssh", "id_ed25519_github"), "private\n");
  writeFileSync(join(home, ".ssh", "id_ed25519_github.pub"), "ssh-ed25519 AAAA test\n");

  // bootstrap_init's brew shellenv would otherwise put a real Homebrew prefix ahead of the stubs.
  stub("brew", ["exit 0"]);
  stub("systemctl", [
    `echo "systemctl $*" >> "${log}"`,
    '[ "$1" = --user ] || exit 2',
    "shift",
    'case "$1" in',
    '  show-environment) [ -z "$STUB_NO_MANAGER" ] || exit 1 ;;',
    `  is-active) [ -e "${state}/active/$3" ] ;;`,
    `  is-enabled) [ -e "${state}/enabled/$3" ] ;;`,
    `  enable) touch "${state}/enabled/$3" "${state}/active/$3" ;;`,
    `  disable) rm -f "${state}/enabled/$3" "${state}/active/$3" ;;`,
    "  *) exit 2 ;;",
    "esac",
  ]);
  stub("ssh-keygen", [`echo "256 ${FP} test (ED25519)"`]);
  stub("ssh-add", [
    `echo "ssh-add $*" >> "${log}"`,
    'if [ "$1" = -l ]; then',
    `  [ -e "${state}/loaded" ] && { echo "256 ${FP} test (ED25519)"; exit 0; }`,
    '  echo "The agent has no identities."; exit 1',
    "fi",
    `touch "${state}/loaded"`,
  ]);
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

function unit(name: string) {
  writeFileSync(join(units, name), "[Socket]\n");
}

function run(env: Record<string, string> = {}, opts: { noTty?: boolean } = { noTty: true }) {
  return runStep(
    STEP,
    {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: home,
      DOTS_DIR: t,
      DOTS_UNAME: "Linux",
      DOTS_SYSTEMD_USER_DIRS: units,
      XDG_RUNTIME_DIR: runtime,
      ...env,
    },
    opts,
  );
}

function calls(): string[] {
  return existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
}

const changes = () => calls().filter((c) => / (enable|disable) /.test(c) || /^ssh-add (?!-l)/.test(c));

describe("bootstrap:ssh:agent", () => {
  it("does nothing on macOS", () => {
    unit("gcr-ssh-agent.socket");
    const r = run({ DOTS_UNAME: "Darwin" });
    expect(r.code).toBe(0);
    expect(calls()).toEqual([]);
  });

  it("does nothing under the container profile", () => {
    unit("gcr-ssh-agent.socket");
    const r = run({ usage_profile: "container" });
    expect(r.code).toBe(0);
    expect(calls()).toEqual([]);
  });

  it("skips without a systemd user manager", () => {
    unit("gcr-ssh-agent.socket");
    const r = run({ STUB_NO_MANAGER: "1" });
    expect(r.code).toBe(0);
    expect(changes()).toEqual([]);
    expect(r.err).toContain("systemd user manager");
  });

  it("prefers gcr-ssh-agent, stops OpenSSH's agent, and links ~/.ssh/agent to the gcr socket", () => {
    unit("gcr-ssh-agent.socket");
    unit("ssh-agent.socket");
    writeFileSync(join(state, "active", "ssh-agent.socket"), "");
    const r = run();
    expect(r.code).toBe(0);
    expect(calls()).toContain("systemctl --user enable --now gcr-ssh-agent.socket");
    expect(calls()).toContain("systemctl --user disable --now ssh-agent.socket");
    expect(readlinkSync(join(home, ".ssh", "agent"))).toBe(join(runtime, "gcr", "ssh"));
  });

  it("falls back to OpenSSH's agent", () => {
    unit("ssh-agent.socket");
    const r = run();
    expect(r.code).toBe(0);
    expect(calls()).toContain("systemctl --user enable --now ssh-agent.socket");
    expect(readlinkSync(join(home, ".ssh", "agent"))).toBe(join(runtime, "ssh-agent.socket"));
  });

  it("warns and changes nothing when no agent unit is installed", () => {
    const r = run();
    expect(r.code).toBe(0);
    expect(changes()).toEqual([]);
    expect(existsSync(join(home, ".ssh", "agent"))).toBe(false);
    expect(r.err).toContain("no SSH agent unit");
  });

  it("replaces a stale link but never a real file", () => {
    unit("ssh-agent.socket");
    writeFileSync(join(home, ".ssh", "agent"), "mine\n");
    const r = run();
    expect(r.code).toBe(0);
    expect(lstatSync(join(home, ".ssh", "agent")).isSymbolicLink()).toBe(false);
    expect(readFileSync(join(home, ".ssh", "agent"), "utf8")).toBe("mine\n");
    expect(r.err).toContain("not a link");
  });

  it("skips ssh-add when the agent already holds the key", () => {
    unit("ssh-agent.socket");
    writeFileSync(join(state, "loaded"), "");
    run();
    expect(calls().filter((c) => /^ssh-add (?!-l)/.test(c))).toEqual([]);
  });

  it("without a terminal, prints the ssh-add command instead of prompting", () => {
    unit("ssh-agent.socket");
    const r = run();
    expect(r.code).toBe(0);
    expect(calls().filter((c) => /^ssh-add (?!-l)/.test(c))).toEqual([]);
    expect(r.err).toContain("ssh-add ~/.ssh/id_ed25519_github");
  });

  it("names the history restore when the key is not on this machine", () => {
    unit("ssh-agent.socket");
    rmSync(join(home, ".ssh", "id_ed25519_github"));
    rmSync(join(home, ".ssh", "id_ed25519_github.pub"));
    const r = run();
    expect(r.code).toBe(0);
    expect(r.err).toContain("mise run dots setup history");
  });

  it("starts the agent but leaves the link to the history run when ~/.ssh is not restored yet", () => {
    // Fresh machine: move-aside moved ~/.ssh away and the history restore runs after mise bootstrap.
    unit("gcr-ssh-agent.socket");
    rmSync(join(home, ".ssh"), { recursive: true });
    const r = run();
    expect(r.code, r.err).toBe(0);
    expect(calls()).toContain("systemctl --user enable --now gcr-ssh-agent.socket");
    expect(existsSync(join(home, ".ssh"))).toBe(false);
    expect(r.err).toContain("mise run dots setup history");
  });

  it("changes nothing on a second run", () => {
    unit("gcr-ssh-agent.socket");
    writeFileSync(join(state, "loaded"), "");
    run();
    rmSync(log);
    const r = run();
    expect(r.code).toBe(0);
    expect(changes()).toEqual([]);
  });
});
