# Install on Omarchy (Arch) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/main/install | bash` sets up an Omarchy/Arch
machine (desktop profile) as it does macOS and Debian, and rerunning it is the recovery from a failed run.

**Architecture:** `install` gains three marked blocks (own mise, sudo unlock, checkout update), each tested by a Bun
spec that extracts the block, as `install-age-link.spec.ts` does. The Linux package list loses its `apt:` prefixes
so mise picks the distribution's manager. An Arch container mirrors the Debian one and joins the PR bootstrap job.

**Tech Stack:** bash, mise bootstrap (TOML), Bun specs (`bun:test`), Docker, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-23-install-omarchy-design.md`

## Global Constraints

- Git always through the SOPS wrapper: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`.
- Stage named paths only; never `git add -A` / `git add .`. No push, no PR.
- Commits: Conventional Commits, capitalized description, body lines ≤ 70 chars, ending with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Work on branch `fix/install-omarchy` in `~/.local/share/dots`; no worktree.
- `config/zsh/.zprofile` and `config/.profile` have uncommitted changes that are not ours: never stage or edit them.
- `min_version` floor: `2026.12.1` (mise `[bootstrap.repeat]` needs 2026.11.16; `install` assumes 2026.12.1+).
- Moved-aside files go to `~/.local/state/dots/pre-install-<YYYYmmddHHMMSS>/`; never delete or merge.
- Tests check behaviour, never the owner's config values (package names, themes).
- Run one spec: `mise run -C test integration bootstrap <name>` (name without `.spec.ts`).
- Tick each step (`- [x]`) in this plan when it is done, before the next task.

## Review Focus

- `install` with no terminal (CI, `ssh -T`, `bash < install`): sudo unlock warns and the run continues — Task 2.
- `install` interrupted (Ctrl-C, failure): the sudo refresher must not outlive it — Task 2.
- Rerun over a checkout with local edits, local commits, or another branch (`DOTS_BRANCH` differs): warn, change
  nothing — Task 3.
- macOS: none of the unprefixed Linux packages is ever installed through brew — Task 4.
- Rerun after a run that already linked `~/.config/mise` and moved `~/.bashrc`: completes with no manual cleanup —
  Task 7 (container rerun) and Task 9 (VM).

---

### Task 1: `install` uses its own mise; raise `min_version`

**Files:**

- Modify: `install` (replace `command -v mise >/dev/null || curl -fsSL https://mise.run | sh`)
- Modify: `config/mise/config.toml:5`
- Test: `test/integration/bootstrap/install-mise-own.spec.ts` (create)

**Interfaces:**

- Produces: block `# mise-own: begin` … `# mise-own: end` in `install`; after it, `mise` on `PATH` is
  `$HOME/.local/bin/mise`. The block reads `$HOME` and `MISE_VERSION` (passed through to the installer).

- [ ] **Step 1: Write the failing spec.** Extract the block as `install-age-link.spec.ts` does; run it with
  `PATH=<t>/sys/bin:/usr/bin:/bin`, `HOME=<t>`, and a stub `curl` on `PATH` that prints a script creating
  `$HOME/.local/bin/mise` (executable, prints `own`). Tests:
  - `it("downloads its own mise even when the system has one")`: `<t>/sys/bin/mise` exists (prints `system`); after
    the block, `<t>/.local/bin/mise` exists and the stub `curl` was called once.
  - `it("reuses ~/.local/bin/mise without downloading")`: pre-create it; stub `curl` is not called.
  - `it("passes MISE_VERSION to the installer")`: with `MISE_VERSION=v2026.12.1`, the stub installer sees it.
  - `it("runs before the first mise call")`: index of `# mise-own: begin` < index of `mise exec gh@latest`.
- [ ] **Step 2: Run it, expect FAIL** (no `# mise-own` block): `mise run -C test integration bootstrap install-mise-own`
- [ ] **Step 3: Implement the block:** `[ -x "$HOME/.local/bin/mise" ] || curl -fsSL https://mise.run | sh`, with a
  comment: a system mise (Omarchy's `/usr/bin/mise`) may be older than `min_version`; the `mise-cleanup` block swaps
  this copy for Homebrew's at the end. Set `min_version = "2026.12.1"` in `config/mise/config.toml`.
- [ ] **Step 4: Run it, expect PASS;** also `mise run -C test integration bootstrap install-mise-cleanup` still PASS.
- [ ] **Step 5: Commit** `install`, `config/mise/config.toml`, the spec: `fix(install): Use its own mise, never the system one`.

### Task 2: `install` unlocks sudo for the bootstrap runs

**Files:**

- Modify: `install` (new block after the `gh-git-helper` block, before `BOOTSTRAP_ARGS=`)
- Test: `test/integration/bootstrap/install-sudo-unlock.spec.ts` (create)

**Interfaces:**

- Consumes: `tty_in` is computed later in `install`; this block computes its own terminal check.
- Produces: block `# sudo-unlock: begin` … `# sudo-unlock: end`. Overridable in tests through env: `DOTS_TTY`
  (default `/dev/tty`), `DOTS_SUDO_REFRESH` (seconds, default `60`). Exit code 2 when unlocking fails.

- [ ] **Step 1: Write the failing spec.** A stub `sudo` on `PATH` logs its args to `<t>/sudo.log`; its behaviour
  is set by env: `SUDO_NOPASS=1` makes `-n true` succeed, `SUDO_FAIL=1` makes `-v` fail. Use `id -u` as is (tests
  run as non-root); for root, a stub `id` printing `0`. `DOTS_TTY` points to a readable temp file (terminal) or a
  missing path (no terminal). Tests:
  - `it("skips as root")`: no `sudo` call.
  - `it("skips when sudo needs no password")`: only `-n true` logged.
  - `it("unlocks on the terminal and refreshes until install exits")`: with `DOTS_SUDO_REFRESH=1`, script runs the
    block then `sleep 3`; log has `-v` then at least one `-n -v`; 2 s after the script exits, no new log line.
  - `it("exits 2 when unlocking fails")`: `SUDO_FAIL=1` → exit 2, stderr mentions sudo.
  - `it("warns and continues without a terminal")`: missing `DOTS_TTY` → exit 0, stderr has a warning, no `-v`.
  - `it("runs before mise bootstrap --adopt")`: block index < index of `mise bootstrap --adopt`.
- [ ] **Step 2: Run it, expect FAIL:** `mise run -C test integration bootstrap install-sudo-unlock`
- [ ] **Step 3: Implement the block.** Comment the why: mise lets sudo prompt only when stderr is a terminal, and
  `install` tees stderr into the log. Refresher: a background subshell looping `sudo -n -v; sleep $DOTS_SUDO_REFRESH`
  that exits when `kill -0 $$` fails; `trap 'kill <pid> 2>/dev/null' EXIT`. Leave stdin of `sudo -v` on `$DOTS_TTY`.
- [ ] **Step 4: Run it, expect PASS.** Also `shellcheck install` and `shfmt -d install` clean.
- [ ] **Step 5: Update the comment in `.mise/tasks/bootstrap/brew/install.sh:12-13`** (the ticket now comes from
  `install`'s unlock on every platform when run through `install`).
- [ ] **Step 6: Commit** `install`, `.mise/tasks/bootstrap/brew/install.sh`, the spec:
  `fix(install): Unlock sudo before mise bootstrap`.

### Task 3: A rerun updates the checkout

**Files:**

- Modify: `install` (replace `[ -d "$DOTS/.git" ] || git clone --branch "$BRANCH" "$REPO" "$DOTS"`)
- Test: `test/integration/bootstrap/install-checkout-update.spec.ts` (create)

**Interfaces:**

- Produces: block `# checkout-update: begin` … `# checkout-update: end`; reads `DOTS`, `BRANCH`, `REPO`. Clones when
  missing; otherwise fetches and fast-forwards only when clean and on `$BRANCH`; else prints
  `install: kept the checkout as it is (<reason>)` to stderr and exits the block 0.

- [ ] **Step 1: Write the failing spec** on temp repos: a bare `origin` with `main`, and `$DOTS` cloned from it.
  Run git inside the spec with `-c filter.sops.clean=cat -c filter.sops.smudge=cat` and a temp `HOME`. Tests:
  - `it("clones when the checkout is missing")`.
  - `it("fast-forwards a clean checkout behind origin")`: new commit on origin → `$DOTS` HEAD equals it.
  - `it("keeps a dirty checkout")`, `it("keeps a checkout on another branch")`, `it("keeps a diverged checkout")`:
    HEAD and work tree unchanged, stderr contains `kept the checkout`, exit 0.
- [ ] **Step 2: Run it, expect FAIL:** `mise run -C test integration bootstrap install-checkout-update`
- [ ] **Step 3: Implement the block** with `git -C "$DOTS" fetch origin "$BRANCH"`, `git status --porcelain`,
  `git branch --show-current`, `git merge --ff-only "origin/$BRANCH"`. The checkout's own git config has the SOPS
  filters; plain `git` here is fine because `merge --ff-only` on a clean tree re-smudges as configured (verify on a
  checkout with an encrypted file changed upstream; note the result in the commit body).
- [ ] **Step 4: Run it, expect PASS;** `shellcheck install` clean.
- [ ] **Step 5: Commit** `install`, the spec: `fix(install): Update the checkout on a rerun`.

### Task 4: One Linux package list; apt-only file only with apt

**Files:**

- Modify: `config/mise/conf.d/system.toml`
- Modify: `config/mise/conf.d/bootstrap.toml:58-68` (the `/etc/apt/apt.conf.d/90dots-noninteractive` entry)
- Test: `test/integration/bootstrap/system-packages.spec.ts` (create)

- [ ] **Step 1: Write the failing spec** parsing `system.toml` with `Bun.TOML.parse`:
  `it("limits every system package to Linux")` (each entry's `os` is `"linux"` or contains it) and
  `it("lets mise pick the manager")` (no key contains `:`).
- [ ] **Step 2: Run it, expect FAIL:** `mise run -C test integration bootstrap system-packages`
- [ ] **Step 3: Rewrite `system.toml`** with the spec's list: `build-essential` (`names = { pacman = "base-devel" }`),
  `procps` (`names = { pacman = "procps-ng" }`), `curl`, `file`, `git`, `ca-certificates`, `zsh`, `xclip`, all
  `os = "linux"`; `flatpak` and `docker` (`names = { apt = "docker.io" }`) also `env = "desktop"`. Keep the header
  comment, saying the distribution's manager is picked.
- [ ] **Step 4: Scope the apt file** to machines with apt: check `mise` docs for a `[bootstrap.files]` condition
  (`gh api repos/jdx/mise/contents/docs/bootstrap/files.md -H 'Accept: application/vnd.github.raw'`). If one exists,
  use it; if not, move the file into a new hidden step `.mise/tasks/bootstrap/apt/noninteractive.sh`
  (`#MISE skip_if='! command -v apt-get'`) run by the pre-packages phase hook, keeping the same content and mode.
- [ ] **Step 5: Verify:** spec PASS; `mise bootstrap plan --only packages` on this Mac lists none of these packages;
  `hk check config/mise/conf.d/system.toml config/mise/conf.d/bootstrap.toml` clean.
- [ ] **Step 6: Commit** the changed files and spec: `feat(bootstrap): Pick the distribution's package manager`.

### Task 5: Move Omarchy's nvim, ghostty and git configs aside on Linux

**Files:**

- Modify: `.mise/tasks/bootstrap/dotfiles/move-aside.sh` (after the `~/.agents/commands` part, before `is_macos || exit 0`)
- Modify: `docs/BOOTSTRAP.md` (the `app-files` row of the step table)
- Test: `test/integration/bootstrap/move-aside-linux.spec.ts` (create)

**Interfaces:**

- Produces: on Linux, real `~/.config/{nvim,ghostty,git}` move to `$HOME/.local/state/dots/pre-install-<stamp>/`.
  Overridable in tests: `DOTS_OS` if `_lib.sh` offers an OS override (check `is_macos`); otherwise run the spec only
  where `uname` is Linux and skip it on macOS with `it.skipIf`.

- [ ] **Step 1: Write the failing spec:** `it("moves a real config folder aside, dated")`,
  `it("leaves a link alone")`, `it("leaves a missing path alone")`, `it("never touches them on macOS")`.
- [ ] **Step 2: Run it, expect FAIL:** `mise run -C test integration bootstrap move-aside-linux`
- [ ] **Step 3: Implement** the Linux loop with one `stamp`, `mkdir -p` the folder only when something moves, and a
  stderr line per move like the macOS ones. Update the `#MISE description` and the doc row.
- [ ] **Step 4: Run it, expect PASS;** `shellcheck`, `shfmt -d` on the step clean.
- [ ] **Step 5: Commit**: `feat(bootstrap): Move app-written configs aside on Linux`.

### Task 6: nvim and ghostty work on Linux

**Files:**

- Modify: `config/nvim/lua/core/vi/paths.lua:16`
- Modify: `config/ghostty/config.ghostty`
- Test: `config/nvim/specs/` (the existing spec for `paths.lua`, if any; find with `rg -l "paths" config/nvim/specs`)

- [ ] **Step 1: Write the failing nvim spec**: with `HOMEBREW_PREFIX` unset and the OS reported as Linux,
  `homebrew_prefix` is `/home/linuxbrew/.linuxbrew`; on macOS it stays `/opt/homebrew`. Use the spec helper's OS
  stub (`spec_helper.lua` already fakes `Darwin`).
- [ ] **Step 2: Run it, expect FAIL** (the nvim spec runner named in `config/nvim/README.md`).
- [ ] **Step 3: Implement** the OS-aware fallback using `core/etc/sys/os.lua`'s macOS check.
- [ ] **Step 4: Run it, expect PASS.**
- [ ] **Step 5: ghostty:** in the Arch container (Task 7) or on Linux, run `ghostty +validate-config` if Ghostty is
  available; confirm `macos-*` keys raise no error. Decide the Omarchy theme fallback: add
  `config-file = ?~/.config/omarchy/current/theme/ghostty.conf` before dots' own theme lines only if Ghostty applies
  later lines over earlier ones (so dots' theme wins); otherwise leave it out. Record the decision in the commit body.
- [ ] **Step 6: Commit**: `fix(nvim): Find Homebrew on Linux` (and `feat(ghostty): …` separately if changed).

### Task 7: Arch container, local and in CI

**Files:**

- Create: `distros/arch/Dockerfile`
- Modify: `distros/tasks.toml` (`choices "debian"` → `choices "debian" "arch"` in `build`, `run`, `test`; `arch`
  forces `linux/amd64`)
- Modify: `distros/bootstrap.sh` (only if something assumes apt)
- Modify: `.github/workflows/preview.yml` (`bootstrap` job: matrix over the two containers)
- Modify: `AGENTS.md` (quality gate: also `--distro arch`)

**Interfaces:**

- Produces: image `dots:arch-<tag>`; same stages as Debian (`base`, `local`, `remote`, `publish` may be omitted),
  user `vscode` (uid 1000) with passwordless sudo, `HOME=/home/vscode`, `PATH` with `~/.local/bin` and
  `/home/linuxbrew/.linuxbrew/bin`, `ENTRYPOINT ["/usr/bin/zsh", "-il"]`.

- [ ] **Step 1: Write `distros/arch/Dockerfile`** from `archlinux:latest`: `pacman -Syu --noconfirm sudo git curl
  zsh mise` (Arch's mise, to show it is not used), create `vscode` with a `/etc/sudoers.d/vscode` NOPASSWD rule, then
  the `local` and `remote` stages as in `distros/debian/Dockerfile`. `hadolint distros/arch/Dockerfile` clean.
- [ ] **Step 2: Extend `distros/tasks.toml`** and run: `mise run build --local --distro arch --tag omarchy`.
  Expected: the image builds; the bootstrap log shows `pacman` installing the system packages and no `apt`.
- [ ] **Step 3: Test it:** `mise run test --image dots:arch-omarchy` → all checks PASS (set `DOCKER_HOST` from the
  docker context first, or CST fails). Fix what fails here, in the task that owns the code.
- [ ] **Step 4: Rerun check:** run `distros/bootstrap.sh` a second time inside the built container
  (`docker run --rm dots:arch-omarchy -c 'bash ~/.local/share/dots/distros/bootstrap.sh'`) → exit 0.
- [ ] **Step 5: Debian still green:** `mise run build --local --distro debian --tag omarchy` and
  `mise run test --image dots:debian-omarchy` → PASS.
- [ ] **Step 6: CI matrix:** `bootstrap` job `strategy.matrix.include` with `container:
  mcr.microsoft.com/devcontainers/base:debian` and an Arch container prepared like the Dockerfile's `base` stage
  (create `vscode` and its sudo rule in a step when the image lacks them). `actionlint` (via `hk check`) clean.
- [ ] **Step 7: Commit** the files: `feat(distros): Add an Arch image and test it in PR CI`.

### Task 8: Docs

**Files:**

- Modify: `README.md` (Install section), `docs/BOOTSTRAP.md`, `docs/REINSTALL.md`, `docs/DOCKER.md`
- Maybe create: `docs/adr/NNNN-install-owns-mise-and-sudo.md` (only if `docs/adr/README.md`'s criteria call for it)

- [ ] **Step 1: `README.md`:** "On a fresh macOS, Debian/Ubuntu or Arch/Omarchy machine"; a short, prominent
  **If install stops** note right after the one-liner: read `~/.local/state/dots/logs/latest.log`, fix the cause,
  run the same one-liner again; no cleanup needed; a rerun keeps the age key, the GitHub login and moved-aside files
  (`~/.local/state/dots/pre-install-*`), and fast-forwards a clean checkout. `DOTS_BRANCH` row: a rerun
  fast-forwards to it.
- [ ] **Step 2: `docs/BOOTSTRAP.md`:** Overview (own mise, sudo unlock, checkout update, Arch); Linux packages come
  from the distribution's manager; a **Rerunning install** recipe; two Gotchas: why `install` unlocks sudo (stderr
  goes to the log, so mise sees no terminal) and why a system mise is never used.
- [ ] **Step 3: `docs/REINSTALL.md`:** Phase 4 one-liner as `curl … | bash` (same as the runbook); Phase 4 and the
  runbook point at README's rerun note; name Linux where the text is macOS-only only by habit.
- [ ] **Step 4: `docs/DOCKER.md`:** the Arch image, `--distro arch` commands, amd64-only, the CI matrix.
- [ ] **Step 5: ADR decision** per `docs/adr/README.md`; write it if warranted.
- [ ] **Step 6: Verify:** `hk check` on the changed docs clean; every link resolves (`rg -o '\]\([^)#]+' …`).
- [ ] **Step 7: Commit**: `docs: Cover Arch, rerunning install and the Arch image`.

### Task 9: Gates, then the VM

- [ ] **Step 1:** `mise run test:specs` → PASS.
- [ ] **Step 2:** `hk check --all` → PASS.
- [ ] **Step 3:** `mise doctor project` → PASS.
- [ ] **Step 4:** `mise run zsh:verify` → PASS.
- [ ] **Step 5:** Arch and Debian image build + test (Task 7 steps 2, 3, 5) rerun on the final tree → PASS.
- [ ] **Step 6: Hand to the owner for the VM** (needs the age key and a terminal; not automatable here). On the
  Omarchy VM, over its failed state:
  `curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/fix/install-omarchy/install | DOTS_BRANCH=fix/install-omarchy bash`
  (requires the branch pushed — ask the owner first). Expected: one sudo prompt, no `bootstrap.repeat` warning, the
  run completes; `mise bootstrap status --missing` empty after a new shell; `flatpak list` shows the Brewfile's
  flatpak apps (the containers use the `container` profile, which has no flatpak, so only the VM checks this; if
  they are missing, add a pacman flatpak pre-step next to `install`'s apt one).
- [ ] **Step 7:** Fix what only arm64/Omarchy shows, each as its own commit with a spec where testable.
