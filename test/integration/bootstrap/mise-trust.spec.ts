#!/usr/bin/env bun
// bootstrap:mise:trust trusts <DOTS_DIR>/config so later shells load ~/.config/mise (through the link) cleanly.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "mise/trust.sh";

let t: string;
let home: string;
let dots: string;
let bin: string;
let log: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "mise-trust-"));
  home = join(t, "home");
  dots = join(home, ".local", "share", "dots");
  bin = join(t, "bin");
  log = join(t, "mise.log");
  mkdirSync(join(dots, "config"), { recursive: true });
  mkdirSync(bin, { recursive: true });

  // bootstrap_init's brew shellenv would otherwise put /opt/homebrew/bin (and real mise) ahead of stubs.
  writeFileSync(join(bin, "brew"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "brew"), 0o755);

  writeFileSync(join(bin, "mise"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${log}"\nexit 0\n`);
  chmodSync(join(bin, "mise"), 0o755);
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

describe("bootstrap:mise:trust", () => {
  it("trusts the checkout's config", () => {
    const r = runStep(STEP, {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: home,
      DOTS_DIR: dots,
      usage_profile: "desktop",
    });
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([`trust -q ${join(dots, "config")}`]);
  });
});
