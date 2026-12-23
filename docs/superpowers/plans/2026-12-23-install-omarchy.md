# Install on Omarchy (Arch) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking: tick each step (`- [x]`) when it is done, before the next task.

**Goal:** `curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/main/install | bash` sets up an Omarchy/Arch
machine (desktop profile) as it does macOS and Debian, and rerunning the same one-liner is the recovery from a failed
run.

**Architecture:** `install` gains three marked blocks (own mise, sudo unlock, checkout update), each tested by a Bun
spec that extracts the block, as `test/integration/bootstrap/install-age-link.spec.ts` does. The Linux package list
loses its `apt:` prefixes so mise picks the distribution's manager. An Arch container mirrors the Debian one and joins
the PR bootstrap job.

**Tech Stack:** bash, mise bootstrap (TOML), Bun specs (`bun:test`), busted (nvim), Docker, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-23-install-omarchy-design.md`

## Source of decisions

- The design (Spec above) is the **only** source of architectural decisions. Read its Intent, Goals, Non-goals,
  Anti-goals and Design before Task 1.
- This plan only sequences the design and adds test seams and acceptance criteria. Where this plan and the design
  disagree, the design wins: follow it and record `Deviation: …, because …` in the commit body.
- Anything neither document decides is listed in the design's "Left to the builder": decide it, and record the
  decision in the commit body. Anything else undecided: stop and ask the owner.

## Global Constraints

- Git always through the SOPS wrapper: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`.
- Stage named paths only (`g add <paths>`, then `g commit`); never `git add -A`, `git add .`, `git commit -a`.
- No push, no PR, unless the owner says so in this session.
- Commits: Conventional Commits, capitalized description, body lines ≤ 70 chars (the commit hook rejects longer),
  ending with `Co-Authored-By: <your model> <noreply@anthropic.com>`. One commit per task unless the task says two.
- Branch `fix/install-omarchy` in `~/.local/share/dots`; no worktree.
- Uncommitted files you did not change belong to the owner or another agent: never stage, edit or revert them.
- `min_version` floor: `2026.12.1`.
- Moved-aside files go to `~/.local/state/dots/pre-install-<YYYYmmddHHMMSS>/`; never delete or merge them.
- Tests check behaviour, never the owner's config values (package names, theme names, versions).
- The Bun specs run only on the owner's Mac (CI does not run them): every spec must pass on macOS. For Linux-only
  behaviour, use the seams named in the task (`DOTS_UNAME`, stubs on `PATH`), never `skipIf` on the host OS.
- Run one Bun spec: `mise run -C test integration bootstrap <name>` (name without `.spec.ts`).
- Shell changes: `shellcheck <file>` and `shfmt -d <file>` print nothing.
- Never touch the real `~/.zsh_history`, `~/.config`, or `~/.local` of this Mac from a spec: every spec uses a temp
  `HOME`.

## Definition of Done (whole plan)

- Every task's **Done when** list holds, each with the command output that shows it.
- `mise run test:specs`, `hk check --all`, `mise doctor project`, `mise run zsh:verify` pass on the final tree.
- `mise run build --local --distro arch --tag omarchy` + `mise run test --image dots:arch-omarchy` pass, and the
  same for `--distro debian`.
- The owner has rerun the one-liner on the Omarchy VM (Task 9). The implementer never writes that it passed.

## Review Focus

- `install` with no terminal (CI, `ssh -T`, `bash < install`): sudo unlock warns and the run continues — Task 2.
- `install` interrupted or failing: the sudo refresher must not outlive it — Task 2.
- Rerun over a checkout with local edits, local commits, or on another branch (`DOTS_BRANCH` differs): warn, change
  nothing — Task 3.
- macOS: none of the Linux packages is ever installed through brew — Task 4.
- Rerun of `install` after a run that already linked `~/.config/mise` and moved `~/.bashrc`: no automated test can
  run `install` end to end (it needs the age key and the private history). The container rerun (Task 7) covers the
  bootstrap half; only the VM (Task 9) covers `install` itself.

---

### Task 1: `install` uses its own mise; raise `min_version`

**Files:**

- Modify: `install` (replace `command -v mise >/dev/null || curl -fsSL https://mise.run | sh`)
- Modify: `config/mise/config.toml:5`
- Test: `test/integration/bootstrap/install-mise-own.spec.ts` (create)

**Interfaces:**

- Produces: block `# mise-own: begin` … `# mise-own: end` in `install`. After it, `$HOME/.local/bin/mise` exists;
  `PATH` already starts with `$HOME/.local/bin` (set at the top of `install`).

- [x] **Step 1: Write the failing spec.** Extract the block like `install-age-link.spec.ts`; run it with
  `HOME=<t>`, `PATH=<t>/stub:<t>/sys/bin:/usr/bin:/bin`. `<t>/stub/curl` prints a script that writes an executable
  `$HOME/.local/bin/mise` and logs each call to `<t>/curl.log`. Tests:
  - `it("downloads its own mise even when the system has one")`: `<t>/sys/bin/mise` exists → afterwards
    `<t>/.local/bin/mise` is executable and `curl.log` has one line.
  - `it("reuses ~/.local/bin/mise without downloading")`: pre-created → `curl.log` absent.
  - `it("passes MISE_VERSION to the installer")`: `MISE_VERSION=v2026.12.1` is visible to the stub's script.
  - `it("runs before the first mise call")`: index of `# mise-own: begin` < index of `mise exec gh@latest`.
- [x] **Step 2: Run it; expect FAIL** (no block): `mise run -C test integration bootstrap install-mise-own`
- [x] **Step 3: Implement** the block (`[ -x "$HOME/.local/bin/mise" ] || curl -fsSL https://mise.run | sh`) with a
  comment saying why a system mise is never used. Set `min_version = "2026.12.1"`.
- [x] **Step 4: Run it and `install-mise-cleanup`; expect PASS.** shellcheck/shfmt clean.
- [x] **Step 5: Commit**: `fix(install): Use its own mise, never the system one`.

**Done when:**

- [x] `install` contains no `command -v mise` check; the only mise it runs is `~/.local/bin/mise`.
- [x] `config/mise/config.toml` has `min_version = "2026.12.1"`.
- [x] `install-mise-own` (4 tests) and `install-mise-cleanup` pass; each new test fails if the block is removed
  (check once by commenting the block out, then restore).

### Task 2: `install` unlocks sudo for the bootstrap runs

**Files:**

- Modify: `install` (new block after `# gh-git-helper: end`, before `BOOTSTRAP_ARGS=`)
- Modify: `.mise/tasks/bootstrap/brew/install.sh:12-13` (comment only)
- Test: `test/integration/bootstrap/install-sudo-unlock.spec.ts` (create)

**Interfaces:**

- Produces: block `# sudo-unlock: begin` … `# sudo-unlock: end`. Test seams (env, with defaults): `DOTS_TTY`
  (`/dev/tty`), `DOTS_SUDO_REFRESH` (seconds, `60`). Exits `2` when `sudo -v` fails.

- [x] **Step 1: Write the failing spec.** `<t>/stub/sudo` logs its arguments to `<t>/sudo.log`; `SUDO_NOPASS=1`
  makes `sudo -n true` succeed (else it fails), `SUDO_FAIL=1` makes `sudo -v` fail. `<t>/stub/id` prints `0` only in
  the root test. `DOTS_TTY` is a readable temp file (terminal) or a missing path (no terminal). Tests:
  - `it("skips as root")`: `sudo.log` absent.
  - `it("skips when sudo needs no password")`: `sudo.log` is exactly `-n true`.
  - `it("unlocks on the terminal and refreshes until install exits")`: `DOTS_SUDO_REFRESH=1`; script = block +
    `sleep 3`; `sudo.log` has `-v` then ≥ 1 `-n -v`; its line count is unchanged 2 s after the script exits.
  - `it("exits 2 when unlocking fails")`: `SUDO_FAIL=1` → exit `2`, stderr contains `sudo`.
  - `it("warns and continues without a terminal")`: exit `0`, stderr non-empty, no `-v` in `sudo.log`.
  - `it("runs before mise bootstrap --adopt")`: block index < index of `mise bootstrap --adopt`.
- [x] **Step 2: Run it; expect FAIL:** `mise run -C test integration bootstrap install-sudo-unlock`
- [x] **Step 3: Implement** the block. Comment the why in two lines (mise lets sudo prompt only when stderr is a
  terminal; `install` tees stderr into its log). The refresher is a background loop that also ends when `install`'s
  PID is gone; an `EXIT` trap kills it. If `install` already has an `EXIT` trap, chain, do not replace it.
- [x] **Step 4: Run it; expect PASS.** shellcheck/shfmt clean.
- [x] **Step 5: Reword the comment** in `.mise/tasks/bootstrap/brew/install.sh:12-13`: the sudo ticket comes from
  `install`'s unlock, not from apt.
- [x] **Step 6: Commit**: `fix(install): Unlock sudo before mise bootstrap`.

**Done when:**

- [x] All 6 tests pass, and the refresher test fails if the `EXIT` trap is removed (check once, restore).
- [x] With no terminal and no passwordless sudo, `install` still reaches `mise bootstrap` (warning only).
- [x] No leftover background process after the spec run: `pgrep -f 'sudo -n -v'` prints nothing.

### Task 3: A rerun updates the checkout

**Files:**

- Modify: `install` (replace `[ -d "$DOTS/.git" ] || git clone --branch "$BRANCH" "$REPO" "$DOTS"`)
- Test: `test/integration/bootstrap/install-checkout-update.spec.ts` (create)

**Interfaces:**

- Produces: block `# checkout-update: begin` … `# checkout-update: end`; reads `DOTS`, `BRANCH`, `REPO`. Missing
  checkout → clone. Clean, on `$BRANCH`, behind `origin/$BRANCH` → fast-forward. Otherwise one stderr line starting
  `install: kept the checkout as it is (` followed by the reason, and the block exits `0`.

- [x] **Step 1: Write the failing spec** on temp repos (a bare `origin` with branch `main`; `$DOTS` cloned from it),
  git run with the SOPS wrapper flags and a temp `HOME`. Tests:
  - `it("clones when the checkout is missing")`.
  - `it("fast-forwards a clean checkout behind origin")`: HEAD equals origin's new commit; `git status --porcelain`
    empty.
  - `it("keeps a dirty checkout")`, `it("keeps a checkout on another branch")`, `it("keeps a diverged checkout")`:
    HEAD and work tree unchanged, stderr contains `kept the checkout as it is`, exit `0`.
- [x] **Step 2: Run it; expect FAIL:** `mise run -C test integration bootstrap install-checkout-update`
- [x] **Step 3: Implement** with `fetch`, `status --porcelain`, `branch --show-current`, `merge --ff-only`. Never
  `reset`, `stash`, `checkout --`, `clean`.
- [x] **Step 4: Run it; expect PASS.** shellcheck/shfmt clean.
- [x] **Step 5: SOPS check** on a scratch clone of this repo (never the real checkout): fast-forward it over a commit
  that changes a SOPS-encrypted file, then `git status --porcelain` must be empty. Put the result in the commit body.
- [x] **Step 6: Commit**: `fix(install): Update the checkout on a rerun`.

**Done when:**

- [x] All 5 tests pass.
- [x] `install` contains none of `reset`, `stash`, `checkout --`, `clean -` in the block.
- [x] The SOPS check result is in the commit body.

### Task 4: One Linux package list; apt-only file only with apt

**Files:**

- Modify: `config/mise/conf.d/system.toml`
- Modify: `config/mise/conf.d/bootstrap.toml:58-68` (`/etc/apt/apt.conf.d/90dots-noninteractive`)
- Test: `test/integration/bootstrap/system-packages.spec.ts` (create)

- [x] **Step 1: Write the failing spec** (`Bun.TOML.parse` on `system.toml`):
  `it("limits every system package to Linux")` (each entry's `os` is `"linux"` or a list containing it) and
  `it("lets mise pick the manager")` (no key contains `:`).
- [x] **Step 2: Run it; expect FAIL:** `mise run -C test integration bootstrap system-packages`
- [x] **Step 3: Rewrite `system.toml`** as the design's Design › mise config section lists (same packages as today,
  unprefixed, `os = "linux"`, `names` for `base-devel`, `procps-ng`, `docker.io`). Header comment: mise picks the
  distribution's manager; `os = "linux"` keeps macOS from picking brew.
- [x] **Step 4: Scope the apt file** to machines with apt. Read mise's files doc first
  (`gh api repos/jdx/mise/contents/docs/bootstrap/files.md -H 'Accept: application/vnd.github.raw'`) and use its
  condition if one fits. If none: a hidden step file with `#MISE skip_if='! command -v apt-get >/dev/null'`, run from
  a `[bootstrap.hooks.pre-packages]` hook (one hook per phase, in `bootstrap.toml`, as the others; confirm the phase
  name in mise's docs), same content and mode. Record which one in the commit body.
- [x] **Step 5: Verify:** spec PASS; `mise bootstrap plan` on this Mac lists none of the Linux packages;
  `hk check config/mise/conf.d/system.toml config/mise/conf.d/bootstrap.toml` clean.
- [x] **Step 6: Commit**: `feat(bootstrap): Pick the distribution's package manager`.

**Done when:**

- [x] Spec passes; `system.toml` has no `apt:` key; `rg -n 'apt:' config/mise/conf.d` shows none left in package
  keys.
- [x] On this Mac, `mise bootstrap plan` shows no Linux package and no `/etc/apt` file.
- [x] Task 7's Debian image still installs `build-essential` through apt (checked there).

### Task 5: Move app-written configs aside on Linux

**Files:**

- Modify: `.mise/tasks/bootstrap/dotfiles/move-aside.sh` (Linux part after the `~/.agents/commands` part, before
  `is_macos || exit 0`)
- Modify: `docs/BOOTSTRAP.md` (the `app-files` row of the step table)
- Test: `test/integration/bootstrap/move-aside-linux.spec.ts` (create)

**Interfaces:**

- Consumes: `_lib.sh`'s `is_macos`, which honours `DOTS_UNAME` (`[ "${DOTS_UNAME:-$(uname -s)}" = Darwin ]`).
- Produces: on Linux, each real (non-link) `~/.config/nvim`, `~/.config/ghostty`, `~/.config/git` moves to
  `$HOME/.local/state/dots/pre-install-<stamp>/`, one stamp per run, with one stderr line per move.

- [x] **Step 1: Write the failing spec** with temp `HOME` and `DOTS_UNAME=Linux` (or `Darwin` for the last test):
  `it("moves a real config folder aside, dated")`, `it("leaves a link alone")`, `it("leaves a missing path alone")`,
  `it("never touches them on macOS")`.
- [x] **Step 2: Run it; expect FAIL:** `mise run -C test integration bootstrap move-aside-linux`
- [x] **Step 3: Implement**; create the folder only when something moves; update `#MISE description` and the doc row.
- [x] **Step 4: Run it; expect PASS.** shellcheck/shfmt clean; existing move-aside specs (if any) still pass.
- [x] **Step 5: Commit**: `feat(bootstrap): Move app-written configs aside on Linux`.

**Done when:**

- [x] 4 tests pass on this Mac (through `DOTS_UNAME`); none is skipped.
- [x] The step never deletes: `rg -n 'rm ' .mise/tasks/bootstrap/dotfiles/move-aside.sh` shows only the existing
  `~/.agents/commands` link removal.

### Task 6: nvim and ghostty work on Linux

**Files:**

- Modify: `config/nvim/lua/core/vi/paths.lua:16`
- Modify (maybe): `config/ghostty/config.ghostty`
- Test: the busted spec that covers `core/vi/paths.lua` (find it under `config/nvim/specs/core/`), extended

- [x] **Step 1: Write the failing busted test:** with `HOMEBREW_PREFIX` unset and the OS stubbed as Linux,
  `homebrew_prefix` is `/home/linuxbrew/.linuxbrew`; stubbed as macOS, `/opt/homebrew`. Use `spec_helper.lua`'s OS
  stub.
- [x] **Step 2: Run it; expect FAIL:** `mise run busted:run` (from `config/nvim`, per its README).
- [x] **Step 3: Implement** the OS-aware fallback with `core/etc/sys/os.lua`'s macOS check.
- [x] **Step 4: Run it; expect PASS** (whole busted suite).
- [x] **Step 5: ghostty** (design: builder's call, dots' theme must win): keep `macos-*` keys. Add
  `config-file = ?~/.config/omarchy/current/theme/ghostty.conf` only if Ghostty's docs confirm that settings after
  it override it, placed before dots' own theme lines; otherwise leave it out. Record the decision and the doc link
  in the commit body.
- [x] **Step 6: Commit**: `fix(nvim): Find Homebrew on Linux` (ghostty, if changed: its own `feat(ghostty): …`).

**Done when:**

- [x] Busted suite passes; the new test fails without the change (check once, restore).
- [x] Ghostty decision recorded with its source; if added, `ghostty +validate-config` passes where Ghostty runs.

### Task 7: Arch container, local and in CI

**Files:**

- Create: `distros/arch/Dockerfile`
- Modify: `distros/tasks.toml` (`choices "debian"` → `choices "debian" "arch"` in `build`, `run`, `test`; `arch`
  forces `linux/amd64`)
- Modify (only if it assumes apt): `distros/bootstrap.sh`
- Modify: `.github/workflows/preview.yml` (`bootstrap` job → matrix over both distributions)
- Modify: `AGENTS.md` (quality gate's container line covers `--distro arch`)

**Interfaces:**

- Produces: image `dots:arch-<tag>`, built like Debian's (`base`, `local`, `remote` stages; no `publish`), user
  `vscode` (uid 1000) with passwordless sudo, `HOME=/home/vscode`, `PATH` starting with `~/.local/bin` and
  `/home/linuxbrew/.linuxbrew/bin`, `ENTRYPOINT ["/usr/bin/zsh", "-il"]`. Arch's own `mise` package is installed in
  `base` (design: reproduce the old-system-mise case).

- [x] **Step 1: Write `distros/arch/Dockerfile`** from `archlinux:latest`; `hadolint distros/arch/Dockerfile` clean.
- [x] **Step 2: Extend `distros/tasks.toml`**; run `mise run build --local --distro arch --tag omarchy`. Expect: the
  build succeeds and its log shows pacman installing the system packages, no apt, no `bootstrap.repeat` warning.
- [x] **Step 3: Test it:** `mise run test --image dots:arch-omarchy` (runs `mise doctor project` in the image) →
  PASS. A failure is fixed in the task that owns the code, as a separate commit naming that task.
- [x] **Step 4: Rerun check:** `docker run --rm dots:arch-omarchy -c 'bash ~/.local/share/dots/distros/bootstrap.sh'`
  → exit `0`.
- [x] **Step 5: Debian still green:** `mise run build --local --distro debian --tag omarchy` and
  `mise run test --image dots:debian-omarchy` → PASS; its log shows `build-essential` installed through apt
  (`docker.io` is desktop-only, so the container does not install it).
- [x] **Step 6: CI matrix:** the `bootstrap` job runs once per distribution; the Arch leg prepares `vscode` and its
  sudo rule in a step, as the Dockerfile's `base` stage does. `hk check --all` (actionlint) clean.
- [x] **Step 7: Commit**: `feat(distros): Add an Arch image and test it in PR CI`.

**Done when:**

- [x] Arch and Debian images build and `mise run test --image …` passes for both (outputs quoted in the handoff).
- [x] A second `distros/bootstrap.sh` run in the Arch image exits `0`.
- [x] `preview.yml` has both legs; `--distro arch` appears in `AGENTS.md`'s quality gate.

### Task 8: Docs

**Files:**

- Modify: `README.md` (Install), `docs/BOOTSTRAP.md`, `docs/REINSTALL.md`, `docs/DOCKER.md`
- Create (maybe): an ADR in `docs/adr/`, only if `docs/adr/README.md`'s criteria call for one

- [x] **Step 1: `README.md`:** name macOS, Debian/Ubuntu and Arch/Omarchy; a short **If install stops** note right
  after the one-liner: read `~/.local/state/dots/logs/latest.log`, fix the cause, run the same one-liner again; no
  cleanup needed; a rerun keeps the age key, the GitHub login and the moved-aside files
  (`~/.local/state/dots/pre-install-*`) and fast-forwards a clean checkout. `DOTS_BRANCH` row: a rerun fast-forwards
  to it.
- [x] **Step 2: `docs/BOOTSTRAP.md`:** Overview (own mise, sudo unlock, checkout update, Arch); Linux packages come
  from the distribution's manager; a **Rerunning install** recipe; Gotchas: why `install` unlocks sudo, why a system
  mise is never used.
- [x] **Step 3: `docs/REINSTALL.md`:** the Phase 4 one-liner in the same `curl … | bash` form as the runbook; Phase 4
  and the runbook point at README's rerun note; Linux named where macOS is said only by habit.
- [x] **Step 4: `docs/DOCKER.md`:** the Arch image, `--distro arch` commands, amd64-only, the CI matrix.
- [x] **Step 5: ADR** decision per `docs/adr/README.md`; write it if warranted, else say why not in the commit body.
- [x] **Step 6: Verify:** `hk check` on the changed docs clean; every relative link in them resolves.
- [x] **Step 7: Commit**: `docs: Cover Arch, rerunning install and the Arch image`.

**Done when:**

- [x] `rg -n 'If install stops' README.md` and `rg -n 'Rerunning install' docs/BOOTSTRAP.md` each find one heading
  or bold lead.
- [x] `rg -n 'bash -c "\$\(curl' docs/REINSTALL.md` finds nothing.
- [x] Every statement in the docs matches the code as committed (own mise, sudo unlock, checkout update, pacman).

### Task 9: Gates, then the owner's VM run

- [x] **Step 1:** `mise run test:specs` → PASS.
- [x] **Step 2:** `hk check --all` → PASS.
- [x] **Step 3:** `mise doctor project` → PASS.
- [x] **Step 4:** `mise run zsh:verify` → PASS.
- [x] **Step 5:** Task 7 steps 2, 3 and 5 again on the final tree → PASS.
- [ ] **Step 6: OWNER CHECKPOINT — stop here.** Ask the owner to push the branch (or to allow you to), then to run
  on the Omarchy VM, over its failed state. The VM's checkout is on `main`, and a rerun never switches branches, so
  switch it first: `git -C ~/.local/share/dots fetch origin fix/install-omarchy && git -C ~/.local/share/dots switch
  fix/install-omarchy`. Then:
  `curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/fix/install-omarchy/install | DOTS_BRANCH=fix/install-omarchy bash`.
  What the owner should see: one sudo prompt; no `bootstrap.repeat` warning; the run completes;
  `mise bootstrap status --missing` empty in a new shell; `flatpak list` shows the Brewfile's flatpak apps (if not,
  the design says to add a pacman flatpak pre-step next to `install`'s apt one). Ask for
  `~/.local/state/dots/logs/latest.log` if anything fails.
- [ ] **Step 7:** Fix what only arm64/Omarchy shows, one commit each, with a spec where testable; then Steps 1–5
  again.

**Done when:**

- [x] Steps 1–5 pass, with outputs in the handoff.
- [ ] The owner reports the VM result in their own words. Never write that the VM run passed on their behalf.
