#!/usr/bin/env bun
// .github/workflows/preview.yml: the bootstrap job copies the runner's checkout to /tmp/dots-src for the container's
// vscode user. git refuses a repository owned by another user ("detected dubious ownership"), so any git command there
// must run as its owner: after the chown, and as vscode.
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const WORKFLOW = readFileSync(join(import.meta.dir, "../../../.github/workflows/preview.yml"), "utf8");
const step = (name: string) => WORKFLOW.split(`- name: ${name}\n`)[1]?.split(/\n\s*- name: /)[0] ?? "";

describe("preview.yml bootstrap job", () => {
  it("runs git in the copied checkout only as vscode, after handing it to vscode", () => {
    const copy = step("Copy checkout for vscode");
    expect(copy).toContain("chown -R vscode:vscode /tmp/dots-src");
    const lines = copy.split("\n").filter((l) => !/^\s*#/.test(l) && /\bgit\b/.test(l));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toMatch(/sudo -u vscode\b/);
    expect(copy.indexOf("chown -R vscode:vscode")).toBeLessThan(copy.indexOf(lines[0]));
  });
});
