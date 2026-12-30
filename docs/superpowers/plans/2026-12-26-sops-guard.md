# SOPS Guard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the `AGENTS.md` git wrapper rule with a pre-commit guard that rejects any staged `filter=sops` file
that is not SOPS-encrypted.

**Architecture:** `script/sops-guard.sh` checks each staged `filter=sops` blob with `sops filestatus`; an hk step in
`stagingLinters` runs it at pre-commit, `check` and `fix`. The docs then tell agents to use plain git.

**Tech Stack:** bash, sops 3.13, age, hk 2.0.1 (`hk.pkl`), Bun specs.

**Spec:** `docs/superpowers/specs/2026-12-26-sops-guard-design.md`

## Global Constraints

- Branch `fix/install-omarchy`, no worktree. Stage named paths only; never print or commit secrets.
- Do not change `script/clean.sops.sh`, `script/smudge.sops.sh` or `.gitattributes`.
- Keep the deliberate `clean=cat` uses that never commit (specs, `config/sops/tasks.toml`) and the published blog post.
- The guard only checks; it never rewrites files (no hk `fix`).
- Error line, exact: `sops-guard: <path> is staged unencrypted; stage it with plain git (the sops filter) and the age key`.
- Gates: `mise run test:specs`, `hk check --all`.

## Review Focus

- A plaintext file that is valid JSON (`{"a":1}`) staged under `filter=sops`: `filestatus` says `encrypted:false`; must fail.
- A path with spaces under a `filter=sops` glob: must be checked, not split.
- A staged deletion of a SOPS file: must pass (no blob to check).
- Several bad files in one commit: every one is named, then one non-zero exit.
- `hk check --all` on this repo with the 8 real SOPS files: must pass (no false positive on committed ciphertext).

---

### Task 1: The guard and its hk step

**Files:**
- Create: `script/sops-guard.sh`
- Modify: `hk.pkl` (`stagingLinters`)
- Test: `test/integration/hooks/sops-guard.spec.ts`

**Interfaces:**
- Produces: `script/sops-guard.sh [path]...` — exit 0 when every staged `filter=sops` path among the arguments (all
  staged paths when none) is SOPS-encrypted or deleted; otherwise prints the error line per bad path to stderr, exit 1.

- [x] **Step 1: Write the failing spec** in `test/integration/hooks/sops-guard.spec.ts`. Scratch repo per test
  (`git init`, `.gitattributes` with `secret/* filter=sops`, `git config filter.sops.clean cat`,
  `filter.sops.smudge cat` so staging is raw); a throwaway age key from `age-keygen -o <tmp>/key.txt`, encrypting with
  `sops --encrypt --age <recipient> --input-type binary --output-type json`. Run the script from the repo root
  (`cwd: repo`, path `resolve(import.meta.dir, "../../../script/sops-guard.sh")`). Cases, each asserting exit code and
  stderr:
  - `passes an encrypted staged file` → code 0.
  - `rejects plaintext staged under the sops filter` → code 1, stderr has the exact error line for `secret/a.key`.
  - `rejects plaintext that is valid JSON` (`{"a":1}`) → code 1.
  - `names every bad file, then fails once` (two plaintext files) → code 1, both paths in stderr.
  - `checks a path with spaces` (`secret/my key.key`, plaintext) → code 1, the full path in stderr.
  - `ignores files outside the sops filter` (plaintext `notes.txt`) → code 0.
  - `passes a staged deletion` (commit an encrypted file, `git rm`) → code 0.
  - `checks all staged files when given none` (plaintext staged, no args) → code 1.

- [x] **Step 2: Run it; expect FAIL** (script missing): `bun test test/integration/hooks/sops-guard.spec.ts`.

- [x] **Step 3: Implement `script/sops-guard.sh`.** `set -euo pipefail`; paths = args, else
  `git diff --cached --name-only -z --diff-filter=d` (read NUL-separated); for each, skip unless
  `git check-attr filter -- "$p"` ends in `: sops`, skip when `git cat-file -e ":$p"` fails (deleted); write
  `git show ":$p"` to a `mktemp` file (removed by a trap); pass when
  `sops filestatus --input-type json "$tmp" 2>/dev/null` prints `"encrypted":true`; else print the error line and
  remember the failure. Exit 1 after the loop if any failed. Header comment says why (`clean=cat` commits plaintext).

- [x] **Step 4: Run the spec; expect PASS.**

- [x] **Step 5: Add the hk step** in `hk.pkl` `stagingLinters`: `["sops-guard"] { check = "script/sops-guard.sh
  {{files}}" }` with a one-line comment (no glob: attributes cannot be a glob; the script filters). Verify:
  `hk check --all` passes on the repo's 8 SOPS files, and in a scratch clone of this repo staging a plaintext
  `config/wakatime/.wakatime.cfg` with `git -c filter.sops.clean=cat add` makes `hk check` fail with the error line
  (do not print the file; use a fake value).

- [x] **Step 6: Commit** `script/sops-guard.sh hk.pkl test/integration/hooks/sops-guard.spec.ts`:
  `feat(git): Reject unencrypted SOPS files on commit`.

### Task 2: The rule and the docs

**Files:**
- Modify: `AGENTS.md` (Hard rules, the SOPS bullet), `docs/CONTRIBUTING.md` ("SOPS filter wrapper" section),
  `TODO.yaml` (`#B4Rz`)

**Interfaces:**
- Consumes: the hk step name `sops-guard` and the script path from Task 1.

- [x] **Step 1: Replace the `AGENTS.md` bullet** with, exactly: "**SOPS files:** use plain `git`: the `sops` filters
  (`.gitattributes`) encrypt on commit and need the age key (`~/.config/sops/age/keys.txt`). Without the key, do not
  stage those files. Never pass `-c filter.sops.clean=cat` to a commit: the pre-commit `sops-guard` rejects plaintext."

- [x] **Step 2: Rewrite the `CONTRIBUTING.md` section** as "SOPS files": plain git; the filters need the age key;
  `script/sops-guard.sh` (hk pre-commit) rejects a staged plaintext secret; drop the `g()` snippet.

- [x] **Step 3: Close `#B4Rz`** with `xc` from the repo root (status Done, a comment naming the commit of Task 1).

- [x] **Step 4: Gates:** `mise run test:specs` and `hk check --all` pass;
  `grep -rn "filter.sops.clean=cat" AGENTS.md docs/CONTRIBUTING.md` prints nothing.

- [x] **Step 5: Commit** `AGENTS.md docs/CONTRIBUTING.md TODO.yaml`, plus this plan and the spec:
  `docs(agents): Use plain git with the SOPS guard`.
