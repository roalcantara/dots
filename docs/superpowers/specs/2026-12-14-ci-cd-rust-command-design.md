# `/setup:ci-cd-rust`: one self-contained command

Date: 2026-12-14 · Branch: `feat/ci-cd-rust-command` · Size: a project (full design)

## Intent

`config/agents/commands/setup/ci-cd-rust.md` sets up a CI/CD pipeline in any Rust command-line project. Its current
text teaches a release model that has since failed in practice, so a project set up today would inherit the failure.

Rewrite it from what real pipelines proved, and record the reasons in dots so they outlive this spec. The evidence is
dots' [ADR 0001](../../adr/0001-releases.md) and the first release (v0.1.0, 2026-12-14) of xcheck, a Rust CLI. The first
project to use the result is toma, which has no pipeline yet.

## What is wrong today

| The command says | What happened | It should say |
| --- | --- | --- |
| semantic-release commits the changelog and version to `main` with `[skip ci]` | The commit lands before the tag; a failed tag push then releases the same version twice (ADR 0001). It also clashes with a required check on `main` | Nothing is committed back: GitHub Releases are the changelog and the version is set at build time |
| `plan` waits for lint and test | The wait adds time and protects nothing: `plan` publishes nothing | `plan` and `build` start at once; only `release` waits for the checks |
| Package, and use macOS, only when releasing | The first release is the first time the release build runs | Build, unpack and run every release archive on each pull request |
| Baseline tag `v0.1.0` | The first `feat` would release v0.2.0 | Baseline `v0.0.1` on the first commit: the first `feat` releases v0.1.0 |
| Create `ci:lint`, `ci:test` and similar tasks | Projects already have a gate; new tasks repeat its checks | Reuse the project's tasks and add only what is missing |
| Examples call `/ci-cd-rust` | The command is listed as `setup:ci-cd-rust` | `/setup:ci-cd-rust` |

The lessons, blueprint and checklist also state most rules three times, so a change needs three edits.

## Goals

1. One file an agent can follow in any Rust CLI repository, without opening another repository.
2. Every step ends in a result the agent can check.
3. Templates that cannot break unnoticed: dots' tests run them.
4. The reasons recorded in an ADR.
5. Proven on toma before the branch is merged.

## Non-goals

- Publishing to crates.io, Homebrew taps, installers, and Apple signing or notarisation.
- Library-only crates, GUI apps and Windows builds.
- Changing dots' own release workflow.
- Fixing xcheck's release notes: a separate pull request there, which this work does not wait for.

## Anti-goals

- Naming another project, or a path in dots, inside the command.
- Dropping a check the project already runs.
- Pushing, opening a pull request, changing repository settings, merging or tagging without the owner's yes.

## Approaches

| Approach | Trade-off | Verdict |
| --- | --- | --- |
| **A. One self-contained command** with its templates inline | Works offline and depends on nothing; a long file whose templates are copies | **Chosen** by the owner, to avoid coupling the projects |
| B. A short command plus template files in dots | Templates are real files, easy to lint; the command then depends on a dots checkout | Rejected |
| C. A short command that reads xcheck's pipeline as the example | No copies, and proven by real releases; every future project depends on xcheck | Rejected: high coupling |

A's two costs are handled below: length by stating each rule once, stale templates by testing them.

## The command

Frontmatter stays first (`description`, `argument-hint`). The steps come next and the templates last, so an agent reads
the whole process before any code. Each rule appears once, with its reason in a clause beside it.

### Five steps

| Step | What the agent does | Done when |
| --- | --- | --- |
| 1. Inspect | Reads the project's conventions, tasks, hooks, existing workflows, tags, platforms, version source and repository settings | A table lists every check, which task runs it and on which system; each prerequisite is met or named as a blocker |
| 2. Decide | Proposes platforms, checks per system, releasing commit types and the trial run of the program, each with a default taken from the project | The owner has approved the choices |
| 3. Build | Adapts the templates, the version source, the docs and an ADR if the project keeps them | Every check from step 1 still runs; no placeholder is left |
| 4. Prove | Runs the checks, the packaging script, the ready-rule tests, the workflow linters and a release dry run, all locally | Each has passed, with its output shown |
| 5. Hand over | Lists what needs the owner, then verifies the pull request and the first release once they exist | The owner has the list; after a release, the downloaded files pass the checks below |

### Prerequisites that block

- A lock file for the project's tools that covers the CI systems, when CI installs from it.
- Conventional Commits enforced by a hook or a check.
- A merge policy that keeps commit types: squash merging off, or pull request titles checked.
- A push credential with the `workflow` scope; without it GitHub refuses changes to workflow files.

Two findings change the design instead of blocking:

- **Private repository:** leave signing out unless the owner's GitHub plan includes it, and say so.
- **Crate published to crates.io** (`publish` is not `false`): stop and ask, because crates.io needs the version in the
  manifest.

### Pipeline

```text
checks (Linux, macOS, oldest Rust, install) ─┐
                                             ├─ ready ─┐
plan (main only) ─ build and try ────────────┘         ├─ release (main, when there is a version)
  └────────────────────────────────────────────────────┘
```

- **Checks:** each check once per system. A job is left out when the project gives it nothing to prove; for example,
  "oldest Rust" when the declared minimum is the pinned toolchain.
- **Platforms:** checks run on Linux and on every system the project ships. Release targets are only those the owner
  wants to support.
- **Build and try:** pull requests use version `0.0.0-ci`. Linux programs are static musl builds, and the script checks
  that. Release builds use no Cargo cache. Archives are uploaded only on `main`.
- **Trial run:** `--version` plus one command that needs no network, account or terminal. For an interactive program,
  `--version` and `--help`.
- **Ready to merge:** always runs. A needed job that failed, was cancelled, was skipped or is missing blocks. The one
  exception is a skipped build on `main`, when no release is due.
- **Release:** check that every `v*` tag except the baseline `v0.0.1` has a release, sign the archives, then let
  semantic-release tag and publish. The baseline never gets a release. Signing comes first so that its failure leaves no tag.
- **Runs on `main`** are never cancelled. GitHub keeps one waiting run and replaces it with the newest, which loses
  nothing because semantic-release reads every commit since the last tag.
- **Permissions:** none by default, then the least each job needs. Actions are pinned by commit.

### Release tooling

`semantic-release` 25.0.9, `conventional-changelog-conventionalcommits` 9.3.1 and `@semantic-release/exec` 7.1.0, behind
a lock file. Tested on 2026-12-14: with this set, `hidden: true` keeps `docs`, `ci` and `chore` out of the notes. Preset
10.4.1 ignores that option and needs `effect: hidden`, which is how every such commit reached xcheck's v0.1.0 notes.

The command therefore pins the set and requires reading the notes of a dry run that contains a `feat` and a `docs`
commit. A newer set is fine once that passes.

### Templates

| File | Why it is a template |
| --- | --- |
| `.github/workflows/ci.yml` | The order, conditions and permissions are easy to get subtly wrong |
| `.github/ready.sh` | The rule must fail closed |
| `.github/package.sh` | One script for CI and a terminal, so a failure can be reproduced |
| `.releaserc.yml`, `.github/release/package.json` and the `release` task | Versions and options must match |

Placeholders are written `__BIN__`, `__CRATE__` and `__VERSION_VAR__`, which cannot be confused with GitHub's
`${{ }}`. Claude Code replaces `$ARGUMENTS` and `$1`-style arguments inside a command file, so the scripts avoid both and
read their inputs from named variables (`TARGET`, `VERSION`). Actions are written with a version and no commit;
the agent looks up the commit when it runs, so the command carries no stale pins. Dependabot, documentation, the ADR
and tests for the ready rule are described, not templated, because they follow the project's own style.

### Recovery

| Failure | What to do |
| --- | --- |
| Before the tag | Fix the cause and rerun; nothing was published |
| After the tag, before the release exists | A rerun does nothing. Create the release by hand from the notes in the log, and attach the archives |

### Proof after the first release

Download the files as a user would, then check: every expected file is there, checksums match, signatures verify, the
program prints the released version, and the notes show only the intended commit types. Report the pipeline's duration,
with the old one beside it when there was one.

## Tests

`test/integration/agents/ci-cd-rust.spec.ts` reads the templates out of the command, so the tested text is the shipped
text. It checks that:

- the YAML and JSON templates parse once their placeholders are filled, and the scripts pass `shellcheck`
- the ready rule accepts all-success and the one allowed skip, and blocks on a failed, cancelled, skipped, missing or
  unreadable result
- `ready` and the rule name the same jobs, and `release` waits for `ready`
- the templates contain no `$ARGUMENTS` or `$1`-style argument, which Claude Code would replace
- no commit-back plugin appears in the release config
- the command names no other project and no dots path

## The record

`docs/adr/0004-rust-ci-cd-command.md` holds the pipeline decisions, the rejected approaches and the evidence, and gets
its row in the ADR index. It is written with the command, because old specs leave the tree.

## Trial on toma

Run the finished command on toma, in a worktree there; its changes belong to toma. Known beforehand:

- `mise.lock` is missing although `mise.toml` says CI installs with `--locked`: a blocker to fix first.
- There is a `gate` but no `audit` or `release` task; `hk.pkl` already defines most audit checks in its profiles.
- The version comes from the manifest (`0.1.0`), so it needs a build-time version.
- Squash merging is on, and there is no ruleset or tag.
- Its minimum Rust is its pinned toolchain, so "oldest Rust" has nothing to prove.
- It is built around zsh and macOS. Proposed default: checks on Linux and macOS, releases for macOS only.

The trial passes when step 4 passes without the agent needing anything the command leaves out. Each gap found is fixed
in the command first. The trial stops before any push. The owner decides on the push, the pull request, the settings and
the baseline tag.

## Order

1. Tests, then the command, then the ADR, in dots.
2. The trial on toma up to the push, with fixes back to the command.
3. Merge dots. Toma's first release is verified later and does not hold the merge.

## Left to the builder

The command's wording, the names of steps and test cases, and how the spec extracts a template from the file.
