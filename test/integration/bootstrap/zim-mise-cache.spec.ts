#!/usr/bin/env bun
// zim::mise_cache (config/zsh/opt/rc.d/zim.zsh) caches `mise activate zsh`, which bakes in the PATH of the shell that
// wrote it. A shell with a thin PATH (an editor terminal, an agent, cron) must not cache a PATH without the system
// dirs: every later terminal would lose /usr/sbin and /sbin (gopass edit then fails on newfs_hfs).
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ZSH = Bun.which("zsh") ?? "zsh";
// Only the functions: sourcing zim.zsh runs the whole ZIM start-up and then unfunctions its steps.
const ZIM_ZSH = readFileSync(join(import.meta.dir, "../../../config/zsh/opt/rc.d/zim.zsh"), "utf8");
const fn = (name: string) => ZIM_ZSH.match(new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}\\n`, "m"))?.[0] ?? "";
const FN = fn("zim::foreign") + fn("zim::mise_cache");
let t: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "zim-mise-cache-"));
  mkdirSync(join(t, "bin"));
  mkdirSync(join(t, "zim", "modules", "zim-mise"), { recursive: true });
  // Like the real one: with no mise state inherited it starts with a literal __MISE_ORIG_PATH (the PATH it ran with),
  // with state inherited a literal PATH; then the runtime fallback that sets __MISE_ORIG_PATH from the shell's PATH.
  writeFileSync(join(t, "bin", "mise"), `#!/bin/sh
[ "$1" = activate ] || exit 0
if [ -n "$__MISE_ORIG_PATH" ]; then printf "export PATH='%s'\\n" "$PATH"; else printf "export __MISE_ORIG_PATH='%s'\\n" "$PATH"; fi
echo 'if [ -z "\${__MISE_ORIG_PATH:-}" ]; then export __MISE_ORIG_PATH="$PATH"; fi'
echo 'export MISE_SHELL=zsh'
printf '_mise_hook() { eval "$(command %s hook-env -s zsh)"; }\\n' "$0"
`);
  chmodSync(join(t, "bin", "mise"), 0o755);
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

const ACT = () => join(t, "zim", "modules", "zim-mise", "mise-activate.zsh");
const writeCache = (env: Record<string, string> = {}) => {
  const p = Bun.spawnSync([ZSH, "-fc", `${FN}
zim::mise_cache`], {
    env: { HOME: t, ZIM_HOME: join(t, "zim"), ZDOTDIR: t, PATH: `${join(t, "bin")}:/usr/bin:/bin`, ...env }, stdout: "pipe", stderr: "pipe",
  });
  expect(p.exitCode).toBe(0);
  return readFileSync(ACT(), "utf8");
};

describe.skipIf(!Bun.which("zsh"))("zim::mise_cache", () => {
  // `mise activate zsh` starts with `export PATH='<the PATH it ran with>'`. Cached, that froze one shell's PATH into
  // every later one: a thin PATH lost the system dirs, a temp HOME's shims leaked, .zprofile edits needed a rebuild,
  // and a container built the cache once and never got .zprofile's PATH. mise's hook adds its tools at runtime.
  it("caches mise's hooks without the PATH of the shell that wrote it", () => {
    const act = writeCache();
    expect(act).toContain("export MISE_SHELL=zsh");
    expect(act).not.toContain("export PATH=");
  });

  it("caches no __MISE_ORIG_PATH of the shell that wrote it, so mise's hook starts from each shell's own PATH", () => {
    const act = writeCache();
    expect(act).not.toMatch(/^export __MISE_ORIG_PATH=/m);
    const p = Bun.spawnSync([ZSH, "-fc", `source ${ACT()}; print -r -- $__MISE_ORIG_PATH`], { env: { PATH: "/own/bin:/usr/bin:/bin" }, stdout: "pipe" });
    expect(p.stdout.toString().trim()).toBe("/own/bin:/usr/bin:/bin");
  });

  it("rewrites a cache zim-mise wrote with a frozen __MISE_ORIG_PATH", () => {
    writeCache();
    writeFileSync(ACT(), "export __MISE_ORIG_PATH='/frozen'\nexport MISE_SHELL=zsh\n");
    expect(writeCache()).not.toContain("/frozen");
  });

  // zim-mise 1.1 regenerates the script itself (raw, frozen PATH included) and zcompiles it. zsh sources the .zwc
  // unless it is older, compared in whole seconds: a rewrite in the same second (two terminals starting together)
  // left every later shell loading the compiled frozen PATH.
  it("a rewrite drops zim-mise's compiled copy, so shells load the rewritten script", () => {
    writeCache();
    writeFileSync(ACT(), "export PATH='/frozen'\nexport MISE_SHELL=zsh\n");
    expect(Bun.spawnSync([ZSH, "-fc", `zcompile -UR ${ACT()}`]).exitCode).toBe(0);
    const later = Date.now() / 1000 + 5;
    utimesSync(`${ACT()}.zwc`, later, later);
    writeCache();
    const p = Bun.spawnSync([ZSH, "-fc", `source ${ACT()}; print -r -- $PATH`], { env: { PATH: "/own/bin:/usr/bin:/bin" }, stdout: "pipe" });
    expect(p.stdout.toString().trim()).toBe("/own/bin:/usr/bin:/bin");
  });

  it("a shell that loads the cache keeps the PATH it built", () => {
    writeCache();
    const p = Bun.spawnSync([ZSH, "-fc", `source ${ACT()}; print -r -- $PATH`], { env: { PATH: "/own/bin:/usr/bin:/bin" }, stdout: "pipe" });
    expect(p.stdout.toString().trim()).toBe("/own/bin:/usr/bin:/bin");
  });

  // zim-mise writes the file itself when zimfw installs it (the image build, a fresh Mac), PATH line included, and newer
  // than mise: the mtime check alone would keep it forever.
  it("rewrites a cache zim-mise wrote with the PATH in it, even when it is newer than mise", () => {
    writeCache();
    writeFileSync(ACT(), "export PATH='/frozen'\nexport MISE_SHELL=zsh\n");
    expect(writeCache()).not.toContain("export PATH=");
  });

  it("keeps the old cache when mise activate fails", () => {
    writeCache();
    writeFileSync(join(t, "bin", "mise"), `#!/bin/sh\n[ "$1" = activate ] && { echo "export MISE_SHELL=half"; exit 1; }\nexit 0\n`);
    const now = Date.now() / 1000;
    utimesSync(ACT(), now - 200, now - 200);
    expect(writeCache()).toContain("export MISE_SHELL=zsh");
  });

  const stale = (miseAge: number, cache = `# old ${join(t, "bin", "mise")}\n`) => {
    const now = Date.now() / 1000;
    writeCache();
    writeFileSync(ACT(), cache);
    utimesSync(ACT(), now - 200, now - 200);
    utimesSync(join(t, "bin", "mise"), now - miseAge, now - miseAge);
    return writeCache();
  };

  it("rewrites the cache when mise is newer than it", () => {
    expect(stale(100)).toContain("export MISE_SHELL=zsh");
  });

  it("keeps the cache when mise is older than it", () => {
    expect(stale(300)).toBe(`# old ${join(t, "bin", "mise")}\n`);
  });

  // install swaps Homebrew's mise for a downloaded one that keeps its release date, older than the cache: the mtime
  // check kept a cache calling the deleted /opt/homebrew/bin/mise in every terminal.
  it("rewrites a cache that calls another mise, even when this mise is older than it", () => {
    const act = stale(300, "_mise_hook() { command /opt/homebrew/bin/mise hook-env; }\n");
    expect(act).not.toContain("/opt/homebrew/bin/mise");
    expect(act).toContain(join(t, "bin", "mise"));
  });

  it("leaves the shell's own PATH unchanged", () => {
    const p = Bun.spawnSync([ZSH, "-fc", `${FN}
before=$PATH; zim::mise_cache; [[ $PATH == $before ]] && print same`], {
      env: { HOME: t, ZIM_HOME: join(t, "zim"), ZDOTDIR: t, PATH: `${join(t, "bin")}:/usr/bin:/bin` }, stdout: "pipe",
    });
    expect(p.stdout.toString().trim()).toBe("same");
  });

  // A shell started with HOME=$(mktemp -d) inherits the owner's ZIM_HOME from ~/.profile: it must not write the caches
  // every later terminal loads, or they all get its PATH (seen: the temp HOME's shims first, /npm, /cargo/bin).
  it("a shell whose HOME does not own ZIM_HOME writes no cache", () => {
    const other = join(t, "other-home");
    mkdirSync(other);
    const p = Bun.spawnSync([ZSH, "-fc", `${FN}
zim::mise_cache`], {
      env: { HOME: other, ZIM_HOME: join(t, "zim"), ZDOTDIR: t, PATH: `${join(t, "bin")}:/usr/bin:/bin` }, stdout: "pipe",
    });
    expect(p.exitCode).toBe(0);
    expect(existsSync(join(t, "zim", "modules", "zim-mise", "mise-activate.zsh"))).toBe(false);
  });
});

describe.skipIf(!Bun.which("zsh"))("zim::load", () => {
  it("leaves ZIM alone when HOME does not own ZIM_HOME", () => {
    const other = join(t, "other-home");
    mkdirSync(other);
    writeFileSync(join(t, ".zimrc"), "zmodule environment\n");
    // A failing curl: should the guard break, the test never reaches the network.
    writeFileSync(join(t, "bin", "curl"), "#!/bin/sh\nexit 1\n");
    chmodSync(join(t, "bin", "curl"), 0o755);
    const p = Bun.spawnSync([ZSH, "-fc", `${fn("zim::foreign")}${fn("zim::load")}
zim::load; print -r -- "rc=$?"`], {
      env: { HOME: other, ZIM_HOME: join(t, "zim"), ZDOTDIR: t, PATH: `${join(t, "bin")}:/usr/bin:/bin` },
      stdout: "pipe", stderr: "pipe",
    });
    expect(p.stdout.toString().trim()).toBe("rc=0");
    expect(p.stderr.toString()).toBe("");
    expect(existsSync(join(t, "zim", "zimfw.zsh"))).toBe(false);
    expect(existsSync(join(t, "zim", "init.zsh"))).toBe(false);
  });
});
