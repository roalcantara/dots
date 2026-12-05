# Rex leftovers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Report and remove LaunchAgents the config no longer declares, open `yb term` windows on the focused
display, and leave login with a windowless Ghostty and no Rex.

**Architecture:** One bash helper lists leftover `dev.mise.*` plists by diffing `~/Library/LaunchAgents` against
`mise bootstrap macos launchd-agents status`; a doctor file task and a `launchd:prune` file task both use it.
`yb term` adds a labelled one-shot yabai rule before Ghostty creates the window.

**Tech Stack:** bash (mise file tasks), zsh (`config/bin/yb`), yabai, Bun integration specs.

**Spec:** `docs/superpowers/specs/2026-12-04-rex-leftovers-design.md`

## Global Constraints

- Bootstrap never deletes agents on its own; only `mise run launchd:prune` removes them.
- Only `~/Library/LaunchAgents/dev.mise.*.plist` files are ever considered; nothing else in that folder.
- Removal = `launchctl bootout gui/$UID/<label>` then `gomi <plist>` (Trash, recoverable). Never `rm`.
- macOS only: elsewhere both tasks print `does not apply: not macOS` and exit 0.
- No change to which yabai binary runs; no change to `yb tui` or browser windows.
- Git: use the SOPS wrapper `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`; stage named
  paths only; Conventional Commits with a capitalized description; end each message with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Tests never touch the real `~/Library/LaunchAgents` or launchd: temp `HOME`, stub `launchctl`/`gomi` on `PATH`,
  stub mise via `DOTS_MISE`.

## Review Focus

- `mise bootstrap macos launchd-agents status` fails (e.g. config error): the check must fail loudly, never treat
  every agent as a leftover, and prune must remove nothing. → Task 1 test "fails without listing when status fails".
- A leftover plist that is not loaded: `launchctl bootout` exits non-zero; prune still trashes it. → Task 2 test
  "trashes an agent launchd no longer has loaded".
- `~/Library/LaunchAgents` missing or holding no `dev.mise.*` files: check passes, prune prints nothing to do.
  → Task 1 test "no LaunchAgents folder".
- Two `yb term` presses where the first rule never fired: rules must not pile up. → Task 3: the rule carries
  `label=yb-term` (yabai replaces a rule with the same label); test asserts the label.
- The focused display is unknown (yabai down): `yb term` must still open a window, with no rule. → Task 3 test.

---

### Task 1: Leftover lookup and the doctor check

**Files:**

- Create: `.mise/tasks/launchd/_lib.sh` (sourced, not executable, so mise does not list it)
- Create: `.mise/tasks/doctor/launchd-leftovers.sh` (executable)
- Modify: `config/mise/conf.d/tasks.toml` (after `[doctor.checks.sops-encrypted]`)
- Modify: `docs/BOOTSTRAP.md` (Gotchas: agents dropped from the config stay installed until `launchd:prune`)
- Test: `test/integration/bootstrap/launchd-leftovers.spec.ts`

**Interfaces:**

- Produces: `launchd_leftovers` (bash function in `.mise/tasks/launchd/_lib.sh`): prints one leftover plist path
  per line, sorted; returns 1 (printing nothing on stdout, an error on stderr) when the status command fails.
  Reads `${DOTS_MISE:-mise}` and `$HOME`. Expected labels = column 2 of
  `$DOTS_MISE bootstrap macos launchd-agents status`.
- Produces: `launchd_is_macos` — true when `${DOTS_UNAME:-$(uname -s)}` is `Darwin` (tests set `DOTS_UNAME`).

- [ ] **Step 1: Write the failing spec**

Model the harness on `test/integration/bootstrap/doctor-checks.spec.ts` (temp `HOME`, `MISE_*` isolation, `mise
run -C REPO <task>`). A stub `mise` written to `$t/stub/mise` and passed as `DOTS_MISE`; it prints
`$STATUS_OUT` and exits `${STATUS_RC:-0}`. Plists are empty files in `$t/Library/LaunchAgents`. `DOTS_UNAME=Darwin`
unless stated. Tests (`describe("doctor:launchd-leftovers")`):

- "passes when every dev.mise agent is configured": files `dev.mise.ghostty.plist`, `dev.mise.yabai.plist`;
  status lists both (`ghostty  dev.mise.ghostty  <path>  loaded`). Expect `code === 0`.
- "fails and names each leftover": add `dev.mise.rex.plist`. Expect `code !== 0`, output contains
  `dev.mise.rex` and `mise run launchd:prune`, and does not contain `dev.mise.ghostty`.
- "ignores plists that are not dev.mise": `com.google.keystone.agent.plist` present, not in status. Expect `0`.
- "no LaunchAgents folder": no folder. Expect `0`.
- "fails without listing when status fails": `STATUS_RC=1`, `dev.mise.ghostty.plist` present. Expect
  `code !== 0` and output not containing `dev.mise.ghostty`.
- "does not apply off macOS": `DOTS_UNAME=Linux`. Expect `0` and `does not apply`.

- [ ] **Step 2: Run it; expect FAIL** (task not found)

Run: `bun test test/integration/bootstrap/launchd-leftovers.spec.ts`

- [ ] **Step 3: Implement `_lib.sh` and `doctor/launchd-leftovers.sh`**

The check's header mirrors `doctor/sops-encrypted.sh` (`#MISE hide=true`, `#MISE description="Report LaunchAgents
the config no longer declares"`), sources `../launchd/_lib.sh`, `set -euo pipefail`. Output on failure:
`leftover LaunchAgent: <label> (<path>)` per line, then `remove them with: mise run launchd:prune`.

- [ ] **Step 4: Register the check** in `config/mise/conf.d/tasks.toml`:

```toml
[doctor.checks.launchd-leftovers]
description = "No dev.mise LaunchAgent is installed that the config no longer declares"
run = "mise run -C {{ vars.dots }} doctor:launchd-leftovers"
hint = "mise run launchd:prune (docs/BOOTSTRAP.md#gotchas)"
os = "macos"
```

- [ ] **Step 5: Run the spec; expect PASS.** Then `mise doctor project` on this machine: expect
  `launchd-leftovers` to fail naming `dev.mise.rex` (the real leftover).

- [ ] **Step 6: Add the Gotchas line to `docs/BOOTSTRAP.md`; `hk check --all` green.**

- [ ] **Step 7: Commit** `feat(doctor): Report LaunchAgents the config no longer declares` with the four files
  and the spec.

### Task 2: `launchd:prune`

**Files:**

- Create: `.mise/tasks/launchd/prune.sh` (executable)
- Modify: `docs/BOOTSTRAP.md` (the Gotchas line from Task 1 names `--dry-run`)
- Test: `test/integration/bootstrap/launchd-leftovers.spec.ts` (new `describe("launchd:prune")`)

**Interfaces:**

- Consumes: `launchd_leftovers`, `launchd_is_macos` from Task 1.
- Produces: task `launchd:prune` with usage `flag "--dry-run" help="List the leftovers without removing them"`.

- [ ] **Step 1: Write the failing tests.** Stubs `launchctl` and `gomi` in `$t/stub` (prepended to `PATH`) append
  `"$0 $*"` basename + args to `$t/calls`; `launchctl` exits `${BOOTOUT_RC:-0}`. Same Task 1 fixture with
  `dev.mise.rex.plist` as the leftover. Tests:
  - "boots out and trashes each leftover": calls are exactly
    `launchctl bootout gui/<uid>/dev.mise.rex` then `gomi <HOME>/Library/LaunchAgents/dev.mise.rex.plist`; no call
    names `dev.mise.ghostty`; exit `0`.
  - "trashes an agent launchd no longer has loaded": `BOOTOUT_RC=3` → `gomi` still called, exit `0`.
  - "--dry-run changes nothing": output names `dev.mise.rex`; `$t/calls` absent.
  - "nothing to do": no leftover → output contains `no leftover LaunchAgents`, no calls.
  - "removes nothing when status fails": `STATUS_RC=1` → exit `!== 0`, no calls.

- [ ] **Step 2: Run; expect FAIL.**
- [ ] **Step 3: Implement `prune.sh`** (`#MISE description="Stop and trash dev.mise LaunchAgents the config no
  longer declares"`, `#USAGE flag "--dry-run"`; read `usage_dry_run`). Print `removed <label>` per agent.
- [ ] **Step 4: Run; expect PASS.** `hk check --all` green.
- [ ] **Step 5: Commit** `feat(launchd): Add a task that removes leftover LaunchAgents`.

### Task 3: `yb term` opens on the focused display

**Files:**

- Modify: `config/bin/yb` (`ghostty_window`, ~line 182)
- Modify: `docs/TILING.md` (where `fn+return` is described: the window opens on the focused screen)
- Test: `test/integration/bin/yb.spec.ts` (`describe("yb term on the focused screen")`, ~line 1011)

**Interfaces:**

- Consumes: `Y` (yabai wrapper in `config/bin/yb`), the existing `display` lookup in `ghostty_window`.

- [ ] **Step 1: Write the failing tests** in the existing describe:
  - "asks yabai to place the new window on the focused screen before opening it": `YB_STUB_DISPLAY='{"index":2}'`;
    expect a call equal to `-m rule --add --one-shot label=yb-term app=^Ghostty$ display=2`, and its index lower
    than the index of `osascript Ghostty new window`.
  - "opens a window with no rule when yabai cannot say where the keyboard is":
    `YB_STUB_FAIL='query --displays'`; expect no call starting `-m rule`, and `osascript Ghostty new window` present.
  - Keep both existing tests (the move-after fallback) unchanged.
- [ ] **Step 2: Run; expect FAIL.** `bun test test/integration/bin/yb.spec.ts -t "focused screen"`
- [ ] **Step 3: Implement.** In `ghostty_window`, after `display`/`before` are read and before `ghostty_open`:
  when `display` is non-empty, `Y rule --add --one-shot label=yb-term 'app=^Ghostty$' "display=$display"`; a
  failure of `Y` must not stop the window opening.
- [ ] **Step 4: Run the whole yb spec; expect PASS.** `bun test test/integration/bin/yb.spec.ts`
- [ ] **Step 5: Manual:** focus space 6, press `fn+return`. Expect the window to appear on space 6 without a stop
  on the built-in display.
- [ ] **Step 6: Commit** `fix(yb): Open the new Ghostty window on the focused screen`.

### Task 4: Clean the machine and verify login

**Files:**

- Maybe modify: `config/ghostty/config.ghostty` (only if Step 3 confirms the cause)

- [ ] **Step 1:** `mise run launchd:prune --dry-run` → lists only `dev.mise.rex`. Then `mise run launchd:prune`
  → `removed dev.mise.rex`; `launchctl list | grep dev.mise.rex` prints nothing; `mise doctor project` green.
- [ ] **Step 2:** Owner logs out and in. Expected: no Rex process; Ghostty running (`pgrep -fl Ghostty` shows
  `--initial-window=false`); no Ghostty window.
- [ ] **Step 3 (only if a Ghostty window still appears):** check `defaults read NSGlobalDomain
  NSQuitAlwaysKeepsWindows` and Ghostty's `window-save-state` (`ghostty +show-config | grep window-save-state`).
  If restoration is the cause, set `window-save-state = never` in `config/ghostty/config.ghostty`, log out and in
  again, and commit `fix(ghostty): Stop restoring windows at login`. Otherwise stop and report the finding.
- [ ] **Step 4:** Delete the local branch: `g branch -D feat/rex-default-terminal`. Remote only if the owner asks.

### Task 5: Quality gate

- [ ] `mise run test:specs` green.
- [ ] `hk check --all` green.
- [ ] `mise doctor project` green (after Task 4 Step 1).
