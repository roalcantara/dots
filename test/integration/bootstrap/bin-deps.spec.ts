#!/usr/bin/env bun
// The bin:deps bootstrap step installs config/bin's Bun dependencies on desktops and skips containers.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

let t: string;
let bin: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "bin-deps-"));
  bin = join(t, "bin");
  mkdirSync(bin);
  // bootstrap_init's brew shellenv would otherwise put the Mac's real /opt/homebrew/bin first.
  writeFileSync(join(bin, "brew"), "#!/bin/sh\nexit 0\n");
  chmodSync(join(bin, "brew"), 0o755);
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

const stub = (name: string, body = "") => {
  writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${t}/${name}.log"\n${body}`);
  chmodSync(join(bin, name), 0o755);
};

const log = (name: string) => (existsSync(join(t, `${name}.log`)) ? readFileSync(join(t, `${name}.log`), "utf8") : "");

const run = (extra: Record<string, string> = {}) =>
  runStep("bin/deps.sh", {
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: t,
    DOTS_DIR: t,
    ...extra,
  });

describe("bin/deps.sh", () => {
  it("runs mise -C config/bin run deps on desktop", () => {
    stub("mise");
    const r = run({ usage_profile: "desktop" });
    expect(r.code).toBe(0);
    expect(log("mise").trim()).toBe(`-C ${t}/config/bin run deps`);
  });

  it("skips under container profile", () => {
    stub("mise");
    const r = run({ usage_profile: "container" });
    expect(r.code).toBe(0);
    expect(log("mise")).toBe("");
  });

  it("warns and continues on failure unless DOTS_STRICT is set", () => {
    stub("mise", "exit 1\n");
    const soft = run({ usage_profile: "desktop", CI: "", DOTS_STRICT: "" });
    expect(soft.code).toBe(0);
    expect(soft.err).toContain("bootstrap: bin:deps failed, continuing");

    const strict = run({ usage_profile: "desktop", DOTS_STRICT: "1" });
    expect(strict.code).toBe(1);
  });
});
