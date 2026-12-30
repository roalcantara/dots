#!/usr/bin/env bun
// install always uses its own mise in ~/.local/bin as a real file, never a system one on PATH nor a link to Homebrew's
// (docs/adr/0006: a service keeps the resolved path of the mise that applied it).
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { accessSync, constants, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const INSTALL = readFileSync(join(REPO, "install"), "utf8");
const SNIPPET = INSTALL.match(/# mise-own: begin\n[\s\S]*?# mise-own: end\n/)?.[0] ?? "";

let t: string;
let stubDir: string;
let sysBin: string;
let curlLog: string;
let ownMise: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "install-mise-own-"));
  stubDir = join(t, "stub");
  sysBin = join(t, "sys", "bin");
  curlLog = join(t, "curl.log");
  ownMise = join(t, ".local", "bin", "mise");
  mkdirSync(stubDir, { recursive: true });
  mkdirSync(sysBin, { recursive: true });
  writeFileSync(
    join(stubDir, "curl"),
    `#!/bin/sh
cat <<'EOF'
mkdir -p "$HOME/.local/bin"
printf '#!/bin/sh\\n' > "$HOME/.local/bin/mise"
chmod +x "$HOME/.local/bin/mise"
printf '%s\\n' "\${MISE_VERSION:-default}" >> "${curlLog}"
EOF
`,
    { mode: 0o755 },
  );
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(extraEnv: Record<string, string> = {}) {
  expect(SNIPPET).not.toBe("");
  const p = Bun.spawnSync(["bash", "-c", `set -euo pipefail\n${SNIPPET}`], {
    env: { PATH: `${stubDir}:${sysBin}:/usr/bin:/bin`, HOME: t, ...extraEnv },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("install mise-own", () => {
  it("downloads its own mise even when the system has one", () => {
    writeFileSync(join(sysBin, "mise"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    expect(run().code).toBe(0);
    expect(() => accessSync(ownMise, constants.X_OK)).not.toThrow();
    const lines = readFileSync(curlLog, "utf8").trim().split("\n");
    expect(lines).toHaveLength(1);
  });

  it("reuses ~/.local/bin/mise without downloading", () => {
    mkdirSync(join(t, ".local", "bin"), { recursive: true });
    writeFileSync(ownMise, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    expect(run().code).toBe(0);
    expect(existsSync(curlLog)).toBe(false);
  });

  it("replaces an older mise: config/mise's min_version would refuse it", () => {
    mkdirSync(join(t, ".local", "bin"), { recursive: true });
    writeFileSync(ownMise, "#!/bin/sh\necho '2026.12.10 linux-x64 (2026-12-16)'\n", { mode: 0o755 });
    expect(run({ MISE_VERSION: "v2026.12.16" }).code).toBe(0);
    expect(readFileSync(curlLog, "utf8").trim()).toBe("v2026.12.16");
  });

  it("keeps the same or a newer mise, comparing numbers and not text", () => {
    mkdirSync(join(t, ".local", "bin"), { recursive: true });
    for (const version of ["2026.12.9", "2026.12.16", "2027.1.0"]) {
      writeFileSync(ownMise, `#!/bin/sh\necho '${version} linux-x64'\n`, { mode: 0o755 });
      expect(run({ MISE_VERSION: "v2026.12.9" }).code).toBe(0);
      expect(existsSync(curlLog), version).toBe(false);
    }
  });

  it("keeps the older mise when the download fails", () => {
    mkdirSync(join(t, ".local", "bin"), { recursive: true });
    writeFileSync(ownMise, "#!/bin/sh\necho 2026.12.10\n", { mode: 0o755 });
    writeFileSync(join(stubDir, "curl"), "#!/bin/sh\nexit 22\n", { mode: 0o755 });
    expect(run({ MISE_VERSION: "v2026.12.16" }).code).not.toBe(0);
    expect(existsSync(ownMise)).toBe(true);
  });

  it("replaces a link to a mise that is gone (Homebrew's, removed) with a download", () => {
    mkdirSync(join(t, ".local", "bin"), { recursive: true });
    symlinkSync(join(t, "gone", "mise"), ownMise);
    expect(run().code).toBe(0);
    expect(lstatSync(ownMise).isSymbolicLink()).toBe(false);
    expect(() => accessSync(ownMise, constants.X_OK)).not.toThrow();
    expect(existsSync(curlLog)).toBe(true);
  });

  it("replaces a link to a working mise (Homebrew's, linked by older installs) with a download", () => {
    mkdirSync(join(t, ".local", "bin"), { recursive: true });
    writeFileSync(join(t, "brew-mise"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    symlinkSync(join(t, "brew-mise"), ownMise);
    expect(run().code).toBe(0);
    expect(lstatSync(ownMise).isSymbolicLink()).toBe(false);
    expect(existsSync(curlLog)).toBe(true);
    expect(existsSync(join(t, "brew-mise"))).toBe(true);
  });

  it("defaults MISE_VERSION to the pinned version and lets MISE_VERSION override it", () => {
    expect(run().code).toBe(0);
    expect(readFileSync(curlLog, "utf8").trim()).toMatch(/^v\d+\.\d+\.\d+$/);
    rmSync(ownMise);
    rmSync(curlLog);
    expect(run({ MISE_VERSION: "v2026.12.99" }).code).toBe(0);
    expect(readFileSync(curlLog, "utf8").trim()).toBe("v2026.12.99");
  });

  it("runs before the first mise call", () => {
    const begin = INSTALL.indexOf("# mise-own: begin");
    const firstCall = INSTALL.indexOf("mise exec gh@latest");
    expect(begin).toBeGreaterThanOrEqual(0);
    expect(firstCall).toBeGreaterThan(begin);
  });
});
