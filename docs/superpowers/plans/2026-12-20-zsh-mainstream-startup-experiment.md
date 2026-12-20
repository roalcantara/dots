# Zsh mainstream startup experiment Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply the mainstream zsh layout (global rc files on, PATH + Homebrew in `.zprofile`) on an isolated branch
and decide on measured evidence whether to adopt it.

**Architecture:** A worktree on branch `exp/zsh-mainstream-startup`. First make every test tool able to target a
`ZDOTDIR`/`ZIM_HOME` other than the live one, extend the checks (harness modes, startup-output capture, zim and prompt
state, two new specs), record a baseline with the *unchanged* config, then apply the layout change and compare.

**Tech Stack:** zsh 5.9, zimfw, powerlevel10k, bash (`script/zsh-verify.sh`), Bun test (`test/integration/bootstrap`),
hyperfine, mise tasks.

**Spec:** `docs/superpowers/specs/2026-12-20-zsh-mainstream-startup-experiment-design.md`

## Global Constraints

- Never touch the live history: every test shell runs with `HISTFILE=/dev/null` (and `SAVEHIST=0` in the Bun helper).
- Worktree runs must never write the live `ZIM_HOME` (`~/.local/state/zim`): they use a copy in a temp dir.
- No `.zprofile.local` or other override file; installers append to `config/zsh/.zprofile`.
- History target: `HISTFILE=$XDG_STATE_HOME/zsh/history` (`~/.local/state/zsh/history`, the Arch wiki XDG guide's
  location), set in `.zshrc`, not exported; `HISTSIZE=20000`, `SAVEHIST=10000` (today's values, from zim's `environment` module). No event from the three existing
  history files may be lost.
- Comments: every setting in the zsh startup files says what it does and why; comment-only commits leave
  `zsh-verify.sh parity` identical.
- `zsh -lic` may be at most ~10 ms slower than the baseline (`mise run zsh:bench`).
- Tests assert behaviour, never the owner's chosen prompt segments, colours or theme values.
- `config/mise/conf.d/dotfiles.toml` (links `~/.zprofile`, `~/.zshrc`) is the owner's uncommitted change: do not stage
  or edit it.
- Git: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`; stage named paths only; Conventional
  Commits with a capitalized description; end messages with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`;
  no push, no PR.

## Review Focus

1. **Worktree runs silently testing `main`:** `~/.profile` exports `ZDOTDIR=$HOME/.config/zsh` and
   `ZIM_HOME=$HOME/.local/state/zim` unconditionally, and `.zimrc` hardcodes `$HOME/.config/zsh/opt`. Expected: a shell
   started with `ZDOTDIR=<wt>/config/zsh` reads only worktree files. Pinned by Task 1's spec.
2. **Live shells poisoned by a test run:** a worktree `zimfw init` writing the live `ZIM_HOME`. Expected: live
   `~/.local/state/zim/init.zsh` mtime unchanged after the whole run. Checked in Task 8, step 1.
3. **Non-login shells losing Homebrew:** `zsh -ic` inside a terminal or tmux started from a login shell. Expected: it
   inherits the login PATH and still finds brew. Pinned by Task 4's "inherited" case.
4. **History overridden or shared:** `/etc/zshrc` sets `HISTFILE=${ZDOTDIR:-$HOME}/.zsh_history`, `HISTSIZE=2000`,
   `SAVEHIST=1000` before `.zshrc`, and an exported `HISTFILE` reaches bash. Expected: the constraint values in every
   interactive zsh, and bash never sees zsh's `HISTFILE`. Pinned by Tasks 4 and 5.
5. **Installer appends doubling PATH:** Homebrew appending `eval "$(/opt/homebrew/bin/brew shellenv)"` to `.zprofile`
   that already has it. Expected: no duplicate `path` entries. Checked in Task 8, step 4.

---

### Task 0: Worktree and branch

**Files:** none changed (commits the spec and this plan).

- [x] **Step 1:** Create the worktree with the `using-git-worktrees` skill: branch `exp/zsh-mainstream-startup` from
  `main`, path `../dots-zsh-mainstream` (call it `$WT`).
- [x] **Step 2:** Copy the spec and this plan into `$WT` (they are untracked in the main checkout) and commit:

```bash
g add docs/superpowers/specs/2026-12-20-zsh-mainstream-startup-experiment-design.md \
      docs/superpowers/plans/2026-12-20-zsh-mainstream-startup-experiment.md
g commit -m "docs(specs): Design the zsh mainstream startup experiment"
```

- [x] **Step 3:** Prepare the isolated zim home: `export DOTS_ZIM_HOME=$(mktemp -d)/zim; cp -R ~/.local/state/zim
  "$DOTS_ZIM_HOME"`; record `stat -f %m ~/.local/state/zim/init.zsh` for Task 8.

### Task 1: Let a shell target another ZDOTDIR and ZIM_HOME

**Files:**

- Modify: `config/.profile:28,34` (the `ZDOTDIR` and `ZIM_HOME` exports)
- Modify: `config/zsh/.zimrc:23,39,71` (the three `$HOME/.config/zsh/opt` paths)
- Create: `test/integration/bootstrap/zsh-startup.spec.ts`

**Interfaces:**

- Produces: env vars `DOTS_ZDOTDIR` (default `$HOME/.config/zsh`) and `DOTS_ZIM_HOME` (default unset → live), read by
  Tasks 2–4; `.profile` honours an inherited `ZDOTDIR`/`ZIM_HOME`.

- [x] **Step 1: Write the failing test** in `zsh-startup.spec.ts`, `describe("zsh startup targets")`:

```ts
it("a shell started with another ZDOTDIR and ZIM_HOME keeps both", () => {
  // tmp ZDOTDIR = copy of config/zsh with an extra line in .zshrc: `typeset -g DOTS_PROBE=worktree`
  const out = run(["-ic", "print -r -- $ZDOTDIR $ZIM_HOME ${DOTS_PROBE:-live}"], { ZDOTDIR: tmp, ZIM_HOME: zimTmp });
  expect(out.trim()).toBe(`${tmp} ${zimTmp} worktree`);
});
```

  `run` = `env -i HOME TERM=xterm-256color LIG_DISABLE=1 ... script -q /dev/null zsh <args>` with
  `HISTFILE=/dev/null` prefixed, like `theme.spec.ts`'s `runShell`.

- [x] **Step 2:** `cd test && bun test integration/bootstrap/zsh-startup.spec.ts` → FAIL (`$ZDOTDIR` is the live path,
  probe is `live`).
- [x] **Step 3:** In `.profile` use `export ZDOTDIR=${ZDOTDIR:-$HOME/.config/zsh}` and
  `export ZIM_HOME=${ZIM_HOME:-$HOME/.local/state/zim}`; in `.zimrc` replace `$HOME/.config/zsh` with
  `${ZDOTDIR:-$HOME/.config/zsh}`.
- [x] **Step 4:** Re-run → PASS. Run `cd test && mise run integration bootstrap zsh-completion` → PASS (the `.zimrc`
  parsing spec still sees one condition per module).
- [x] **Step 5: Commit** `config/.profile config/zsh/.zimrc test/integration/bootstrap/zsh-startup.spec.ts`:
  `fix(zsh): Honour an inherited ZDOTDIR and ZIM_HOME`.

### Task 2: Point the Bun zsh specs at a chosen ZDOTDIR, as login shells

**Files:**

- Modify: `test/integration/bootstrap/support/interactive-zsh.ts`
- Modify: `test/integration/bootstrap/theme.spec.ts:45`, `warn-highlight.spec.ts:30`, `lig.spec.ts:183` (hardcoded
  `ZDOTDIR=${HOME}/.config/zsh`)

**Interfaces:**

- Produces, from `support/interactive-zsh.ts`:
  - `export const ZDOT: string` — `process.env.DOTS_ZDOTDIR`, else `$HOME/.config/zsh`
  - `export const zshEnv: string[]` — `[`ZDOTDIR=${ZDOT}`]` plus `ZIM_HOME=${DOTS_ZIM_HOME}` when set
  - `interactiveZsh(script, { stdinNull?, env?, login? }: {…; login?: boolean })` — `login` defaults to `true`
    (`zsh -lic`, as Ghostty starts tabs); `login: false` gives `zsh -ic`.

- [x] **Step 1:** Change the helper per the Interfaces block; replace the three hardcoded `ZDOTDIR=` entries with
  `...zshEnv`; change their `describe.skipIf` paths to `join(ZDOT, ".zshrc")`.
- [x] **Step 2:** `mise run -C test integration bootstrap all` → same pass/fail set as before the change on `main`
  (record any pre-existing failures first, so they are not blamed on this task).
- [x] **Step 3:** `DOTS_ZDOTDIR=$WT/config/zsh DOTS_ZIM_HOME=$DOTS_ZIM_HOME mise run -C test integration bootstrap all`
  → same result (config is still identical).
- [x] **Step 4: Commit** the four test files: `test(zsh): Run the zsh specs against any ZDOTDIR, as login shells`.

### Task 3: Extend `zsh-verify.sh` (layer 2)

**Files:**

- Modify: `script/zsh-verify.sh` (`ZDOT`, `dump_script`, `capture`, `cmd_parity`)

**Interfaces:**

- Consumes: `DOTS_ZDOTDIR`, `DOTS_ZIM_HOME` from Task 1.
- Produces: per mode `M` in `lic ic lc c lc-inherit c-inherit`: `$OUT/<set>/M.txt` (dump) and
  `$OUT/<set>/M.startup` (everything the shell printed before the dump's first marker, plus stderr). `cmd_parity`
  diffs all six modes and fails if any `.startup` file in `current` is non-empty.

- [x] **Step 1:** `ZDOT="${DOTS_ZDOTDIR:-$HOME/.config/zsh}"`; pass `ZIM_HOME=$DOTS_ZIM_HOME` into `env -i` when set.
- [x] **Step 2:** Modes: `lc`/`c` run `zsh -lc`/`zsh -c` with `env -i`; `*-inherit` add
  `PATH=/usr/bin:/bin:/usr/sbin:/sbin`. Non-interactive modes print only `### PATH`, `### HIST` and `### ENV`.
- [x] **Step 3:** Add dump sections: `### ZSTYLE` (`zstyle -L | sort`), `### HIST`
  (`print -r -- $HISTFILE $HISTSIZE $SAVEHIST`), `### ZIM` (`print -l ${(k)_zim*}` and zimfw's loaded module list, or
  `zimfw list` output), `### COMPLETION` (`print -r -- ${#_comps} ${+_comps[git]} ${+_comps[mise]} ${+_comps[xc]}`),
  `### PROMPT` (`print -r -- ${+functions[p10k]} ${(q)PROMPT[1,40]}` and whether `PROMPT == '%n@%m %1~ %# '`).
- [x] **Step 4:** Stop discarding stderr: write it and the pre-marker stdout to `M.startup`.
- [x] **Step 5:** `DOTS_ZDOTDIR=$WT/config/zsh DOTS_ZIM_HOME=$DOTS_ZIM_HOME ./script/zsh-verify.sh baseline` → prints
  six `captured` lines; then `parity` → `PARITY OK` for all six (unchanged config). If any `.startup` is non-empty on
  the baseline, stop and report it to the owner: it is a pre-existing bug, not this experiment's.
- [x] **Step 6:** `hk check --all` → green (shellcheck, shfmt). **Commit** `script/zsh-verify.sh`:
  `test(zsh): Compare login, non-interactive, zim and prompt state in zsh-verify`.

### Task 4: Startup-environment and prompt specs (layer 3)

**Files:**

- Modify: `test/integration/bootstrap/zsh-startup.spec.ts`
- Create: `test/integration/bootstrap/zsh-prompt.spec.ts`
- Modify: `test/integration/bootstrap/support/interactive-zsh.ts` (add `promptSession`)

**Interfaces:**

- Consumes: `ZDOT`, `zshEnv`, `interactiveZsh` from Task 2.
- Produces: `promptSession(input: string, { cwd?: string }): string` — runs `zsh -il` in `script` with `zshEnv`,
  `LIG_DISABLE=1`, `HISTFILE=/dev/null`, feeds `input` (ending in `exit\n`) on stdin, returns output with `\r` and ANSI
  escapes stripped.

- [x] **Step 1: Write the PATH and history tests** in `zsh-startup.spec.ts`, `describe("PATH per shell kind")`:

```ts
const path = (args: string[], env: Record<string, string> = {}) => run([...args, "print -l $path"], env).trim().split("\n");
const brewFirst = (p: string[]) => p.indexOf("/opt/homebrew/bin") >= 0 && p.indexOf("/opt/homebrew/bin") < p.indexOf("/usr/bin");
it("zsh -lc (how IDEs and agents resolve env) has brew ahead of /usr/bin", () => expect(brewFirst(path(["-lc"]))).toBe(true));
it("zsh -lic has brew ahead of /usr/bin", () => expect(brewFirst(path(["-lic"]))).toBe(true));
it("zsh -lc has ~/.local/bin and no duplicates", () => {
  const p = path(["-lc"]);
  expect(p).toContain(`${HOME}/.local/bin`);
  expect(new Set(p).size).toBe(p.length);
});
it("zsh -ic under a login parent inherits brew", () => {
  const inherited = path(["-lc"]).join(":");
  expect(brewFirst(path(["-ic"], { PATH: inherited }))).toBe(true);
});
it.each(["-lic", "-ic"])("zsh %s keeps the history settings", (flag) => {
  // `run` with { rawHistory: true }: no HISTFILE=/dev/null prefix; the command itself redirects it after printing
  expect(run([flag, "print -r -- $HISTFILE $HISTSIZE $SAVEHIST; HISTFILE=/dev/null"], {}, { rawHistory: true }).trim())
    .toBe(`${HOME}/.local/state/zsh/history 20000 10000`);
});
```

  The history test reads the values the config set, then points `HISTFILE` at `/dev/null` before exit, so the
  `zshexit` hook (`fc -W`) writes nowhere; `-c` commands are never added to history. Skip the brew tests where
  `/opt/homebrew/bin/brew` is not executable (Linux, CI). The history test fails until Task 5 moves the file.

- [x] **Step 2: Write the prompt and zim tests** in `zsh-prompt.spec.ts`, `describe("prompt and zim")`:

```ts
it("powerlevel10k draws the prompt, not /etc/zshrc's", () => {
  const out = promptSession("print -r -- __MARK__\nexit\n");
  const before = out.slice(0, out.indexOf("__MARK__"));
  expect(before.trim().length).toBeGreaterThan(0);
  expect(before).not.toMatch(new RegExp(`${process.env.USER}@[^ ]+ [^ ]+ %`));
  expect(interactiveZsh("print -r -- ${+functions[p10k]}").trim()).toBe("1");
});
it("in a git repo the prompt shows the branch", () => {
  // tmp repo: git init -b dots-probe-branch, one commit
  expect(promptSession("exit\n", { cwd: repo })).toContain("dots-probe-branch");
});
it("the instant-prompt cache exists after a session", () => {
  promptSession("exit\n");
  expect(existsSync(join(process.env.XDG_CACHE_HOME ?? join(HOME, ".cache"), `p10k-instant-prompt-${process.env.USER}.zsh`))).toBe(true);
});
it("nothing is printed during startup", () => {
  const out = promptSession("exit\n");
  expect(out).not.toMatch(/console output during zsh initialization|already initialized|zim::load|command not found/i);
});
it("compinit ran once and zim's and lazy completions are registered", () => {
  expect(interactiveZsh("print -r -- ${+_comps[git]} ${+_comps[xc]} ${+functions[compdef]}").trim()).toBe("1 1 1");
});
```

  Real Tab is Lig's (see `zsh-completion.spec.ts`), so completion is checked as registered, not by pressing Tab.

- [x] **Step 3:** Run both specs against the worktree (unchanged config):
  `DOTS_ZDOTDIR=$WT/config/zsh DOTS_ZIM_HOME=$DOTS_ZIM_HOME bun test integration/bootstrap/zsh-{startup,prompt}.spec.ts`.
  Expected: prompt, zim and `-lic` tests PASS; history FAILS (fixed by Task 5); `zsh -lc … brew ahead` and
  `~/.local/bin` FAIL (today's gap: fixed by Task 7). Write the observed result in the commit body.
- [x] **Step 4: Commit** the three test files: `test(zsh): Cover PATH per shell kind, the prompt and zim's completions`.

### Task 5: Move the history to `$XDG_STATE_HOME/zsh/history`

**Files:**

- Modify: `config/.profile:29-30,36` (drop the `ZSH_DATA_DIR` and `HISTFILE` exports and `$ZSH_DATA_DIR` from `mkdir -p`)
- Modify: `config/zsh/opt/rc.d/env.zsh:36-37` (`env::options`, history block)
- Modify: `config/mise/conf.d/bootstrap.toml:17` (`[bootstrap.directories."~/.local/share/zsh"]` → `~/.local/state/zsh`)
- Modify: `config/restic/backup.toml:22` (`"~/.local/share/zsh"` → `"~/.local/state/zsh"`)
- Modify: `test/integration/bootstrap/zsh-startup.spec.ts`

- [x] **Step 1: Write the failing test** in `zsh-startup.spec.ts`:

```ts
it("bash never inherits zsh's HISTFILE", () => {
  const out = Bun.spawnSync(["env", "-i", `HOME=${HOME}`, "bash", "-lc", "echo ${HISTFILE:-unset}"],
    { stdout: "pipe" }).stdout.toString().trim();
  expect(out).not.toContain("zsh");
});
```

- [x] **Step 2:** `bun test integration/bootstrap/zsh-startup.spec.ts` against the worktree → this test and Task 4's
  history test FAIL.
- [x] **Step 3:** In `env::options`: `HISTFILE=$XDG_STATE_HOME/zsh/history`, assigned outright and not exported (outright
  also defeats `/etc/zshrc`'s value once Task 7 lets it run); delete the dead `HISTSIZE`/`SAVEHIST` lines (zim's
  `environment` module assigns them later). Apply the
  `.profile`, `bootstrap.toml` and `backup.toml` changes from the Files block. `grep -rn 'local/share/zsh\|ZSH_DATA_DIR'
  config script test docs` → no hits outside history files and `config/kodexb`.
- [x] **Step 4:** Re-run the spec → PASS. `mise run test:specs` (backup domain covers `backup.toml`) → PASS.
- [x] **Step 5: Commit** the five files: `fix(zsh): Keep the history in XDG state and out of bash`. The live file is
  not moved yet: that happens once, at cutover (Task 9).

### Task 6: Rewrite the comments of the zsh startup files

**Files:**

- Modify: `config/zsh/.zshenv`, `.zprofile`, `.zshrc`, `.zimrc`, `.zlogin`, `.zlogout`, `config/zsh/opt/rc.d/*.zsh`,
  and the zsh part of `config/.profile` (lines 28-36)

**Interfaces:**

- Produces: the comment style Task 7 follows for the code it adds.

- [x] **Step 1:** Capture a comparison point: `DOTS_ZDOTDIR=… DOTS_ZIM_HOME=… ZSH_VERIFY_DIR=$OUT_C
  ./script/zsh-verify.sh baseline`.
- [x] **Step 2:** Rewrite the comments, file by file:
  - header: when zsh reads the file (from `zsh(1)` STARTUP/SHUTDOWN FILES: `.zshenv` every shell; `.zprofile` login,
    before `.zshrc`; `.zshrc` interactive; `.zlogin` login, after `.zshrc`; `.zlogout` login exit) and what belongs
    there;
  - one comment per setting (option, export, `zstyle`, `zmodule`): what it controls and why it is set here, with a link
    to the zsh manual section (`zshoptions(1)` anchor) or the upstream doc where one exists;
  - wrong comments corrected, e.g. the `hist_*` options' "`history -c` will remove…", `auto_resume` ("resume the job
    even if the shell is closed"), `sh_file_expansion`'s ksh-glob example, `path_dirs`, `.zshenv`'s "COMPIINIT" and
    stray `# }` closers;
  - never restate the owner's chosen values; keep the existing `#ABOUT`/`#ORDER` function headers.
  Code lines are not touched.
- [x] **Step 3:** `ZSH_VERIFY_DIR=$OUT_C ./script/zsh-verify.sh parity` → `PARITY OK` in all six modes;
  `./script/zsh-verify.sh syntax` → all OK; `g diff --stat` and `g diff -G'^[^#]*[^[:space:]#]' --` show no change to a
  non-comment line.
- [x] **Step 4:** `hk check --all` → green. **Commit** the files: `docs(zsh): Explain every setting in the startup
  files`.

### Task 7: Apply the mainstream layout

**Files:**

- Modify: `config/zsh/.zshenv` (drop `setopt NO_GLOBAL_RCS`, keep `skip_global_compinit=1`; update the comment)
- Modify: `config/zsh/.zprofile` (owns PATH and Homebrew)
- Modify: `config/zsh/opt/rc.d/env.zsh` (`env::paths` keeps fpath/cdpath/manpath only; `env::homebrew` removed)
- Modify: `config/zsh/opt/rc.d/zim.zsh` (remove `plug::android` and its call)
- Modify: `config/zsh/.zshrc` (module comments)

New code follows Task 6's comment style.

- [x] **Step 1: Baseline.** `DOTS_ZDOTDIR=$WT/config/zsh DOTS_ZIM_HOME=$DOTS_ZIM_HOME ./script/zsh-verify.sh baseline`
  and `ZSH_VERIFY_DIR=$OUT_BASE ./script/zsh-verify.sh bench` (keep `bench.json` as the baseline timing).
- [x] **Step 2:** `.zprofile`, in this order: `typeset -gU path fpath`; the `HOMEBREW_*` exports moved verbatim from
  `env::homebrew`; `[[ -x $HOMEBREW_PREFIX/bin/brew ]] && eval "$("$HOMEBREW_PREFIX"/bin/brew shellenv)"`; the brew
  `opt` dirs and the user dirs from `env::paths` (`~/.local/bin`, npm, pnpm, `/usr/local/{bin,sbin}`, turso, go,
  cargo) prepended; the Android block moved from `.zprofile`'s current body. No output, no tty use.
- [x] **Step 3:** `.zshenv`: remove `setopt NO_GLOBAL_RCS`; comment says why `/etc/zprofile` (path_helper) now runs
  before `.zprofile`.
- [x] **Step 4:** `env::paths` drops the `path=` line; delete `env::homebrew` and its call; delete `plug::android` and
  its call; fix the `.zshrc` comments.
- [x] **Step 5:** `./script/zsh-verify.sh syntax` → all `syntax OK`. Re-run Task 4's specs against the worktree → all
  PASS.
- [x] **Step 6: Commit** the five config files: `feat(zsh): Move PATH and Homebrew to .zprofile behind /etc/zprofile`.

### Task 8: Validate and record

**Files:**

- Modify: `docs/superpowers/specs/2026-12-20-zsh-mainstream-startup-experiment-design.md` (add `## Results`)

- [x] **Step 1:** Live `~/.local/state/zim/init.zsh` mtime equals the value from Task 0 step 3.
- [x] **Step 2:** `DOTS_ZDOTDIR=… DOTS_ZIM_HOME=… ./script/zsh-verify.sh parity`. Every `.startup` file empty; every diff
  line is one the spec expects (PATH order, `log` disabled, `/etc/zshrc` key/PS1 changes overridden) or is fixed.
- [x] **Step 3:** `./script/zsh-verify.sh bench` with the worktree `ZDOTDIR` → `zsh -lic` mean within 10 ms of the
  baseline `bench.json`; record `zsh -c` and `zsh -lc` means.
- [x] **Step 4:** Installer simulation on a temp copy of `$WT/config/zsh`: append
  `eval "$(/opt/homebrew/bin/brew shellenv)"` to its `.zprofile`; `zsh -lc 'print -l $path'` has no duplicates and the
  same order. If the owner has applied the `dotfiles.toml` links, `readlink ~/.zprofile` resolves into `config/zsh/`.
- [x] **Step 5:** Gates in `$WT`: `mise run test:specs`, `hk check --all`, `mise doctor project`,
  `mise run build --local --distro debian --tag zsh-mainstream` and `mise run test --image dots:debian-zsh-mainstream`
  → all green (Debian now runs `/etc/zsh/zprofile` and `/etc/zsh/zshrc`).
- [x] **Step 6:** Ask the owner to open one Ghostty window and one VS Code terminal with
  `ZDOTDIR=$WT/config/zsh ZIM_HOME=$DOTS_ZIM_HOME zsh -l` and report anything off.
- [x] **Step 7:** Write `## Results` in the spec: pass/fail per criterion, timings, the parity diffs, the owner's
  manual findings. **Commit** the spec: `docs(specs): Record the zsh mainstream startup results`.
- [x] **Step 8: Decision gate.** Stop and ask the owner: adopt or reject.

### Task 9: Close out and move the history (after the owner decides)

- [x] **Adopt:** write `docs/adr/NNNN-zsh-startup-global-rc-files.md` (format in `docs/adr/README.md`) recording the
  switch from `NO_GLOBAL_RCS` and why; update `config/zsh/README.md` and `docs/GLOSSARY.md` if they describe the old
  layout; commit; hand the branch to the owner for merge (no push, no PR unless asked).
- [ ] **Reject:** cherry-pick Tasks 1–6 onto a new branch from `main` (they stand alone), leave Task 7 on the
  experiment branch, and note in the spec's Results the fallback: keep `NO_GLOBAL_RCS` and read `/etc/paths` +
  `/etc/paths.d` in `.zshenv`.
- [ ] **History cutover (both outcomes, right after the owner merges and runs `mise bootstrap`):**
  1. Back up: `cp -p ~/.zsh_history ~/.local/share/dots/config/zsh/.zsh_history ~/.local/share/zsh/.zsh_history` into
     `~/.local/state/zsh/backup-2026-12-20/` (names prefixed by origin).
  2. Merge oldest first with zsh itself:

     ```bash
     zsh -f -c 'setopt extended_history hist_ignore_all_dups; HISTSIZE=1000000 SAVEHIST=1000000
       for f in ~/.zsh_history ~/.local/share/dots/config/zsh/.zsh_history ~/.local/share/zsh/.zsh_history \
                ~/.local/state/zsh/history; do
         [[ -r $f ]] && fc -R $f; done
       fc -W ~/.local/state/zsh/history'
     ```

  3. Check: every distinct command of the three backups (`fc -ln 1` after `fc -R` of each) is in the new file.
  4. Remove `config/zsh/.zsh_history` and `~/.zsh_history`; keep `~/.local/share/zsh/.zsh_history` for a week.
  5. After every terminal has restarted, run step 2 once more: it reads the new file too, so nothing is overwritten,
     and dedupe makes it repeatable. This picks up what still-open shells wrote to the old file.
