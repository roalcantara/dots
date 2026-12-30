#!/usr/bin/env bun
// Linux system packages in system.toml are limited to Linux (so macOS never picks brew) and unprefixed (so mise picks the distro's manager).
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const SYSTEM_TOML = join(REPO, "config/mise/conf.d/system.toml");

type PackageSpec = string | { os?: string | string[]; env?: string | string[]; names?: Record<string, string> };

function packages(): Record<string, PackageSpec> {
  const parsed = Bun.TOML.parse(readFileSync(SYSTEM_TOML, "utf8")) as {
    bootstrap?: { packages?: Record<string, PackageSpec> };
  };
  return parsed.bootstrap?.packages ?? {};
}

describe("bootstrap system packages", () => {
  it("limits every system package to Linux", () => {
    const pkgs = packages();
    const entries = Object.entries(pkgs);
    expect(entries.length).toBeGreaterThan(0);
    for (const [name, spec] of entries) {
      const os = typeof spec === "object" && spec !== null ? spec.os : undefined;
      const isLinuxOnly = os === "linux" || (Array.isArray(os) && os.length > 0 && os.every((o) => o === "linux"));
      expect(isLinuxOnly, `${name} must set os = "linux"`).toBe(true);
    }
  });

  it("lets mise pick the manager", () => {
    const pkgs = packages();
    const entries = Object.entries(pkgs);
    expect(entries.length).toBeGreaterThan(0);
    for (const key of Object.keys(pkgs)) {
      expect(key, `${key} must not hardcode a package manager prefix`).not.toContain(":");
    }
  });
});
