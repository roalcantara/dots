# Docker and CI guide

Operational manual for Dots container images under `distros/` and GitHub Actions workflows.

## Overview

Dots builds reproducible multi-stage Docker development images based on Debian and Arch Linux:

| File | Role |
| --- | --- |
| `distros/bootstrap.sh` | Shared strict container runner called by both Dockerfiles and PR CI; runs `install` with `DOTS_PROFILE=container` and `DOTS_STRICT=1` |
| `distros/debian/Dockerfile` | Multi-stage Debian image (`base`, `local`, `remote`, `publish`) |
| `distros/arch/Dockerfile` | Multi-stage Arch Linux (amd64-only) image (`base`, `local`, `remote`; no `publish`) |
| `distros/debian/.dockerignore` | Build-context exclusions |
| `.hadolint.yaml` | Lint rules for both Dockerfiles |
| `distros/tasks.toml` | Task wrappers: `build`, `test`, `start` |
| `.github/workflows/` | CI/CD pipelines: `preview.yml`, `publish.yml`, `release.yml` |

The build context is always the repository root (`.`). Both Dockerfiles and PR CI run `install` itself via `distros/bootstrap.sh` (`DOTS_PROFILE=container`, `DOTS_STRICT=1`), testing the real `mise bootstrap --from … --config-dir config/mise` hand-over end to end and checking that `config/mise/miserc.local.toml` saved `"container"`. The Arch `base` stage installs Arch's own `mise` package first so builds reproduce the old-system-mise case. The pipeline it runs is documented in [BOOTSTRAP.md](BOOTSTRAP.md).

## Distro layout

```text
distros/
├── bootstrap.sh
├── tasks.toml
├── arch/
│   └── Dockerfile
└── debian/
    ├── Dockerfile
    └── .dockerignore
```

### Multi-stage targets

The Debian Dockerfile defines four targets; the Arch Dockerfile mirrors `base`, `local`, and `remote` (no `publish` target, since Docker Hub publishing stays Debian-only) and is **amd64-only** because the official `archlinux:latest` image is `linux/amd64` only:

| Target | Purpose | Install source | Typical tag |
| --- | --- | --- | --- |
| `base` | Upstream base (`mcr.microsoft.com/devcontainers/base:debian` or `archlinux:latest` with `vscode` + passwordless `sudo` + Arch's `mise`) | Upstream registry | — |
| `local` | Dev iteration with committed changes (excludes uncommitted edits) | `git archive HEAD` → local git repo + `install` via `distros/bootstrap.sh` | `dots:debian-local`, `dots:arch-local` |
| `remote` | Branch testing | Branch's `install` + `distros/bootstrap.sh` (`--from` GitHub branch) | `dots:debian`, `dots:arch` |
| `publish` | Docker Hub release build (Debian only) | Same as `local` | `dots:debian-<version>` |

Local and publish builds run `git archive HEAD` with the SOPS smudge filter disabled (`-c filter.sops.smudge=cat`), ensuring encrypted secrets remain encrypted inside the build context. Stages execute as the non-root `vscode` user.

## CLI commands

[`distros/tasks.toml`](../distros/tasks.toml) defines task wrappers for container lifecycle operations:

### `mise run build`

Builds a Docker image using BuildKit:

```sh
# Default: remote install, debian, linux/arm64
mise run build

# Local dev iteration with committed tree (Debian or Arch)
mise run build --local --distro debian --tag local
mise run build --local --distro arch --tag local

# Specific platform or branch
mise run build --distro debian --platform amd64 --branch main
```

Key flags:

- `--distro`: `debian` (default) or `arch` (`arch` forces `linux/amd64` since `archlinux:latest` is amd64-only).
- `--platform`: `arm64` (default), `amd64`, etc. (ignored when `--distro arch`).
- `--local`: build target `local` from git archive.
- `--publish`: build target `publish` (Debian only).
- `--tag`: suffix appended to image name (`dots:<distro>-<tag>`).
- `--nocache`: pass `--no-cache` to docker build.

### `mise run test`

Runs `mise doctor project` in a login Zsh shell inside a built image:

```sh
# Default: tests dots:debian-arm64
mise run test

# Test a specific image
mise run test --image dots:debian-local
mise run test --image dots:arch-local
```

### `mise run start`

Runs an interactive container:

```sh
mise run start --distro debian --tag local --user vscode --workdir /home/vscode
mise run start --distro arch --tag local --user vscode --workdir /home/vscode
```

### Hadolint Dockerfile linting

Hadolint rules are configured in `.hadolint.yaml`. Run locally via:

```sh
hadolint --config .hadolint.yaml distros/debian/Dockerfile distros/arch/Dockerfile
```

## Continuous Integration (CI)

Dots maintains three GitHub Actions workflows in `.github/workflows/`:

### 1. PR Preview (`.github/workflows/preview.yml`)

Runs automatically on non-draft pull requests targeting `main`. It also runs on `main` every Monday, and by hand
(`gh workflow run preview.yml`): versions float, so a breaking release shows up here before a new machine meets it.

1. **`brewfile` job:** Verifies that `config/homebrew/Brewfile` parses without errors for the `container` and `desktop` tiers (`HOMEBREW_DOTS_PROFILE=<p> brew bundle list`) and for the whole file (no profile).
2. **`lint` job:** Runs Hadolint against both `distros/debian/Dockerfile` and `distros/arch/Dockerfile`.
3. **`changes` job:** Pipes changed paths into `.github/needs-bootstrap.sh`; skips bootstrap when every changed file is under `docs/**` or `*.md`. Weekly and manual runs always bootstrap.
4. **`bootstrap` job:** When `changes` requires it, runs a matrix over Debian (`mcr.microsoft.com/devcontainers/base:debian`) and Arch (`archlinux:latest`, preparing `vscode`, passwordless `sudo`, and Arch's `mise` first). Each leg copies the PR checkout to `/tmp/dots-src` on the PR branch and runs `install` via `distros/bootstrap.sh` (`DOTS_PROFILE=container`, `DOTS_STRICT=1`, `DOTS_REPO=file:///tmp/dots-src`, `DOTS_BRANCH=<branch>`) as `vscode`, followed by `mise doctor project` in a login Zsh shell — no Docker image build on PRs.

### 2. Publish (`.github/workflows/publish.yml`)

Runs upon publishing a new GitHub release:

1. Triggers on `release` published events.
2. Authenticates to Docker Hub via `DOCKERHUB_TOKEN`.
3. Builds the `linux/amd64` `publish` target, runs `mise doctor project` inside it, and checks its size against `IMAGE_BUDGET_BYTES` (default 2.8 GB).
4. Builds and pushes the multi-platform Debian image (`linux/amd64`, `linux/arm64`) with tags `debian-latest`, `debian-<version>`, `debian-<major>.<minor>`, `debian-<major>`, and `debian-<sha>`.

### 3. Automated Release (`.github/workflows/release.yml`)

Automates SemVer versioning and GitHub Releases:

1. Triggers on push to `main` branch or manual `repository_dispatch`; a release in progress is never cancelled (a newer run waits).
2. Installs the locked tooling from `.github/release/` with `npm ci`, then fails if any tag lacks a GitHub Release (a run that failed between the tag and the release; ADR 0001 has the fix).
3. Runs `semantic-release` using Conventional Commits and the `conventionalcommits` preset.
4. Publishes the release notes as a GitHub Release and pushes the tag; commits nothing back to `main`, so the Releases page is the changelog.

See [`docs/adr/0001-releases.md`](adr/0001-releases.md) for why.

## Testing `install` in a container

To test the full `install` script and encrypted secrets recovery in a temporary container without affecting the host:

1. Copy the age secret key and a GitHub personal access token to a temporary folder:

   ```sh
   t="$(mktemp -d)"
   (umask 077; grep '^AGE-SECRET-KEY' ~/.config/age/keys.txt > "$t/age"; gh auth token > "$t/gh")
   ```

2. Copy the `install` script to test:

   ```sh
   cp install "$t/install"
   ```

3. Run the container:

   ```sh
   docker run --rm -it -v "$t:/run/s:ro" -u vscode -w /home/vscode \
     mcr.microsoft.com/devcontainers/base:ubuntu bash -c '
       export DOTS_AGE_KEY="$(cat /run/s/age)" GH_TOKEN="$(cat /run/s/gh)" DOTS_PROFILE=desktop
       bash /run/s/install
       zsh -lic "gopass ls --flat && echo ssh-ok"
     '
   ```

4. Clean up temporary credentials:

   ```sh
   rm -rf "$t"
   ```

## See also

- [`README.md`](../README.md) — dots repository overview and day-to-day guide
- [`docs/TESTING.md`](TESTING.md) — test gates and BDD/integration suite architecture
- [`docs/CONTRIBUTING.md`](CONTRIBUTING.md) — commit conventions and code style
- [`docs/GLOSSARY.md`](GLOSSARY.md) — terminology definitions
