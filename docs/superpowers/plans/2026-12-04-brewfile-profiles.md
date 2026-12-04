# Brewfile profiles: everything by default — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A plain `brew bundle` installs the whole Brewfile; `mise bootstrap` cuts it at `container` or `desktop`; the
`dev` profile is gone.

**Architecture:** The Brewfile reads `HOMEBREW_DOTS_PROFILE` and returns early for `container` (after `git-delta`) and
`desktop` (after `com.discordapp.Discord`); unset means every entry. `bundle.sh` passes `container`, then `desktop`.
Every `dev` gate, step, part, flag value and doc line is removed.

**Tech Stack:** Homebrew Bundle (Ruby DSL), mise tasks (bash file tasks, TOML), Bun specs.

**Spec:** `docs/superpowers/specs/2026-12-04-brewfile-profiles-design.md`

## Global Constraints

- Work on the current branch `fix/rex-leftovers`, no worktree.
- git always through `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`; stage named paths only.
- Conventional Commits, capitalized description, ending with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Profile names: exactly `container` and `desktop`. No `dev`, no `setup`, no `minimal`.
- Brewfile entries and their order do not change; only the profile logic and comments.
- `config/mise/miserc.local.toml` is untracked (the owner's machine): set it to `env = ["desktop"]`, never stage it.
- Specs run against stubs or temp dirs only (memory: protect zsh history, temp-HOME shells must isolate ZIM_HOME).

## Review Focus

1. `HOMEBREW_DOTS_PROFILE` unset, empty, or a stale value such as `desktop,dev` → every entry (no silent cut). Pinned
   in Task 1 (`unset`, `""`, `desktop,dev` cases).
2. A machine whose `miserc.local.toml` still says `env = ["desktop", "dev"]` → `mise bootstrap` still works and
   applies `desktop` only (the template filters drop unknown names). Pinned in Task 2 (handover and step-profile).
3. `DOTS_PROFILE=desktop,dev` or `--profile dev` given explicitly → exits 2 with "unknown profile: dev". Pinned in
   Task 2 (bootstrap-lib, dots-setup).
4. A `container` bootstrap still runs only the `container` bundle and cleans brew's cache. Existing post-packages
   case, kept green in Task 1.
5. `brew bundle add` appends to the end of the file, i.e. to the unconditional tier. Covered by the header comment
   (Task 1); no test.

---

### Task 1: Brewfile tiers and the bundle step

**Files:**

- Modify: `config/homebrew/Brewfile:1-8` (header + profile logic), `:26-27`, `:128-129`, `:180` (uv comment)
- Modify: `.mise/tasks/bootstrap/brew/bundle.sh:29-30`
- Modify: `.github/workflows/preview.yml:27,43`
- Modify: `docs/DOCKER.md:109`, `README.md:68`
- Test: `test/integration/bootstrap/brewfile-profiles.spec.ts`, `post-packages.spec.ts`, `brew-steps.spec.ts`

**Interfaces:**

- Produces: Brewfile contract `HOMEBREW_DOTS_PROFILE ∈ {container, desktop}`; anything else (unset, empty, other)
  = every entry. `bundle.sh` calls `brew bundle install --no-upgrade` with `container`, then (non-container)
  `desktop`.

- [ ] **Step 1: Rewrite `brewfile-profiles.spec.ts`**

`list(profile?: string)` deletes `HOMEBREW_DOTS_PROFILE` from the env when `profile` is undefined. Tests:

```ts
const container = list("container"), desktop = list("desktop"), all = list(undefined);
it("minimal group everywhere", () => { for (const l of [container, desktop, all]) expect(l).toContain("fzf"); });
it("desktop entries for desktop and unset only", () => {
  expect(container).not.toContain("gopass"); expect(desktop).toContain("gopass"); expect(all).toContain("gopass");
});
it("last tier only when unset", () => {
  expect(desktop).not.toContain("shellcheck"); expect(all).toContain("shellcheck");
});
it("empty or unknown values mean everything", () => {
  expect(list("")).toContain("shellcheck"); expect(list("desktop,dev")).toContain("shellcheck");
});
// keep: "xc (cargo) is declared after rust"
```

Header comment: `container | desktop | unset (everything)`.

- [ ] **Step 2: Update the bundle specs**

- `post-packages.spec.ts`: replace the `desktop,dev` case with
  `it("desktop: the second run passes desktop", …)` → `calls()` equals
  `[\`container ${Brewfile}\`, \`desktop ${Brewfile}\`]` for `usage_profile: "desktop"`.
- `brew-steps.spec.ts` "uses usage_profile, never the parent process": `usage_profile: "desktop"`, parent env
  `DOTS_PROFILE: "container"`; calls equal `["container", "desktop"]`.

- [ ] **Step 3: Run them to see them fail**

Run: `bun test test/integration/bootstrap/brewfile-profiles.spec.ts test/integration/bootstrap/post-packages.spec.ts test/integration/bootstrap/brew-steps.spec.ts`
Expected: FAIL on "last tier only when unset" / "empty or unknown values" (unset currently means desktop).

- [ ] **Step 4: Implement**

- Brewfile: `profile = ENV["HOMEBREW_DOTS_PROFILE"]`; `return if profile == "container"` after `git-delta`;
  `return if profile == "desktop"` after the Discord flatpak; delete `profiles`/`dev`/`desktop` and
  `return unless dev`. Header (lines 1-5) says: bootstrap passes `container` or `desktop`; unset (plain `brew
  bundle`, `check`, `cleanup`, `dump`) is everything; `brew bundle add` appends to the last tier. Tier comments:
  "Desktop and up below" / "Everything below: not installed by the bootstrap". Keep the `# DEVTOOLS` heading
  without "dev profile only". Line 180: drop "need Python 3.13: the bootstrap task installs them".
  Lines 10-12 (no `tap` lines): replace "profile" with "tier".
- `bundle.sh`: delete `profile_list`; second stage is `bundle desktop`.
- `preview.yml`: job name `Brewfile parses (container, desktop, all)`; loop over `container desktop ""`, running
  `brew bundle list --all` with `HOMEBREW_DOTS_PROFILE` unset for `""` (e.g. `env ${p:+HOMEBREW_DOTS_PROFILE=$p}`).
- `DOCKER.md:109`, `README.md:68`: `container`, `desktop`, and unset (everything).

- [ ] **Step 5: Run to verify**

Run: same command as Step 3. Expected: PASS.

- [ ] **Step 6: Commit**

```bash
g add config/homebrew/Brewfile .mise/tasks/bootstrap/brew/bundle.sh .github/workflows/preview.yml docs/DOCKER.md README.md test/integration/bootstrap/brewfile-profiles.spec.ts test/integration/bootstrap/post-packages.spec.ts test/integration/bootstrap/brew-steps.spec.ts
g commit -m "fix(brew): Install the whole Brewfile when no profile is given"
```

### Task 2: Remove the `dev` profile

**Files:**

- Delete: `.mise/tasks/bootstrap/dev/python-tools.sh`, `.mise/tasks/bootstrap/skills/restore.sh`,
  `test/integration/bootstrap/skills-snippet.spec.ts`, `test/integration/bootstrap/dots-profile.spec.ts`
- Modify: `.mise/tasks/bootstrap/_lib.sh:15,24,26,33`
- Modify: `config/mise/conf.d/tasks.toml` — parts `dev` (line 20) and `skills` (line 24); template env (34) and
  flag help (36); `dots setup --profile` help (56); `bootstrap` task run (47); `cmd "profile"` (79-84) and its
  `profile)` branch (171-177); `dots setup` filter/validation (113, 120, 122); doctor `profile-parts` description (207);
  `[tasks.dots]` description ("choose its profile")
- Modify: `config/mise/conf.d/bootstrap.toml:5,9`
- Modify: `.mise/tasks/doctor/profile-parts.sh:4,16`
- Modify docs: `README.md` (40-57, 125, 220, 243-244), `docs/BOOTSTRAP.md` (54, 86-103, 130, 138, 157-167, 219),
  `docs/REINSTALL.md:548-549`, `AGENTS.md:30`, `.mise/tasks/blog/todo:3`, `config/kodexb/sources/dots.yml` (any
  `dev` profile line)
- Local only: `config/mise/miserc.local.toml` → `env = ["desktop"]`
- Test: `bootstrap-lib.spec.ts`, `bootstrap-structure.spec.ts`, `part-order.spec.ts`, `step-profile.spec.ts`,
  `dots-setup.spec.ts`, `handover.spec.ts`, `doctor-checks.spec.ts`

**Interfaces:**

- Consumes: Task 1's `bundle.sh` (`container`, then `desktop`).
- Produces: valid profile names `desktop | container`; `dots setup` parts without `dev` and `skills`;
  no `dots profile` subcommand (the builder's call left open by the spec: with `dev` gone it only repeats
  `mise bootstrap -E desktop --save-env`). `mise run skills:restore` (`config/agents/tasks.toml`) is unchanged.

- [ ] **Step 1: Update the specs**

- `bootstrap-lib.spec.ts`: whole-name matching: `has("desktop","container,desktop")` yes,
  `has("container","desktop container")` yes, `has("container","desktop")` no. The `MISE_ENV`/`DOTS_ENV_PROFILES`
  fallback cases swap `dev` for `container`.
  New: `it("exits 2 on dev, which is no longer a profile")` → `usage_profile: "desktop,dev"`, code 2,
  err contains `unknown profile: dev`. Message assertion: `(expected desktop or container)`.
- `bootstrap-structure.spec.ts`: drop `dev`, `skills` from the part list; regex `^has_profile desktop \|\| exit 0$`.
- `part-order.spec.ts`: drop parts `dev`, `skills` and steps `bootstrap:dev:python-tools`, `bootstrap:skills:restore`.
- `step-profile.spec.ts`: `--profile container` and `DOTS_PROFILE=container` for the home-config cases; the
  mise_env fallback case uses `bootstrap:brew:bundle` with a stub `brew` logging `$HOMEBREW_DOTS_PROFILE`:
  miserc `["container"]` → log `container` only; `DOTS_PROFILE=""` with the same miserc → same;
  miserc `["desktop", "dev"]` → log `container`, `desktop` (stale `dev` ignored). Invalid flag case:
  `--profile dev` fails with "unknown profile".
- `dots-setup.spec.ts`: replace `desktop,dev` cases with `container`; use part `bat` where `dev` was the part;
  miserc fallback `["desktop", "dev"]` → `bat:desktop` (filtered); add `--profile dev` → exit 2.
- `handover.spec.ts`: `-E desktop,dev` → `--profile desktop` only; miserc `["desktop", "dev"]` → same.
- `doctor-checks.spec.ts:61`: `setProfile(["desktop"])`.

- [ ] **Step 2: Run them to see them fail**

Run: `bun test test/integration/bootstrap`
Expected: FAIL in the specs above (dev still valid, parts still listed).

- [ ] **Step 3: Implement**

`g rm` the four files. `_lib.sh`: accepted names `desktop | container`, messages `(expected desktop or container)`,
comment on line 33 uses `desk`/`desktop`. TOML Tera filters in `tasks.toml` and `bootstrap.toml`: drop
`e == "dev"`. Help texts: `(desktop, container; …)`. `bootstrap` task run: `git shell secrets tiling ai nvim`.
Remove `cmd "profile"`, its complete list and the `profile)` branch. `profile-parts.sh`: description
"Verify desktop-only bootstrap artifacts are absent in a container", regex `^has_profile desktop \|\| exit 0$`.
Docs: remove the `dev` profile, `dots profile`, the Python 3.13 step and the skills part; README/REINSTALL say the
dev tools come from a plain `brew bundle` after setup and agent skills from `mise run skills:restore`.
`AGENTS.md:30` and `blog/todo:3`: xc comes from the Brewfile's last tier (plain `brew bundle`).
Set `config/mise/miserc.local.toml` to `env = ["desktop"]`.

- [ ] **Step 4: Verify nothing references `dev` as a profile**

Run: `g grep -nE 'has_profile dev|desktop,dev|"dev"|dots profile|python-tools|bootstrap:skills|bootstrap:dev' -- . ':!docs/blog' ':!docs/superpowers'`
Expected: no output.

- [ ] **Step 5: Run the specs**

Run: `bun test test/integration/bootstrap`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
g add .mise/tasks/bootstrap/_lib.sh config/mise/conf.d/tasks.toml config/mise/conf.d/bootstrap.toml .mise/tasks/doctor/profile-parts.sh README.md docs/BOOTSTRAP.md docs/REINSTALL.md AGENTS.md .mise/tasks/blog/todo config/kodexb/sources/dots.yml test/integration/bootstrap/bootstrap-lib.spec.ts test/integration/bootstrap/bootstrap-structure.spec.ts test/integration/bootstrap/part-order.spec.ts test/integration/bootstrap/step-profile.spec.ts test/integration/bootstrap/dots-setup.spec.ts test/integration/bootstrap/handover.spec.ts test/integration/bootstrap/doctor-checks.spec.ts
g commit -m "refactor(bootstrap): Remove the dev profile"
```

### Task 3: Quality gate

- [ ] **Step 1:** `mise run test:specs` → all domains pass.
- [ ] **Step 2:** `hk check --all` → no failures. On this Mac the DEVTOOLS tier (markdownlint-cli, shellcheck, …)
  was never installed because of the bug being fixed: run `brew bundle check --verbose` (no profile) and, with
  the owner's go-ahead, `brew bundle install --no-upgrade` first; otherwise report which linters could not run.
- [ ] **Step 3:** `mise doctor project` → no failing checks.
- [ ] **Step 4:** `env -u HOMEBREW_DOTS_PROFILE brew bundle list --all | grep -x shellcheck` → `shellcheck`
  (the original bug, on the real machine).
- [ ] **Step 5:** `mise run build --local --distro debian --tag brewfile` then
  `mise run test --image dots:debian-brewfile` → pass (bootstrap changed). If Docker is unavailable, say so.
- [ ] **Step 6:** Fix anything found, commit fixes with the task they belong to (`fix(...)`), re-run the gate.
