# deja autosuggestions experiment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Run deja in place of zsh-autosuggestions behind a switch and decide on measured evidence whether to adopt it.

**Architecture:** Branch `exp/deja-autosuggestions` in a worktree. First a test sandbox that keeps deja off the real
`~/.local/share/deja`, then the loader (`opt/plugins/deja.zsh`) behind `DOTS_SUGGEST=deja`, then one behaviour spec
both engines must pass, then speed, image and manual checks, then the decision.

**Tech Stack:** zsh 5.9, zim, deja 0.4.2 (Homebrew), Bun test, `zsh/zpty`, hyperfine, Docker (Debian image).

**Spec:** `docs/superpowers/specs/2026-12-20-deja-autosuggestions-experiment-design.md`

## Global Constraints

- Git through the SOPS wrapper: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`; stage named
  paths only; Conventional Commits with a capitalised description; no push.
- Key map: `DEJA_CYCLE_KEY='^[[Z'`, `DEJA_TOGGLE_KEY=`, `DEJA_CYCLE_FUZZY_KEY=`, `DEJA_CYCLE_FUZZY_BACK_KEY=`,
  `DEJA_TOGGLE_EMPTY_KEY=`; `DEJA_BUFFER_MAX_SIZE=20`.
- Switch: `DOTS_SUGGEST=deja` loads deja; any other value (or unset) loads zsh-autosuggestions. Never both.
- No test may change the real `~/.local/share/deja` or the real history; test shells keep `LIG_DISABLE=1` and the
  harness's throwaway history.
- Specs assert behaviour, never the owner's theme values (memory: no tests pinning config values).
- `interactiveZsh`/`promptSession` run against `DOTS_ZDOTDIR` and `DOTS_ZIM_HOME` (a zim home under `$HOME`).

## Review Focus

- deja's fallbacks running with the real `HOME`: the shell auto-spawns a daemon or runs `deja record` when the sandbox
  socket is missing → the guard spec (Task 1) fails rather than silently writing the real database.
- A secret inside a pipeline or after another command (`echo x | GITHUB_TOKEN=y cmd`) → still skipped, as
  zsh-history-filter skips it: Task 3 runs both forms.
- The first shell after the daemon stopped (login, reboot, upgrade) → the prompt appears and typing is not blocked:
  Task 4 measures it.
- `deja` the function shadowing the binary in scripts and completions → `deja import`, `deja --version` and
  `zsh -c 'deja --version'` (no function there) still reach the binary: Task 2.
- A redraw after accept, paste or terminal resize leaving stale ghost text (deja's `region_highlight` memo) → Task 3
  checks the screen after paste; resize is in the manual list (Task 6).

---

### Task 1: Test sandbox and isolation guard

**Files:**
- Create: `test/integration/bootstrap/support/deja-sandbox.ts`
- Test: `test/integration/bootstrap/deja-isolation.spec.ts`

**Interfaces:**
- Produces: `dejaSandbox(history: string[]): { home: string; init: string; db: string; env: Record<string, string>; stop(): void }`
  — makes a temp home, writes `history` as an extended-history file, runs `HOME=<home> deja import --file <it>`,
  starts `HOME=<home> deja daemon` (waits for `<home>/.local/share/deja/sock`), runs `HOME=<home> deja init zsh`;
  `env` is `{ DOTS_SUGGEST: "deja", DOTS_DEJA_INIT: init }`; `stop()` kills the daemon and removes the home.
- Produces: `realDejaSnapshot(): Record<string, string>` — `path → "size:mtimeMs"` for every file under the real
  `~/.local/share/deja` (empty object when the folder is missing).
- Produces: `hasDeja: boolean` — `deja` is on PATH; deja specs use `describe.skipIf(!hasDeja)`.

- [x] **Step 0: Worktree and install.** `g worktree add ../dots-deja exp/deja-autosuggestions`; a zim home copy under
  `$HOME` (`~/.cache/dots-deja-experiment/zim`, as the startup experiment did); `brew install deja`. Export
  `DOTS_ZDOTDIR=<worktree>/config/zsh` and `DOTS_ZIM_HOME=<that zim home>` for every spec run below.
  (Deviation: no new worktree — `exp/deja-autosuggestions` was already checked out here, 0 commits ahead of `main`, with the untracked plan/spec. Worked in this worktree with the zim copy.)
- [x] **Step 1: Write the failing spec** `deja-isolation.spec.ts`:
  - `beforeAll` takes `realDejaSnapshot()`; `afterAll` expects it unchanged (`toEqual`).
  - "the sandbox daemon answers": `HOME=<home> deja ping` exits 0.
  - "the sandbox init file points at the sandbox": `init` contains `<home>/.local/share/deja/sock` and not
    `${HOME}/.local/share/deja/sock`.
  - "a sandboxed shell records into the sandbox only": `interactiveZsh("print hello-sandbox", { env: sb.env })`
    after the Task 2 loader exists; then `sqlite3 <db> "select count(*) from commands where text like '%hello-sandbox%'"`
    (column/table names from deja's `internal/store` schema) ≥ 1. Mark `it.todo` until Task 2.
- [x] **Step 2: Run it to verify it fails** — `bun test test/integration/bootstrap/deja-isolation.spec.ts`; expected:
  FAIL, `dejaSandbox` not defined.
- [x] **Step 3: Implement `deja-sandbox.ts`** with the three exports above; temp dirs from `mkdtempSync` under
  `os.tmpdir()`; the socket path must stay ≤ 103 bytes (deja falls back to `$TMPDIR` otherwise).
- [x] **Step 4: Run it to verify it passes**; expected: PASS (todo case listed).
- [x] **Step 5: Commit** — `test(zsh): Run deja specs against a sandboxed deja home`.

### Task 2: Switch, loader, key map, `deja on|off|toggle`, secrets

**Files:**
- Create: `config/zsh/opt/plugins/deja.zsh`
- Modify: `config/zsh/opt/plugins/init.zsh` (source `deja.zsh` last)
- Modify: `config/zsh/.zimrc:59-62` (zsh-autosuggestions `--if '[[ $DOTS_SUGGEST != deja && -z "$ZSH_MINIMAL_TERMINAL" ]]'`;
  delete the commented deja `zmodule` line: the loader replaces it)
- Modify: `config/dots/theme/env.zsh:12` (add `export DEJA_HIGHLIGHT_STYLE=` with the same value as the line above)
- Modify: `config/homebrew/Brewfile:77` (add `brew "deja"  # Predictive ghost-text autosuggestions for zsh (experiment)`)
- Test: `test/integration/bootstrap/deja-config.spec.ts`

**Interfaces:**
- Consumes: `dejaSandbox`, `hasDeja` (Task 1).
- Produces: shell function `deja` (`on` | `off` | `toggle` handled in zsh; anything else → `command deja "$@"`);
  `toggle` prints `deja: on` or `deja: off`.
- Produces: `DOTS_DEJA_INIT` — init file the loader sources instead of `~/.local/share/deja/init.zsh`.

- [x] **Step 1: Write the failing spec** `deja-config.spec.ts`, each case via `interactiveZsh(script, { env: sb.env })`:
  - "deja loads, zsh-autosuggestions does not": `(( $+functions[_deja_toggle] && ! $+functions[_zsh_autosuggest_start] ))`.
  - "without the switch, zsh-autosuggestions loads and deja does not": same probe, `env: {}`, inverted.
  - "Shift+Tab cycles": `bindkey -M viins '^[[Z'` output contains `deja-cycle`.
  - "Tab, the ^X prefix and the word jumps keep their widgets": `bindkey -M viins '^I'` → `_dots_tab_noop`;
    `'^X^E'` → `edit-command-line`; `'^[[1;2C'` → `forward-word`; `'^[[1;2D'` → `backward-word`; `'^[[1;2A'` does not
    contain `deja`.
  - "this setup's widgets are in deja's lists": `DEJA_CLEAR_WIDGETS` contains `bracketed-paste push-line-or-edit
    up-line-or-search down-line-or-search`; `DEJA_PARTIAL_ACCEPT_WIDGETS` contains `vi-find-next-char
    vi-find-next-char-skip`.
  - "deja off/on/toggle": `deja off; print ${+_DEJA_DISABLED}` → `1`; `deja on; print ${+_DEJA_DISABLED}` → `0`;
    `deja toggle` prints `deja: off`.
  - "other arguments reach the binary": `deja --version` matches `/\d+\.\d+\.\d+/`; `zsh -c 'deja --version'` too.
  - "HISTORY_IGNORE covers every HISTORY_FILTER_EXCLUDE entry": for each entry `e`,
    `[[ "x${e}y" == ${~HISTORY_IGNORE} ]]` is true; `[[ "git status" == ${~HISTORY_IGNORE} ]]` is false.
  - "the highlight style comes from the theme": `[[ -n $DEJA_HIGHLIGHT_STYLE ]]` (no value pinned).
- [x] **Step 2: Run it to verify it fails**; expected: FAIL on every deja case.
- [x] **Step 3: Implement** the files above. `deja.zsh` order: guard (`[[ $DOTS_SUGGEST == deja ]] && (( $+commands[deja] )) || return 0`),
  key variables, `DEJA_BUFFER_MAX_SIZE`, `HISTORY_IGNORE="(${(j:|:)${(@)${(@b)HISTORY_FILTER_EXCLUDE}/#/*}/%/*})"`
  (or an equivalent that quotes glob characters in each entry), source the init file (spec's fallback), append the
  widget lists, define `deja`. Each setting gets a what-and-why comment, as the other startup files do.
- [x] **Step 4: Turn the Task 1 todo into a real case and run both specs**; expected: PASS. Then run
  `zsh-completion`, `zsh-navigation`, `zsh-prompt` specs with and without `DOTS_SUGGEST=deja` in the env; expected:
  PASS both ways.
- [x] **Step 5: Commit** — `feat(zsh): Load deja instead of zsh-autosuggestions behind DOTS_SUGGEST`.

### Task 3: Shared behaviour spec (both engines) and deja-only runtime cases

**Files:**
- Modify: `test/integration/bootstrap/support/interactive-zsh.ts` (add `keySession`)
- Test: `test/integration/bootstrap/autosuggest-behaviour.spec.ts`

**Interfaces:**
- Consumes: `dejaSandbox` (Task 1); the loader (Task 2).
- Produces: `keySession({ env, history, steps }: { env?: Record<string,string>; history: string[]; steps: (string | { wait: number })[] }): { screen: string; buffer: string }`
  — a login shell under zpty with `DOTS_HISTFILE` set to a temp file holding `history`, waits for the prompt, writes
  each step's bytes, then runs a probe widget bound to an unused sequence that prints `[BUFFER]` and
  `[POSTDISPLAY]` between markers; `screen` is the stripped output before the probe.

- [x] **Step 1: Write the failing spec**, `describe.each([["zsh-autosuggestions", {}], ["deja", sb.env]])`, history
  `["git status --short", "git stash list", "make build", "make test"]`; each case asserts on `buffer`/`POSTDISPLAY`:
  - type `git sta` → `POSTDISPLAY` is a non-empty tail of a history line starting `git sta`;
  - then `\e[C` (→) → `buffer` is that whole line; same for `\e[F` (End) and, in vicmd, `l`, `$`, `A`;
  - `\e[1;5C` (Ctrl+→) and vicmd `w`, `e`, `f-` → `buffer` grows by part of the suggestion, not all of it;
  - `\e[A` (↑), Enter, a bracketed paste (`\e[200~x\e[201~`) → `POSTDISPLAY` empty after it;
  - type 21 characters that prefix a 30-character history line → no suggestion;
  - `Alt+/` on an empty line shows the hint; typing `g` then shows the suggestion, not the hint.
- [x] **Step 2: Add the deja-only cases** in the same file (`describe.skipIf(!hasDeja)`):
  - history with two `git sta…` lines; type `git sta`, read `POSTDISPLAY`, send `\e[Z`; `POSTDISPLAY` changed;
  - run `export GITHUB_TOKEN=x`, `echo a | GITHUB_TOKEN=y true` and ` echo spaced`; then `sqlite3 <db>` finds none
    of them;
  - `deja off`, then type `git sta` → `POSTDISPLAY` empty; `deja on`, type again → non-empty.
- [x] **Step 3: Run it to verify it fails**; expected: FAIL, `keySession` not defined.
- [x] **Step 4: Implement `keySession`** in `interactive-zsh.ts`, reusing `promptSession`'s driver and stripping.
- [x] **Step 5: Run it**; expected: every case PASS for both engines. A case that fails only for deja is a finding:
  fix it in `deja.zsh` if the setup can, otherwise note it for the Results section and mark the case
  `it.failing` with the reason.
- [x] **Step 6: Run the isolation guard and both earlier specs again**; expected: PASS, real deja folder unchanged.
- [x] **Step 7: Commit** — `test(zsh): Check deja and zsh-autosuggestions against the same behaviour`.

### Task 4: Speed and startup output

**Files:**
- Modify: `config/zsh/tasks.toml` (`zsh:bench` takes `DOTS_SUGGEST` from the environment if it does not already)
- Modify: `docs/superpowers/specs/2026-12-20-deja-autosuggestions-experiment-design.md` (Results: timings table)

- [x] **Step 1: Startup.** `mise run zsh:bench` twice, without and with `DOTS_SUGGEST=deja`; record `zsh -lic`
  means. Pass: deja within ~10 ms.
- [x] **Step 2: Keystroke latency.** With `keySession`, time from sending `git sta` to `POSTDISPLAY` non-empty, 20
  runs each engine, warm daemon; then once with the sandbox daemon killed before the shell starts.
  Pass: the prompt appears and keys echo with the daemon down; record the numbers.
- [x] **Step 3: Startup output.** `DOTS_SUGGEST=deja script/zsh-verify.sh parity` (worktree `ZDOTDIR`); expected:
  every `.startup` file empty.
- [x] **Step 4: Commit** — `docs(specs): Record deja startup and keystroke timings`.

### Task 5: Debian image

**Files:**
- Modify (only if needed): `distros/bootstrap.sh`, `config/homebrew/Brewfile` group placement

- [x] **Step 1:** `mise run build --local --distro debian --tag deja` then `mise run test --image dots:debian-deja`;
  expected: PASS (doctor 0 failed).
- [x] **Step 2:** `docker run -d --name deja-check dots:debian-deja sleep 600`, then
  `docker exec -it -e DOTS_SUGGEST=deja deja-check zsh -l`: seed one command, type its prefix; expected: ghost text,
  `deja ping` ok, socket under the container's `$HOME/.local/share/deja`. `docker rm -f deja-check`.
- [x] **Step 3: Commit** any fix — `fix(distros): …`; otherwise note "no change" in Results.

### Task 6: Manual checks, gates and decision

**Files:**
- Modify: the spec (Results: criteria table, decision)
- On adopt: `config/zsh/.zimrc`, delete `config/zsh/opt/plugins/zsh-autosuggestions.zsh`, `config/zsh/opt/plugins/init.zsh`,
  `config/zsh/opt/plugins/deja.zsh` (drop the switch), `config/homebrew/Brewfile`, `config/dots/theme/env.zsh`,
  `config/zsh/opt/keybindings/keys-hint.zsh:9-14` (comments), `docs/THEME.md` (keys), `docs/adr/0006-deja-autosuggestions.md`,
  `docs/adr/README.md`, the bootstrap step that runs `deja import` once
- On reject: revert Task 2's config changes; keep the specs that still apply to zsh-autosuggestions

- [ ] **Step 1: Ghostty** (`DOTS_SUGGEST=deja ZDOTDIR=<worktree>/config/zsh zsh -l` in a new tab): ghost text in the
  theme colour; `→`, Shift+→ accept (Ctrl+→ switches Spaces on macOS); Shift+Tab cycles with Lig's popup closed; `deja off`/`on`; paste and window
  resize leave no stale ghost text.
- [ ] **Step 2: Lig** (same tab): with the popup open, Shift+Tab moves Lig's list; note whether deja's ghost text
  shows beside the popup and whether it gets in the way (criterion 9).
- [ ] **Step 3: VS Code terminal**: Step 1's list again; check Shift+Tab reaches zsh (VS Code's tab-focus mode off).
- [ ] **Step 4: Gates**: `mise run test:specs`, `hk check --all`, `mise doctor project`, `mise run zsh:verify`;
  expected: green, or only the failures `main` already has.
- [ ] **Step 5: Results and decision** in the spec: criteria table (pass/fail with evidence), timings, findings;
  the owner decides adopt or reject.
- [ ] **Step 6: Apply the outcome** (spec's Outcome section), rerun Step 4, commit —
  adopt: `feat(zsh): Replace zsh-autosuggestions with deja`; reject: `revert(zsh): Keep zsh-autosuggestions`.
