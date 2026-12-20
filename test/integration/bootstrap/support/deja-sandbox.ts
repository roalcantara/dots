// A throwaway deja home for the deja specs: deja's data folder is fixed at $HOME/.local/share/deja (no environment
// override), and the init file it writes holds absolute paths to its binary and socket, so specs get a temp HOME
// with its own database, daemon socket and init file, and point the shell at the init file through DOTS_DEJA_INIT.
// The real ~/.local/share/deja is only ever read, by realDejaSnapshot, for the isolation guard.
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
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

  return {
    home,
    init,
    db,
    env: { DOTS_SUGGEST: "deja", DOTS_DEJA_INIT: init },
    stop() {
      daemon.kill("SIGTERM");
      until(() => !existsSync(sock), 2000);
      if (existsSync(sock)) daemon.kill("SIGKILL");
      rmSync(home, { recursive: true, force: true });
    },
  };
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
