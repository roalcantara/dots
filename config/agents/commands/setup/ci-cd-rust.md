---
description: Set up a self-contained Rust CLI CI/CD pipeline with GitHub Actions and semantic-release
argument-hint: optional constraints (platforms, release targets, trial command, commit types)
---

<task>
Set up a CI/CD pipeline for this Rust command-line repository using GitHub Actions and semantic-release. Every pull request runs checks and builds, unpacks, and tries the release archives; pushes to `main` compute the next version, attest the archives, and publish GitHub Releases without committing back to `main`.

Constraints from the user: $ARGUMENTS
</task>

<approval>
- Pushing branches, opening pull requests, and changing repository settings require the owner's explicit yes each time.
- Merging pull requests and creating or pushing tags are the owner's own actions; list them in Step 5 and never run them yourself.
</approval>

## Step 1: Inspect

Read the repository before proposing changes:

- Conventions and docs (`AGENTS.md`, `README.md`, `CONTRIBUTING.md`, ADR directory if any).
- Task runner and hooks (`mise.toml`, `Makefile`, `justfile`, `hk.pkl`, `.git/hooks`).
- Existing workflows (`.github/workflows/`), git tags (`git tag -l`), and `.gitignore`.
- Rust metadata (`Cargo.toml`, `Cargo.lock`, `rust-toolchain*`, declared `rust-version`, `publish` setting, whether the repo is a single crate or a Cargo workspace, and how the binary prints `--version`).
- Baseline check health: verify whether the project's existing gate task (such as `mise run gate`) currently passes, and note any pre-existing failures (such as dependency advisories in `Cargo.lock`).
- Programs the tests start (a shell such as `zsh`, `git`, a terminal tool): check the runner image's software list for each CI system, because a program on the owner's machine may be missing there (`ubuntu-latest` has no `zsh`).
- Repository settings and credentials (`gh repo view`, merge methods, rulesets, and `gh auth status` scopes).

Check the prerequisites that block setup until resolved:

- **Tool lock file:** when CI installs tools with `--locked` (for example `mise.lock`), the lock file must exist and cover every CI platform. When `plan` and `release` install `node` via `jdx/mise-action` (`install_args: --locked node`), `node` must be declared in `mise.toml` and locked in `mise.lock` for CI (or installed with `actions/setup-node` when not managed by `mise`).
- **Conventional Commits:** commit messages must be enforced by an installed hook (a hook defined in config only counts once installed in `.git/hooks`) or a CI check.
- **Merge policy:** commit types must survive merges — either squash merging is off, or pull request titles are checked for Conventional Commits.
- **Workflow push scope:** the push credential must carry the `workflow` scope; without it GitHub rejects workflow file changes.

Check two conditions that change the design instead of blocking:

- **Private repository:** unless the owner's GitHub plan includes attestations, omit the attest step and the `id-token` and `attestations` permissions, and say so.
- **Published to crates.io** (`publish` is not `false` in `Cargo.toml`): stop and ask the owner before continuing, because crates.io requires the real version in `Cargo.toml` instead of a build-time version variable.

**Done when:** A table lists every check, which task runs it and on which system; each prerequisite is met or named as a blocker.

## Step 2: Decide

Present a concise proposal with defaults derived from Step 1 and wait for the owner's approval before editing files:

- **Platforms and checks per system:** checks run on Linux and on every system the project ships. Reuse the project's existing tasks (`gate`, `audit`, or equivalents), add only what is missing, and never drop an existing check. If the repo has `gate` but no `audit`, add an `audit` task extending `gate` with deeper release/security checks (such as full-history secret scans, workflow security linting, and coverage) without duplicating steps. Run each check once per system, and leave out a job that has nothing to prove: omit `msrv` when no `rust-version` is declared or when it matches the pinned Rust toolchain (treat two-component `1.99` as matching `1.99.0`).
- **Release targets:** include only the platforms the owner wants to ship (default candidates: `aarch64-apple-darwin`, `x86_64-apple-darwin`, `x86_64-unknown-linux-musl`).
- **Releasing commit types:** default to `feat` (minor), `fix` and `perf` (patch), with breaking changes releasing a minor version before `1.0.0`.
- **Trial run:** `--version` plus one command that needs no network, account, or terminal (for an interactive program, `--version` and `--help`). It gets no input, so a program that waits for some cannot hang CI.

**Done when:** The owner has approved the choices.

## Step 3: Build

Adapt the templates in `<templates>` and the repository files:

- Replace every placeholder (`__BIN__`, `__CRATE__`, `__VERSION_VAR__`, `__REPO__`, `__TRIAL__`) and leave none behind. Name `__VERSION_VAR__` as the binary name in capitals plus `_VERSION`, with `-` written as `_` (`my-tool` gives `MY_TOOL_VERSION`).
- Move every GitHub Action in `.github/workflows/ci.yml` to its latest release (the template's versions age; old majors run on retired Node versions), then pin it to its full commit SHA using `pinact run --verify-comment` (passing `GITHUB_TOKEN` to avoid API rate limits, or resolving tags via the GitHub API), keeping the version tag as a trailing comment.
- Whenever a job is omitted (such as `msrv` or `macos`), remove it from `.github/workflows/ci.yml`, `ready.needs`, and `required=(...)` in `.github/ready.sh` together so all three match. When no `*-musl` target is shipped, also remove the `Install musl tools` step from `build`.
- Add a step that installs each test program the runner lacks to every job that runs the tests (`linux`, `macos`, `msrv`).
- Use the project's real licence file names in `.github/package.sh` (for example `LICENSE-MIT LICENSE-APACHE`).
- When an existing workflow is already present, keep it alongside the new workflow until the new one has passed on a pull request, then remove the old workflow.
- Wire build-time versioning (`src/version.rs`, or `crates/<bin-crate>/src/version.rs` in a Cargo workspace), set `version = "0.0.0"` in `Cargo.toml` (or `[workspace.package]`), run `cargo update --workspace` to sync `Cargo.lock`, and pass `--path crates/<bin-crate>` to `cargo install` in a workspace.
- Generate `.github/release/package-lock.json` (`npm install --package-lock-only --prefix .github/release`), ignore both `dist/` and `.github/release/node_modules/` in `.gitignore`, and exclude generated/CI paths (`.github/release/package-lock.json`, `.github/release/node_modules/`, `dist/`, `.mise/locks/`) from existing formatters, linters, and layout guards (`hk.pkl`, `dprint`, `typos`, `taplo`, `ls-lint`, etc.).
- Add the `release` task (using the project's own runner if not `mise`), add `.github/dependabot.yml` (weekly schedule, `cooldown: default-days: 7` so `zizmor` passes, covering `cargo` at `/`, `github-actions` at `/`, and `npm` at `/.github/release` ignoring semver-major updates to `conventional-changelog-conventionalcommits`), add integration tests for `.github/ready.sh` (covering all-success, allowed skipped `build` on `main`, blocked skipped `build` on PR, failed/cancelled/skipped/extra/missing/unreadable results, and verifying `required=(...)` matches `ready.needs`), update project docs (`README.md`, `AGENTS.md`, respecting any doc schema linter), and add an ADR if the project keeps ADRs.

**Done when:** Every check from step 1 still runs; no placeholder is left.

## Step 4: Prove

Run every verification locally and show the command outputs:

1. Run the project's check tasks (for example `mise run gate` and `mise run audit`).
2. Run the packaging script for the host target (`rustc -vV | sed -n 's/^host: //p'`): `TARGET=<host-target> VERSION=0.0.0-ci bash .github/package.sh` (then remove `dist/`).
3. Run the ready-rule tests covering all-success, allowed skipped build on `main`, and blocking on failed, cancelled, skipped, missing, or unreadable job results.
4. Run workflow and script linters: `actionlint` (or `jactionlint`), `zizmor .github` (when installed), and `shellcheck` on every `.github/*.sh` script.
5. Run a release dry run in a throwaway clone on `main`:
   - Clone the repository into a temporary folder and check out the branch as `main`. If changes are not yet committed, copy `.releaserc.yml`, `.github/release/`, `mise.toml`, and `mise.lock` into the clone and commit them there.
   - Point `origin` at the GitHub URL (`git remote set-url origin https://github.com/__REPO__.git`) so `@semantic-release/github` accepts the remote.
   - If no `v*` tag exists yet, create a local `v0.0.1` tag on the first commit with `-c tag.gpgSign=false -c tag.forceSignAnnotated=false` so host signing settings do not prompt.
   - Add two empty commits with `-c commit.gpgSign=false`: `feat: Probe` and `docs: Probe`.
   - Run the `release` task with `--dry-run --no-ci`, exporting `GITHUB_TOKEN="$(gh auth token)"`, `GITHUB_OUTPUT=<temp-file>`, and `MISE_TRUSTED_CONFIG_PATHS="$PWD"` (when using mise).
   - Confirm the computed next version is right (for example `0.1.0` after `v0.0.1`), `GITHUB_OUTPUT` receives `version=<next>`, and the generated notes include `feat: Probe` and exclude `docs: Probe`.

**Done when:** Each has passed, with its output shown.

## Step 5: Hand over

Give the owner the ordered list of actions that require their approval or direct execution:

1. Resolve any lock file or credential blockers identified in Step 1.
2. Push the branch.
3. Open the pull request (and remove any superseded workflow only after the new workflow passes on the pull request).
4. Create and push the baseline tag `v0.0.1` on the first commit (`git tag -a -m "Baseline tag for semantic-release" v0.0.1 <first-commit> && git push origin v0.0.1`), without creating a GitHub Release, if no `v*` tag exists yet. This must happen before the merge: with no tag, semantic-release publishes `v1.0.0`.
5. Turn squash merging off (or enable Conventional Commit checks on pull request titles).
6. Add or update the ruleset on `main` to require the `Ready to merge` status check.
7. Merge the pull request.

### Proof after the first release

Once the first release publishes on GitHub, download its files as a user would and check:

- Every expected archive and `.sha256` file is present.
- Every checksum matches.
- Attestation signatures verify (`gh attestation verify`), when signing is enabled.
- The unpacked binary prints the exact released version (`--version`).
- The GitHub Release notes contain only the intended commit types.
- Report the pipeline duration, with the previous pipeline's duration beside it when one existed.

**Done when:** The owner has the list; after a release, the downloaded files pass the checks above.

<rules>
### Pipeline

- **Parallel start:** `plan` and `build` start immediately alongside the checks, and only `release` waits for `ready`, because neither `plan` nor `build` publishes anything.
- **Build and try:** pull requests build with version `0.0.0-ci` so packaging and execution are tested before merge; Linux binaries use static musl builds (verified by the script) for portable distribution; release builds use no Cargo cache for clean provenance; archives are uploaded only on `main`.
- **Ready to merge:** `ready` always runs and fails closed. Any needed job that failed, was cancelled, was skipped, or is missing blocks; the single exception is a skipped `build` on `main` when no release is due.
- **Nothing committed back:** GitHub Releases are the changelog and the version is set at build time. Committing back to `main` clashes with required checks and causes duplicate releases if a tag push fails after the commit lands.
- **Release order:** check that every `v*` tag except `v0.0.1` has a release, attest the archives, then let semantic-release tag and publish; signing runs before tagging so a signing failure leaves no orphan tag.
- **Main concurrency:** never cancel runs on `main` (`cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}`). GitHub keeps one queued run and replaces it with the newest, losing nothing because semantic-release reads every commit since the last tag.
- **Permissions and pinning:** grant `permissions: {}` at workflow level, give each job the minimum it needs, set `persist-credentials: false` on checkouts, and pin actions by commit SHA.

### Release tooling

- Pin `semantic-release` `25.0.9`, `conventional-changelog-conventionalcommits` `9.3.1`, and `@semantic-release/exec` `7.1.0` behind `.github/release/package-lock.json`, installed with `npm ci --ignore-scripts`.
- With this pinned set, `hidden: true` keeps non-releasing commit types out of the release notes; newer preset majors (`10.x`) ignore `hidden: true` and leak every commit into the notes. Upgrading to a newer set is fine once a dry run with both a `feat` and a `docs` commit produces clean notes.

### Recovery

| Failure | What to do |
| --- | --- |
| Before the tag is pushed | Fix the cause and rerun; nothing was published |
| After the tag is pushed, before the release exists | A rerun does nothing because existing tags are skipped. Create the release by hand with `gh release create`, using the notes from the failed run's log, and attach the archives and `.sha256` files from the failed run's artifacts, which are kept for 7 days |
</rules>

<templates>
Replace these placeholders across all templates: `__BIN__` (binary name), `__CRATE__` (Cargo package name), `__VERSION_VAR__` (build-time version environment variable), `__REPO__` (`owner/name`), and `__TRIAL__` (arguments for the trial run).

### `.github/ready.sh`

```bash
#!/usr/bin/env bash
set -euo pipefail

# Keep this list identical to jobs.ready.needs in .github/workflows/ci.yml.
required=(linux macos msrv install build)

if ! command -v jq >/dev/null 2>&1; then
  echo "jq is required" >&2
  exit 1
fi

if ! printf '%s' "${NEEDS:-}" | jq -e 'type == "object"' >/dev/null 2>&1; then
  echo "NEEDS must be a JSON object" >&2
  exit 1
fi

build_optional="${BUILD_OPTIONAL:-false}"
blocked=0

check_job() {
  local result
  result="$(printf '%s' "$NEEDS" | jq -r --arg job "$job" 'if has($job) then (if (.[$job] | type) == "object" then (.[$job].result // "null") else "invalid" end) else "missing" end')"
  if [[ "$result" == "success" ]]; then
    return 0
  fi
  if [[ "$job" == "build" && "$result" == "skipped" && "$build_optional" == "true" ]]; then
    return 0
  fi
  echo "$job: $result" >&2
  blocked=1
}

for job in "${required[@]}"; do
  check_job
done

while IFS= read -r job; do
  [[ -z "$job" ]] && continue
  seen=0
  for req in "${required[@]}"; do
    if [[ "$req" == "$job" ]]; then
      seen=1
      break
    fi
  done
  if [[ "$seen" -eq 0 ]]; then
    check_job
  fi
done < <(printf '%s' "$NEEDS" | jq -r 'keys[]')

exit "$blocked"
```

### `.github/workflows/ci.yml`

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:
  workflow_dispatch:

permissions: {}

env:
  MISE_LOCKED: "true" # tools come only from mise.lock

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}

jobs:
  # Full audit suite on Linux; ready waits for this job.
  linux:
    name: Full checks (Linux)
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - name: Install Rust toolchain
        run: |
          if [ -f rust-toolchain.toml ] || [ -f rust-toolchain ]; then
            rustup toolchain install
          else
            rustup toolchain install stable --profile minimal
          fi
      - uses: jdx/mise-action@v5.6.1
        with:
          install_args: --locked
      - uses: Swatinem/rust-cache@v2.9.3
      - name: Run full audit
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: mise run audit

  # Platform gate checks on macOS; ready waits for this job.
  macos:
    name: Checks (macOS)
    runs-on: macos-latest
    timeout-minutes: 20
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          persist-credentials: false
      - name: Install Rust toolchain
        run: |
          if [ -f rust-toolchain.toml ] || [ -f rust-toolchain ]; then
            rustup toolchain install
          else
            rustup toolchain install stable --profile minimal
          fi
      - uses: jdx/mise-action@v5.6.1
        with:
          install_args: --locked
      - uses: Swatinem/rust-cache@v2.9.3
      - name: Run gate
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: mise run gate

  # Verify compilation and tests on the manifest's declared rust-version; ready waits for this job.
  msrv:
    name: Oldest supported Rust
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          persist-credentials: false
      - name: Check and test on MSRV
        run: |
          msrv="$(cargo metadata --no-deps --format-version 1 | jq -r '.packages[] | select(.name == "__CRATE__") | .rust_version')"
          test -n "$msrv" && test "$msrv" != "null"
          rustup toolchain install "$msrv" --profile minimal
          cargo +"$msrv" check --workspace --locked --all-targets
          cargo +"$msrv" test --workspace --locked

  # Verify clean installation from source with the CI version; ready waits for this job.
  install:
    name: Install from source
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          persist-credentials: false
      - name: Install Rust toolchain
        run: |
          if [ -f rust-toolchain.toml ] || [ -f rust-toolchain ]; then
            rustup toolchain install
          else
            rustup toolchain install stable --profile minimal
          fi
      - name: Install and check version
        run: |
          # In a Cargo workspace, replace `.` with the binary crate path (for example `crates/__BIN__`).
          __VERSION_VAR__=0.0.0-ci cargo install --path . --locked --root "$RUNNER_TEMP/install"
          actual="$("$RUNNER_TEMP/install/bin/__BIN__" --version)"
          echo "$actual"
          test "$actual" = "__BIN__ 0.0.0-ci"

  # Compute the next release version on main; build and release wait for this job.
  plan:
    name: Plan the version
    if: github.ref == 'refs/heads/main'
    runs-on: ubuntu-latest
    timeout-minutes: 10
    env:
      # `mise run` installs every missing tool in mise.toml; these jobs need only node.
      MISE_ENABLE_TOOLS: node
    permissions:
      # semantic-release checks that it could push, even during --dry-run.
      contents: write
    outputs:
      version: ${{ steps.plan.outputs.version }}
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: jdx/mise-action@v5.6.1
        with:
          install_args: --locked node
      - id: plan
        name: Compute next version
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: mise run release -- --dry-run

  # Package, unpack, and trial-run release archives; ready and release wait for this job.
  build:
    name: Build and try
    needs: plan
    if: "!cancelled() && (github.ref != 'refs/heads/main' || needs.plan.outputs.version != '')"
    strategy:
      fail-fast: false
      matrix:
        include:
          - target: aarch64-apple-darwin
            os: macos-latest
          # Cross-compiled on ARM64 macOS and trial-run via Rosetta 2.
          - target: x86_64-apple-darwin
            os: macos-latest
          - target: x86_64-unknown-linux-musl
            os: ubuntu-latest
    runs-on: ${{ matrix.os }}
    timeout-minutes: 30
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          persist-credentials: false
      - name: Install Rust toolchain and target
        env:
          TARGET: ${{ matrix.target }}
        run: |
          if [ -f rust-toolchain.toml ] || [ -f rust-toolchain ]; then
            rustup toolchain install
          else
            rustup toolchain install stable --profile minimal
          fi
          rustup target add "$TARGET"
      - name: Install musl tools
        if: matrix.target == 'x86_64-unknown-linux-musl'
        run: |
          sudo apt-get update
          sudo apt-get install -y musl-tools
      - name: Package and verify archive
        env:
          TARGET: ${{ matrix.target }}
          VERSION: ${{ github.ref == 'refs/heads/main' && needs.plan.outputs.version || '0.0.0-ci' }}
        run: bash .github/package.sh
      - name: Upload release archives
        if: github.ref == 'refs/heads/main'
        uses: actions/upload-artifact@v7.0.2
        with:
          name: dist-${{ matrix.target }}
          path: |
            dist/*.tar.gz
            dist/*.sha256
          if-no-files-found: error
          retention-days: 7 # long enough to repair a half-finished release by hand

  # Fail-closed merge gate required by the main ruleset; release waits for this job.
  ready:
    name: Ready to merge
    needs: [linux, macos, msrv, install, build]
    if: always()
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      contents: read
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          persist-credentials: false
      - name: Evaluate required jobs
        env:
          NEEDS: ${{ toJSON(needs) }}
          BUILD_OPTIONAL: ${{ github.ref == 'refs/heads/main' }}
        run: bash .github/ready.sh

  # Verify previous tags, attest archives, then publish the GitHub Release on main.
  release:
    name: Publish the release
    needs: [ready, plan, build]
    if: github.ref == 'refs/heads/main' && needs.plan.outputs.version != ''
    runs-on: ubuntu-latest
    timeout-minutes: 15
    env:
      # `mise run` installs every missing tool in mise.toml; these jobs need only node.
      MISE_ENABLE_TOOLS: node
    permissions:
      contents: write
      id-token: write
      attestations: write
    steps:
      - uses: actions/checkout@v7.0.1
        with:
          fetch-depth: 0
          persist-credentials: false
      - uses: jdx/mise-action@v5.6.1
        with:
          install_args: --locked node
      - name: Download release archives
        uses: actions/download-artifact@v8.0.2
        with:
          pattern: dist-*
          path: dist
          merge-multiple: true
      - name: Verify previous tags have releases
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: bash .github/check-releases.sh
      - name: Attest release archives
        uses: actions/attest@v4.2.2
        with:
          subject-path: dist/*.tar.gz
      - name: Publish release
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: mise run release
```

### `.github/package.sh`

```bash
#!/usr/bin/env bash
set -euo pipefail

: "${TARGET:?TARGET is required}"
: "${VERSION:?VERSION is required}"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

__VERSION_VAR__="$VERSION" cargo build --package __CRATE__ --release --locked --target "$TARGET"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

stem="__BIN__-v${VERSION}-${TARGET}"
stage="$work/stage/$stem"
mkdir -p "$stage" dist

cp "target/$TARGET/release/__BIN__" README.md LICENSE "$stage/"
COPYFILE_DISABLE=1 tar -czf "dist/${stem}.tar.gz" -C "$work/stage" "$stem"

(
  cd dist
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "${stem}.tar.gz" >"${stem}.tar.gz.sha256"
    sha256sum -c "${stem}.tar.gz.sha256"
  else
    shasum -a 256 "${stem}.tar.gz" >"${stem}.tar.gz.sha256"
    shasum -a 256 -c "${stem}.tar.gz.sha256"
  fi
)

unpack="$work/unpack"
mkdir -p "$unpack"
tar -xzf "dist/${stem}.tar.gz" -C "$unpack"
bin="$unpack/$stem/__BIN__"

case "$TARGET" in
  *-musl)
    info="$(file -b "$bin")"
    case "$info" in
      *"static-pie linked"* | *"statically linked"*) ;;
      *)
        echo "musl binary is not statically linked: $info" >&2
        exit 1
        ;;
    esac
    ;;
esac

actual="$("$bin" --version </dev/null)"
expected="__BIN__ $VERSION"
if [[ "$actual" != "$expected" ]]; then
  echo "wrong version: got '$actual', expected '$expected'" >&2
  exit 1
fi

trial=(__TRIAL__)
if ! trial_out="$("$bin" "${trial[@]}" </dev/null)"; then
  echo "trial run failed" >&2
  exit 1
fi
if [[ -z "$trial_out" ]]; then
  echo "trial run produced no output" >&2
  exit 1
fi
```

### `src/version.rs`

```rust
/// Release builds set `__VERSION_VAR__`; every other build reports the manifest's version.
pub const VERSION: &str = match option_env!("__VERSION_VAR__") {
    Some(version) => version,
    None => env!("CARGO_PKG_VERSION"),
};
```

Keep `version = "0.0.0"` in `Cargo.toml` and pass `VERSION` to the argument parser. A crate published to crates.io cannot use this pattern because crates.io reads the published version from `Cargo.toml`.

### `.releaserc.yml`

```yaml
branches:
  - main
plugins:
  - - "@semantic-release/commit-analyzer"
    - preset: conventionalcommits
      releaseRules:
        # Pre-1.0 rule: change to major when ready for 1.0.0.
        - breaking: true
          release: minor
        - type: feat
          release: minor
        - type: fix
          release: patch
        - type: perf
          release: patch
  - - "@semantic-release/release-notes-generator"
    - preset: conventionalcommits
      presetConfig:
        types:
          - type: feat
            section: Features
          - type: fix
            section: Bug Fixes
          - type: perf
            section: Performance
          - type: ref
            hidden: true
          - type: refactor
            hidden: true
          - type: docs
            hidden: true
          - type: chore
            hidden: true
          - type: test
            hidden: true
          - type: ci
            hidden: true
          - type: build
            hidden: true
          - type: style
            hidden: true
          - type: revert
            hidden: true
  - - "@semantic-release/exec"
    - verifyReleaseCmd: 'test -z "$GITHUB_OUTPUT" || printf "version=%s\n" "${nextRelease.version}" >> "$GITHUB_OUTPUT"'
  - - "@semantic-release/github"
    - assets:
        - path: "dist/*.tar.gz"
        - path: "dist/*.sha256"
      successComment: false
      failComment: false
      failTitle: false
      releasedLabels: false
      labels: false
```

### `.github/release/package.json`

```json
{
  "name": "__CRATE__-release",
  "private": true,
  "dependencies": {
    "@semantic-release/exec": "7.1.0",
    "conventional-changelog-conventionalcommits": "9.3.1",
    "semantic-release": "25.0.9"
  }
}
```

### `.github/check-releases.sh`

```bash
#!/usr/bin/env bash
set -euo pipefail

if ! command -v gh >/dev/null 2>&1; then
  echo "gh is required" >&2
  exit 1
fi

if ! releases="$(gh release list --repo __REPO__ --limit 1000 --json tagName --jq '.[].tagName')"; then
  echo "failed to list GitHub Releases for __REPO__" >&2
  exit 1
fi

missing=0
while IFS= read -r tag; do
  [[ -z "$tag" ]] && continue
  if [[ "$tag" == "v0.0.1" ]]; then
    continue
  fi
  if ! grep -Fxq -- "$tag" <<<"$releases"; then
    echo "missing GitHub Release for tag $tag" >&2
    echo "repair with:" >&2
    echo "  gh release create $tag --repo __REPO__ --verify-tag --title $tag --notes-file <notes> dist/*.tar.gz dist/*.sha256" >&2
    missing=1
  fi
done < <(git tag -l 'v*')

exit "$missing"
```

### `mise.toml`

```toml
[tasks.release]
description = "Run semantic-release using the locked toolchain in .github/release"
run = """
#!/usr/bin/env bash
set -euo pipefail
npm ci --ignore-scripts --prefix .github/release
.github/release/node_modules/.bin/semantic-release "$@"
"""
```

If the project uses another task runner (such as `just` or `make`), add the equivalent `release` target there instead of creating a `mise.toml`.
</templates>
