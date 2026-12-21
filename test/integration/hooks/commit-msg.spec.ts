#!/usr/bin/env bun
// The repo's own commit-msg hook: hk.pkl runs quick-commitlint with .quick-commitlint.json, the rules of
// docs/CONTRIBUTING.md section 2. Each case runs the real hook on a message file; nothing is committed.
import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dir, "../../..");
const longLine = "word ".repeat(18).trim();
const longUrl = `https://example.com/${"a".repeat(90)}`;

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "commit-msg-"));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function lint(message: string) {
  const file = join(dir, "COMMIT_EDITMSG");
  writeFileSync(file, message);
  // -q as in the installed hook (setup:hooks), so the output checked is what a blocked commit prints.
  const p = Bun.spawnSync(["hk", "run", "commit-msg", "-q", file], { cwd: REPO, stdout: "pipe", stderr: "pipe" });
  return { code: p.exitCode, out: p.stdout.toString() + p.stderr.toString() };
}

const accepted: Record<string, string> = {
  "a plain subject": "feat(cli): Add search command\n",
  "a 50-character subject": `feat(cli): Add ${"x".repeat(35)}\n`,
  "a breaking marker and footer": `feat(cli)!: Change the output\n\nBREAKING CHANGE: ${longLine}\n`,
  "mixed-case names": "fix(zsh): Load OpenCode after PATH\n",
  "the revert type": "revert(cli): Drop the search command\n",
  "a long URL alone or in a sentence": `docs: Link the guide\n\nSee ${longUrl} for more.\n\n${longUrl}\n`,
  "a long trailer": `fix: Load it\n\nWhy.\n\nCo-authored-by: Some Long Name <${"a".repeat(60)}@example.com>\n`,
  "git's comments and the commit -v diff": `fix: Load it\n# ${longLine}\n# ------------------------ >8 ------------------------\n+${longLine}\n`,
  "a merge": "Merge pull request #1 from roalcantara/some/very-long-branch-name-for-a-merge\n",
  "a git revert": 'Revert "feat(cli): Add search command with a subject that is long"\n',
  "a fixup": "fixup! feat(cli): Add search command\n",
};

const rejected: Record<string, [message: string, rule: string]> = {
  "no type": ["Enhance window movement\n", "type-empty"],
  "an unlisted type": ["refactor(cli): Move search\n", "type-enum"],
  "a lowercase description": ["feat(cli): add search command\n", "subject-case"],
  "a trailing period": ["feat(cli): Add search command.\n", "subject-full-stop"],
  "a 51-character subject": [`feat(cli): Add ${"x".repeat(36)}\n`, "header-max-length"],
  "a body with no blank line before it": ["feat(cli): Add search\nIt searches.\n", "body-leading-blank"],
  "a body line over 72 characters": [`feat(cli): Add search\n\n${longLine}\n`, "body-max-line-length"],
};

describe("commit-msg hook", () => {
  for (const [name, message] of Object.entries(accepted)) {
    it(`accepts ${name}`, () => expect(lint(message)).toMatchObject({ code: 0 }), 30_000);
  }
  for (const [name, [message, rule]] of Object.entries(rejected)) {
    it(`rejects ${name}, naming the rule`, () => {
      const r = lint(message);
      expect(r.code).not.toBe(0);
      expect(r.out).toContain(rule);
    }, 30_000);
  }

  it("allows exactly the types docs/CONTRIBUTING.md lists", () => {
    const rules = JSON.parse(readFileSync(join(REPO, ".quick-commitlint.json"), "utf8")).rules;
    const section = readFileSync(join(REPO, "docs/CONTRIBUTING.md"), "utf8").split("### Allowed commit types")[1]!.split("\n## ")[0]!;
    const documented = [...section.matchAll(/^\| `(\w+)` \|/gm)].map((m) => m[1]!);
    expect([...rules["type-enum"][2]].sort()).toEqual(documented.sort());
  });
});
