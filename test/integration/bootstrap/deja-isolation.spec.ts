#!/usr/bin/env bun
// The real ~/.local/share/deja is never touched by a deja spec: every deja shell in the suite runs against a
// dejaSandbox (a temp HOME whose socket, database and init file stay in the sandbox), and this guard compares the
// real folder before and after. A fallback that reaches the real HOME shows up as a changed folder here.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dejaSandbox, hasDeja, realDejaSnapshot } from "./support/deja-sandbox";
import { zshEnv } from "./support/interactive-zsh";

const HOME = process.env.HOME as string;

// preexec/precmd only run for commands entered at a real prompt (`zsh -c` never reaches a prompt), so the shell is
// driven under zpty: read until startup output settles, type the line with Enter, poll the sandbox database until
// the daemon has recorded it (output is read throughout so the pty buffer never fills), then exit.
const typeAtPrompt = (env: Record<string, string>, line: string, pattern: string, db: string): void => {
  const driver = `
    zmodload zsh/zpty || exit 1
    zpty -b z "env -i HOME=$1 TERM=xterm-256color LIG_DISABLE=1 $2 $3 zsh -il"
    typeset -F SECONDS=0 last=0
    typeset -i got=0
    while (( SECONDS < 10 )); do
      if zpty -r -t z chunk 2>/dev/null; then got=1; last=$SECONDS; else
        (( got )) && (( SECONDS - last > 0.45 )) && break
        sleep 0.05
      fi
    done
    zpty -w z "$4"
    typeset -F end=$(( SECONDS + 6 ))
    while (( SECONDS < end )); do
      if zpty -r -t z chunk 2>/dev/null; then :; else sleep 0.05; fi
      [[ -n $(sqlite3 "$5" "select 1 from commands where command like '%$6%' limit 1" 2>/dev/null) ]] && break
    done
    zpty -w z 'exit'
    sleep 0.2
    zpty -d z`;
  const words = Object.entries(env).map(([k, v]) => `${k}=${v}`);
  const p = Bun.spawnSync(
    ["zsh", "-f", "-c", driver, "drv", HOME, zshEnv.join(" "), words.join(" "), line, db, pattern],
    { stdout: "pipe", stderr: "pipe", env: { HOME } },
  );
  expect(p.stderr.toString()).toBe("");
};

describe.skipIf(!hasDeja)("deja sandbox isolation", () => {
  let real: Record<string, string>;
  let sb: ReturnType<typeof dejaSandbox>;

  beforeAll(() => {
    real = realDejaSnapshot();
    sb = dejaSandbox(["echo one"]);
  });
  afterAll(() => {
    sb.stop();
    expect(realDejaSnapshot()).toEqual(real);
  });

  it("the sandbox daemon answers", () => {
    const p = spawnSync("deja", ["ping"], { env: { ...process.env, HOME: sb.home }, encoding: "utf8" });
    expect(p.status).toBe(0);
  });

  it("the sandbox init file points at the sandbox", () => {
    const init = readFileSync(sb.init, "utf8");
    expect(init).toContain(join(sb.home, ".local/share/deja/sock"));
    expect(init).not.toContain(`${HOME}/.local/share/deja/sock`);
  });

  it("a sandboxed shell records into the sandbox only", () => {
    typeAtPrompt(sb.env, "print hello-sandbox", "hello-sandbox", sb.db);
    const p = spawnSync("sqlite3", [sb.db, "select count(*) from commands where command like '%hello-sandbox%'"], {
      encoding: "utf8",
    });
    expect(p.status).toBe(0);
    expect(Number(p.stdout.trim())).toBeGreaterThanOrEqual(1);
  });
});
