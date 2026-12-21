#!/usr/bin/env bun
// ~/.agents/commands is a real folder that gathers commands from several repos: mise links each file of
// config/agents/commands into it (symlink-each), and the tiling step adds the kb repo's commands as `kb`. No symlink
// inside the repo may point outside it: git cannot stage paths beyond one, which breaks OpenCode's snapshots.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { runStep } from "./step";

const REPO = join(import.meta.dir, "../../..");
const MOVE = "dotfiles/move-aside.sh";

type Entry = { source?: string; mode?: string };
const dotfiles = () =>
  Bun.TOML.parse(readFileSync(join(REPO, "config/mise/conf.d/dotfiles.toml"), "utf8")) as {
    dotfiles: Record<string, Entry>;
  };

function symlinksUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    if (st.isSymbolicLink()) out.push(p);
    else if (st.isDirectory()) out.push(...symlinksUnder(p));
  }
  return out;
}

describe("agent commands layout", () => {
  it("no symlink under config/agents/commands points outside the repo", () => {
    const root = realpathSync(REPO);
    const outside = symlinksUnder(join(REPO, "config/agents/commands")).filter((p) => {
      const target = resolve(realpathSync(dirname(p)), readlinkSync(p));
      return relative(root, target).startsWith("..");
    });
    expect(outside).toEqual([]);
  });

  it("every command's frontmatter is valid YAML (OpenCode skips the file otherwise)", () => {
    const dir = join(REPO, "config/agents/commands");
    const invalid = (readdirSync(dir, { recursive: true }) as string[])
      .filter((f) => f.endsWith(".md"))
      .filter((f) => {
        const yaml = /^---\n([\s\S]*?)\n---/.exec(readFileSync(join(dir, f), "utf8"))?.[1];
        if (yaml === undefined) return false;
        try {
          Bun.YAML.parse(yaml);
          return false;
        } catch {
          return true;
        }
      });
    expect(invalid).toEqual([]);
  });

  it("mise links each command into a real ~/.agents/commands, and the other tools read that folder", () => {
    const cfg = dotfiles();
    expect(cfg.dotfiles["~/.agents/commands"]).toMatchObject({
      source: "~/.local/share/dots/config/agents/commands",
      mode: "symlink-each",
    });
    expect(cfg.dotfiles["~/.claude/commands"]?.source).toBe("~/.agents/commands");
    // Resolve the link from where bootstrap checks the repo out, so a wrong number of ".." fails.
    const link = readlinkSync(join(REPO, "config/opencode/commands"));
    expect(resolve("/home/me/.local/share/dots/config/opencode", link)).toBe("/home/me/.agents/commands");
  });
});

describe("pre-dotfiles hook: legacy ~/.agents/commands link", () => {
  let t: string;
  beforeEach(() => {
    t = mkdtempSync(join(tmpdir(), "agents-commands-"));
    mkdirSync(join(t, ".agents"));
  });
  afterEach(() => rmSync(t, { recursive: true, force: true }));

  const step = (os = "Darwin") =>
    runStep(MOVE, {
      PATH: "/usr/bin:/bin",
      HOME: t,
      DOTS_UNAME: os,
      DOTS_VSCODE_USER: join(t, "Code", "User"),
    });

  for (const os of ["Darwin", "Linux"]) {
    it(`replaces the old whole-folder link with a real folder, never touching its target (${os})`, () => {
      const src = join(t, "repo-commands");
      mkdirSync(src);
      writeFileSync(join(src, "done.md"), "x\n");
      symlinkSync(src, join(t, ".agents/commands"));
      const r = step(os);
      expect(r.code).toBe(0);
      expect(lstatSync(join(t, ".agents/commands")).isDirectory()).toBe(true);
      expect(readdirSync(join(t, ".agents/commands"))).toEqual([]);
      expect(readdirSync(src)).toEqual(["done.md"]);
      expect(r.err).toContain("~/.agents/commands");
    });
  }

  it("creates the folder on a fresh machine, so ~/.claude/commands has a source", () => {
    const r = step("Linux");
    expect(r.code).toBe(0);
    expect(lstatSync(join(t, ".agents/commands")).isDirectory()).toBe(true);
    expect(r.err).toBe("");
  });

  it("leaves a real folder and its links alone, quietly", () => {
    mkdirSync(join(t, ".agents/commands"));
    symlinkSync(join(t, "elsewhere"), join(t, ".agents/commands/kb"));
    const r = step();
    expect(r.code).toBe(0);
    expect(lstatSync(join(t, ".agents/commands")).isDirectory()).toBe(true);
    expect(lstatSync(join(t, ".agents/commands/kb")).isSymbolicLink()).toBe(true);
    expect(r.err).not.toContain("agents/commands");
  });
});
