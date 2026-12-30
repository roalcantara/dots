#!/usr/bin/env bun
// bootstrap:history:restore connects the private dotfile history in fetch-only mode, pulls it, and only then
// enables sync — never publishing from a fresh machine and doing nothing when already connected or in a container.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "history/restore.sh";
const DEFAULT_URL = "https://github.com/roalcantara/dots-history.git";

let t: string;
let home: string;
let dots: string;
let bin: string;
let log: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "history-restore-"));
  home = join(t, "home");
  dots = join(home, ".local", "share", "dots");
  bin = join(t, "bin");
  log = join(t, "mise.log");
  mkdirSync(join(dots, "config", "mise", "conf.d"), { recursive: true });
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(dots, "config", "mise", "conf.d", "vars.yaml"),
    `dots_dir: .local/share/dots\ndots_history: ${DEFAULT_URL}\n`,
  );
  // bootstrap_init's brew shellenv would otherwise put the Mac's real /opt/homebrew/bin (and mise) first.
  writeFileSync(join(bin, "brew"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "brew"), 0o755);
  writeFileSync(
    join(bin, "mise"),
    [
      "#!/bin/sh",
      `printf '%s\\n' "$*" >> "${log}"`,
      'if [ "$1" = "dot" ] && [ "$2" = "status" ]; then',
      '  printf "%s\\n" "Tracking" "  ✓ 2 entries"',
      '  [ -n "${STUB_REPO:-}" ] && printf "%s\\n" "" "Repository" "  ${STUB_REPO}" "  Branch: main · Mode: ${STUB_MODE:-sync}"',
      "  exit 0",
      "fi",
      'if [ "$1" = "dot" ] && [ "$2" != "status" ] && [ -n "${__MISE_HISTORY_OPERATION:-}" ]; then',
      '  echo "stub: attached to the parent bootstrap operation" >&2',
      "  exit 1",
      "fi",
      'if [ "$1 $2 $3" = "dot origin set" ] && [ -e "$HOME/.local/state/mise/history/own" ]; then',
      '  echo "mise ERROR ${STUB_SET_ERROR:-local and origin histories are unrelated. Neither history was replaced.}" >&2',
      "  exit 1",
      "fi",
      'if [ "$1" = "dot" ] && [ "$2" = "pull" ] && [ "${STUB_FAIL_PULL:-0}" = "1" ]; then',
      '  echo "stub: pull failed" >&2',
      "  exit 1",
      "fi",
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "mise"), 0o755);
  // The watcher's service manager: never the host's.
  for (const name of ["launchctl", "systemctl"]) {
    writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "${name} $*" >> "${log}"\n`);
    chmodSync(join(bin, name), 0o755);
  }
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(extra: Record<string, string> = {}) {
  return runStep(STEP, {
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: home,
    DOTS_DIR: dots,
    usage_profile: "desktop",
    ...extra,
  });
}

function loggedCalls(): string[] {
  try {
    return readFileSync(log, "utf8").trim().split("\n").filter(Boolean);
  } catch {
    return [];
  }
}

describe("bootstrap:history:restore", () => {
  it("restores fetch-only, pulls, then turns sync on", () => {
    const r = run();
    expect(r.code, r.err).toBe(0);
    expect(loggedCalls()).toEqual([
      "dot status",
      `dot origin set ${DEFAULT_URL} --sync fetch-only`,
      "dot pull",
      `dot origin set ${DEFAULT_URL} --sync sync`,
    ]);
  });

  it("defers inside mise bootstrap, changing nothing", () => {
    const r = run({ __MISE_HISTORY_OPERATION: "00000000-0000-0000-0000-000000000000" });
    expect(r.code, r.err).toBe(0);
    expect(r.out).toContain("deferred until mise bootstrap ends");
    expect(loggedCalls()).toEqual(["dot status"]);
  });

  it("stays quiet inside mise bootstrap when the history already syncs", () => {
    const r = run({ __MISE_HISTORY_OPERATION: "00000000-0000-0000-0000-000000000000", STUB_REPO: DEFAULT_URL });
    expect(r.code, r.err).toBe(0);
    expect(r.out).not.toContain("deferred");
  });

  it("changes nothing when the history is already connected", () => {
    const r = run({
      STUB_REPO: DEFAULT_URL,
    });
    expect(r.code, r.err).toBe(0);
    expect(loggedCalls()).toEqual(["dot status"]);
  });

  it("finishes a restore an earlier run left in fetch-only", () => {
    const r = run({ STUB_REPO: DEFAULT_URL, STUB_MODE: "fetch-only" });
    expect(r.code, r.err).toBe(0);
    expect(loggedCalls()).toEqual(["dot status", "dot pull", `dot origin set ${DEFAULT_URL} --sync sync`]);
  });

  it("reconnects when another history is connected", () => {
    const r = run({ STUB_REPO: "https://example.com/other-history.git" });
    expect(r.code, r.err).toBe(0);
    expect(loggedCalls()[1]).toBe(`dot origin set ${DEFAULT_URL} --sync fetch-only`);
  });

  it("stops before turning sync on when the pull fails", () => {
    const r = run({ STUB_FAIL_PULL: "1" });
    expect(r.code).not.toBe(0);
    const calls = loggedCalls();
    expect(calls).toEqual([
      "dot status",
      `dot origin set ${DEFAULT_URL} --sync fetch-only`,
      "dot pull",
    ]);
    expect(calls.some((c) => c.includes("--sync sync"))).toBe(false);
  });

  it("honours DOTS_HISTORY", () => {
    const custom = "https://example.com/custom-history.git";
    const r = run({ DOTS_HISTORY: custom });
    expect(r.code, r.err).toBe(0);
    expect(loggedCalls()).toEqual([
      "dot status",
      `dot origin set ${custom} --sync fetch-only`,
      "dot pull",
      `dot origin set ${custom} --sync sync`,
    ]);
  });

  it("does nothing in the container profile", () => {
    const r = run({ usage_profile: "container" });
    expect(r.code, r.err).toBe(0);
    expect(loggedCalls()).toEqual([]);
  });

  // Files in ~/.ssh before the first run make mise save checkpoints of its own, and it never joins two histories.
  describe("when this machine saved a history of its own", () => {
    const history = () => join(home, ".local", "state", "mise", "history");
    const state = () => join(home, ".local", "state", "dots");
    const aside = () => (existsSync(state()) ? readdirSync(state()).filter((n) => n.startsWith("pre-install-")) : []);

    beforeEach(() => {
      mkdirSync(history(), { recursive: true });
      writeFileSync(join(history(), "own"), "checkpoints");
    });

    for (const [uname, stop, start] of [
      ["Linux", "systemctl --user stop dev.mise.mise-history.service", "systemctl --user start dev.mise.mise-history.service"],
      ["Darwin", "launchctl bootout gui/", "launchctl bootstrap gui/"],
    ] as const) {
      it(`moves it aside with the watcher stopped, then connects (${uname})`, () => {
        mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
        writeFileSync(join(home, "Library", "LaunchAgents", "dev.mise.mise-history.plist"), "");
        const r = run({ STUB_REPO: "none", DOTS_UNAME: uname });
        expect(r.code, r.err).toBe(0);
        expect(aside()).toHaveLength(1);
        expect(readFileSync(join(state(), aside()[0]!, "mise-history", "own"), "utf8")).toBe("checkpoints");
        expect(r.err).toContain("mise-history");
        const calls = loggedCalls();
        const at = (prefix: string) => calls.findIndex((c) => c.startsWith(prefix));
        expect(at(stop)).toBeGreaterThan(0);
        expect(calls.slice(at(stop) + 1).filter((c) => c.startsWith("dot "))).toEqual([
          `dot origin set ${DEFAULT_URL} --sync fetch-only`,
          "dot pull",
          `dot origin set ${DEFAULT_URL} --sync sync`,
        ]);
        expect(at(start)).toBeGreaterThan(at("dot pull"));
      });
    }

    it("keeps it when another history is connected", () => {
      const r = run({ STUB_REPO: "https://example.com/other-history.git" });
      expect(r.code).not.toBe(0);
      expect(r.err).toContain("unrelated");
      expect(aside()).toEqual([]);
      expect(existsSync(join(history(), "own"))).toBe(true);
    });

    it("keeps it when connecting fails for another reason", () => {
      const r = run({ STUB_REPO: "none", STUB_SET_ERROR: "could not reach the repository" });
      expect(r.code).not.toBe(0);
      expect(r.err).toContain("could not reach");
      expect(aside()).toEqual([]);
      expect(existsSync(join(history(), "own"))).toBe(true);
    });

    it("starts the watcher again when the pull fails", () => {
      const r = run({ STUB_REPO: "none", STUB_FAIL_PULL: "1", DOTS_UNAME: "Linux" });
      expect(r.code).not.toBe(0);
      expect(loggedCalls().at(-1)).toBe("systemctl --user start dev.mise.mise-history.service");
    });
  });
});
