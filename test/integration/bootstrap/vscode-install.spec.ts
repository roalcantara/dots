#!/usr/bin/env bun
// bootstrap:vscode:install puts the native VS Code on Linux desktops (Omarchy's curated package) and moves a machine off
// the Flathub app, whose sandbox hides git's config, mise's tools and zsh. Every outside command is a stub that logs
// its arguments.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "vscode/install.sh";

// The system's commands without the ones under test, so a real VS Code, Flatpak, Omarchy or VM check on the machine
// running the specs is never called: only the stubs answer.
let sys: string;
beforeAll(() => {
  sys = mkdtempSync(join(tmpdir(), "vscode-install-sys-"));
  const seen = new Set<string>();
  for (const dir of ["/usr/bin", "/bin"]) {
    for (const name of readdirSync(dir)) {
      if (["code", "flatpak", "systemd-detect-virt"].includes(name) || name.startsWith("omarchy-") || seen.has(name)) continue;
      seen.add(name);
      symlinkSync(join(dir, name), join(sys, name));
    }
  }
});
afterAll(() => rmSync(sys, { recursive: true, force: true }));

let t: string;
let bin: string;
let log: string;
beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "vscode-install-"));
  bin = join(t, "bin");
  log = join(t, "calls.log");
  mkdirSync(bin);
  // bootstrap_init looks for Homebrew at its fixed paths too and puts it first on PATH, so the owner's real `code`
  // would answer before the stubs. This brew is found first, and its empty shellenv leaves PATH alone.
  writeFileSync(join(bin, "brew"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
});
afterEach(() => rmSync(t, { recursive: true, force: true }));

// A stub that logs "<name> <args>" and runs an optional body.
function stub(name: string, body = "") {
  writeFileSync(join(bin, name), `#!/bin/sh\necho "${name} $*" >> "${log}"\n${body}\n`, { mode: 0o755 });
}
const calls = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : []);
const argv = () => join(t, ".vscode", "argv.json");

function step(env: Record<string, string> = {}) {
  return runStep(STEP, { PATH: `${bin}:${sys}`, HOME: t, DOTS_UNAME: "Linux", usage_profile: "desktop", ...env });
}

describe("bootstrap:vscode:install", () => {
  it("does nothing in a container", () => {
    stub("omarchy-pkg-add-curated");
    expect(step({ usage_profile: "container" }).code).toBe(0);
    expect(calls()).toEqual([]);
    expect(existsSync(argv())).toBe(false);
  });

  it("does nothing on macOS: the Brewfile's cask installs it", () => {
    stub("omarchy-pkg-add-curated");
    expect(step({ DOTS_UNAME: "Darwin" }).code).toBe(0);
    expect(calls()).toEqual([]);
    expect(existsSync(argv())).toBe(false);
  });

  it("installs Omarchy's curated package when code is missing", () => {
    stub("omarchy-pkg-add-curated");
    expect(step().code).toBe(0);
    expect(calls()).toEqual(["omarchy-pkg-add-curated visual-studio-code-bin"]);
  });

  it("installs nothing when code is already there", () => {
    stub("code");
    stub("omarchy-pkg-add-curated");
    expect(step().code).toBe(0);
    expect(calls()).toEqual([]);
  });

  it("says how to install it without Omarchy, and carries on", () => {
    const r = step();
    expect(r.code).toBe(0);
    expect(r.err).toContain("install VS Code");
  });

  it("warns and carries on when the install fails", () => {
    stub("omarchy-pkg-add-curated", "exit 1");
    const r = step();
    expect(r.code).toBe(0);
    expect(r.err).toContain("failed, continuing");
  });

  it("writes argv.json with a keyring only when there is none", () => {
    stub("code");
    expect(step().code).toBe(0);
    expect(readFileSync(argv(), "utf8")).toContain('"password-store"');
    writeFileSync(argv(), "{ mine }\n");
    expect(step().code).toBe(0);
    expect(readFileSync(argv(), "utf8")).toBe("{ mine }\n");
  });

  describe("launcher flags", () => {
    // The launcher runs `code`, a command-line launch: VS Code then skips the login shell's environment, so git hooks
    // ran with the bare session PATH. Arch's /usr/bin/code adds each line of ~/.config/code-flags.conf.
    const flags = () => join(t, ".config", "code-flags.conf");

    it("asks VS Code for the login shell's environment", () => {
      stub("code");
      expect(step().code).toBe(0);
      expect(readFileSync(flags(), "utf8")).toBe("--force-user-env\n");
    });

    it("adds the flag to the owner's flags once, keeping theirs", () => {
      stub("code");
      mkdirSync(join(t, ".config"));
      writeFileSync(flags(), "# mine\n--enable-features=Foo");
      expect(step().code).toBe(0);
      expect(step().code).toBe(0);
      expect(readFileSync(flags(), "utf8")).toBe("# mine\n--enable-features=Foo\n--force-user-env\n");
    });

    it("does not count a commented-out flag", () => {
      stub("code");
      mkdirSync(join(t, ".config"));
      writeFileSync(flags(), "# --force-user-env\n");
      expect(step().code).toBe(0);
      expect(readFileSync(flags(), "utf8")).toBe("# --force-user-env\n--force-user-env\n");
    });
  });

  describe("in a virtual machine", () => {
    // VS Code's GPU drawing freezes the window on a virtual GPU (QEMU virtio-gpu): the terminal's WebGL renderer hung.
    const vm = (yes: boolean) => stub("systemd-detect-virt", `exit ${yes ? 0 : 1}`);
    const KEY = '"disable-hardware-acceleration": true';

    it("turns hardware acceleration off in a new argv.json", () => {
      stub("code");
      vm(true);
      expect(step().code).toBe(0);
      const text = readFileSync(argv(), "utf8");
      expect(text).toContain(KEY);
      expect(text).toContain('"password-store"');
    });

    it("adds the key to the owner's argv.json once, keeping the rest", () => {
      stub("code");
      vm(true);
      mkdirSync(join(t, ".vscode"));
      const mine = '// mine {braces} in a comment\n{\n\t// "disable-hardware-acceleration": true,\n\t"password-store": "basic"\n}\n';
      writeFileSync(argv(), mine);
      expect(step().code).toBe(0);
      expect(step().code).toBe(0);
      const text = readFileSync(argv(), "utf8");
      expect(text.split(KEY).length - 1, "one uncommented key, plus the owner's comment").toBe(2);
      expect(text).toContain('"password-store": "basic"');
      expect(text.startsWith("// mine {braces} in a comment\n{\n")).toBe(true);
    });

    it("leaves an owner's explicit choice alone", () => {
      stub("code");
      vm(true);
      mkdirSync(join(t, ".vscode"));
      writeFileSync(argv(), '{\n  "disable-hardware-acceleration": false\n}\n');
      expect(step().code).toBe(0);
      expect(readFileSync(argv(), "utf8")).toBe('{\n  "disable-hardware-acceleration": false\n}\n');
    });

    it("keeps hardware acceleration on a real machine", () => {
      stub("code");
      vm(false);
      expect(step().code).toBe(0);
      expect(readFileSync(argv(), "utf8")).not.toContain("disable-hardware-acceleration");
    });
  });

  it("moves the Flatpak's extensions to the native app, then uninstalls the Flatpak", () => {
    stub("code");
    stub("flatpak", `case "$1" in run) printf 'a.one\\nb.two\\n' ;; esac`);
    expect(step().code).toBe(0);
    const c = calls();
    expect(c).toContain("code --install-extension a.one");
    expect(c).toContain("code --install-extension b.two");
    const uninstall = c.findIndex((l) => l.startsWith("flatpak uninstall"));
    expect(uninstall).toBeGreaterThan(c.indexOf("code --install-extension b.two"));
    expect(c[uninstall]).toContain("com.visualstudio.code");
    expect(c[uninstall]).not.toContain("--delete-data");
  });

  it("leaves Flatpak alone when the VS Code app is not installed", () => {
    stub("code");
    stub("flatpak", `[ "$1" = info ] && exit 1`);
    expect(step().code).toBe(0);
    expect(calls().filter((l) => !l.startsWith("flatpak info"))).toEqual([]);
  });

  it("keeps the Flatpak when the native app is missing, so no editor is lost", () => {
    stub("omarchy-pkg-add-curated", "exit 1");
    stub("flatpak");
    expect(step().code).toBe(0);
    expect(calls().some((l) => l.startsWith("flatpak uninstall"))).toBe(false);
  });
});
