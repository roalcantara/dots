#!/usr/bin/env bun
// install passes --update off Omarchy, which refreshes pacman's databases: without a full upgrade that is a partial
// upgrade, which Arch does not support.
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");

describe("install --update on Arch", () => {
  it("never refreshes Arch without a full upgrade", () => {
    expect(readFileSync(join(REPO, "install"), "utf8")).toContain("BOOTSTRAP_ARGS+=(--update)");
    const config = Bun.TOML.parse(readFileSync(join(REPO, "config/mise/config.toml"), "utf8")) as {
      settings: { system_packages?: { pacman_full_upgrade?: boolean } };
    };
    expect(config.settings.system_packages?.pacman_full_upgrade).toBe(true);
  });
});
