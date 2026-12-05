#!/usr/bin/env bun
// The Karabiner fn layer (config/karabiner): rules generated from src/bindings.ts into the "dots" profile
// of karabiner.json, plus hotkeys.json for the kb Hotkeys command.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const DIR = join(REPO, "config/karabiner");
const HOTKEYS = join(REPO, "config/dots/hotkeys.json");
const json = (p: string) => JSON.parse(readFileSync(p, "utf8"));

type Manipulator = { from: { key_code: string; modifiers: { mandatory: string[] } }; to: Array<{ shell_command?: string; key_code?: string }> };
const profile = json(join(DIR, "karabiner.json")).profiles.find((p: { name: string }) => p.name === "dots");
type Rule = { description: string; manipulators: Manipulator[] };
const allRules: Rule[] = profile.complex_modifications.rules;
// The fn layer only: the Option-hold rule below is the one rule that needs no fn.
const manipulators: Manipulator[] = allRules.filter((r) => r.description.startsWith("fn layer:")).flatMap((r) => r.manipulators);
const combo = (m: Manipulator) => [m.from.key_code, ...[...m.from.modifiers.mandatory].sort()].join("+");
const find = (key: string, ...mods: string[]) =>
  manipulators.find((m) => combo(m) === [key, ...["fn", ...mods].sort()].join("+"));
const command = (key: string, ...mods: string[]) => find(key, ...mods)?.to[0]?.shell_command ?? "";

function check(dir?: string) {
  const env = dir
    ? { ...Bun.env, DOTS_KARABINER_DIR: dir, DOTS_HOTKEYS_JSON: join(dir, "hotkeys.json") }
    : { ...Bun.env };
  const r = Bun.spawnSync([process.execPath, join(DIR, "src/build.ts"), "--check"], {
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: r.exitCode, out: r.stdout.toString() + r.stderr.toString() };
}

// build.ts imports karabiner.ts; a fresh clone has no node_modules yet.
beforeAll(() => {
  Bun.spawnSync([process.execPath, "install", "--frozen-lockfile", "--cwd", DIR], { stdout: "ignore", stderr: "ignore" });
});

describe("karabiner Option hold", () => {
  type Hold = {
    from: { key_code: string };
    to: Array<{ key_code?: string }>;
    to_if_held_down?: Array<{ key_code?: string }>;
    conditions?: Array<{ type: string; bundle_identifiers?: string[] }>;
  };
  const hold = allRules.find((r) => r.description === "Option held: shell key hint") as unknown as { manipulators: Hold[] } | undefined;

  // A terminal tells zsh nothing about Option on its own; the held Option becomes F19, which zsh binds to its key hint
  // (config/zsh/opt/keybindings/keys-hint.zsh).
  it("holding Option alone shows the shell's key hint, only in the three terminals", () => {
    expect(hold).toBeDefined();
    expect(hold!.manipulators.map((m) => m.from.key_code).sort()).toEqual(["left_option", "right_option"]);
    for (const m of hold!.manipulators) {
      expect(m.to[0]?.key_code).toBe(m.from.key_code); // Option still works as Option
      const f19 = m.to_if_held_down?.find((e) => e.key_code === "f19") as { repeat?: boolean } | undefined;
      expect(f19).toBeDefined();
      // Sent once per hold: a repeating F19 would re-show the hint and restart its watcher many times a second.
      expect(f19?.repeat).toBe(false);
      const apps = (m.conditions ?? []).find((c) => c.type === "frontmost_application_if")?.bundle_identifiers ?? [];
      for (const id of ["ghostty", "superlogical", "VSCode"]) expect(apps.join(" ")).toContain(id);
    }
  });

  // Karabiner lets go of the `to` key when the held-down events fire, and pressing that same key again is undone too
  // (live trace: F19 still arrived without Option and the watcher saw it up at once, so the hint only blinked). The
  // other Option key goes down instead, before F19, and stays down until the hold ends.
  it("Option stays held while the hint is up", () => {
    const other: Record<string, string> = { left_option: "right_option", right_option: "left_option" };
    for (const m of hold!.manipulators) {
      const keys = (m.to_if_held_down ?? []).map((e) => e.key_code);
      expect(keys.indexOf(other[m.from.key_code])).toBeGreaterThanOrEqual(0);
      expect(keys.indexOf(other[m.from.key_code])).toBeLessThan(keys.indexOf("f19"));
    }
  });
});

describe("karabiner fn layer", () => {
  it("the dots profile is selected and uses an ANSI virtual keyboard", () => {
    expect(profile.selected).toBe(true);
    expect(profile.virtual_hid_keyboard.keyboard_type_v2).toBe("ansi");
  });

  it("every binding needs fn, and no two bindings share a combination", () => {
    expect(manipulators.length).toBeGreaterThan(50);
    for (const m of manipulators) expect(m.from.modifiers.mandatory).toContain("fn");
  });

  it("still works with Caps Lock on", () => {
    for (const m of manipulators) expect((m.from.modifiers as { optional?: string[] }).optional).toEqual(["caps_lock"]);
    expect(new Set(manipulators.map(combo)).size).toBe(manipulators.length);
  });

  it("fn + 1…0 focus s1…s10; with ⇧ they move the window, with ⇧⌥ without following", () => {
    const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];
    keys.forEach((key, i) => {
      expect(command(key)).toEndWith(`yb" space ${i + 1}`);
      expect(command(key, "shift")).toEndWith(`yb" move ${i + 1}`);
      expect(command(key, "shift", "option")).toEndWith(`yb" move ${i + 1} --stay`);
    });
  });

  it("fn + arrows focus, ⇧ swaps, ⌥↑/↓ page", () => {
    expect(command("left_arrow")).toEndWith('yb" focus west');
    expect(command("down_arrow", "shift")).toEndWith('yb" swap south');
    expect(find("up_arrow", "option")?.to).toEqual([{ key_code: "page_up" }]);
    expect(find("down_arrow", "option")?.to).toEqual([{ key_code: "page_down" }]);
  });

  it("runs yb from ~/.local/bin with Homebrew on PATH", () => {
    for (const m of manipulators.filter((x) => x.to[0]?.shell_command)) {
      expect(m.to[0]!.shell_command).toMatch(/^PATH=\/opt\/homebrew\/bin:\/usr\/bin:\/bin YB_KEY='fn [^']*' "\$HOME\/\.local\/bin\/yb" /);
    }
    expect(command("return_or_enter", "shift")).toEndWith('yb" browser');
    expect(command("return_or_enter", "shift", "option")).toEndWith('yb" browser --window');
    expect(command("return_or_enter")).toEndWith('yb" term');
    // the layout turns the way the arrow points; fn + r stays clockwise
    expect(command("right_arrow", "shift", "option")).toEndWith('yb" rotate cw');
    expect(command("left_arrow", "shift", "option")).toEndWith('yb" rotate ccw');
    // no stacking: stacked windows hid with no sign (yabai has no tab bar)
    for (const [key, ...mods] of [["g"], ["g", "option"], ["left_arrow", "option"], ["right_arrow", "option"], ["tab", "option"], ["tab", "shift", "option"], ["l", "option"]]) {
      expect(find(key!, ...mods)).toBeUndefined();
    }
    expect(command("l")).toEndWith('yb" layout');
    // one key per orientation instead of the fn + j toggle: | side by side, \\ one above the other
    expect(find("j")).toBeUndefined();
    expect(command("backslash", "shift")).toEndWith('yb" split vertical');
    expect(command("backslash")).toEndWith('yb" split horizontal');
    // removed: fn+⇧a (ChatGPT), fn+⇧d (Discord), fn+r (rotate; the ⌥⇧ arrows remain), fn+` and fn+⇧⌃←/→ (now [ and ])
    for (const [key, ...mods] of [["a", "shift"], ["d", "shift"], ["r"], ["grave_accent_and_tilde"], ["left_arrow", "shift", "control"], ["right_arrow", "shift", "control"]]) {
      expect(find(key!, ...mods)).toBeUndefined();
    }
    expect(command("g", "shift")).toEndWith(`yb" app Gemini`);
    expect(command("open_bracket")).toEndWith('yb" screen west');
    expect(command("close_bracket")).toEndWith('yb" screen east');
    expect(command("open_bracket", "shift")).toEndWith('yb" send-display west');
    expect(command("close_bracket", "shift")).toEndWith('yb" send-display east');
    // fn + ⌃ + arrow: the focused window and its neighbour, arranged the way the arrow points
    for (const [key, dir] of [["left_arrow", "left"], ["right_arrow", "right"], ["up_arrow", "up"], ["down_arrow", "down"]]) {
      expect(command(key!, "control")).toEndWith(`yb" arrange ${dir}`);
    }
    // the key's name reaches yb's trace (yb log)
    expect(command("1", "shift")).toContain("YB_KEY='fn ⇧ 1'");
  });

  it("writes one hotkey entry per binding", () => {
    const hotkeys = json(HOTKEYS);
    expect(hotkeys).toHaveLength(manipulators.length);
    expect(hotkeys).toContainEqual(expect.objectContaining({ keys: "fn ⇧ 1", label: "Move window to space 1", group: "Spaces" }));
  });

  describe("--check", () => {
    let t: string;
    beforeEach(() => {
      t = mkdtempSync(join(tmpdir(), "karabiner-check-"));
      cpSync(join(DIR, "karabiner.json"), join(t, "karabiner.json"));
      cpSync(HOTKEYS, join(t, "hotkeys.json"));
    });
    afterEach(() => rmSync(t, { recursive: true, force: true }));

    it("passes on the committed files", () => {
      expect(check().code).toBe(0);
    });

    it("fails when a committed rule differs from the bindings", () => {
      const k = json(join(t, "karabiner.json"));
      k.profiles[0].complex_modifications.rules[0].manipulators[0].to[0].shell_command = "true";
      writeFileSync(join(t, "karabiner.json"), JSON.stringify(k));
      const r = check(t);
      expect(r.code).toBe(1);
      expect(r.out).toContain("karabiner:build");
    });

    it("fails when hotkeys.json is stale", () => {
      writeFileSync(join(t, "hotkeys.json"), "[]");
      expect(check(t).code).toBe(1);
    });

    it("ignores what Karabiner's settings window adds", () => {
      const k = json(join(t, "karabiner.json"));
      k.profiles[0].devices = [{ identifiers: { is_keyboard: true }, ignore: false }];
      k.profiles.push({ name: "other", complex_modifications: { rules: [] } });
      writeFileSync(join(t, "karabiner.json"), JSON.stringify(k, null, 4));
      expect(check(t).code).toBe(0);
    });
  });
});

// docs/TILING.md's QUICK REFERENCE is the one list of shortcuts: every binding has exactly one row there.
// The kb Hotkeys command draws these (kb: specs/006-hotkey-pictures/spec.md); the kinds are the contract.
const KINDS = [
  "space", "send-to-space", "space-cycle", "focus", "swap", "screen", "send-screen", "close", "float", "zoom", "pin",
  "scratchpad", "resize", "split", "arrange", "layout", "balance", "rotate", "new-window",
];
// Each kind's parameters and their allowed values, as kb's parsePicture (packages/core/src/yabai/picture.ts)
// checks them: a picture kb would reject is dropped there without a word, so it is caught here instead.
const oneOf = (...values: unknown[]) => (v: unknown) => values.includes(v);
const space = (v: unknown) => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 10;
const bool = (v: unknown) => typeof v === "boolean";
const compass = oneOf("west", "east", "north", "south");
const PARAMS: Record<string, Record<string, (v: unknown) => boolean>> = {
  space: { n: space },
  "send-to-space": { n: space, stay: bool },
  "space-cycle": { dir: oneOf("next", "prev", "recent") },
  focus: { dir: compass },
  swap: { dir: compass },
  screen: { dir: oneOf("west", "east") },
  "send-screen": { dir: oneOf("west", "east") },
  close: {},
  float: {},
  zoom: { scope: oneOf("full", "parent") },
  pin: {},
  scratchpad: { send: bool },
  resize: { step: oneOf("w-", "w+", "h-", "h+") },
  split: { orientation: oneOf("vertical", "horizontal") },
  arrange: { dir: oneOf("left", "right", "up", "down") },
  layout: {},
  balance: {},
  rotate: { dir: oneOf("cw", "ccw") },
  "new-window": {},
};
const validPicture = ({ kind, ...params }: { kind: string } & Record<string, unknown>): boolean => {
  const rules = PARAMS[kind];
  if (!rules) return false;
  const names = Object.keys(params).sort();
  return names.join() === Object.keys(rules).sort().join() && names.every((n) => rules[n]!(params[n]));
};
type Entry = {
  keys: string;
  label: string;
  description?: string;
  picture?: { kind: string } & Record<string, unknown>;
  run?: { yb?: string[]; sends?: string };
};

describe("hotkeys.json for the kb Hotkeys command", () => {
  const hotkeys: Entry[] = json(HOTKEYS);
  const entry = (keys: string) => hotkeys.find((h) => h.keys === keys);

  it("every hotkey has a description", () => {
    for (const h of hotkeys) {
      expect(typeof h.description, h.keys).toBe("string");
      expect(h.description!.trim(), h.keys).not.toBe("");
      expect(h.description, h.keys).not.toBe(h.label);
    }
  });

  it("pictures use only the agreed kinds", () => {
    for (const h of hotkeys) if (h.picture) expect(KINDS, h.keys).toContain(h.picture.kind);
  });

  it("picture parameters match what kb accepts", () => {
    for (const h of hotkeys) if (h.picture) expect(validPicture(h.picture), `${h.keys} ${JSON.stringify(h.picture)}`).toBe(true);
  });

  it("the parameter check rejects what kb would drop", () => {
    expect(validPicture({ kind: "space", n: 11 })).toBe(false);
    expect(validPicture({ kind: "space", n: 1.5 })).toBe(false);
    expect(validPicture({ kind: "resize", step: "w" })).toBe(false);
    expect(validPicture({ kind: "screen", dir: "north" })).toBe(false);
    expect(validPicture({ kind: "send-to-space", n: 3 })).toBe(false);
    expect(validPicture({ kind: "close", extra: 1 })).toBe(false);
    expect(validPicture({ kind: "zoom", scope: "parent" })).toBe(true);
  });

  it("the families get the expected pictures", () => {
    expect(entry("fn 3")?.picture).toEqual({ kind: "space", n: 3 });
    expect(entry("fn ⇧ 3")?.picture).toEqual({ kind: "send-to-space", n: 3, stay: false });
    expect(entry("fn ⌥ ⇧ 3")?.picture).toEqual({ kind: "send-to-space", n: 3, stay: true });
    expect(entry("fn 0")?.picture).toEqual({ kind: "space", n: 10 });
    expect(entry("fn ⌃ ←")?.picture).toEqual({ kind: "arrange", dir: "left" });
    expect(entry("fn ⇧ \\")?.picture).toEqual({ kind: "split", orientation: "vertical" });
    expect(entry("fn →")?.picture).toEqual({ kind: "focus", dir: "east" });
    expect(entry("fn Return")?.picture).toEqual({ kind: "new-window" });
    expect(entry("fn K")?.picture).toBeUndefined();
    expect(entry("fn Esc")?.picture).toBeUndefined();
  });

  it("carries each binding's action", () => {
    expect(entry("fn ⇧ 7")?.run).toEqual({ yb: ["move", "7"] });
    expect(entry("fn ⌥ ⇧ 7")?.run).toEqual({ yb: ["move", "7", "--stay"] });
    for (const h of hotkeys) expect(h.run, h.keys).toBeDefined();
  });

  it("is no longer written under config/karabiner", () => {
    expect(existsSync(join(DIR, "hotkeys.json"))).toBe(false);
  });
});

describe("the QUICK REFERENCE in docs/TILING.md", () => {
  const doc = readFileSync(join(REPO, "docs/TILING.md"), "utf8");
  const section = doc.slice(doc.indexOf("## QUICK REFERENCE"), doc.indexOf("\n## ", doc.indexOf("## QUICK REFERENCE") + 1));
  const cells = section.split("\n").filter((l) => /^\|\s*\S+\s*\|/.test(l) && !/^\|\s*:?-/.test(l)).map((l) => l.split(/(?<!\\)\|/).map((c) => c.trim()));
  // "fn + ⌥ + ⇧ + w" → "fn ⌥ ⇧ W", the form hotkeys.json uses
  const keysOf = (shortcut: string) => shortcut.replaceAll("\\\\", "\\").split(" + ").map((k) => (/^[a-z]$/.test(k) ? k.toUpperCase() : k)).join(" ");
  const shortcuts = cells.slice(1).map((c) => keysOf(c[3] ?? ""));

  it("has one row for every binding in hotkeys.json", () => {
    const hotkeys: Array<{ keys: string }> = json(HOTKEYS);
    for (const { keys } of hotkeys) expect(shortcuts.filter((s) => s === keys)).toEqual([keys]);
  });

  it("has no shortcut twice", () => {
    expect(shortcuts.length).toBe(new Set(shortcuts).size);
  });
});
