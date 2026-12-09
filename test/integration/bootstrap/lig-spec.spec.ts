#!/usr/bin/env bun
// `mise run lig:spec <command>` (.mise/tasks/lig/spec.ts): a lig spec for a command, from every one of its --help
// pages. `lig specs new --from-help` reads only the top page, and only its first group of commands. The fake `demo`
// prints help in Rex's layout (cobra's): grouped command lists, global options, and tables that are not commands.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Command, type Option, specFor } from "../../../.mise/tasks/lig/_help";

const REPO = join(import.meta.dir, "../../..");

const GLOBALS = `Global options:
  -C, --client CLIENT     act on client CLIENT
  -v, --verbose count     increase diagnostic verbosity (repeatable)
`;
// Help pages by argument path ("" is the top page). A path with no page prints the top one, as cobra does for an
// unknown command.
const PAGES: Record<string, string> = {
  "": `The demo tool.

Usage:
  demo [command] [flags]

Common commands:
  new           Create a session
  ls, list      List sessions

Layout:
  focus   Focus a block
  ghost   Not a real command

Resources:
  session  Manage sessions

Options:
      --autostart         start a missing local server (default true)
  -C, --client CLIENT     act on client CLIENT
  -h, --help              help for demo
  -v, --verbose count     increase diagnostic verbosity (repeatable)
`,
  new: `Create a session

Examples:
  demo new -s work   make a session

Usage:
  demo new [flags]

Options:
  -c, --cwd DIR      start in directory DIR
  -h, --help         help for new

${GLOBALS}`,
  ls: `List sessions

Usage:
  demo ls [flags]

Options:
      --json  output as JSON

${GLOBALS}`,
  focus: `Focus a block

Usage:
  demo focus BLOCK [flags]

Options:
  -h, --help  help for focus

${GLOBALS}`,
  session: `Manage sessions

Usage:
  demo session [command] [flags]

Commands:
  kill      Kill sessions

Options:
  -h, --help  help for session

${GLOBALS}`,
  "session kill": `Kill sessions

States:
  current   up to date
  missing   not there

Usage:
  demo session kill SESSION... [flags]

Options:
  -f, --force  kill now

${GLOBALS}`,
};
const help = (path: string[]) => PAGES[path.join(" ")] ?? PAGES[""];

const sub = (c: Command, name: string) =>
  c.subcommands?.find((s) => (Array.isArray(s.name) ? s.name : [s.name]).includes(name)) as Command;
const opt = (c: Command, name: string) =>
  c.options?.find((o) => (Array.isArray(o.name) ? o.name : [o.name]).includes(name)) as Option;
const names = (c: Command) => (c.subcommands ?? []).map((s) => s.name);

describe("specFor", () => {
  const spec = specFor("demo", help);

  it("lists the commands of every group, with their aliases", () => {
    expect(names(spec)).toEqual(["new", ["ls", "list"], "focus", "session"]);
    expect(sub(spec, "list").description).toBe("List sessions");
  });

  it("follows subcommands down", () => {
    expect(names(sub(spec, "session"))).toEqual(["kill"]);
  });

  it("skips an entry whose help is not its own", () => {
    expect(sub(spec, "ghost")).toBeUndefined();
  });

  it("reads tables on a page with no [command] as text, not commands", () => {
    expect(sub(sub(spec, "session"), "kill").subcommands).toBeUndefined();
    expect(sub(spec, "new").subcommands).toBeUndefined();
  });

  it("reads options, their values and repeats", () => {
    expect(opt(spec, "--client")).toEqual({
      name: ["-C", "--client"], description: "act on client CLIENT", args: { name: "client" }, isPersistent: true,
    });
    expect(opt(spec, "-v")).toEqual({
      name: ["-v", "--verbose"], description: "increase diagnostic verbosity (repeatable)", isRepeatable: true,
      isPersistent: true,
    });
    expect(opt(spec, "--autostart").args).toBeUndefined();
    expect(opt(sub(spec, "new"), "--cwd").args).toEqual({ name: "dir", template: "folders" });
  });

  it("lists global options once, on the top command", () => {
    const kill = sub(sub(spec, "session"), "kill");
    expect(opt(kill, "--force")).toBeDefined();
    expect(opt(kill, "--client")).toBeUndefined();
    expect(opt(spec, "--help").isPersistent).toBeUndefined();
  });

  it("reads positional arguments from the usage line", () => {
    expect(sub(sub(spec, "session"), "kill").args).toEqual({ name: "session", isVariadic: true });
    expect(sub(spec, "focus").args).toEqual({ name: "block" });
    expect(sub(spec, "ls").args).toBeUndefined();
  });
});

describe("mise run lig:spec", () => {
  let t: string;
  beforeEach(() => {
    t = mkdtempSync(join(tmpdir(), "dots-lig-spec-"));
    const pages = join(t, "pages.json");
    writeFileSync(pages, JSON.stringify(PAGES));
    // The fake demo: prints the page for its arguments (less --help), or the top page.
    writeFileSync(
      join(t, "demo"),
      `#!/usr/bin/env bun\nconst p = require(${JSON.stringify(pages)});\nconst k = process.argv.slice(2).filter((a) => a !== "--help").join(" ");\nprocess.stdout.write(p[k] ?? p[""]);\n`,
    );
    chmodSync(join(t, "demo"), 0o755);
  });
  afterEach(() => rmSync(t, { recursive: true, force: true }));

  const run = (...args: string[]) =>
    Bun.spawnSync(["mise", "run", "lig:spec", ...args], { cwd: REPO, stdout: "pipe", stderr: "pipe" });

  it("writes the spec to the file given", () => {
    const out = join(t, "specs/demo.json");
    const r = run("demo", "--bin", join(t, "demo"), "--out", out);
    expect(r.exitCode).toBe(0);
    const spec = JSON.parse(readFileSync(out, "utf8"));
    expect(spec.name).toBe("demo");
    expect(names(sub(spec, "session"))).toEqual(["kill"]);
  });

  it("fails clearly when the command cannot be found", () => {
    const r = run("no-such-command-xyz", "--out", join(t, "x.json"));
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr.toString()).toContain("no-such-command-xyz");
  });

  it.skipIf(!Bun.which("lig"))("writes a spec lig accepts and completes from", () => {
    run("demo", "--bin", join(t, "demo"), "--out", join(t, "lig/specs/demo.json"));
    const lig = (...a: string[]) =>
      Bun.spawnSync(["lig", ...a], { env: { ...process.env, XDG_CONFIG_HOME: t }, stdout: "pipe", stderr: "pipe" });
    const check = lig("specs", "check", "demo");
    expect(check.exitCode).toBe(0);
    expect(check.stdout.toString() + check.stderr.toString()).toContain("demo.json: ok");
    expect(lig("complete", "demo session ").stdout.toString()).toContain("kill");
    expect(lig("complete", "demo session kill --c").stdout.toString()).toContain("--client");
  });
});
