# Rex as the default macOS terminal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every macOS entry point that opens Ghostty today opens Rex instead, with the same behaviour.

**Architecture:** `config/bin/yb` swaps its Ghostty AppleScript for Rex's (`perform`, `new session`, `show`) plus
the Rex CLI (`rex ls`, `rex kill`); the config files that name Ghostty (Dock, login agent, dinky, VS Code,
Karabiner labels) name Rex. Ghostty stays installed; nothing opens it automatically.

**Tech Stack:** zsh (`yb`), AppleScript via `osascript`, Rex 1.0 CLI, yabai, TOML (mise bootstrap), TypeScript
(Karabiner bindings), Bun tests.

**Spec:** `docs/superpowers/specs/2026-12-04-rex-default-terminal-design.md`

## Global Constraints

- Work on branch `feat/rex-default-terminal` in the main checkout (the owner's uncommitted `Brewfile` and
  `term.zsh` changes live there and are committed in Task 4); no worktree.
- Git through the SOPS wrapper: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`; stage named
  paths only; Conventional Commits with a capitalized description and the `Co-Authored-By` trailer.
- Rex CLI path outside Rex: `/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex`. Never call
  `/Applications/Rex.app/Contents/MacOS/rex` (the GUI binary; it launches a second app).
- AppleScript app name `Rex`; yabai app name `Rex`; Rex window title is `Window <8 hex> - <session name>`.
- Brewfile cask: `rex-app`. Ghostty's cask, `config/ghostty`, its dotfiles link and shell-integration branches stay.
- No tests that pin owner-chosen config values (memory: test behaviour, not the theme/config).
- Live probes against the real Rex app open windows on the owner's screen: kill every session a probe creates
  (`rex kill`) and close its window (`yabai -m window <id> --close`).

## Review Focus

1. Rex not running when a hotkey fires: `yb term`/`nvim`/`tui` launch it and still open exactly one window (Task 1,
   Task 2 test "launches Rex first").
2. The blank session each `client.window.new` creates leaks for `nvim` and `tui`: after the call, `rex ls` holds no
   extra session (Task 1 test "kills the blank session").
3. A second `yb tui psc` while `tui:psc` is open focuses it instead of opening another (Task 2 test "focuses an open
   TUI").
4. A TUI exiting closes its window and ends its session, and closes no other window (Task 2 test "close line kills
   its session"; manual check in Task 5).
5. `REX_BIN_DIR` unset (Raycast, Karabiner start `yb` without it): `yb` falls back to the Helpers path (Task 1 test
   "falls back to the bundled CLI").

---

### Task 1: Pin Rex facts, then `yb term`, `quick`, `nvim` on Rex

**Files:**
- Modify: `config/bin/yb` (`ghostty_window` ~183, `ghostty_open` ~382, dispatch ~760-765, help ~81-83)
- Test: `test/integration/bin/yb.spec.ts` (stubs 36-67, "apps and Raycast" ~267)
- Modify: `docs/superpowers/specs/2026-12-04-rex-default-terminal-design.md` ("What the spike proved" table)

**Interfaces:**
- Produces (in `yb`):
  - `rex_cli <args…>`: runs `$REX_BIN_DIR/rex` when `REX_BIN_DIR` is set, else the Helpers path.
  - `rex_ready`: launches Rex hidden (`open -g -a Rex`) when `osascript 'application "Rex" is running'` is not
    `true`, then sleeps `${YB_TUI_LAUNCH_WAIT:-1}`; returns 1 with the message
    `yb: Rex AppleScript is unavailable; allow Automation access` when `tell application "Rex" to get version` fails.
  - `rex_session_ids`: prints every session's full ID, one per line, from `rex_cli ls --json`.
  - `rex_window [name] [command]`: no args → `perform "client.window.new"`. With args → note `rex_session_ids`,
    `perform "client.window.new"`, `new session named <name> running <command>` + `show` it in one osascript call,
    then `rex_cli kill` every ID that is new and is not the named session.
  - `rex_follow [args…]`: today's `ghostty_window` (focused-screen follow) around `rex_window`, matching app `Rex`.

- [ ] **Step 1: Pin the facts the spec left to the builder.** Against the real app, run and record in the spec's
  table: the JSON shape of `rex ls --json` (the jq path to full session IDs); whether `show` immediately after
  `perform "client.window.new"` in one osascript call lands in the new window; which screen the Quick Terminal opens
  on and whether a Rex setting (`rex actions -C <client>` lists `client.setting.*`) controls it; whether
  `perform "client.window.close"` closes the frontmost Rex window. Clean up every probe session and window.
- [ ] **Step 2: Rewrite the stubs and the failing tests.** The osascript stub matches Rex's dictionary
  (`*Rex*"is running"*` → `${REX_RUNNING:-true}`, `*client.window.new*` + `*new session*` → logs
  `osascript Rex window <name>`, `*client.window.new*` alone → `osascript Rex new window`,
  `*client.quick_terminal.toggle*` → `osascript Rex quick terminal`). Add a `rex` stub in the stub dir that logs
  `rex <args>` and answers `ls --json` from `REX_STUB_LS_1` then `REX_STUB_LS_2` (same counter idea as the yabai
  stub); tests pass `REX_BIN_DIR: dir`. Expectations in "opens apps, Neovim in Rex, and the kb commands":

```ts
expect(opened(["term"])).toEqual(["osascript Rex new window"]);
expect(opened(["term"], { REX_RUNNING: "false" })).toEqual(["open -g -a Rex", "osascript Rex new window"]);
expect(yb(["quick"]).calls).toEqual(["osascript Rex quick terminal"]);
// nvim: the window's blank session (id b) is killed, the nvim session (id n) is kept
const nv = opened(["nvim"], { REX_STUB_LS_1: <ls json with a>, REX_STUB_LS_2: <ls json with a, b, n> });
expect(nv).toContain("osascript Rex window nvim");
expect(nv.filter((c) => c.startsWith("rex kill"))).toEqual(["rex kill <b>"]);
```

  Plus `it("falls back to the bundled CLI")`: with `REX_BIN_DIR` unset, `yb nvim` tries to run the Helpers path
  (assert the trace or error names `Rex Server.rex`). Build the ls JSON in the shape Step 1 recorded.
- [ ] **Step 3: Run and see them fail.** `bun test test/integration/bin/yb.spec.ts -t "apps and Raycast"` → FAIL on
  the Ghostty calls.
- [ ] **Step 4: Implement** the Interfaces above; `term)` → `rex_follow`, `quick)` → `perform
  "client.quick_terminal.toggle"` after `rex_ready`, `nvim)` → `rex_follow nvim nvim` (session named `nvim`, the
  command run through the login shell). Delete `ghostty_open` and `ghostty_window`. Help strings say Rex.
- [ ] **Step 5: Run and see them pass.** Same command → PASS; then `bun test test/integration/bin/yb.spec.ts` →
  only `tui` cases fail (Task 2).
- [ ] **Step 6: Live check.** `yb term`, `yb quick` (twice), `yb nvim` against the real app: one window each on the
  focused screen, `rex ls` shows no blank leftover. Clean up.
- [ ] **Step 7: Commit** `config/bin/yb`, `test/integration/bin/yb.spec.ts`, the spec:
  `feat(yb): Open the terminal, Quick Terminal and Neovim in Rex`.

### Task 2: `yb tui` on Rex

**Files:**
- Modify: `config/bin/yb` (`ghostty_tui_ready`/`_prepare`/`_create` ~206-262, `tui_window` ~264, `tui_place`
  ~278, `tui_open` ~305, `TUI_CLOSE` ~327)
- Test: `test/integration/bin/yb.spec.ts` (`describe("tui")` ~281-390)

**Interfaces:**
- Consumes: `rex_cli`, `rex_ready`, `rex_session_ids`, `rex_window` (Task 1).
- Produces:
  - `rex_tui_prepare <title>`: kills every other `tui:*` session and closes its window (yabai id when known), then,
    when a session named `<title>` exists, `show`s it, focuses its window and prints `true`; else prints `false`.
  - `tui_window` matches `.app == "Rex"` and `.title | endswith(" - " + $t)`.
  - `TUI_CLOSE`: closes the TUI's own window (`perform "client.window.close"`, or the yabai id when Step 1 of Task 1
    showed `perform` unreliable), then runs `<rex cli path> kill "$YB_TUI"`.
  - The created session is named `tui:<name>`; its command is
    `exec env PATH=<today's tui PATH> YB_TUI=tui:<name> /bin/zsh -lc '<command>; <TUI_CLOSE>'`.

- [ ] **Step 1: Port the failing tests.** Every `"app":"Ghostty"` fixture becomes `"app":"Rex"` with titles
  `"Window 1a2b3c4d - tui:psc"`; the rule expectation becomes
  `-m rule --add --one-shot label=tui-psc app=^Rex$ manage=off display=1 grid=957:1512:318:178:875:600`; the
  correlation trace becomes `tui: could not correlate tui:psc; Rex window left open`; `GHOSTTY_*` stub knobs become
  `REX_*`. New cases:
  - `it("focuses an open TUI")`: `REX_TUI_OPEN=true` → no `osascript Rex window`, no rule.
  - `it("close line kills its session")`: the created command (from the logged osascript) contains
    `kill "$YB_TUI"` and `YB_TUI=tui:psc`.
  - `it("launches Rex first")`: `REX_RUNNING=false` → `open -g -a Rex` precedes the window call.
  - `it("kills the blank session")`: as in Task 1, for `tui`.
- [ ] **Step 2: Run and see them fail.** `bun test test/integration/bin/yb.spec.ts -t tui` → FAIL.
- [ ] **Step 3: Implement** the Interfaces; `tui_open` keeps its yabai rule/`tui_place` flow with `Rex`; delete the
  `ghostty_tui_*` functions; comments say Rex.
- [ ] **Step 4: Run and see them pass.** `bun test test/integration/bin/yb.spec.ts` → PASS (whole file).
- [ ] **Step 5: Live check.** `yb tui psc --command psc` (or a tui from `config/tuis.toml`): floats centred on the
  focused screen, a second call focuses it, quitting closes its window and `rex ls` no longer lists it, no other
  Rex window closed. Update `config/tuis.toml` line 1 comment to say Rex.
- [ ] **Step 6: Commit** `config/bin/yb`, `config/tuis.toml`, `test/integration/bin/yb.spec.ts`:
  `feat(yb): Open TUIs in a floating Rex window`.

### Task 3: Dock, login agent, dinky, VS Code

**Files:**
- Modify: `config/mise/conf.d/macos.toml:33` (Dock), `:192-198` (launchd agent)
- Modify: `config/dinky/dinky.toml:77`, `config/vscode/settings.json:828`
- Test: `test/integration/bootstrap/macos-defaults.spec.ts:45` (cask map)

- [ ] **Step 1: Test.** Add `Rex: "rex-app"` to the cask map (the existing "pins and starts only apps the Brewfile
  installs" test then guards the Dock change; the Brewfile line is on disk, uncommitted until Task 4).
- [ ] **Step 2: Implement.** Dock `"/Applications/Rex.app"`; `[bootstrap.macos.launchd.agents.rex]` with
  `program = "/usr/bin/open"`, `args = ["-g", "-a", "Rex"]`, `run_at_load = true`, and a comment saying it keeps Rex
  warm for `yb`; if Task 1 Step 1 found Rex opens a window at launch, add the `com.superlogical.rex` default that
  turns `show_window` off under the macOS defaults table. dinky hyper-n → `exec-and-forget yb nvim` (use the absolute
  `yb` path pattern dinky.toml already uses for other commands). VS Code `terminal.external.osxExec` → `"Rex.app"`.
- [ ] **Step 3: Pass.** Same test → PASS; `mise bootstrap macos defaults apply --dry-run` shows the Dock and agent
  changes only.
- [ ] **Step 4: Live.** Unload the old agent and load the new one: `launchctl bootout gui/$(id -u)
  ~/Library/LaunchAgents/dev.mise.ghostty.plist` (only if it exists), then `mise bootstrap` for the agents (see
  `docs/BOOTSTRAP.md`); Rex is running with no window.
- [ ] **Step 5: Commit** the four config files and `macos-defaults.spec.ts`:
  `feat(macos): Pin and warm Rex as the terminal`.

### Task 4: Hotkey labels and shell integration

**Files:**
- Modify: `config/karabiner/src/bindings.ts:171-182`; regenerated `config/karabiner/karabiner.json`,
  `config/dots/hotkeys.json`
- Modify: `config/bash/bashrc:159` (add a `rex` branch), `config/zsh/opt/rc.d/term.zsh` (owner's change, keep as is),
  `config/homebrew/Brewfile` (owner's change, keep as is)

- [ ] **Step 1: Labels.** fn+Return "New terminal window", description "Opens a new Rex window on the focused
  screen, also when Rex is already in front."; fn+⇧n "Opens Neovim in a new Rex window."; fn+⇧t "Quick Terminal",
  "Toggles the Rex Quick Terminal." Keys and actions unchanged. Run `mise run karabiner:build`; `git diff` shows only
  label/description text.
- [ ] **Step 2: bash.** Before the Ghostty branch: `if [ "$TERM_PROGRAM" = "rex" ] && [ -n "$REX_BIN_DIR" ]; then
  PATH="$REX_BIN_DIR:$PATH"; fi` (verify `TERM_PROGRAM` inside a Rex pane first: `rex run --wait -- sh -c 'echo
  $TERM_PROGRAM'`; if it is not `rex`, key on `REX_BIN_DIR` alone, matching `term.zsh`'s detection).
- [ ] **Step 3: Gates.** `hk check --all` → green; `mise run zsh:verify` → green.
- [ ] **Step 4: Commit** `bindings.ts`, both generated JSON files, `bashrc`, `term.zsh`, `Brewfile`:
  `feat(terminal): Install Rex and put its CLI on PATH in its shells`.

### Task 5: Docs and the full gate

**Files:**
- Modify: `docs/TILING.md` (TUIs ~70-77, checklist ~207-225, hotkey table ~318-326), `docs/MACOS.md:24`
  (Dock row) and its login-agent mention

- [ ] **Step 1: Docs.** Ghostty → Rex where it names what opens; replace the "Ghostty 1.3+ AppleScript" requirement
  with Rex's Automation permission; record the Quick Terminal screen behaviour Task 1 found; one line: Ghostty stays
  installed, going back means reverting this branch's commits. `markdownlint` via `hk check --all` → green.
- [ ] **Step 2: Manual checklist.** Re-run the TILING.md checklist items touched (fn+Return, fn+⇧n, fn+⇧t, TUI
  first launch with Rex stopped, TUI concurrency, after-login state) and tick only what passed.
- [ ] **Step 3: Gate.** `mise run test:specs` → all domains pass; `hk check --all` → green; `mise doctor project` →
  no new failures.
- [ ] **Step 4: Commit** `docs/TILING.md`, `docs/MACOS.md`: `docs(tiling): Describe Rex as the terminal`.
