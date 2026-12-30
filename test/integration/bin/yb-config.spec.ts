#!/usr/bin/env bun
// dots' yb wiring matches yb (github.com/roalcantara/yb), whose behaviour tests live in that repository: yb draws
// the focused window's outline with bordersrc's colours, and yabairc re-checks it on every space change.
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { repoRoot } from "./support/paths";

const read = (rel: string) => readFileSync(join(repoRoot, rel), "utf8");
// yb's hidden colour (border_colour in yb-core), shown while the focused window is in native fullscreen.
const HIDDEN = "0x00000000";

describe("yb's config in dots", () => {
  it("hides it with the transparent colour bordersrc gives unfocused windows", () => {
    expect(read("config/borders/bordersrc")).toContain(`inactive_color=${HIDDEN}`);
  });

  it("re-checks on every space change (entering fullscreen moves the window to its own space)", () => {
    expect(read("config/yabai/yabairc")).toMatch(
      /event=space_changed label=border_space_changed action="\$HOME\/\.local\/bin\/yb border"/,
    );
  });

  it("uses the same normal colour as config/borders/bordersrc", () => {
    expect(read("config/borders/bordersrc")).toContain('active_color="gradient(top_left=0xee33ccff,bottom_right=0xee00ff99)"');
  });
});
