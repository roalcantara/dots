// A throwaway deja home for the deja specs: deja's data folder is fixed at $HOME/.local/share/deja (no environment
// override), and the init file it writes holds absolute paths to its binary and socket, so specs get a temp HOME
// with its own database, daemon socket and init file, and point the shell at the init file through DOTS_DEJA_INIT.
// The real ~/.local/share/deja is only ever read, by realDejaSnapshot, for the isolation guard.
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOME = process.env.HOME as string;
const DEJA = Bun.which("deja");

export const hasDeja: boolean = DEJA !== null;

export interface DejaSandbox {
  home: string;
  init: string;
  db: string;
  env: Record<string, string>;
  stop(): void;
}

// deja's unix socket must stay within 103 bytes or it falls back to a socket under $TMPDIR, away from the home.
const MAX_SOCK_PATH = 103;

const sleepSync = (ms: number) => Bun.sleepSync(ms);

const until = (ready: () => boolean, timeoutMs = 3000): boolean => {
  const end = Date.now() + timeoutMs;
  while (!ready() && Date.now() < end) sleepSync(20);
  return ready();
};

const deja = (args: string[], home: string) => {
  const p = Bun.spawnSync([DEJA as string, ...args], {
    env: { ...process.env, HOME: home },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (p.exitCode !== 0) {
    throw new Error(`deja ${args.join(" ")} failed (${p.exitCode}): ${p.stderr.toString()}`);
  }
  return p.stdout.toString();
};

// Makes a temp HOME, imports `history` into its database, starts its daemon and writes its init file.
export function dejaSandbox(history: string[]): DejaSandbox {
  const home = mkdtempSync(join(tmpdir(), "dots-deja-"));
  const sock = join(home, ".local/share/deja/sock");
  if (sock.length > MAX_SOCK_PATH) {
    rmSync(home, { recursive: true, force: true });
    throw new Error(`deja sandbox socket path is ${sock.length} bytes (max ${MAX_SOCK_PATH}): ${sock}`);
  }

  // Extended-history format, most recent last so the last line ranks first in deja's frecency.
  const now = Math.floor(Date.now() / 1000);
  const seed = join(home, "seed-history");
  writeFileSync(seed, history.map((cmd, i) => `: ${now - (history.length - i) * 60}:0;${cmd}\n`).join(""));

  deja(["import", "--file", seed], home);

  const daemon = Bun.spawn([DEJA as string, "daemon"], {
    env: { ...process.env, HOME: home },
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  });
  if (!until(() => existsSync(sock))) {
    daemon.kill();
    rmSync(home, { recursive: true, force: true });
    throw new Error(`deja daemon did not create ${sock}`);
  }

  deja(["init", "zsh"], home);

  const init = join(home, ".local/share/deja/init.zsh");
  const db = join(home, ".local/share/deja/deja.db");

  // The test shell keeps the real HOME, and deja's init calls its binary for fallbacks (start a daemon, record or query
  // when the socket fails, refresh the init file): each would use the real ~/.local/share/deja. Point DEJA_BIN at a
  // wrapper that runs deja with the sandbox HOME, and empty the binary stamp, which turns the init refresh off.
  const bin = join(home, "bin/deja");
  mkdirSync(join(home, "bin"));
  writeFileSync(bin, `#!/bin/sh\nHOME='${home}' exec '${DEJA}' "$@"\n`);
  chmodSync(bin, 0o755);
  const patched = readFileSync(init, "utf8")
    .replace(/^typeset -g DEJA_BIN=.*$/m, `typeset -g DEJA_BIN="${bin}"`)
    .replace(/^typeset -g _DEJA_BIN_STAMP=.*$/m, `typeset -g _DEJA_BIN_STAMP=""`);
  if (!patched.includes(`DEJA_BIN="${bin}"`) || !patched.includes('_DEJA_BIN_STAMP=""')) {
    daemon.kill();
    rmSync(home, { recursive: true, force: true });
    throw new Error(`deja init layout changed: DEJA_BIN or _DEJA_BIN_STAMP not found in ${init}`);
  }
  writeFileSync(init, patched);

  return {
    home,
    init,
    db,
    env: { DOTS_SUGGEST: "deja", DOTS_DEJA_INIT: init },
    stop() {
      // A shell may have restarted the daemon through the wrapper: stop that one too.
      const pidFile = join(home, ".local/share/deja/daemon.pid");
      const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8").trim()) : 0;
      if (pid > 0 && pid !== daemon.pid) {
        try {
          process.kill(pid, "SIGTERM");
        } catch {}
      }
      daemon.kill("SIGTERM");
      until(() => !existsSync(sock), 2000);
      if (existsSync(sock)) daemon.kill("SIGKILL");
      rmSync(home, { recursive: true, force: true });
      assertRealDejaUntouched();
    },
  };
}

// The real deja folder as the first spec that imported this module found it. Bun runs every spec file in one process,
// so this guards the whole suite: each sandbox's stop() checks it, whichever file the sandbox belongs to.
const realAtStart = realDejaSnapshot();

// Absent at the start (no deja in use here): still absent. Present (the owner's live deja, whose daemon writes as they
// type): no file added or removed; sizes and times are the owner's to change.
export function assertRealDejaUntouched(): void {
  const now = realDejaSnapshot();
  // SQLite adds and drops its -wal/-shm/-journal files on its own; the database and the rest must stay as they were.
  const files = (s: Record<string, string>) => Object.keys(s).filter((f) => !/-(wal|shm|journal)$/.test(f)).sort();
  if (files(now).join("\n") !== files(realAtStart).join("\n")) {
    throw new Error(`a deja spec changed the real ~/.local/share/deja: ${JSON.stringify({ before: files(realAtStart), after: files(now) })}`);
  }
}

// Every file under the real ~/.local/share/deja as `path -> "size:mtimeMs"`; empty when the folder is missing.
export function realDejaSnapshot(): Record<string, string> {
  const dir = join(HOME, ".local/share/deja");
  const snapshot: Record<string, string> = {};
  if (!existsSync(dir)) return snapshot;
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else {
        const st = statSync(p);
        snapshot[p] = `${st.size}:${st.mtimeMs}`;
      }
    }
  };
  walk(dir);
  return snapshot;
}
