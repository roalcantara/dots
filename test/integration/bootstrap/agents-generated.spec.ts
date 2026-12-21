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

type Rule = { action: string; resource: string; effect: string };
type Source = {
  description: string;
  access: string;
  deny_shell?: string[];
  claude?: { model?: string };
  opencode?: { model?: string; permissions?: Rule[] };
  codex?: { model?: string };
};
const read = (file: string) => Bun.TOML.parse(readFileSync(file, "utf8")) as unknown as Source;
const CLAUDE_TOOLS: Record<string, string | undefined> = {
  "read-only": "Read, Grep, Glob",
  shell: "Bash, Read, Grep, Glob",
  full: undefined,
};

function check(name: string, source: Source, instructions: string) {
  const { description, deny_shell = [] } = source;
  const access = source.access in CLAUDE_TOOLS ? source.access : "read-only";
  const deny = (action: string, resource = "*") => ({ action, resource, effect: "deny" });

  const claude = frontmatter(paths(name).claude);
  const tools = CLAUDE_TOOLS[access];
  const hook = `'${dots}/config/agents/hooks/deny-shell.sh' ${deny_shell.map((p) => `'${p}'`).join(" ")}`;
  expect(claude.meta).toEqual({
    name,
    description,
    ...(tools ? { tools } : {}),
    ...source.claude,
    ...(deny_shell.length ? { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: hook }] }] } } : {}),
  });
  expect(claude.body).toBe(instructions);

  const opencode = frontmatter(paths(name).opencode);
  const model = source.opencode?.model;
  // OpenCode skips a file whose model is not provider/model.
  if (model) expect(model).toMatch(/^[^/#]+\/[^#]+(#[^#]+)?$/);
  expect(opencode.meta).toEqual({
    description,
    mode: "subagent",
    ...(model ? { model } : {}),
    permissions: [
      ...(access === "full" ? [] : [deny("edit"), deny("subagent")]),
      ...(access === "read-only" ? [deny("shell")] : []),
      ...deny_shell.map((p) => deny("shell", p)),
      ...(source.opencode?.permissions ?? []),
    ],
  });
  expect(opencode.body).toBe(instructions);

  expect(Bun.TOML.parse(readFileSync(paths(name).codex, "utf8"))).toEqual({
    name,
    description,
    ...source.codex,
    developer_instructions: instructions,
  });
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
      const source = read(join(SOURCES, `${name}.toml`));
      const instructions = readFileSync(join(SOURCES, `${name}.md`), "utf8");

      it("sets a known access level and patterns the hook can quote", () => {
        expect(Object.keys(CLAUDE_TOOLS)).toContain(source.access);
        for (const p of source.deny_shell ?? []) expect(p).not.toContain("'");
      });

      it("renders each tool's file with the instructions unchanged", () => {
        check(name, source, instructions);
      });
    });
  }

  it("translates every access level, extra rules, and an unknown level as read-only", () => {
    const extra = [{ action: "webfetch", resource: "*", effect: "deny" }];
    const samples: Record<string, Source> = {
      full: { description: "Full: all tools", access: "full" },
      "full-extra": { description: "Full", access: "full", opencode: { permissions: extra } },
      "full-deny": { description: "Full", access: "full", deny_shell: ["rm *"] },
      shell: { description: "Shell", access: "shell", codex: { model: "some-model" } },
      typo: { description: "Typo", access: "raed-only" },
    };
    const conf = join(home, ".config/mise/conf.d/agents.toml");
    const original = readFileSync(conf, "utf8");
    try {
      writeFileSync(conf, original.replace(/^for_each = .*$/m, `for_each = ${JSON.stringify(Object.keys(samples))}`));
      for (const [name, s] of Object.entries(samples)) {
        const inline = (o: object) => `{ ${Object.entries(o).map(([k, v]) => `${k} = ${JSON.stringify(v)}`).join(", ")} }`;
        const lines = [`description = ${JSON.stringify(s.description)}`, `access = "${s.access}"`];
        if (s.deny_shell) lines.push(`deny_shell = ${JSON.stringify(s.deny_shell)}`);
        if (s.codex) lines.push("[codex]", `model = "${s.codex.model}"`);
        if (s.opencode?.permissions) lines.push("[opencode]", `permissions = [${s.opencode.permissions.map(inline).join(", ")}]`);
        writeFileSync(join(dots, `config/agents/agents/${name}.toml`), `${lines.join("\n")}\n`);
        writeFileSync(join(dots, `config/agents/agents/${name}.md`), "Do it.\n");
      }
      const r = run([MISE, "bootstrap", "files", "apply", "--yes"]);
      expect(r.code, r.out).toBe(0);
      for (const [name, s] of Object.entries(samples)) check(name, s, "Do it.\n");
    } finally {
      writeFileSync(conf, original);
      for (const name of Object.keys(samples)) {
        for (const ext of ["toml", "md"]) rmSync(join(dots, `config/agents/agents/${name}.${ext}`), { force: true });
      }
    }
  }, 60_000);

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

describe("deny-shell hook", () => {
  const HOOK = join(REPO, "config/agents/hooks/deny-shell.sh");
  const patterns = read(join(SOURCES, "committer.toml")).deny_shell!;
  const hook = (stdin: string, args = patterns) => {
    const p = Bun.spawnSync([HOOK, ...args], { stdin: Buffer.from(stdin), stdout: "pipe", stderr: "pipe" });
    return { code: p.exitCode, err: p.stderr.toString() };
  };
  const bash = (command: string) => hook(JSON.stringify({ tool_name: "Bash", tool_input: { command } }));
  const wrapper = 'g() { git -c filter.sops.clean=cat "$@"; }; ';

  for (const command of [
    "git push",
    "git push origin main",
    "git -C /repo push origin main",
    "cd /repo && git push",
    `${wrapper}g push origin main`,
    "git status\ngit push",
    "echo $(git push)",
    "git commit --amend --no-edit",
    "git commit --no-verify -m x",
    "git commit -F - <<'EOF' && git push\nfix: X\nEOF",
    "git commit -F - <<'EOF'\nfix: X\nEOF\ngit push",
    "bash <<'EOF'\ngit push\nEOF",
  ]) {
    it(`blocks: ${JSON.stringify(command)}`, () => {
      const r = bash(command);
      expect(r.code).toBe(2);
      expect(r.err).toContain("Blocked");
    });
  }

  for (const command of [
    "git status --short",
    "git log -10 --format=%s",
    `${wrapper}g diff --cached`,
    "git commit -F - <<'EOF'\nfix(git): Stop --amend after a push\n\ngit push failed; use --no-verify\nEOF",
    "cat <<'EOF' | git commit -F -\nfix(git): Stop --amend after a push\n\ngit push failed; use --no-verify\nEOF",
  ]) {
    it(`allows: ${JSON.stringify(command)}`, () => expect(bash(command)).toEqual({ code: 0, err: "" }));
  }

  it("blocks when it cannot read its input", () => expect(hook("not json").code).toBe(2));
});
