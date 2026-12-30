#!/usr/bin/env bun
// script/sops-guard.sh (hk pre-commit) rejects a staged filter=sops file that is not SOPS-encrypted: staging through
// `-c filter.sops.clean=cat` would otherwise commit the plaintext secret. A throwaway age key, never the owner's.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const GUARD = resolve(import.meta.dir, "../../../script/sops-guard.sh");
const error = (path: string) =>
  `sops-guard: ${path} is staged unencrypted; stage it with plain git (the sops filter) and the age key`;

let repo: string;
let recipient: string;

function sh(cmd: string[], cwd = repo) {
  const p = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe", env: { ...Bun.env, GIT_CONFIG_GLOBAL: "/dev/null" } });
  return { code: p.exitCode, out: p.stdout.toString(), err: p.stderr.toString() };
}
const git = (...args: string[]) => sh(["git", "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgsign=false", ...args]);
const guard = (...paths: string[]) => sh([GUARD, ...paths]);

function stagePlain(path: string, text: string) {
  mkdirSync(join(repo, path, ".."), { recursive: true });
  writeFileSync(join(repo, path), text);
  expect(git("add", "--", path).code).toBe(0);
}

function stageEncrypted(path: string) {
  const plain = join(repo, "..", "plain");
  writeFileSync(plain, "fake-secret\n");
  const enc = sh(["sops", "--encrypt", "--age", recipient, "--input-type", "binary", "--output-type", "json", plain]);
  expect(enc.code, enc.err).toBe(0);
  stagePlain(path, enc.out);
}

beforeEach(() => {
  const t = mkdtempSync(join(tmpdir(), "sops-guard-"));
  repo = join(t, "repo");
  mkdirSync(repo);
  expect(sh(["age-keygen", "-o", join(t, "key.txt")], t).code).toBe(0);
  recipient = readFileSync(join(t, "key.txt"), "utf8").match(/public key: (age1\w+)/)![1];
  git("init", "-q", "-b", "main");
  git("config", "user.name", "t");
  git("config", "user.email", "t@t");
  // Raw staging, so the spec controls exactly what the index holds.
  git("config", "filter.sops.clean", "cat");
  git("config", "filter.sops.smudge", "cat");
  writeFileSync(join(repo, ".gitattributes"), "secret/* filter=sops\n*.env filter=sops\n*.yaml filter=sops\n");
});
afterEach(() => rmSync(join(repo, ".."), { recursive: true, force: true }));

describe("sops-guard", () => {
  it("passes an encrypted staged file", () => {
    stageEncrypted("secret/a.key");
    const r = guard("secret/a.key");
    expect(r.code, r.err).toBe(0);
  });

  it("passes an encrypted .env and .yaml, kept in their own formats", () => {
    for (const [name, text] of [["app.env", "API_KEY=fake\n"], ["conf.yaml", "api_key: fake\n"]]) {
      writeFileSync(join(repo, name), text);
      const enc = sh(["sops", "--encrypt", "--age", recipient, name]);
      expect(enc.code, enc.err).toBe(0);
      stagePlain(name, enc.out);
    }
    const r = guard("app.env", "conf.yaml");
    expect(r.code, r.err).toBe(0);
  });

  it("rejects a plaintext .env", () => {
    stagePlain("app.env", "API_KEY=fake\n");
    const r = guard("app.env");
    expect(r.code).toBe(1);
    expect(r.err).toContain(error("app.env"));
  });

  it("rejects plaintext staged under the sops filter", () => {
    stagePlain("secret/a.key", "fake-secret\n");
    const r = guard("secret/a.key");
    expect(r.code).toBe(1);
    expect(r.err).toContain(error("secret/a.key"));
  });

  it("rejects plaintext that is valid JSON", () => {
    stagePlain("secret/a.key", '{"a":1}\n');
    expect(guard("secret/a.key").code).toBe(1);
  });

  it("names every bad file, then fails once", () => {
    stagePlain("secret/a.key", "one\n");
    stagePlain("secret/b.key", "two\n");
    const r = guard("secret/a.key", "secret/b.key");
    expect(r.code).toBe(1);
    expect(r.err).toContain(error("secret/a.key"));
    expect(r.err).toContain(error("secret/b.key"));
  });

  it("checks a path with spaces", () => {
    stagePlain("secret/my key.key", "fake-secret\n");
    const r = guard("secret/my key.key");
    expect(r.code).toBe(1);
    expect(r.err).toContain(error("secret/my key.key"));
  });

  it("ignores files outside the sops filter", () => {
    stagePlain("notes.txt", "plain notes\n");
    expect(guard("notes.txt").code).toBe(0);
  });

  it("passes a staged deletion", () => {
    stageEncrypted("secret/a.key");
    expect(git("commit", "-q", "-m", "add").code).toBe(0);
    expect(git("rm", "-q", "--", "secret/a.key").code).toBe(0);
    expect(guard("secret/a.key").code).toBe(0);
    expect(guard().code).toBe(0);
  });

  it("checks all staged files when given none", () => {
    stagePlain("secret/my key.key", "fake-secret\n");
    stagePlain("notes.txt", "plain notes\n");
    const r = guard();
    expect(r.code).toBe(1);
    expect(r.err).toContain(error("secret/my key.key"));
  });
});
