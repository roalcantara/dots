# 0004. One self-contained command for Rust CI/CD

- Status: accepted
- Date: 2026-12-14

## Context

`config/agents/commands/setup/ci-cd-rust.md` guides agents setting up GitHub Actions and semantic-release in Rust
command-line repositories. Real releases exposed several defects in its previous design:

- **Commit-back releases failed in production.** The command configured `@semantic-release/changelog` and
  `@semantic-release/git` to commit `CHANGELOG.md` and version bumps back to `main` with `[skip ci]`. As recorded in
  [ADR 0001](0001-releases.md), the commit lands before the tag push; when the tag push fails, the next run reads the
  same commits and releases the same version twice. Commit-back also clashes with branch rulesets requiring status checks
  on `main`.
- **Pipeline ordering hid failures and wasted time.** `plan` waited for lint and test even though `plan` publishes
  nothing, while macOS checks and release packaging ran only on release — meaning the first release was the first time
  packaging ever executed.
- **Bad defaults and duplication.** Seeding the baseline tag at `v0.1.0` caused the first `feat` commit to publish
  `v0.2.0`; prescribing `ci:lint` and `ci:test` duplicated existing project gates; examples invoked `/ci-cd-rust`
  instead of `/setup:ci-cd-rust`; and most rules appeared three times across lessons, blueprint, and checklist.
- **The v0.1.0 release notes defect (2026-12-14).** On xcheck's first release (`v0.1.0`),
  `conventional-changelog-conventionalcommits` `10.4.1` ignored `hidden: true` (expecting `effect: hidden`), leaking
  every `docs`, `ci`, and `chore` commit into the published release notes.

## Decision

Rewrite `config/agents/commands/setup/ci-cd-rust.md` as **one self-contained command** (Approach A) containing five
checked steps, each rule stated once with its reason, and its templates inline:

- **Pipeline order:** Checks (`linux`, `macos`, `msrv`, `install`) run alongside `plan` (`main` only) and `build` (pull
  requests at `0.0.0-ci`, or `main` when `plan` outputs a version). `ready` (`Ready to merge`) runs with `if: always()`
  and fails closed on any failed, cancelled, skipped, or missing required job, with one exception: a skipped `build` on
  `main` when no release is due. Only `release` waits for `ready`, `plan`, and `build`.
- **Nothing committed back:** Following [ADR 0001](0001-releases.md), GitHub Releases are the changelog and the version
  is injected at build time (`src/version.rs`, with `Cargo.toml` kept at `0.0.0`). The baseline tag is `v0.0.1` on the
  first commit with no GitHub Release so the first `feat` publishes `v0.1.0`. Before semantic-release tags and
  publishes, `release` checks that every prior `v*` tag (except `v0.0.1`) has a release and attests the built archives
  so a signing failure leaves no orphan tag.
- **Pinned release tooling:** `.github/release/package.json` pins `semantic-release` `25.0.9`,
  `conventional-changelog-conventionalcommits` `9.3.1`, and `@semantic-release/exec` `7.1.0` behind a lockfile
  installed with `npm ci --ignore-scripts`. Tested on 2026-12-14, this set honors `hidden: true` and keeps
  non-releasing commit types out of release notes. Step 4 requires verifying the dry-run notes against both a `feat` and
  a `docs` commit.
- **Approach A (self-contained command with inline templates):** Keeps the command portable and offline-capable in any
  Rust repository without referencing dots or any other repository.

The alternatives lost for these reasons:

- **Approach B (short command plus template files in dots):** Keeping templates as separate files makes linting
  trivial, but forces every target repository to depend on a local dots checkout.
- **Approach C (short command referencing another Rust repository's pipeline):** Avoids copying templates and stays
  close to live workflows, but tightly couples every future project to that external repository.

## Consequences

- `config/agents/commands/setup/ci-cd-rust.md` is a longer single file. Stating each rule once with its reason and
  placing `<templates>` at the end keeps the workflow readable before the code.
- Inline templates cannot drift silently: `test/integration/agents/ci-cd-rust.spec.ts` extracts every template directly
  from the command file, fills its placeholders, parses its YAML and JSON, runs `shellcheck` and `actionlint`, exercises
  `.github/ready.sh`, `.github/package.sh`, and `.github/check-releases.sh` (including on macOS Bash 3.2), and verifies
  no template contains `$ARGUMENTS` or `$1`-style variables that Claude Code rewrites.
- Upgrading the pinned release tools requires verifying generated release notes with both a `feat` and a `docs` commit
  so the `hidden: true` regression cannot recur.
- Because the version is injected at build time while `Cargo.toml` stays at `0.0.0`, crates published to crates.io
  cannot use this version pattern; Step 1 stops and asks the owner whenever `publish` is not `false`.
