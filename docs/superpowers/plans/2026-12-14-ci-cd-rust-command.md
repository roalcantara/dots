# `/setup:ci-cd-rust` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rewrite `/setup:ci-cd-rust` as one self-contained command whose templates are tested, and prove it on toma.

**Architecture:** `config/agents/commands/setup/ci-cd-rust.md` holds five steps, then the rules, then the file templates.
Each template is a fenced block under a heading that names its path. One Bun spec extracts those blocks, fills their
placeholders and runs or parses them, so the tested text is the shipped text.

**Tech Stack:** Markdown, Bash, GitHub Actions, semantic-release 25.0.9, Bun 1.4 (`bun:test`, `Bun.YAML`), jq, ShellCheck.

**Spec:** [2026-12-14-ci-cd-rust-command-design.md](../specs/2026-12-14-ci-cd-rust-command-design.md). Read it whole; its
tables hold the rules this plan does not repeat.

## Global Constraints

- Work in the worktree `~/.local/share/dots-ci-cd-rust`, branch `feat/ci-cd-rust-command`. The main checkout's copy of
  the command is live and stays untouched until the merge.
- The command names no other project (`xcheck`, `toma`, `lida`) and no dots path. Each rule appears once, with its reason.
- Placeholders: `__BIN__` (program), `__CRATE__` (package), `__VERSION_VAR__` (build-time version variable), `__REPO__`
  (`owner/name`), `__TRIAL__` (arguments of the trial run). No others.
- Templates contain no `$ARGUMENTS`, `$1` or `${1…}`: Claude Code replaces them. Functions read named variables.
- Scripts run on macOS's Bash 3.2 as well as Linux.
- Exact versions: `semantic-release` 25.0.9, `conventional-changelog-conventionalcommits` 9.3.1,
  `@semantic-release/exec` 7.1.0. Releasing types: `feat` minor; `fix` and `perf` patch; breaking is minor before 1.0.
- Baseline tag `v0.0.1`; version on pull requests `0.0.0-ci`; required check name `Ready to merge`.
- Actions in templates carry a version tag (`actions/checkout@v7.0.1`), never a commit.
- Commits: Conventional Commits, capitalised description, named paths, through
  `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`. No push, pull request, tag or setting change.

## Review Focus

1. **A project drops a job** (no minimum-Rust job, say) and edits only one of the two lists: the mismatch must block.
   → Task 2, `the rule and the workflow name the same jobs` and `a required job that is missing blocks`.
2. **The baseline tag has no release.** The first real release must still go out. → Task 4, `the baseline tag needs no release`.
3. **A trial run that waits for input** must end, not hang until the job times out. → Task 3, `the trial run gets no input`.
4. **A program that prints another version** (built without the version variable) must never be packaged as good.
   → Task 3, `a wrong version fails`.
5. **Template text that Claude Code rewrites** would reach the project corrupted. → Task 1, `templates hold no argument
   Claude Code replaces`.

---

### Task 1: The steps, the rules and the test harness

**Files:**

- Modify: `config/agents/commands/setup/ci-cd-rust.md` (replace the whole text)
- Create: `test/integration/agents/ci-cd-rust.spec.ts`

**Interfaces:**

- Produces, in the spec file: `command: string` (the file's text); `templates(): Map<string, string>` (path to block, from
  every `` ### `path` `` heading followed by a fenced block); `template(path: string): string` (throws when absent; fills
  `__BIN__`=`demo`, `__CRATE__`=`demo-cli`, `__VERSION_VAR__`=`DEMO_VERSION`, `__REPO__`=`o/demo`, `__TRIAL__`=`list`).
- Produces, in the command: `<templates>` as the last section; later tasks add their blocks there.

- [x] **Step 1: Write the failing tests**

```ts
it("starts with its frontmatter", () => expect(command).toMatch(/^---\ndescription: .+\nargument-hint: .+\n---\n/));
it("has the five steps in order", () =>
  expect([...command.matchAll(/^## Step \d: (\w+)/gm)].map((m) => m[1])).toEqual(["Inspect", "Decide", "Build", "Prove", "Hand"]));
it("ends every step with a checkable result", () => expect(command.match(/^\*\*Done when:\*\* /gm)).toHaveLength(5));
it("depends on no other project", () => expect(command).not.toMatch(/xcheck|toma|lida|\.local\/share\/dots/i));
it("templates hold no argument Claude Code replaces", () => {
  for (const text of templates().values()) expect(text).not.toMatch(/\$ARGUMENTS|\$\{?\d/);
});
it("runs no shell command while loading", () => expect(command).not.toContain("!`"));
it("leaves no unknown placeholder", () => {
  for (const path of templates().keys()) expect(template(path)).not.toMatch(/__[A-Z_]+__/);
});
```

- [x] **Step 2: Run them and see them fail**

Run: `bun test test/integration/agents/ci-cd-rust.spec.ts`
Expected: FAIL on the steps, the results and the argument hint's position if it moved.

- [x] **Step 3: Write the command's text**

Sections, in order: `<task>` (one paragraph, then `Constraints from the user: $ARGUMENTS`), `<approval>`, the five
`## Step N: Name` sections, `<rules>`, `<templates>` (empty for now). Content comes from the spec:

- `<approval>`: pushing, pull requests and repository settings need the owner's yes each time; merging and tagging are the
  owner's own actions.
- Step 1 "Inspect", 2 "Decide", 3 "Build", 4 "Prove", 5 "Hand over": the spec's step table; its "Done when" column is the
  `**Done when:**` line. Step 1 carries the prerequisites, the private-repository case and the crates.io stop.
- Step 3 says: replace each action's version with its commit (`pinact run`, or the GitHub API), and remove a job from
  `ci.yml`, `ready.needs` and `ready.sh` together.
- Step 3 also says: when a workflow already exists, keep it until the new one has passed on a pull request, then remove it.
- Step 4 gives the dry run: a throwaway clone on `main`, a local `v0.0.1` tag when there is none, two empty commits
  (`feat: Probe`, `docs: Probe`), then the release task with `--dry-run --no-ci`. Passes when the version is right and the
  notes show the first commit and not the second.
- Step 5 lists for the owner, in this order: lock or credential blockers, push, pull request, baseline tag on the first
  commit, squash merging off, the ruleset requiring `Ready to merge`, merge. Then the proof after the first release.
- `<rules>`: the spec's Pipeline bullets, Release tooling and Recovery table, each once.

- [x] **Step 4: Run the tests**

Run: `bun test test/integration/agents/ci-cd-rust.spec.ts`
Expected: PASS

- [x] **Step 5: Commit**

```bash
g add config/agents/commands/setup/ci-cd-rust.md test/integration/agents/ci-cd-rust.spec.ts
g commit -m "ref(agents): Rewrite the Rust CI/CD command as five checked steps"
```

### Task 2: The workflow and the ready rule

**Files:**

- Modify: `config/agents/commands/setup/ci-cd-rust.md` (`<templates>`), `test/integration/agents/ci-cd-rust.spec.ts`

**Interfaces:**

- Consumes: `template(path)`.
- Produces: templates `.github/workflows/ci.yml` and `.github/ready.sh`. Job ids: `linux`, `macos`, `msrv`, `install`,
  `plan`, `build`, `ready`, `release`. `ready.sh` reads `NEEDS` (`toJSON(needs)`) and `BUILD_OPTIONAL`, and lists its jobs
  as `required=(linux macos msrv install build)`.
- Calls files from later tasks: `.github/package.sh` with `TARGET` and `VERSION` in its environment; the `release` task;
  `.github/check-releases.sh`.

- [x] **Step 1: Write the failing tests**

`rule(results, optional?)` writes `ready.sh` to a temporary folder, runs it with `bash` and returns the exit code.
`ok` is every required job with `{ result: "success" }`.

```ts
it("the rule accepts success, and a skipped build only when allowed", () => {
  expect(rule(ok)).toBe(0);
  expect(rule({ ...ok, build: { result: "skipped" } }, "true")).toBe(0);
  expect(rule({ ...ok, build: { result: "skipped" } }, "false")).toBe(1);
  expect(rule({ ...ok, build: { result: "skipped" } })).toBe(1);
});
for (const result of ["failure", "cancelled", "skipped", "pending", null])
  it(`a ${result} check blocks`, () => expect(rule({ ...ok, linux: { result } }, "true")).toBe(1));
it("a required job that is missing blocks", () => expect(rule({ build: ok.build }, "true")).toBe(1));
it("an added job counts", () => expect(rule({ ...ok, extra: { result: "failure" } }, "true")).toBe(1));
for (const raw of ["", "not json", "[]", "{}"])
  it(`unreadable results block: ${JSON.stringify(raw)}`, () => expect(ruleRaw(raw)).toBe(1));

it("the rule and the workflow name the same jobs", () => expect(requiredJobs().sort()).toEqual([...ci.jobs.ready.needs].sort()));
it("only the release waits for the checks", () => {
  expect(ci.jobs.release.needs).toContain("ready");
  expect(ci.jobs.plan.needs).toBeUndefined();
  expect([ci.jobs.build.needs].flat()).toEqual(["plan"]);
  expect(ci.jobs.ready.if).toBe("always()");
  expect(ci.jobs.ready.name).toBe("Ready to merge");
});
it("grants nothing by default and writes only where needed", () => {
  expect(ci.permissions).toEqual({});
  const writers = Object.entries(ci.jobs).filter(([, j]) => Object.values(j.permissions).includes("write")).map(([id]) => id);
  expect(writers.sort()).toEqual(["plan", "release"]);
});
it.skipIf(!Bun.which("shellcheck"))("every script passes shellcheck", …); // all templates ending in .sh
it.skipIf(!Bun.which("actionlint"))("the workflow passes actionlint", …);
```

- [x] **Step 2: Run them and see them fail**

Run: `bun test test/integration/agents/ci-cd-rust.spec.ts`
Expected: FAIL with the missing template `.github/ready.sh`.

- [x] **Step 3: Write `.github/ready.sh`**

Every job in `NEEDS` and every job in `required` must have the result `success`; `build` may be `skipped` only when
`BUILD_OPTIONAL` is exactly `true`. Print each blocking job as `<job>: <result>`; exit 1 when any blocks, when `jq` is
missing or when `NEEDS` is not a JSON object.

- [x] **Step 4: Write `.github/workflows/ci.yml`**

| Job | Name | Runs | Notes |
| --- | --- | --- | --- |
| `linux` | Full checks (Linux) | `mise run audit` | full history, Cargo cache |
| `macos` | Checks (macOS) | `mise run gate` | Cargo cache |
| `msrv` | Oldest supported Rust | `cargo check` and `cargo test` on the manifest's `rust-version` | |
| `install` | Install from source | `cargo install --locked` with version `0.0.0-ci`, then `--version` | |
| `plan` | Plan the version | release task with `--dry-run` | `main` only; output `version`; `contents: write` |
| `build` | Build and try | `bash .github/package.sh` | `if: "!cancelled() && (github.ref != 'refs/heads/main' \|\| needs.plan.outputs.version != '')"`; targets `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-unknown-linux-musl`; no cache; uploads on `main` only |
| `ready` | Ready to merge | `bash .github/ready.sh` | `BUILD_OPTIONAL: ${{ github.ref == 'refs/heads/main' }}` |
| `release` | Publish the release | `check-releases.sh`, `actions/attest`, release task, in that order | needs `ready`, `plan`, `build`; `contents`, `id-token`, `attestations` write |

Triggers: push to `main`, pull requests, manual. `cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}`. Checkouts
set `persist-credentials: false`; `linux`, `plan` and `release` set `fetch-depth: 0`. Every job has a timeout. Tool setup is
written in each job (`rustup toolchain install`, then `jdx/mise-action`), so there is no separate action file. Comments
give each job's purpose and what waits for it.

- [x] **Step 5: Run the tests**

Run: `bun test test/integration/agents/ci-cd-rust.spec.ts`
Expected: PASS, with ShellCheck and actionlint not skipped on this Mac.

- [x] **Step 6: Commit**

```bash
g add config/agents/commands/setup/ci-cd-rust.md test/integration/agents/ci-cd-rust.spec.ts
g commit -m "feat(agents): Add a tested workflow and ready rule to the Rust CI/CD command"
```

### Task 3: The packaging script and the version source

**Files:**

- Modify: `config/agents/commands/setup/ci-cd-rust.md` (`<templates>`), `test/integration/agents/ci-cd-rust.spec.ts`

**Interfaces:**

- Produces: template `.github/package.sh`, run as `TARGET=<target> VERSION=<version> bash .github/package.sh` from any
  folder; writes `dist/__BIN__-v<version>-<target>.tar.gz` and its `.sha256`. Template `src/version.rs`, holding
  `VERSION`.

- [x] **Step 1: Write the failing tests**

`pack({ target, version, program })` creates a temporary project with `README.md`, `LICENSE` and the script, puts a fake
`cargo` first on `PATH` that writes `program` (a shell script) to `target/<target>/release/demo`, runs the script and
returns `{ code, output, files }`. The default program prints `demo $DEMO_VERSION` for `--version` and `one task` for `list`;
the fake `cargo` writes the value of `DEMO_VERSION` into it.

```ts
it("packages a program that works", () => {
  const run = pack({ target: "aarch64-apple-darwin", version: "1.2.3" });
  expect(run.code).toBe(0);
  expect(run.files).toEqual(["demo-v1.2.3-aarch64-apple-darwin.tar.gz", "demo-v1.2.3-aarch64-apple-darwin.tar.gz.sha256"]);
});
it("a wrong version fails", …);               // program prints "demo 0.0.0"; code 1, output contains "expected 'demo 1.2.3'"
it("a silent trial run fails", …);            // `list` prints nothing; code 1
it("a failing trial run fails", …);           // `list` exits 3; code 1
it("the trial run gets no input", …);         // `list` runs `cat`, then prints "done"; code 0 within 5 s
it("a musl program must be static", …);       // target x86_64-unknown-linux-musl with a script; code 1, "not statically linked"
it("needs a target and a version", …);        // each missing in turn; code not 0
```

- [x] **Step 2: Run them and see them fail**

Run: `bun test test/integration/agents/ci-cd-rust.spec.ts`
Expected: FAIL with the missing template `.github/package.sh`.

- [x] **Step 3: Write `.github/package.sh`**

In order: build with `__VERSION_VAR__=$VERSION cargo build --package __CRATE__ --release --locked --target "$TARGET"`;
archive the program with `README.md` and `LICENSE` in a folder named like the archive; write and check the SHA-256; unpack
into a temporary folder; for `*-musl`, require `static-pie linked` or `statically linked` from `file -b`; require
`--version` to print exactly `__BIN__ $VERSION`; run `__BIN__ __TRIAL__` with input from `/dev/null` and require exit 0 and
some output.

- [x] **Step 4: Write `src/version.rs`**

```rust
/// Release builds set `__VERSION_VAR__`; every other build reports the manifest's version.
pub const VERSION: &str = match option_env!("__VERSION_VAR__") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};
```

Beside it, say that the manifest stays at `0.0.0`, the argument parser gets `VERSION`, and a crate published to
crates.io cannot use this.

- [x] **Step 5: Run the tests**

Run: `bun test test/integration/agents/ci-cd-rust.spec.ts`, then the same with `PATH=/bin:$PATH` so the scripts run on
macOS's Bash 3.2.
Expected: PASS both times.

- [x] **Step 6: Commit**

```bash
g add config/agents/commands/setup/ci-cd-rust.md test/integration/agents/ci-cd-rust.spec.ts
g commit -m "feat(agents): Add tested packaging to the Rust CI/CD command"
```

### Task 4: The release configuration

**Files:**

- Modify: `config/agents/commands/setup/ci-cd-rust.md` (`<templates>`), `test/integration/agents/ci-cd-rust.spec.ts`

**Interfaces:**

- Produces: templates `.releaserc.yml`, `.github/release/package.json`, `.github/check-releases.sh` and `mise.toml` (the
  `release` task only). `verifyReleaseCmd` writes `version=<next>` to `$GITHUB_OUTPUT` when it is set.

- [x] **Step 1: Write the failing tests**

`checkReleases(tags, released)` runs the script in a temporary Git repository holding `tags`, with a fake `gh` on `PATH`
that prints `released`, one per line.

```ts
it("pins the tested release tools", () =>
  expect(JSON.parse(template(".github/release/package.json")).dependencies).toEqual({
    "@semantic-release/exec": "7.1.0", "conventional-changelog-conventionalcommits": "9.3.1", "semantic-release": "25.0.9",
  }));
it("commits nothing back", () => expect(template(".releaserc.yml")).not.toMatch(/semantic-release\/(git|changelog)\b/));
it("hides every type that does not release", …); // ref, refactor, docs, chore, test, ci, build, style, revert: hidden true
it("the baseline tag needs no release", () => expect(checkReleases(["v0.0.1"], [])).toBe(0));
it("a later tag without a release blocks", () => expect(checkReleases(["v0.0.1", "v0.1.0"], [])).toBe(1));
it("tags that all have releases pass", () => expect(checkReleases(["v0.0.1", "v0.1.0"], ["v0.1.0"])).toBe(0));
it("an unreadable release list blocks", …);       // the fake gh exits 1
```

- [x] **Step 2: Run them and see them fail**

Run: `bun test test/integration/agents/ci-cd-rust.spec.ts`
Expected: FAIL with the missing template `.releaserc.yml`.

- [x] **Step 3: Write the four templates**

- `.releaserc.yml`: branch `main`; plugins in order commit-analyzer, release-notes-generator, exec, github; preset
  `conventionalcommits`; `feat` as Features, `fix` as Bug Fixes, `perf` as Performance; assets `dist/*.tar.gz` and
  `dist/*.sha256`; no comments, labels or failure issues.
- `check-releases.sh`: names each `v*` tag, except `v0.0.1`, that has no release, and prints the `gh release create` command
  that repairs it, including the archives.
- `mise.toml` `release` task: `npm ci --ignore-scripts --prefix .github/release`, then the locked `semantic-release` with
  the arguments passed on as `"$@"`. The surrounding text says to use the project's own runner when it has another.

- [x] **Step 4: Run the tests**

Run: `bun test test/integration/agents/ci-cd-rust.spec.ts`
Expected: PASS

- [x] **Step 5: Check the real notes**

In a temporary folder, install the template `package.json` and call `generateNotes` from
`@semantic-release/release-notes-generator` with the template's options and the commits `feat: A`, `docs: B`, `ci: C`.
Expected: the notes contain `A` under Features, and neither `B` nor `C`.

- [x] **Step 6: Commit**

```bash
g add config/agents/commands/setup/ci-cd-rust.md test/integration/agents/ci-cd-rust.spec.ts
g commit -m "feat(agents): Add tested release configuration to the Rust CI/CD command"
```

### Task 5: The decision record

**Files:**

- Create: `docs/adr/0004-rust-ci-cd-command.md`
- Modify: `docs/adr/README.md` (index row)

- [x] **Step 1: Write the ADR**

Title "One self-contained command for Rust CI/CD", status accepted, in the README's format. Context: the spec's "What is
wrong today" evidence and the v0.1.0 notes defect. Decision: the pipeline order, nothing committed back (link ADR 0001),
the pinned release tools, approach A, and why B and C lost. Consequences: long file, tests as the guard against stale
templates, and upgrades of the release tools need a check of the notes.

- [x] **Step 2: Run every gate**

Run: `mise run test:specs` and `hk check --all`
Expected: both exit 0. Compare any failure with `main` before calling it old.

- [x] **Step 3: Commit**

```bash
g add docs/adr/0004-rust-ci-cd-command.md docs/adr/README.md
g commit -m "docs(adr): Record the Rust CI/CD command's decisions"
```

### Task 6: The trial on toma

**Files:**

- In `~/Work/toma`, on a new worktree and branch `feat/ci-pipeline`: whatever the command calls for.
- In dots: `config/agents/commands/setup/ci-cd-rust.md` and its spec, for each gap found.

- [x] **Step 1: Run the command with fresh eyes**

A fresh agent gets only the command file, the toma worktree and these owner choices: checks on Linux and macOS; release
targets `aarch64-apple-darwin` and `x86_64-apple-darwin`; trial run `init zsh`. It gets neither this plan nor the spec. It
follows steps 1 to 4, stops before step 5's owner actions, and lists everything it had to guess.

- [x] **Step 2: Check its claims**

Run in the toma worktree, and expect exit 0 from each: `mise run gate`, `mise run audit`, `actionlint`,
`zizmor .github`, `TARGET=aarch64-apple-darwin VERSION=0.0.0-ci bash .github/package.sh`, then the dry run from step 4 of
the command. Also check that `mise.lock` covers `linux-x64` and `macos-arm64`, every action has a commit, no `__NAME__`
placeholder is left, and every check `gate` ran before still runs.

- [x] **Step 3: Fix each gap in the command first**

For each guess or failure: add a failing test when a template was wrong, correct the command, then carry the correction
to toma. Passes when no guess is left that the command should have answered.

- [x] **Step 4: Commit in each repository**

Dots: `fix(agents): Close the gaps the first Rust CI/CD trial found`. Toma: Conventional Commits of its own, on its branch.

- [x] **Step 5: Run dots' gates again and hand over**

Run: `mise run test:specs` and `hk check --all`
Expected: both exit 0. Report to the owner: the gaps found, toma's list of owner actions, and both branches ready to push.
