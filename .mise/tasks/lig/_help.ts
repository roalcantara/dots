// A lig spec (Fig's JSON format) from a command's --help pages, in cobra's layout (Rex's): a `Usage:` line, groups
// of `  name, alias  description` entries, and `Options:` / `Global options:` tables. Shared by `lig:spec` and its
// tests (test/integration/bootstrap/lig-spec.spec.ts).

export type Arg = {
  name: string;
  isOptional?: boolean;
  isVariadic?: boolean;
  template?: "filepaths" | "folders";
};
export type Option = {
  name: string | string[];
  description?: string;
  args?: Arg;
  isRepeatable?: boolean;
  isPersistent?: boolean;
};
export type Command = {
  name: string | string[];
  description?: string;
  subcommands?: Command[];
  options?: Option[];
  args?: Arg | Arg[];
};
type Entry = { names: string[]; description: string };
type Help = { about: string; usage: string; commands: Entry[]; options: Option[]; globals: Option[] };

const NOT_COMMANDS = new Set(["Usage", "Examples", "Options", "Flags", "Global options", "Global Flags", "Arguments"]);
const COMMAND = /^ {2}([a-z][\w-]*(?:, [a-z][\w-]*)*)\s{2,}(\S.*)$/;
const OPTION = /^\s+(-[\w-]+(?:, -[\w-]+)*)(?: (\S+))?\s{2,}(\S.*)$/;

const one = (names: string[]) => (names.length === 1 ? names[0] : names);
const nameList = (n: string | string[]) => (Array.isArray(n) ? n : [n]);

// A value placeholder (DIR, FILE, SESSION…) as a spec arg; directories and files get lig's path suggestions.
const argOf = (raw: string): Arg => {
  const name = raw.toLowerCase();
  if (/^(dir|directory|folder)s?$/.test(name)) return { name, template: "folders" };
  if (/^(file|path)s?$/.test(name)) return { name, template: "filepaths" };
  return { name };
};

const optionOf = (names: string, value: string | undefined, description: string): Option => {
  const o: Option = { name: one(names.split(", ")), description };
  // cobra prints a count flag's type, `count`, where a value would go: it takes none and repeats.
  if (value === "count") o.isRepeatable = true;
  else if (value) o.args = argOf(value);
  return o;
};

export function parseHelp(text: string): Help {
  const h: Help = { about: "", usage: "", commands: [], options: [], globals: [] };
  let section = "";
  const entries: Entry[] = [];
  for (const line of text.split("\n")) {
    const header = /^(\S[^:]*):\s*$/.exec(line);
    if (header) {
      section = header[1];
      continue;
    }
    // The page's first line, before any section, says what the command does.
    if (!section && !h.about && line.trim()) h.about = line.trim();
    if (section === "Usage" && !h.usage && line.trim()) h.usage = line.trim();
    const o = OPTION.exec(line);
    if (o && /^(Options|Flags)$/.test(section)) h.options.push(optionOf(o[1], o[2], o[3]));
    else if (o && /^Global (options|Flags)$/.test(section)) h.globals.push(optionOf(o[1], o[2], o[3]));
    const c = COMMAND.exec(line);
    if (c && section && !NOT_COMMANDS.has(section)) entries.push({ names: c[1].split(", "), description: c[2] });
  }
  // Only a page whose usage takes a [command] lists subcommands; elsewhere such tables are examples or states.
  if (/\[command\]/.test(h.usage)) h.commands = entries.filter((e) => e.names[0] !== "help");
  return h;
}

// Positional arguments from the usage line after the command path: `SESSION...`, `[TEXT]`, `-- COMMAND...`.
// Alternatives and groups (`URL|FILE`, `(ACTION | SCRIPT)`) are left out: no one name fits them.
const argsOf = (usage: string, path: string[]): Arg | Arg[] | undefined => {
  const rest = usage.split(/\s+/).slice(path.length).join(" ").replace(/\([^)]*\)/g, " ");
  const args: Arg[] = [];
  for (const token of rest.split(/\s+/)) {
    const m = /^(\[)?([A-Z][A-Z0-9_]*)(\.\.\.)?\]?(\.\.\.)?$/.exec(token);
    if (!m) continue;
    const a = argOf(m[2]);
    if (m[1]) a.isOptional = true;
    if (m[3] || m[4]) a.isVariadic = true;
    args.push(a);
  }
  return args.length === 0 ? undefined : args.length === 1 ? args[0] : args;
};

// The spec for `name`, reading each page with help(path) (path: the arguments before --help). A listed entry
// whose page does not name it in its usage line (an unknown command prints its parent's page) is skipped.
export function specFor(name: string, help: (path: string[]) => string, maxDepth = 6): Command {
  const top = parseHelp(help([]));
  const globals = new Set<string>();
  const walk = (path: string[], h: Help, depth: number): Partial<Command> => {
    const node: Partial<Command> = {};
    const own = h.options.filter((o) => !nameList(o.name).some((n) => globals.has(n)));
    const args = argsOf(h.usage, [name, ...path]);
    if (args) node.args = args;
    const subs: Command[] = [];
    if (depth < maxDepth) {
      for (const e of h.commands) {
        const page = parseHelp(help([...path, e.names[0]]));
        if (!page.usage.startsWith([name, ...path, e.names[0]].join(" "))) continue;
        for (const g of page.globals) for (const n of nameList(g.name)) globals.add(n);
        subs.push({ name: one(e.names), description: e.description, ...walk([...path, e.names[0]], page, depth + 1) });
      }
    }
    if (subs.length) node.subcommands = subs;
    if (own.length) node.options = own;
    return node;
  };
  const body = walk([], top, 0);
  // The top command's options that subcommands list as global hold for every subcommand.
  for (const o of body.options ?? []) if (nameList(o.name).some((n) => globals.has(n))) o.isPersistent = true;
  return { name, ...(top.about ? { description: top.about } : {}), ...body };
}
