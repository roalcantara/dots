#!/usr/bin/env bun
//MISE description="Write a lig spec for a command from all its --help pages (lig's --from-help reads only the top one)"
//USAGE arg "<command>" help="Command to describe, e.g. rex"
//USAGE flag "--bin <path>" help="Executable to read the help from (default: <command> on PATH, or Rex's own for rex)"
//USAGE flag "--out <file>" help="Spec to write (default: config/lig/specs/<command>.json)"
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { specFor } from "./_help";

const REPO = join(import.meta.dir, "../../..");
// Rex puts rex on PATH only in its own terminals; elsewhere it is inside the app.
const KNOWN: Record<string, string> = { rex: "/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex" };

const { values, positionals } = parseArgs({
  args: process.argv.slice(2), allowPositionals: true,
  options: { bin: { type: "string" }, out: { type: "string" } },
});
const name = positionals[0] ?? "";
const bin = values.bin ?? Bun.which(name) ?? (KNOWN[name] && existsSync(KNOWN[name]) ? KNOWN[name] : undefined);
if (!name || !bin) {
  console.error(`lig:spec: ${name || "<command>"} not found; pass --bin <path>`);
  process.exit(1);
}
const out = values.out ?? join(REPO, "config/lig/specs", `${name}.json`);

const help = (path: string[]) => {
  const p = Bun.spawnSync([bin, ...path, "--help"], { stdout: "pipe", stderr: "pipe" });
  return p.stdout.toString() || p.stderr.toString();
};
const spec = specFor(name, help);
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(spec, null, 2)}\n`);
const count = (c: typeof spec): number => (c.subcommands ?? []).reduce((n, s) => n + 1 + count(s), 0);
console.log(`lig:spec: wrote ${out} (${count(spec)} commands); check it with \`lig specs check ${name}\``);
