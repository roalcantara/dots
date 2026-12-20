#!/usr/bin/env bun
// Lig, the completion popup (docs/THEME.md): the cached shell integration (`mise run zsh:lig`), the bootstrap hook
// that writes it, and config/zsh/opt/rc.d/lig.zsh, which sources it without running `lig` at startup.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";
import { zshEnv } from "./support/interactive-zsh";

const REPO = join(import.meta.dir, "../../..");

let t: string;
let bin: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "dots-lig-"));
  bin = join(t, "bin");
  mkdirSync(bin);
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

// A fake on PATH that logs its arguments; `lig init zsh pre|post` prints a marker line.
const fake = (name: string, body = "") => {
  writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${t}/${name}.log"\n${body}`);
  chmodSync(join(bin, name), 0o755);
};
const fakeLig = () => fake("lig", `[ "$1 $2" = "init zsh" ] && printf '# %s\\n' "$3"\nexit 0\n`);
const log = (name: string) => (existsSync(join(t, `${name}.log`)) ? readFileSync(join(t, `${name}.log`), "utf8") : "");

describe("mise run zsh:lig", () => {
  const run = (path: string) =>
    Bun.spawnSync(["mise", "run", "zsh:lig"], {
      cwd: REPO,
      env: { ...process.env, PATH: path, DOTS_LIG_CACHE: join(t, "cache") },
      stdout: "pipe",
      stderr: "pipe",
    });
  // mise alone on PATH: its own folder (Homebrew's bin) also holds the real lig.
  const miseOnly = () => {
    mkdirSync(join(t, "mise-bin"), { recursive: true });
    symlinkSync(Bun.which("mise") as string, join(t, "mise-bin/mise"));
    return join(t, "mise-bin");
  };

  it("writes both cached blocks", () => {
    fakeLig();
    const r = run(`${bin}:${miseOnly()}:/usr/bin:/bin`);
    expect(r.exitCode).toBe(0);
    expect(readFileSync(join(t, "cache/pre.zsh"), "utf8")).toBe("# pre\n");
    expect(readFileSync(join(t, "cache/post.zsh"), "utf8")).toBe("# post\n");
    expect(readFileSync(join(t, "cache/bin"), "utf8")).toBe(`${realpathSync(join(bin, "lig"))}\n`);
  });

  it("fails clearly without lig", () => {
    const r = run(`${miseOnly()}:/usr/bin:/bin`);
    expect(r.exitCode).not.toBe(0);
    expect(r.stderr.toString()).toContain("brew install kevengoncalves/tap/lig");
    expect(existsSync(join(t, "cache/pre.zsh"))).toBe(false);
  });
});

describe("lig/zsh.sh", () => {
  const step = (extra: Record<string, string> = {}) =>
    runStep("lig/zsh.sh", {
      PATH: `${bin}:/usr/bin:/bin`,
      HOME: t,
      DOTS_DIR: t,
      DOTS_UNAME: "Darwin",
      ...extra,
    });

  it("asks mise to cache the integration when lig is installed", () => {
    fake("brew");
    fakeLig();
    fake("mise");
    const r = step();
    expect(r.code).toBe(0);
    expect(log("mise").trim()).toBe(`-C ${t} run zsh:lig`);
  });

  it("does nothing without lig", () => {
    fake("brew");
    fake("mise");
    const r = step();
    expect(r.code).toBe(0);
    expect(log("mise")).toBe("");
    expect(r.out + r.err).toBe("");
  });
});

describe("config/zsh/opt/rc.d/lig.zsh", () => {
  const MODULE = join(REPO, "config/zsh/opt/rc.d/lig.zsh");
  // The cached blocks only set a marker, so the module's own checks are what is tested. `from` is the binary the
  // cache records: the fake lig unless a test says otherwise.
  const cache = (from?: string) => {
    mkdirSync(join(t, "cache"), { recursive: true });
    writeFileSync(join(t, "cache/pre.zsh"), "LIG_PRE_RAN=1\n");
    writeFileSync(join(t, "cache/post.zsh"), "LIG_POST_RAN=1\n");
    writeFileSync(join(t, "cache/bin"), `${from ?? realpathSync(join(bin, "lig"))}\n`);
  };
  // The script goes in on stdin: `zsh -c` and `zsh file` are exactly the shells lig::pre must leave alone.
  const SCRIPT = `source ${MODULE}; lig::pre; lig::post; print -r -- "pre=\${LIG_PRE_RAN:-0} post=\${LIG_POST_RAN:-0}"`;
  // DOTS_LIG_DIRS: where lig.zsh looks when lig is not on PATH yet. A folder that does not exist unless a test says
  // otherwise, so this machine's own Homebrew lig never takes part.
  const shell = (path = `${bin}:/usr/bin:/bin`, argv = ["zsh", "-f"], dirs = join(t, "no-brew")) => {
    const p = Bun.spawnSync(argv, {
      env: { PATH: path, HOME: t, DOTS_LIG_CACHE: join(t, "cache"), DOTS_LIG_DIRS: dirs },
      stdin: Buffer.from(SCRIPT),
      stdout: "pipe",
      stderr: "pipe",
    });
    return { out: p.stdout.toString().trim(), err: p.stderr.toString() };
  };

  it("the shell runs no lig process", () => {
    const text = readFileSync(join(REPO, "config/zsh/.zshrc"), "utf8");
    expect(text).not.toContain("$(lig");
    expect(text).not.toContain("lig init");
    expect(readFileSync(MODULE, "utf8")).not.toContain("$(lig");
  });

  it("sources both blocks when the cache is fresh, without running lig", () => {
    fakeLig();
    cache();
    expect(shell()).toEqual({ out: "pre=1 post=1", err: "" });
    expect(log("lig")).toBe("");
  });

  it("finds lig in Homebrew's folder before .zshrc puts it on PATH (Ghostty's login PATH)", () => {
    fakeLig();
    cache();
    const ghostty = "/usr/bin:/bin:/usr/sbin:/sbin:/Applications/Ghostty.app/Contents/MacOS";
    expect(shell(ghostty, undefined, `${join(t, "no-brew")} ${bin}`)).toEqual({ out: "pre=1 post=1", err: "" });
  });

  it("zsh -c and zsh <file> never enter Lig, so their command still runs", () => {
    fakeLig();
    cache();
    expect(shell(undefined, ["zsh", "-f", "-c", SCRIPT]).out).toBe("pre=0 post=1");
    writeFileSync(join(t, "script.zsh"), SCRIPT);
    expect(shell(undefined, ["zsh", "-f", join(t, "script.zsh")]).out).toBe("pre=0 post=1");
  });

  // After `brew upgrade lig`, the first shell rebuilds the cache from the lig it found, as `mise run zsh:lig` does,
  // and starts with the popup: no step to remember, whichever way lig was upgraded.
  it("rebuilds a cache made by another lig (an upgrade) and sources it", () => {
    fake("lig", `[ "$1 $2" = "init zsh" ] && printf 'LIG_%s_RAN=2\\n' "$(echo $3 | tr a-z A-Z)"\nexit 0\n`);
    cache("/opt/homebrew/Cellar/lig/0.0.1/bin/lig");
    expect(shell()).toEqual({ out: "pre=2 post=2", err: "" });
    expect(readFileSync(join(t, "cache/bin"), "utf8")).toBe(`${realpathSync(join(bin, "lig"))}\n`);
    expect(readFileSync(join(t, "cache/post.zsh"), "utf8")).toBe("LIG_POST_RAN=2\n");
  });

  // A lig whose `init zsh` prints nothing would leave empty blocks: no popup, no message, and no retry until the next
  // upgrade. Treat it as a failed rebuild.
  it("treats an empty rebuild as failed", () => {
    fake("lig", "exit 0\n");
    cache("/opt/homebrew/Cellar/lig/0.0.1/bin/lig");
    const r = shell();
    expect(r.out).toBe("pre=0 post=0");
    expect(r.err).toContain("mise run zsh:lig");
    expect(readFileSync(join(t, "cache/pre.zsh"), "utf8")).toBe("LIG_PRE_RAN=1\n");
  });

  it("keeps the stale cache and says how to fix it, once, when the rebuild fails", () => {
    fake("lig", "exit 3\n");
    cache("/opt/homebrew/Cellar/lig/0.0.1/bin/lig");
    const r = shell();
    expect(r.out).toBe("pre=0 post=0");
    expect(r.err.trim().split("\n")).toHaveLength(1);
    expect(r.err).toContain("mise run zsh:lig");
    expect(readFileSync(join(t, "cache/pre.zsh"), "utf8")).toBe("LIG_PRE_RAN=1\n");
  });

  it("without lig or a cache, stays silent", () => {
    fakeLig();
    expect(shell()).toEqual({ out: "pre=0 post=0", err: "" });
    cache();
    expect(shell("/usr/bin:/bin")).toEqual({ out: "pre=0 post=0", err: "" });
  });

  it("an interactive shell without a terminal never enters Lig", () => {
    const p = Bun.spawnSync(
      ["env", "-i", `HOME=${process.env.HOME}`, `PATH=${process.env.PATH}`, "TERM=xterm-256color", ...zshEnv, "zsh", "-ic", "HISTFILE=/dev/null; print -r -- lig=${_lig_loaded:-none}"],
      { stdout: "pipe", stderr: "pipe" },
    );
    expect(p.stdout.toString()).toContain("lig=none");
  });
});

// config/lig/specs: Lig's built-in brew spec has no `bundle`, so brew.json (the built-in one, from
// `lig specs new brew`) loads it from brew-bundle.json. Runs the real lig against this repo's specs.
describe.skipIf(!Bun.which("lig"))("config/lig/specs", () => {
  beforeEach(() => symlinkSync(join(REPO, "config/lig"), join(t, "lig")));
  const lig = (...args: string[]) => {
    const p = Bun.spawnSync(["lig", ...args], {
      cwd: t,
      env: { ...process.env, XDG_CONFIG_HOME: t },
      stdout: "pipe",
      stderr: "pipe",
    });
    return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
  };
  // `lig complete` prints one row per suggestion: its kind, then its label.
  const labels = (line: string) =>
    lig("complete", line)
      .out.split("\n")
      .map((row) => row.trim().split(/\s{2,}/)[1])
      .filter(Boolean);

  it("are all valid", () => {
    const r = lig("specs", "check");
    expect(r.code).toBe(0);
    expect(r.out).toContain("brew.json: ok");
    expect(r.out).toContain("brew-bundle.json: ok");
  });

  it("complete brew bundle's subcommands and their flags", () => {
    expect(labels("brew bundle ")).toEqual(expect.arrayContaining(["install", "dump", "cleanup", "check", "add", "remove"]));
    expect(labels("brew bundle install --")).toContain("--no-upgrade");
    expect(labels("brew bundle --fi")).toContain("--file");
  });

  it("keep the built-in brew subcommands", () => {
    expect(labels("brew i")).toContain("install");
  });
});

// The git aliases (config/zsh/opt/aliases/git.zsh) complete through Lig's git spec only when the whole chain
// (gca → g → git) reaches Lig. Lig's zsh integration reports `$aliases` alone, never the global ones (`$galiases`):
// the aliases are read from the real file, as that report would carry them, and the real lig completes through them.
describe.skipIf(!Bun.which("lig"))("git aliases through Lig", () => {
  const reported = () => {
    const p = Bun.spawnSync(
      ["zsh", "-f", "-c", `source ${join(REPO, "config/zsh/opt/aliases/git.zsh")}; for k v in \${(kv)aliases}; print -r -- "$k=$v"`],
      { stdout: "pipe", stderr: "pipe" },
    );
    return p.stdout.toString().trim().split("\n").flatMap((a) => ["--alias", a]);
  };
  const labels = (line: string) => {
    const p = Bun.spawnSync(["lig", "complete", ...reported(), line], { stdout: "pipe", stderr: "pipe" });
    return p.stdout
      .toString()
      .split("\n")
      .map((row) => row.trim().split(/\s{2,}/)[1])
      .filter(Boolean);
  };

  it("complete git's options through gca", () => expect(labels("gca --no-")).toContain("--no-verify"));
  it("complete git's subcommands through g", () => expect(labels("g ")).toContain("commit"));
  // A label can carry the short form too ("-s, --short").
  it("complete through other g aliases", () => expect(labels("gst --").flatMap((l) => l.split(", "))).toContain("--short"));
});
