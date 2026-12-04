#!/usr/bin/env bun
// distros/bootstrap.sh: shared strict container bootstrap script called by both the Dockerfile and PR CI.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const SCRIPT = join(REPO, "distros/bootstrap.sh");
const DOCKERFILE = join(REPO, "distros/debian/Dockerfile");

let t: string;
let binDir: string;
let logFile: string;
let curlLog: string;

// What `mise bootstrap -E container --save-env` leaves behind; STUB_NO_SAVE leaves it out.
const SAVE_ENV = `printf 'WHICH=%s\\n' "$(command -v mise)" >> "\${STUB_LOG}"
printf 'PWD=%s\\n' "$PWD" >> "\${STUB_LOG}"
[ "\${1:-}" = bootstrap ] && [ -z "\${STUB_NO_SAVE:-}" ] && printf 'env = ["container"]\\n' > "$HOME/.config/mise/miserc.local.toml"`;

function writeStub(dir: string, name: string, body: string) {
  const path = join(dir, name);
  writeFileSync(path, `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "distro-bootstrap-"));
  binDir = join(t, "stubs");
  logFile = join(t, "mise.log");
  curlLog = join(t, "curl.log");
  mkdirSync(binDir, { recursive: true });
  mkdirSync(join(t, ".local/share/dots/config/mise"), { recursive: true });
  mkdirSync(join(t, ".local/bin"), { recursive: true });

  // Stub curl: record argv and emit a shell script that creates ~/.local/bin/mise if missing
  writeStub(
    binDir,
    "curl",
    `printf '%s\\n' "$*" >> "${curlLog}"
cat <<'EOF'
#!/usr/bin/env bash
mkdir -p "$HOME/.local/bin"
cat <<'MISE' > "$HOME/.local/bin/mise"
#!/usr/bin/env bash
printf 'DOTS_STRICT=%s ARGS=%s\\n' "\${DOTS_STRICT:-}" "$*" >> "${logFile}"
${SAVE_ENV}
exit \${STUB_MISE_EXIT:-0}
MISE
chmod +x "$HOME/.local/bin/mise"
EOF`,
  );
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(env: Record<string, string> = {}, cwd = t) {
  const p = Bun.spawnSync(["bash", SCRIPT], {
    cwd,
    env: {
      PATH: `${binDir}:${process.env.PATH ?? "/usr/bin:/bin"}`,
      HOME: t,
      STUB_LOG: logFile,
      ...env,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}

describe("distros/bootstrap.sh", () => {
  // mise 2026.12.1+ reads ~/.config/mise/conf.d only when config/ (their config root, through the link) is trusted.
  it("trusts config/ before mise bootstrap reads the global conf.d files", () => {
    const r = run();
    expect(r.code).toBe(0);
    const args = readFileSync(logFile, "utf8").split("\n").filter((l) => l.startsWith("DOTS_STRICT="));
    const trust = args.findIndex((l) => l.endsWith(`ARGS=trust -q ${join(t, ".local/share/dots/config")}`));
    expect(trust).toBeGreaterThanOrEqual(0);
    expect(trust).toBeLessThan(args.findIndex((l) => l.includes("ARGS=bootstrap ")));
  });

  it("runs mise bootstrap strictly for the container profile and saves it", () => {
    const r = run();
    expect(r.code).toBe(0);
    const lines = readFileSync(logFile, "utf8").trim().split("\n");
    expect(lines).toContain(
      "DOTS_STRICT=1 ARGS=bootstrap -E container --save-env --force-dotfiles --skip user --yes",
    );
  });

  it("links ~/.config/mise to the checkout's config/mise", () => {
    const r = run();
    expect(r.code).toBe(0);
    expect(readlinkSync(join(t, ".config/mise"))).toBe("../.local/share/dots/config/mise");
  });

  it("installs mise when it is missing", () => {
    expect(run().code).toBe(0);
    expect(readFileSync(curlLog, "utf8")).toContain("https://mise.run");
  });

  it("skips the installer when mise is present, whatever its version", () => {
    writeStub(
      join(t, ".local/bin"),
      "mise",
      `printf 'DOTS_STRICT=%s ARGS=%s\\n' "\${DOTS_STRICT:-}" "$*" >> "${logFile}"
${SAVE_ENV}
exit \${STUB_MISE_EXIT:-0}`,
    );
    const r = run();
    expect(r.code).toBe(0);
    expect(existsSync(curlLog)).toBe(false);
  });

  it("a failing bootstrap fails the script", () => {
    const r = run({ STUB_MISE_EXIT: "3" });
    expect(r.code).toBe(3);
  });

  it("puts the installed mise on PATH, as the Dockerfile's ENV does, for hooks that call it by name", () => {
    const r = run({ PATH: `${binDir}:/usr/bin:/bin` });
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(logFile, "utf8")).toContain(`WHICH=${join(t, ".local/bin/mise")}`);
  });

  it("runs mise bootstrap from HOME, not from the caller's folder (its mise.toml would be loaded and locked)", () => {
    const r = run({}, join(t, ".local/share/dots"));
    expect(r.code, r.err).toBe(0);
    expect(readFileSync(logFile, "utf8")).toContain(`PWD=${t}\n`);
  });

  it("fails when bootstrap did not save the container profile, so doctor cannot pass vacuously", () => {
    const r = run({ STUB_NO_SAVE: "1" });
    expect(r.code).toBe(1);
    expect(r.err).toContain("did not save the container profile");
  });

  it("the Dockerfile's local and remote stages call distros/bootstrap.sh and carry no MISE_VERSION", () => {
    const src = readFileSync(DOCKERFILE, "utf8");
    expect(src).not.toContain("MISE_VERSION");
    const localStage = src.split(/^FROM base AS local$/m)[1]?.split(/^FROM /m)[0] ?? "";
    const remoteStage = src.split(/^FROM base AS remote$/m)[1]?.split(/^FROM /m)[0] ?? "";
    expect(localStage).toContain("distros/bootstrap.sh");
    expect(remoteStage).toContain("distros/bootstrap.sh");
  });
});
