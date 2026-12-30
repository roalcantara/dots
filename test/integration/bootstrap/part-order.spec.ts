#!/usr/bin/env bun
// Concatenating the parts' steps (vars.dots_setup_parts) in table order, then the Brewfile reminder, gives the
// exact bootstrap step order from the baseline (with bootstrap:zsh:warm-caches moved after bootstrap:git:hooks).
import { describe, expect, it } from "bun:test";
import { parts } from "./parts";

const PART_ORDER = [
  "apt",
  "omarchy",
  "age",
  "ssh-layout",
  "brew",
  "yabai",
  // app-files before history: history rejects the incoming setup while a dotfile source (~/.agents/commands) is missing.
  "app-files",
  "history",
  "vscode",
  "bat",
  "lig",
  "macos",
  "swiftbar",
  "trust",
  "git",
  "shell",
  "bin",
  "docker",
  "secrets",
  "tiling",
  "ai",
  "nvim",
];

// The baseline order captured from bootstrap:hook:{post-packages,pre-dotfiles,post-dotfiles,post-defaults,final},
// with bootstrap:zsh:warm-caches moved right after bootstrap:git:hooks per the approved design.
const EXPECTED_STEPS = [
  "bootstrap:apt:noninteractive",
  "bootstrap:omarchy:update",
  "bootstrap:age:key",
  "bootstrap:ssh:layout",
  "bootstrap:brew:install",
  "bootstrap:brew:config-link",
  "bootstrap:brew:bundle",
  "bootstrap:yabai:yb-link",
  "bootstrap:yabai:scripting-addition",
  "bootstrap:dotfiles:move-aside",
  "bootstrap:history:restore",
  "bootstrap:vscode:install",
  "bootstrap:vscode:settings-sync",
  "bootstrap:bat:cache",
  "bootstrap:lig:zsh",
  "bootstrap:macos:activate",
  "bootstrap:macos:swiftbar",
  "bootstrap:mise:trust",
  "bootstrap:git:filters",
  "bootstrap:git:home-config",
  "bootstrap:git:hooks",
  "bootstrap:zsh:warm-caches",
  "bootstrap:bin:deps",
  "bootstrap:docker:group",
  "bootstrap:gopass:store",
  "bootstrap:gopass:keyring",
  "bootstrap:gopass:pass-link",
  "bootstrap:ssh:keychain",
  "bootstrap:ssh:agent",
  "bootstrap:tiling:checks",
  "bootstrap:borders:build",
  "bootstrap:omlx:models",
  "bootstrap:nvim:providers",
  "bootstrap:nvim:plugins",
  "bootstrap:brew:remind",
];

describe("dots setup part order", () => {
  it("concatenating the parts' steps in table order, then the reminder, gives the baseline order", () => {
    expect(parts().map((p) => p.name)).toEqual(PART_ORDER);
    expect([...parts().flatMap((p) => p.steps), "bootstrap:brew:remind"]).toEqual(EXPECTED_STEPS);
  });
});
