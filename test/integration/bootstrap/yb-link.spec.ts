#!/usr/bin/env bun
// The yb-link step: links ~/.local/bin/yb (the path Karabiner, yabai, SwiftBar and Raycast call) to the yb the
// Brewfile builds with cargo, and never replaces a real file there.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stepsOf } from "./parts";
import { runStep } from "./step";

const REPO = join(import.meta.dir, "../../..");
const STEP = "yabai/yb-link.sh";

let t: string;
const exe = (path: string) => {
  writeFileSync(path, "#!/bin/sh\nexit 0\n");
  chmodSync(path, 0o755);
};
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "yb-link-"));
  mkdirSync(join(t, "cargo", "bin"), { recursive: true });
  mkdirSync(join(t, "bin"));
  // bootstrap_init's brew shellenv would otherwise put the Mac's real /opt/homebrew/bin first.
  exe(join(t, "bin", "brew"));
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

const link = () => join(t, ".local", "bin", "yb");
function step(env: Record<string, string>) {
  return runStep(STEP, { PATH: `/usr/bin:/bin:${join(t, "bin")}`, HOME: t, DOTS_UNAME: "Darwin", ...env });
}

describe("bootstrap yb-link", () => {
  it("is in the yabai part, before the scripting addition step that calls ~/.local/bin/yb", () => {
    expect(readFileSync(join(REPO, ".mise/tasks/bootstrap", STEP), "utf8")).toContain("$HOME/.local/bin/yb");
    const order = stepsOf("yabai");
    expect(order.indexOf("bootstrap:yabai:yb-link")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("bootstrap:yabai:yb-link")).toBeLessThan(order.indexOf("bootstrap:yabai:scripting-addition"));
  });

  it("links yb to $CARGO_HOME/bin/yb", () => {
    exe(join(t, "cargo", "bin", "yb"));
    const r = step({ CARGO_HOME: join(t, "cargo") });
    expect(r.code).toBe(0);
    expect(r.err).toBe("");
    expect(readlinkSync(link())).toBe(join(t, "cargo", "bin", "yb"));
  });

  it("falls back to ~/.cargo/bin without CARGO_HOME", () => {
    mkdirSync(join(t, ".cargo", "bin"), { recursive: true });
    exe(join(t, ".cargo", "bin", "yb"));
    step({});
    expect(readlinkSync(link())).toBe(join(t, ".cargo", "bin", "yb"));
  });

  it("replaces the link to the zsh script", () => {
    exe(join(t, "cargo", "bin", "yb"));
    mkdirSync(join(t, ".local", "bin"), { recursive: true });
    symlinkSync(join(t, "dots", "config", "bin", "yb"), link());
    step({ CARGO_HOME: join(t, "cargo") });
    expect(readlinkSync(link())).toBe(join(t, "cargo", "bin", "yb"));
  });

  it("never replaces a real file", () => {
    exe(join(t, "cargo", "bin", "yb"));
    mkdirSync(join(t, ".local", "bin"), { recursive: true });
    exe(link());
    step({ CARGO_HOME: join(t, "cargo") });
    expect(lstatSync(link()).isSymbolicLink()).toBe(false);
  });

  it("leaves no link and does not fail without an installed yb", () => {
    expect(step({ CARGO_HOME: join(t, "cargo") }).code).toBe(0);
    expect(existsSync(link())).toBe(false);
  });

  it("does nothing off macOS", () => {
    exe(join(t, "cargo", "bin", "yb"));
    const r = step({ CARGO_HOME: join(t, "cargo"), DOTS_UNAME: "Linux" });
    expect(r.code).toBe(0);
    expect(existsSync(link())).toBe(false);
  });
});
