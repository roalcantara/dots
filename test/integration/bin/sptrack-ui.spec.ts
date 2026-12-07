#!/usr/bin/env bun
import { afterEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MissingFont, fontFiles, iconPath } from "../../../config/bin/src/sptrack/assets";
import { binRoot } from "./support/paths";

const temps: string[] = [];

function temp(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length > 0) rmSync(temps.pop() as string, { recursive: true, force: true });
});

describe("assets", () => {
  it("resolves filled and outlined Material Symbols paths that differ", () => {
    const filled = iconPath("check_circle", 1);
    const outlined = iconPath("check_circle", 0);
    expect(filled).toMatch(/^m/i);
    expect(outlined).toMatch(/^m/i);
    expect(filled).not.toBe(outlined);
  });

  it("resolves mdi_* paths regardless of fill", () => {
    const a = iconPath("mdi_source_branch", 0);
    const b = iconPath("mdi_source_branch", 1);
    expect(a.length).toBeGreaterThan(0);
    expect(a).toBe(b);
  });

  it("resolves every icon and fill variant the prototype uses", () => {
    const dualFill = [
      "architecture",
      "check_circle",
      "edit_note",
      "error",
      "fact_check",
      "pause_circle",
      "play_arrow",
      "progress_activity",
      "radio_button_unchecked",
      "replay",
      "stop_circle",
      "verified",
      "warning",
    ];
    for (const name of dualFill) {
      expect(iconPath(name, 0).length, `${name}_0`).toBeGreaterThan(0);
      expect(iconPath(name, 1).length, `${name}_1`).toBeGreaterThan(0);
    }
    expect(iconPath("checklist", 0).length).toBeGreaterThan(0);
    expect(iconPath("mdi_source_branch", 0).length).toBeGreaterThan(0);
  });

  it("throws MissingFont naming the missing Cascadia font in an empty home", () => {
    const home = temp("sptrack-empty-home-");
    let caught: unknown;
    try {
      fontFiles(home);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(MissingFont);
    const missing = caught as MissingFont;
    expect(missing.file.endsWith("CaskaydiaMonoNerdFont-Regular.ttf")).toBe(true);
    expect(missing.message).toContain(missing.file);
  });

  it("returns Inter assets followed by the three Cascadia fonts when installed", () => {
    const home = temp("sptrack-fonts-home-");
    const fontsDir = join(home, "Library", "Fonts");
    mkdirSync(fontsDir, { recursive: true });
    for (const weight of ["Regular", "SemiBold", "Bold"]) {
      writeFileSync(join(fontsDir, `CaskaydiaMonoNerdFont-${weight}.ttf`), "");
    }
    const files = fontFiles(home);
    expect(files).toHaveLength(6);
    expect(files.map((f) => f.split("/").pop())).toEqual([
      "Inter-Regular.ttf",
      "Inter-SemiBold.ttf",
      "Inter-Bold.ttf",
      "CaskaydiaMonoNerdFont-Regular.ttf",
      "CaskaydiaMonoNerdFont-SemiBold.ttf",
      "CaskaydiaMonoNerdFont-Bold.ttf",
    ]);
    for (const file of files) expect(existsSync(file)).toBe(true);
  });

  it("resolves @resvg/resvg-js and fontkit from config/bin/src/sptrack", async () => {
    const sptrackDir = join(binRoot, "src", "sptrack");
    const resvg = await import(Bun.resolveSync("@resvg/resvg-js", sptrackDir));
    const fontkit = await import(Bun.resolveSync("fontkit", sptrackDir));
    expect(typeof resvg.Resvg).toBe("function");
    expect(typeof fontkit.openSync).toBe("function");
  });
});
