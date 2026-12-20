#!/usr/bin/env bun
// The real ~/.local/share/deja is never touched by a deja spec: every deja shell in the suite runs against a
// dejaSandbox (a temp HOME whose socket, database and init file stay in the sandbox), and this guard compares the
// real folder before and after. A fallback that reaches the real HOME shows up as a changed folder here.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { dejaSandbox, hasDeja, realDejaSnapshot } from "./support/deja-sandbox";

const HOME = process.env.HOME as string;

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

  it.todo("a sandboxed shell records into the sandbox only");
});
