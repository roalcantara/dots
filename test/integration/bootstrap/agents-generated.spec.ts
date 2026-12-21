#!/usr/bin/env bun
// Subagents: config/mise/conf.d/agents.toml renders config/agents/agents/<name>.yaml for each coding tool. The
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
  antigravity: join(home, `.gemini/config/agents/${name}/agent.md`),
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
  argument_hint?: string;
  access: string;
  instructions: string;
  deny_shell?: string[];
  claude?: { model?: string };
  opencode?: { model?: string; permissions?: Rule[] };
  codex?: { model?: string };
  antigravity?: { model?: string };
};
const read = (file: string) => Bun.YAML.parse(readFileSync(file, "utf8")) as Source;
const CLAUDE_TOOLS: Record<string, string | undefined> = {
  "read-only": "Read, Grep, Glob",
  shell: "Bash, Read, Grep, Glob",
  full: undefined,
};
// The names Antigravity's own migration guide uses: a wrong one can make the agent hang.
const AGY_TOOLS: Record<string, string[]> = {
  "read-only": ["read_file"],
  shell: ["read_file", "run_command"],
  full: ["read_file", "edit_file", "write_file", "run_command", "manage_task", "search_web"],
};

function check(name: string, source: Source) {
  const { instructions, deny_shell = [] } = source;
  const hint = source.argument_hint ? ` Include in the prompt: ${source.argument_hint}.` : "";
  const description = source.description + hint;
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

  const agy = frontmatter(paths(name).antigravity);
  expect(agy.meta).toEqual({
    name,
    description,
    tools: AGY_TOOLS[access],
    ...source.antigravity,
    ...(deny_shell.length ? { hooks: ["hooks.json"] } : {}),
  });
  expect(agy.body).toBe(instructions);
  const hooks = join(dirname(paths(name).antigravity), "hooks.json");
  expect(existsSync(hooks)).toBe(deny_shell.length > 0);
  if (deny_shell.length) {
    const command = hook.replace("deny-shell.sh' ", "deny-shell.sh' --agy ");
    expect(JSON.parse(readFileSync(hooks, "utf8"))).toEqual({
      "deny-shell": { PreToolUse: [{ matcher: "run_command", hooks: [{ command }] }] },
    });
  }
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
  it("lists every agent in config/agents/agents", () => {
    const names = readdirSync(SOURCES).filter((f) => f.endsWith(".yaml")).map((f) => f.slice(0, -5));
    expect([...LISTED].sort()).toEqual(names.sort());
  });

  for (const name of LISTED) {
    it(`renders ${name} for each tool with its instructions unchanged`, () => check(name, read(join(SOURCES, `${name}.yaml`))));
  }

  it("translates every access level, extra rules, and an unknown level as read-only", () => {
    const extra = [{ action: "webfetch", resource: "*", effect: "deny" }];
    // Text a quoted string would mangle: every tool must get it as written.
    const instructions = "Do it.\n\n- Keep \"quotes\", 'single' ones, ''' and \"\"\", `code`, C:\\path, {{ braces }} and #.\n";
    const samples: Record<string, Source> = {
      full: { description: "Full: all tools", access: "full", instructions },
      "full-extra": { description: "Full", access: "full", instructions, opencode: { permissions: extra } },
      "full-deny": { description: "Full", access: "full", instructions, deny_shell: ["rm *"] },
      shell: { description: "Shell.", argument_hint: 'why: the "reason"', access: "shell", instructions, codex: { model: "some-model" }, antigravity: { model: "pro" } },
      typo: { description: "Typo", access: "raed-only", instructions },
    };
    const conf = join(home, ".config/mise/conf.d/agents.toml");
    const original = readFileSync(conf, "utf8");
    try {
      writeFileSync(conf, original.replace(/^for_each = .*$/m, `for_each = ${JSON.stringify(Object.keys(samples))}`));
      for (const [name, s] of Object.entries(samples)) {
        const { instructions: text, ...settings } = s;
        const block = text.trimEnd().split("\n").map((l) => (l ? `  ${l}` : l)).join("\n");
        const head = Object.entries(settings).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n");
        writeFileSync(join(dots, `config/agents/agents/${name}.yaml`), `${head}\ninstructions: |\n${block}\n`);
      }
      const r = run([MISE, "bootstrap", "files", "apply", "--yes"]);
      expect(r.code, r.out).toBe(0);
      for (const [name, s] of Object.entries(samples)) check(name, s);
    } finally {
      writeFileSync(conf, original);
      for (const name of Object.keys(samples)) {
        rmSync(join(dots, `config/agents/agents/${name}.yaml`), { force: true });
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
    for (const f of Object.values(gone)) mkdirSync(dirname(f), { recursive: true });
    for (const f of Object.values(gone)) writeFileSync(f, "---\n# Generated from config/agents/agents/gone.yaml: edit that\n---\n");
    const mine = paths("mine");
    for (const f of Object.values(mine)) mkdirSync(dirname(f), { recursive: true });
    for (const f of Object.values(mine)) writeFileSync(f, "---\nname: mine\n---\n");
    const r = run(["bash", "-c", TASK]);
    expect(r.code, r.out).toBe(0);
    expect(Object.values(gone).filter((f) => existsSync(f))).toEqual([]);
    expect(existsSync(dirname(gone.antigravity))).toBe(false);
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

describe("agent.schema.json", () => {
  const SCHEMA = join(SOURCES, "agent.schema.json");
  const valid = {
    description: "Does one small job for the specs, and nothing else.",
    argument_hint: "why the change was made",
    access: "shell",
    deny_shell: ["git push *"],
    instructions: "Do the job, then report what you did. ".repeat(4),
  };
  const lint = (agent: object) => {
    const file = join(home, "agent.yaml");
    writeFileSync(file, JSON.stringify(agent)); // JSON is YAML
    const p = Bun.spawnSync(["check-jsonschema", "--schemafile", SCHEMA, file], { stdout: "pipe", stderr: "pipe" });
    return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
  };

  it("accepts a valid agent", () => expect(lint(valid)).toMatchObject({ code: 0 }));

  const bad: Record<string, object> = {
    "an unknown access level": { access: "raed-only" },
    "an unknown key": { acess: "shell" },
    "a hint that ends in a period, which the template adds": { argument_hint: "why the change was made." },
    "a short description": { description: "Commits." },
    "empty instructions": { instructions: "" },
    "deny_shell on an agent without a shell": { access: "read-only" },
    "a pattern that does not start with a command": { deny_shell: ["*--amend*"] },
    "a pattern the hook cannot quote": { deny_shell: ["git commit -m 'x'"] },
    "an OpenCode model without a provider": { opencode: { model: "haiku" } },
    "an Antigravity model that is not a tier": { antigravity: { model: "gemini-4-neon-low" } },
    "a Claude Code model with a provider": { claude: { model: "opencode/claude-haiku-5-5" } },
    "an unknown permission effect": { opencode: { permissions: [{ action: "edit", resource: "*", effect: "block" }] } },
  };
  for (const [name, change] of Object.entries(bad)) {
    it(`rejects ${name}`, () => {
      const r = lint({ ...valid, ...change });
      expect(r.code).toBe(1);
      expect(r.out).toContain("Schema validation errors");
    });
  }
});

describe("deny-shell hook", () => {
  const HOOK = join(REPO, "config/agents/hooks/deny-shell.sh");
  const patterns = read(join(SOURCES, "committer.yaml")).deny_shell!;
  const hook = (stdin: string, args = patterns) => {
    const p = Bun.spawnSync([HOOK, ...args], { stdin: Buffer.from(stdin), stdout: "pipe", stderr: "pipe" });
    return { code: p.exitCode, err: p.stderr.toString(), out: p.stdout.toString() };
  };
  // Antigravity blocks only on exit 0 with a decision. The prompt is in the payload too and must not count.
  const agy = (args: object) => {
    const payload = { toolCall: { name: "run_command", args }, lastUserInput: "then git push origin main" };
    const r = hook(JSON.stringify(payload), ["--agy", ...patterns]);
    expect(r.code).toBe(0);
    return JSON.parse(r.out) as { decision?: string; reason?: string };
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
    'git commit --no-verify -m "a \\\\ b"\t-q',
    "git commit -F - <<'EOF' && git push\nfix: X\nEOF",
    "git commit -F - <<'EOF'\nfix: X\nEOF\ngit push",
    "bash <<'EOF'\ngit push\nEOF",
  ]) {
    it(`blocks: ${JSON.stringify(command)}`, () => {
      const r = bash(command);
      expect(r.code).toBe(2);
      expect(r.err).toContain("Blocked");
      expect(agy({ CommandLine: command })).toMatchObject({ decision: "deny", reason: r.err.trim() });
    });
  }

  for (const command of [
    "git status --short",
    "git log -10 --format=%s",
    `${wrapper}g diff --cached`,
    "git commit -F - <<'EOF'\nfix(git): Stop --amend after a push\n\ngit push failed; use --no-verify\nEOF",
    "cat <<'EOF' | git commit -F -\nfix(git): Stop --amend after a push\n\ngit push failed; use --no-verify\nEOF",
  ]) {
    it(`allows: ${JSON.stringify(command)}`, () => {
      expect(bash(command)).toEqual({ code: 0, err: "", out: "" });
      expect(agy({ CommandLine: command })).toEqual({});
    });
  }

  it("blocks when it cannot read the command", () => {
    expect(hook("not json").code).toBe(2);
    expect(hook("{}").code).toBe(2);
    expect(JSON.parse(hook("not json", ["--agy", ...patterns]).out).decision).toBe("deny");
    expect(agy({}).decision).toBe("deny");
  });
});
