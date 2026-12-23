# Install through native mise Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking: tick each step (`- [x]`) when it is done, before the next task.

**Goal:** `install` shrinks to logging, its own pinned mise, the sudo unlock, the GitHub login and one
`mise bootstrap --from … --config-dir config/mise` hand-over; every other precondition (Omarchy update and reboot,
age key, private history, trust) becomes a dots bootstrap step that a plain `mise bootstrap` also runs.

**Architecture:** New hidden step files under `.mise/tasks/bootstrap/<area>/`, listed in `vars.dots_setup_parts`
(`config/mise/conf.d/tasks.toml`) and run from the phase hooks in `config/mise/conf.d/bootstrap.toml`, each with a
Bun spec that runs the step with stubs on `PATH` (pattern: `test/integration/bootstrap/move-aside-linux.spec.ts`).
`install` loses the clone, checkout update, key prompt, links and `--adopt` run; its kept blocks keep their specs.

**Tech Stack:** bash, mise bootstrap (TOML), Bun specs (`bun:test`), Docker, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-23-install-native-mise-design.md` (and, for what it does not supersede,
`docs/superpowers/specs/2026-12-23-install-omarchy-design.md`).

## Source of decisions

- The native design (Spec) is the **only** source of architectural decisions. Read it in full before Task 1,
  including "What the spike established" and "Verify before relying on it".
- This plan only sequences it and adds test seams and acceptance criteria. Where they disagree, the design wins:
  follow it and record `Deviation: …, because …` in the commit body.
- Decide only what the design lists under "Left to the builder". Anything else undecided: stop and ask the owner.
- Task 1's results can change later tasks exactly where the design says ("If it is deleted, keep …", "If it refuses,
  document …"). Apply those fallbacks; anything else a result changes: stop and ask.

## Global Constraints

- Git always through the SOPS wrapper: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`.
- Stage named paths only (`g add <paths>`, then `g commit`); never `git add -A`, `git add .`, `git commit -a`.
- No push, no PR, unless the owner says so in this session.
- Commits: Conventional Commits, capitalized description, **header ≤ 50 chars**, body lines ≤ 70 chars (the commit
  hook rejects longer), ending with `Co-Authored-By: <your model> <noreply@anthropic.com>`. One commit per task
  unless the task says otherwise.
- Branch `fix/install-omarchy` in `~/.local/share/dots`; no worktree.
- Uncommitted files you did not change (e.g. `config/vscode/settings.json`) belong to the owner: never stage, edit or
  revert them.
- `~/.config/mise` on this Mac links into this checkout: any edit to `config/mise/` is **live** for the owner's
  shell. Never commit or leave in the tree a setting this Mac's mise rejects (`mise settings ls` must not warn).
- Never print the age key, a token, or a decrypted file. Specs use fake keys (`AGE-SECRET-KEY-1TEST…`).
- Never run `mise dot sync` or `mise dot origin set` against the real `dots-history` (it can publish). Specs stub
  `mise`; only the owner's VM run touches the real history.
- Every spec uses a temp `HOME`, passes on macOS (CI does not run Bun specs), and reaches Linux-only paths through
  seams (`DOTS_UNAME`, stubs on `PATH`, path overrides), never `skipIf` on the host OS.
- Run one spec: `mise run -C test integration bootstrap <name>`. Shell: `hk check <files>` clean (bare `shfmt -d`
  ignores the repo's options).
- Tests check behaviour, never the owner's config values.
- The Claude Code session `rm` guard makes `theme.spec.ts` "rm stays rm" fail when `PATH` contains `rm-guard`; that
  failure is environmental (verified 2026-12-23). Report it, do not "fix" it.

## Definition of Done (whole plan)

- Every task's **Done when** holds, with the command output that shows it.
- `mise run test:specs`, `hk check --all`, `mise doctor project` pass on the final tree; `mise run zsh:verify` if
  anything under `config/zsh` changed.
- Arch and Debian images build and pass `mise run test --image …`, and CI's container legs run `install` itself.
- Task 9 is done only after mise 2026.12.16 is available as it says; Task 10's VM run is the owner's to report.

## Review Focus

- Rerun after a run that stopped anywhere (Omarchy reboot, missing key, failed package): `bash
  ~/.local/share/dots/install` completes without cleanup — Tasks 2–4 (each step is idempotent), Task 10 (VM).
- Age key already present: never asked again, file untouched — Task 2.
- History already connected (this Mac, the VM): the step changes nothing and never calls `origin set` — Task 3.
- Omarchy with nothing missing: no `omarchy update` (no snapshot per run) — Task 4.
- macOS and Debian: the new Linux/Omarchy steps are no-ops — Tasks 2–5.

---

### Task 1: Verify the three facts the design depends on

**Files:**

- Modify: `docs/superpowers/specs/2026-12-23-install-native-mise-design.md` ("Verify before relying on it": add a
  `Result (2026-12-24): …` line under each of checks 1–3)

- [x] **Step 1: Check 1, backups.** In a temp `HOME` with its own `MISE_CONFIG_DIR` (no network): a real folder
  `~/.ssh-test` holding `id_test`, a `[dotfiles]` symlink entry targeting it from a source folder, then
  `mise dot apply --force`. Record where `id_test` went (expected: under mise's state directory, path quoted).
- [x] **Step 2: Check 2, packages exit code.** In a temp project whose `mise.toml` declares one missing package for
  a manager this Mac has (e.g. `brew` with a nonexistent-but-valid-looking name, or a `state`-free entry), run
  `mise bootstrap packages status` with and without `--missing` (or the flag the CLI help names); record exit codes
  for "something missing" and "nothing missing". Read `mise bootstrap packages status --help` first.
- [x] **Step 3: Check 3, `?ref=` switching.** Local bare repo with `main` and `other`; `mise bootstrap --from
  file://<bare>?ref=main --from-dir <t>/dots --config-dir config/mise --dry-run` is not enough: run a real bootstrap
  of a config that declares nothing (empty `config/mise/config.toml`), then the same with `?ref=other --update`;
  record the branch of `<t>/dots` afterwards. Temp `HOME`, `MISE_CONFIG_DIR` under it, no network.
- [x] **Step 4: Record** each result in the design; if a result triggers a design fallback, say which in the
  commit body.
- [x] **Step 5: Commit** the design: `docs(spec): Record native install checks`.

**Done when:**

- [x] Three `Result (2026-12-24):` lines exist, each naming the command run and what it showed.
- [x] No file outside the temp folders and the design was created or changed (`g status --short`).

### Task 2: `age` step — ask for the key once, link `~/.config/age`

**Files:**

- Create: `.mise/tasks/bootstrap/age/key.sh` (task `bootstrap:age:key`)
- Modify: `config/mise/conf.d/tasks.toml` (parts table: `age|…|bootstrap:age:key`, after `apt`)
- Modify: `config/mise/conf.d/bootstrap.toml` (pre-packages hook: `apt omarchy age` — `omarchy` lands in Task 4;
  until then `apt age`)
- Test: `test/integration/bootstrap/age-key.spec.ts` (create)

**Interfaces:**

- Produces: part `age`. Seams: `DOTS_DIR` (checkout, as other steps), `DOTS_TTY` (default `/dev/tty`),
  `DOTS_AGE_KEY`. Writes `$DOTS_DIR/config/age/keys.txt` mode `0600`; links `~/.config/age` →
  `../.local/share/dots/config/age` (relative, as the old `# age-link:` block) when it is a link or missing.

- [x] **Step 1: Failing spec** (`DOTS_DIR` = temp checkout, `HOME` = temp, `DOTS_PROFILE=desktop` unless stated):
  - `it("writes the key from DOTS_AGE_KEY, mode 0600")`.
  - `it("asks on the terminal when DOTS_AGE_KEY is unset")`: `DOTS_TTY` = a temp file holding the key line.
  - `it("never asks again when the key exists")`: existing file unchanged (content and mtime), `DOTS_TTY` missing.
  - `it("rejects a value that is not an age secret key")`: exit non-zero, no file written.
  - `it("fails naming DOTS_AGE_KEY without a terminal")`: stderr contains `DOTS_AGE_KEY`.
  - `it("links ~/.config/age and leaves a real folder alone")`.
  - `it("does nothing in the container profile")`.
- [x] **Step 2: Run; expect FAIL:** `mise run -C test integration bootstrap age-key`
- [x] **Step 3: Implement** the step (`#MISE` header like the other steps; `has_profile desktop || exit 0`).
  Wire the part and the hook.
- [x] **Step 4: Run; expect PASS.** Also `part-order`, `bootstrap-structure`, `bootstrap-docs` specs.
- [x] **Step 5: Commit**: `feat(bootstrap): Ask for the age key once`.

**Done when:**

- [x] 7 tests pass; each fails if its behaviour is removed (check the "never asks again" one by deleting the guard).
- [x] `rg -n 'AGE-SECRET-KEY-1[A-Z0-9]{20,}' .mise test config` finds no real-looking key.

### Task 3: `history` step — restore the private history inside the run

**Files:**

- Create: `.mise/tasks/bootstrap/history/restore.sh` (task `bootstrap:history:restore`)
- Modify: `config/mise/conf.d/vars.yaml` (`dots_history: https://github.com/roalcantara/dots-history.git`) and the
  file that loads vars, if a new var needs exporting to steps (follow how `dots_dir` reaches them)
- Modify: `config/mise/conf.d/tasks.toml` (part `history`, before `app-files`), `bootstrap.toml` (pre-dotfiles hook:
  `history app-files`)
- Test: `test/integration/bootstrap/history-restore.spec.ts` (create)

**Interfaces:**

- Produces: part `history`. Reads `DOTS_HISTORY` (overrides the var). Calls, in order, only when `mise dot origin`
  does not already name the history URL: `mise dot origin set <url> --sync fetch-only`, `mise dot pull`,
  `mise dot origin set <url> --sync sync`.

- [x] **Step 1: Failing spec** with a stub `mise` on `PATH` that logs argv and answers `dot origin` from an env var:
  - `it("restores fetch-only, pulls, then turns sync on")`: exact three calls in that order.
  - `it("changes nothing when the history is already connected")`: only the `dot origin` query logged.
  - `it("stops before turning sync on when the pull fails")`: stub fails `dot pull` → step exits non-zero, no
    `--sync sync` call.
  - `it("honours DOTS_HISTORY")`, `it("does nothing in the container profile")`.
- [x] **Step 2: Run; expect FAIL:** `mise run -C test integration bootstrap history-restore`
- [x] **Step 3: Implement; wire part and hook.** Read `mise dot origin --help` for the query's output format.
- [x] **Step 4: Run; expect PASS** (plus `part-order`, `bootstrap-structure`).
- [x] **Step 5: Commit**: `feat(bootstrap): Restore the history in the run`.

**Done when:**

- [x] 5 tests pass; no code path calls `mise dot sync` or `origin set … --sync sync` before a successful pull.
- [x] The real `dots-history` was never contacted (only stubs).

### Task 4: `omarchy` step — update through Omarchy, stop for a reboot

**Files:**

- Create: `.mise/tasks/bootstrap/omarchy/update.sh` (task `bootstrap:omarchy:update`)
- Modify: `config/mise/conf.d/tasks.toml` (part `omarchy`, between `apt` and `age`), `bootstrap.toml` (pre-packages
  hook: `apt omarchy age`)
- Test: `test/integration/bootstrap/omarchy-update.spec.ts` (create)

**Interfaces:**

- Produces: part `omarchy`. Seams: stub `omarchy` and `mise` on `PATH`; `DOTS_KERNEL_MODULES` (default
  `/usr/lib/modules`) and `uname -r` via a stub; reboot marker `~/.local/state/omarchy/reboot-required`.
  Stop message, verbatim: `Omarchy updated the system and needs a reboot. Reboot, then continue with: bash ~/.local/share/dots/install`.

- [x] **Step 1: Failing spec:**
  - `it("skips when omarchy is not installed")`.
  - `it("skips the update when no system package is missing")`: stub `mise` reports nothing missing (exit code from
    Task 1's check 2) → no `omarchy` call.
  - `it("runs omarchy update -y when a package is missing")`.
  - `it("stops with the reboot message when the running kernel's modules are gone")`.
  - `it("stops with the reboot message when Omarchy marked a reboot")`.
  - `it("continues when no reboot is needed")`, `it("fails when omarchy update fails")`.
- [x] **Step 2: Run; expect FAIL:** `mise run -C test integration bootstrap omarchy-update`
- [x] **Step 3: Implement; wire.** Comment the why: Omarchy blocks a direct `pacman -Syu`.
- [x] **Step 4: Run; expect PASS** (plus `part-order`, `bootstrap-structure`).
- [x] **Step 5: Commit**: `feat(bootstrap): Update Omarchy before packages`.

**Done when:**

- [x] 7 tests pass; the stop message matches the design verbatim; the step never calls `omarchy-system reboot`,
  `reboot`, or sets `OMARCHY_ALLOW_DIRECT_PACMAN`.

### Task 5: `app-files` keeps a pre-clone GitHub login; `trust` step

**Files:**

- Modify: `.mise/tasks/bootstrap/dotfiles/move-aside.sh` (gh login adoption; the Linux nvim/ghostty/git loop removed
  only if Task 1 check 1 showed backups, as the design says)
- Create: `.mise/tasks/bootstrap/mise/trust.sh` (task `bootstrap:mise:trust`), part `trust` in the final `bootstrap`
  task's list (`config/mise/conf.d/tasks.toml`)
- Modify: `docs/BOOTSTRAP.md` step table rows for `app-files`, `trust`
- Test: `test/integration/bootstrap/move-aside-gh.spec.ts` (create); `move-aside-linux.spec.ts` (update or remove
  with the loop); `mise-trust.spec.ts` (create)

- [x] **Step 1: Failing specs:** gh: `it("copies a pre-clone login into config/gh, mode 0600")`,
  `it("never overwrites config/gh/hosts.yml")`, `it("moves the real ~/.config/gh aside so the link applies")`,
  `it("leaves a ~/.config/gh link alone")`. trust: `it("trusts the checkout's config")` (stub `mise` logs
  `trust -q <DOTS_DIR>/config`).
- [x] **Step 2: Run; expect FAIL.**
- [x] **Step 3: Implement** (gh logic from the old `# gh-link:` block in `git show 20be81a5:install`); wire `trust`.
- [x] **Step 4: Run; expect PASS** (plus `part-order`, `bootstrap-structure`, `bootstrap-docs`, `vscode-links`,
  `agents-commands`).
- [x] **Step 5: Commit**: `feat(bootstrap): Keep the gh login, trust config`.

**Done when:**

- [x] New specs pass; the Linux loop is gone only with Task 1's backup result cited in the commit body (else kept).

### Task 6: Slim `install` to the hand-over

**Files:**

- Modify: `install`
- Delete or rewrite: `test/integration/bootstrap/install-age-link.spec.ts`, `install-gh-link.spec.ts`,
  `install-checkout-update.spec.ts` (their logic moved to Tasks 2, 5 or to mise)
- Create: `test/integration/bootstrap/install-handover.spec.ts`

**Interfaces:**

- Consumes: parts `omarchy`, `age`, `history`, `trust` (Tasks 2–5).
- Produces: `install` with blocks `# mise-own:` (pinned), `# sudo-unlock:`, the GitHub login (skipped for
  `container`), the hand-over, `# mise-cleanup:`; header comment listing the env it reads (`DOTS_PROFILE`,
  `DOTS_BRANCH`, `DOTS_REPO`, `DOTS_HISTORY`, `DOTS_AGE_KEY`, `MISE_VERSION`).

- [x] **Step 1: Failing spec `install-handover`** (static checks on `install` plus running the hand-over line with a
  stub `mise` that logs argv):
  - `it("hands over once to mise bootstrap --from with the config dir")`: exactly one `mise bootstrap` call, with
    `--from`, `--from-dir <HOME>/.local/share/dots`, `--config-dir config/mise`, `-E <profile>`, `--save-env`,
    `--yes`, `--force-dotfiles` (or without it, if Task 1 check 1 failed, per the design).
  - `it("adds --update except on Omarchy")`: stub `omarchy` present → no `--update`.
  - `it("turns DOTS_BRANCH into ?ref=")`; `it("passes no ?ref= without DOTS_BRANCH")`.
  - `it("skips the GitHub login for the container profile")`; `it("adds --skip user for the container profile")`.
  - `it("pins MISE_VERSION to min_version")`: the default in `install` equals `v` + `min_version` from
    `config/mise/config.toml`.
  - `it("no longer clones, adopts, prompts for the key or writes miserc by hand")`: `install` contains none of
    `git clone`, `--adopt`, `AGE-SECRET-KEY`, `miserc.local.toml`.
- [x] **Step 2: Run; expect FAIL.**
- [x] **Step 3: Implement** per the design's `install` section; move kept comments, drop the rest. Remove or
  rewrite the three obsolete specs; `install-mise-own`, `install-sudo-unlock`, `install-mise-cleanup` still pass
  (update `install-mise-own` for the pin).
- [x] **Step 4: Run** all `install-*` specs and `hk check install` → PASS.
- [x] **Step 5: Commit**: `feat(install): Hand over to mise bootstrap --from`.

**Done when:**

- [x] `install` is under 120 lines (today ~230) and every remaining block is one the design lists.
- [x] All `install-*` specs pass; obsolete ones are removed with their replacement named in the commit body.

### Task 7: Containers run `install` itself

**Files:**

- Modify: `distros/arch/Dockerfile`, `distros/debian/Dockerfile` (the `local` stage runs `install` with
  `DOTS_PROFILE=container` and the copied checkout as the `--from` source, or keeps `distros/bootstrap.sh` if the
  local-tree case cannot use `--from`; decide from Task 1 check 3 and record it)
- Modify: `distros/bootstrap.sh`, `.github/workflows/preview.yml` (both legs run `install` with
  `DOTS_PROFILE=container`, `DOTS_REPO` = the PR checkout as a `file://` URL, `DOTS_BRANCH` = the PR branch)

- [x] **Step 1:** `mise run build --local --distro arch --tag native` and `mise run test --image dots:arch-native`
  → PASS; the build log shows `mise bootstrap --from`, no history step, no key prompt.
- [x] **Step 2:** Same for `--distro debian`.
- [x] **Step 3:** Rerun inside the Arch image (`bash ~/.local/share/dots/install` with `DOTS_PROFILE=container`) →
  exit `0`.
- [x] **Step 4:** CI legs updated; `hk check --all` (actionlint) clean.
- [x] **Step 5: Commit**: `ci(distros): Run install in both containers`.

**Done when:**

- [x] Both images build and test green with outputs quoted; the rerun exits `0`.

### Task 8: Docs

**Files:**

- Modify: `README.md` (Install), `docs/BOOTSTRAP.md`, `docs/REINSTALL.md`, `docs/DOCKER.md`, `AGENTS.md` if a gate
  changes

- [ ] **Step 1:** README: what `install` does now (five parts, then mise); the age key is asked by the run; on
  Omarchy a reboot may be requested — continue with `bash ~/.local/share/dots/install`; where mise keeps the
  backups of replaced files (path from Task 1); `DOTS_BRANCH` switches an existing checkout (or not, per Task 1).
- [ ] **Step 2:** BOOTSTRAP: overview and flowchart (the `--from` run, new hooks `apt omarchy age`,
  `history app-files`), steps table rows for `omarchy`, `age`, `history`, `trust`, Gotchas (why the key is a step,
  why history is fetch-only first, why no `--update` on Omarchy, why `install` still tees and unlocks sudo).
- [ ] **Step 3:** REINSTALL runbook and Phase 4: the same one-liner; the reboot-and-continue line for Omarchy.
- [ ] **Step 4:** DOCKER: containers run `install`.
- [ ] **Step 5: Verify:** `hk check` on the docs; `bootstrap-docs`, `readme-quick-reference` specs pass; every
  statement matches the committed code.
- [ ] **Step 6: Commit**: `docs: Describe install on native mise`.

**Done when:**

- [ ] `rg -n 'mise bootstrap --adopt' README.md docs/BOOTSTRAP.md docs/REINSTALL.md` finds no instruction to run it
  by hand; `rg -n 'continue with: bash ~/.local/share/dots/install' README.md` finds the line.

### Task 9: mise 2026.12.16 settings (gated)

**Gate:** start only when `brew info mise` shows ≥ 2026.12.16 installed on this Mac (ask the owner to run
`brew upgrade mise` if not) **and** the time is after 2026-12-24 18:15 UTC. Otherwise skip to Task 10 Steps 1–4 and
report this task as waiting.

**Files:**

- Modify: `config/mise/config.toml` (`min_version = "2026.12.16"`; `[settings]`
  `system_packages.pacman_full_upgrade = true` with the comment from the design), `install` (pin follows)
- Test: `test/integration/bootstrap/install-update.spec.ts` (create): `it("never refreshes Arch without a full
  upgrade")` — `pacman_full_upgrade` is `true` whenever `install` passes `--update`.

- [ ] **Step 1: Failing spec; run; expect FAIL.**
- [ ] **Step 2: Implement;** then `mise settings get system_packages.pacman_full_upgrade` prints `true` with no
  warning on this Mac.
- [ ] **Step 3: Run** `install-update`, `install-handover` → PASS.
- [ ] **Step 4: Commit**: `feat(mise): Full upgrade on Arch, mise 2026.12.16`.

**Done when:**

- [ ] `mise settings ls` prints no warning; the pin in `install` equals `min_version`.

### Task 10: Gates, then the owner's VM run

- [ ] **Step 1:** `mise run test:specs` → PASS (the `rm-guard` failure, if any, reported as environmental).
- [ ] **Step 2:** `hk check --all` → PASS.
- [ ] **Step 3:** `mise doctor project` → PASS.
- [ ] **Step 4:** Task 7 Steps 1–2 again on the final tree → PASS.
- [ ] **Step 5: OWNER CHECKPOINT — stop here.** Ask the owner to push the branch (or allow you to), then on the
  Omarchy VM: `bash ~/.local/share/dots/install` after `git -C ~/.local/share/dots pull --ff-only` (the checkout is
  on `fix/install-omarchy`). What the owner should see: the age key is not asked (it exists); the history step
  changes nothing (already connected) or restores it; packages install; the run completes; `mise bootstrap status
  --missing` empty in a new shell; `flatpak list` shows the Brewfile's apps. If possible, a fresh Omarchy VM with the
  one-liner `curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/fix/install-omarchy/install | DOTS_BRANCH=fix/install-omarchy bash`:
  the key is asked once; the history restores (a real decrypting pull, design check 4).
- [ ] **Step 6:** Fix what the VM shows, one commit each with a spec where testable; then Steps 1–4 again.

**Done when:**

- [ ] Steps 1–4 pass with outputs in the handoff; the owner reports the VM result in their own words. Never write
  that it passed on their behalf.
