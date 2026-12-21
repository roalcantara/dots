#!/usr/bin/env bun
// Subagents: config/mise/conf.d/agents.toml renders config/agents/agents/<name>.{toml,md} for each coding tool. The
// specs apply the real config in a throwaway home, so nothing of the machine's own setup is read or written.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const MISE = Bun.which("mise") ?? "mise";
const SOURCES = join(REPO, "config/agents/agents");
const TASK = (Bun.TOML.parse(readFileSync(join(REPO, "config/agents/tasks.toml"), "utf8")) as Record<string, { run: string }>)["agents:apply"]!.run;
const LISTED = (
  Bun.TOML.parse(readFileSync(join(REPO, "config/mise/conf.d/agents.toml"), "utf8")) as {
    bootstrap: { repeat: { agents: { for_each: string[] } } };
  }
).bootstrap.repeat.agents.for_each;

let home: string;
let dots: string;
const paths = (name: string) => ({
  claude: join(dots, `config/claude/agents/${name}.md`),
  opencode: join(dots, `config/opencode/agents/${name}.md`),
  codex: join(home, `.codex/agents/${name}.toml`),
});

function run(cmd: string[]) {
  const env = { HOME: home, PATH: `${dirname(MISE)}:/usr/bin:/bin`, MISE_YES: "1" };
  const p = Bun.spawnSync(cmd, { cwd: home, env, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

function frontmatter(file: string): { meta: Record<string, unknown>; body: string } {
  const [, yaml, body] = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/.exec(readFileSync(file, "utf8"))!;
  return { meta: Bun.YAML.parse(yaml!) as Record<string, unknown>, body: body! };
}

beforeAll(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), "agents-generated-")));
  dots = join(home, ".local/share/dots");
  cpSync(SOURCES, join(dots, "config/agents/agents"), { recursive: true });
  mkdirSync(join(dots, "config/claude/agents"), { recursive: true });
  mkdirSync(join(dots, "config/opencode/agents"), { recursive: true });
  const conf = join(home, ".config/mise/conf.d");
  mkdirSync(conf, { recursive: true });
  for (const f of ["agents.toml", "vars.yaml"]) cpSync(join(REPO, "config/mise/conf.d", f), join(conf, f));
  // Only the vars of bootstrap.toml: its directories and system files are not under test.
  const vars = /^\[vars\]\n(?:.+\n)+/m.exec(readFileSync(join(REPO, "config/mise/conf.d/bootstrap.toml"), "utf8"))![0];
  writeFileSync(join(conf, "bootstrap.toml"), vars);
  const r = run(["bash", "-c", TASK]);
  expect(r.code, r.out).toBe(0);
}, 60_000);
afterAll(() => rmSync(home, { recursive: true, force: true }));

describe("generated subagents", () => {
  it("lists every agent in config/agents/agents, each with settings and instructions", () => {
    const stems = (ext: string) => readdirSync(SOURCES).filter((f) => f.endsWith(ext)).map((f) => f.slice(0, -ext.length)).sort();
    expect([...LISTED].sort()).toEqual(stems(".toml"));
    expect(stems(".md")).toEqual(stems(".toml"));
    for (const name of LISTED) {
      expect(readFileSync(join(SOURCES, `${name}.md`), "utf8").trim().length, `${name}.md is empty`).toBeGreaterThan(100);
    }
  });

  for (const name of LISTED) {
    describe(name, () => {
      const source = Bun.TOML.parse(readFileSync(join(SOURCES, `${name}.toml`), "utf8")) as {
        description: string;
        claude: { tools: string; model?: string };
        opencode: { model?: string; permissions: unknown[] };
        codex?: { model?: string };
      };
      const instructions = readFileSync(join(SOURCES, `${name}.md`), "utf8");

      it("Claude Code: name, tools and model, with the instructions unchanged", () => {
        const { meta, body } = frontmatter(paths(name).claude);
        expect(meta).toEqual({ name, description: source.description, ...source.claude });
        expect(body).toBe(instructions);
      });

      it("OpenCode: a V2 subagent with its permissions in order", () => {
        const { meta, body } = frontmatter(paths(name).opencode);
        expect(meta).toEqual({ description: source.description, mode: "subagent", ...source.opencode });
        // OpenCode skips a file whose model is not provider/model.
        if (source.opencode.model) expect(source.opencode.model).toMatch(/^[^/#]+\/[^#]+(#[^#]+)?$/);
        expect(body).toBe(instructions);
      });

      it("Codex: valid TOML with the instructions unchanged", () => {
        expect(Bun.TOML.parse(readFileSync(paths(name).codex, "utf8"))).toEqual({
          name,
          description: source.description,
          ...source.codex,
          developer_instructions: instructions,
        });
      });
    });
  }

  it("renders the same every time, so mise reports no false change", () => {
    for (let i = 0; i < 5; i++) {
      const r = run([MISE, "bootstrap", "files", "status"]);
      expect(r.out).toContain("unchanged");
      expect(r.out).not.toMatch(/^(create|update)\b/m);
    }
  }, 60_000);

  it("removes a dropped agent's files, and never one written by hand", () => {
    const gone = paths("gone");
    for (const f of Object.values(gone)) writeFileSync(f, "---\n# Generated from config/agents/agents/gone.*: edit those\n---\n");
    const mine = paths("mine");
    for (const f of Object.values(mine)) writeFileSync(f, "---\nname: mine\n---\n");
    const r = run(["bash", "-c", TASK]);
    expect(r.code, r.out).toBe(0);
    expect(Object.values(gone).filter((f) => existsSync(f))).toEqual([]);
    expect(Object.values(mine).filter((f) => !existsSync(f))).toEqual([]);
    expect(existsSync(paths(LISTED[0]!).claude)).toBe(true);
  }, 60_000);

  it("keeps the generated files out of git", () => {
    for (const tool of ["claude", "opencode"]) {
      const p = Bun.spawnSync(["git", "check-ignore", "-q", `config/${tool}/agents/committer.md`], { cwd: REPO });
      expect(p.exitCode).toBe(0);
    }
  });
});
