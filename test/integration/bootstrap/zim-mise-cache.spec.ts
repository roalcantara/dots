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
  // Stub mise: `activate zsh` bakes in the PATH it was run with, or, like the real one, the original PATH an
  // activated parent shell passed down in __MISE_ORIG_PATH.
  writeFileSync(join(t, "bin", "mise"), `#!/bin/sh\n[ "$1" = activate ] && printf "export PATH='%s'\\n" "\${__MISE_ORIG_PATH:-$PATH}"\nexit 0\n`);
  chmodSync(join(t, "bin", "mise"), 0o755);
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

const cachedPath = (path: string, env: Record<string, string> = {}) => {
  const p = Bun.spawnSync([ZSH, "-fc", `${FN}
zim::mise_cache`], {
    env: { HOME: t, ZIM_HOME: join(t, "zim"), ZDOTDIR: t, PATH: path, ...env }, stdout: "pipe", stderr: "pipe",
  });
  expect(p.exitCode).toBe(0);
  const act = join(t, "zim", "modules", "zim-mise", "mise-activate.zsh");
  return /export PATH='([^']*)'/.exec(readFileSync(act, "utf8"))?.[1]?.split(":") ?? [];
};

describe.skipIf(!Bun.which("zsh"))("zim::mise_cache", () => {
  it("adds the missing system dirs when the writing shell's PATH lacks them", () => {
    const p = cachedPath(`${join(t, "bin")}:/usr/bin:/bin`);
    for (const d of ["/usr/bin", "/bin", "/usr/sbin", "/sbin"].filter((d) => existsSync(d))) expect(p).toContain(d);
  });

  it("ignores the original PATH an activated parent shell passed down", () => {
    const p = cachedPath(`${join(t, "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`, { __MISE_ORIG_PATH: "/usr/bin:/bin", __MISE_DIFF: "x" });
    expect(p).toContain(join(t, "bin"));
    for (const d of ["/usr/sbin", "/sbin"].filter((d) => existsSync(d))) expect(p).toContain(d);
  });

  it("keeps the shell's own order first and adds no duplicates", () => {
    const p = cachedPath(`${join(t, "bin")}:/sbin:/usr/bin:/bin`);
    expect(p.slice(0, 4)).toEqual([join(t, "bin"), "/sbin", "/usr/bin", "/bin"]);
    expect(new Set(p).size).toBe(p.length);
  });

  // The cache bakes in PATH, which .zprofile builds: editing .zprofile must rewrite it, even when mise is unchanged.
  const staleCache = (zprofileAge: number) => {
    const act = join(t, "zim", "modules", "zim-mise", "mise-activate.zsh");
    const now = Date.now() / 1000;
    utimesSync(join(t, "bin", "mise"), now - 300, now - 300);
    writeFileSync(act, "export PATH='old'\n");
    utimesSync(act, now - 200, now - 200);
    writeFileSync(join(t, ".zprofile"), "");
    utimesSync(join(t, ".zprofile"), now - zprofileAge, now - zprofileAge);
    return cachedPath(`${join(t, "bin")}:/usr/bin:/bin`);
  };

  it("rewrites the cache when .zprofile is newer than it", () => {
    expect(staleCache(100)).not.toEqual(["old"]);
  });

  it("keeps the cache when .zprofile is older than it", () => {
    expect(staleCache(250)).toEqual(["old"]);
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
