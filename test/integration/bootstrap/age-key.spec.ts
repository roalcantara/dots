#!/usr/bin/env bun
// bootstrap:age:key ensures config/age/keys.txt exists (mode 0600) from DOTS_AGE_KEY or a hidden terminal prompt
// (only when missing, never printing it) and links ~/.config/age to the checkout's config/age.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runStep } from "./step";

const STEP = "age/key.sh";
const FAKE_KEY = "AGE-SECRET-KEY-1TESTKEY";
const EXISTING_KEY = "AGE-SECRET-KEY-1EXISTING";

let t: string;
let home: string;
let dots: string;

beforeEach(() => {
  t = mkdtempSync(join(tmpdir(), "age-key-"));
  home = join(t, "home");
  dots = join(home, ".local", "share", "dots");
  mkdirSync(join(dots, "config", "age"), { recursive: true });
});

afterEach(() => rmSync(t, { recursive: true, force: true }));

function run(extra: Record<string, string> = {}, opts: { noTty?: boolean } = {}) {
  return runStep(
    STEP,
    {
      PATH: "/usr/bin:/bin",
      HOME: home,
      DOTS_DIR: dots,
      usage_profile: "desktop",
      ...extra,
    },
    opts,
  );
}

describe("bootstrap:age:key", () => {
  it("writes the key from DOTS_AGE_KEY, mode 0600", () => {
    const r = run({ DOTS_AGE_KEY: FAKE_KEY, DOTS_TTY: join(t, "no-tty") });
    expect(r.code).toBe(0);

    const keyFile = join(dots, "config", "age", "keys.txt");
    expect(readFileSync(keyFile, "utf8")).toBe(`${FAKE_KEY}\n`);
    expect(statSync(keyFile).mode & 0o777).toBe(0o600);
    expect(r.out).not.toContain(FAKE_KEY);
    expect(r.err).not.toContain(FAKE_KEY);
  });

  it("asks on the terminal when DOTS_AGE_KEY is unset", () => {
    const tty = join(t, "fake-tty");
    writeFileSync(tty, `${FAKE_KEY}\n`);

    const r = run({ DOTS_TTY: tty });
    expect(r.code).toBe(0);

    const keyFile = join(dots, "config", "age", "keys.txt");
    expect(readFileSync(keyFile, "utf8")).toBe(`${FAKE_KEY}\n`);
    expect(statSync(keyFile).mode & 0o777).toBe(0o600);
    expect(r.out).not.toContain(FAKE_KEY);
    expect(r.err).not.toContain(FAKE_KEY);
  });

  it("never asks again when the key exists", () => {
    const keyFile = join(dots, "config", "age", "keys.txt");
    writeFileSync(keyFile, `${EXISTING_KEY}\n`, { mode: 0o600 });
    const oldTime = new Date("2020-01-01T00:00:00Z");
    utimesSync(keyFile, oldTime, oldTime);
    const beforeMtime = statSync(keyFile).mtimeMs;

    const r = run({ DOTS_TTY: join(t, "missing-tty") }, { noTty: true });
    expect(r.code).toBe(0);
    expect(readFileSync(keyFile, "utf8")).toBe(`${EXISTING_KEY}\n`);
    expect(statSync(keyFile).mtimeMs).toBe(beforeMtime);
  });

  it("rejects a value that is not an age secret key", () => {
    const r = run({ DOTS_AGE_KEY: "not-a-valid-key", DOTS_TTY: join(t, "missing-tty") });
    expect(r.code).not.toBe(0);
    expect(existsSync(join(dots, "config", "age", "keys.txt"))).toBe(false);
  });

  it("fails naming DOTS_AGE_KEY without a terminal", () => {
    const r = run({ DOTS_TTY: join(t, "missing-tty") }, { noTty: true });
    expect(r.code).not.toBe(0);
    expect(r.err).toContain("DOTS_AGE_KEY");
    expect(existsSync(join(dots, "config", "age", "keys.txt"))).toBe(false);
  });

  it("links ~/.config/age and leaves a real folder alone", () => {
    const r1 = run({ DOTS_AGE_KEY: FAKE_KEY, DOTS_TTY: join(t, "missing-tty") });
    expect(r1.code).toBe(0);
    const ageLink = join(home, ".config", "age");
    expect(lstatSync(ageLink).isSymbolicLink()).toBe(true);
    expect(readlinkSync(ageLink)).toBe("../.local/share/dots/config/age");

    // Replace link with a real directory and ensure a rerun leaves it alone.
    rmSync(ageLink);
    mkdirSync(ageLink, { recursive: true });
    writeFileSync(join(ageLink, "keep.txt"), "keep\n");

    const r2 = run({ DOTS_TTY: join(t, "missing-tty") }, { noTty: true });
    expect(r2.code).toBe(0);
    expect(lstatSync(ageLink).isDirectory()).toBe(true);
    expect(readFileSync(join(ageLink, "keep.txt"), "utf8")).toBe("keep\n");
  });

  it("does nothing in the container profile", () => {
    const r = run({ usage_profile: "container", DOTS_TTY: join(t, "missing-tty") }, { noTty: true });
    expect(r.code).toBe(0);
    expect(existsSync(join(dots, "config", "age", "keys.txt"))).toBe(false);
    expect(existsSync(join(home, ".config", "age"))).toBe(false);
  });
});
