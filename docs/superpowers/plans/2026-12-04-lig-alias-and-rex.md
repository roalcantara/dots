# Lig alias completion and Rex popup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `gca --no-<TAB>` completes `--no-verify` with no trailing `\`, and Lig's popup shows in Rex as it does in
Ghostty, both through workarounds in dots.

**Architecture:** Bug 1: `g` becomes a regular alias, so the aliases Lig's zsh integration reports (`$aliases`) carry
the whole chain `gca → g → git` and Lig uses its git spec. Bug 2: diagnose in a Rex tab, choose the workaround with
the owner, then change `config/zsh/opt/rc.d/lig.zsh`. Upstream findings go to `TODO.yaml`, not to Lig now.

**Tech Stack:** zsh, Lig 1.4.8 (`/opt/homebrew/bin/lig`), Bun tests (`test/integration/`), mise, `xc`.

**Spec:** `docs/superpowers/specs/2026-12-04-lig-alias-and-rex-design.md`

## Global Constraints

- Every git call goes through the SOPS wrapper: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`.
- Stage named paths only; no push, no PR.
- Interactive test shells use `HISTFILE=/dev/null`, never the real history, and never a temp `HOME` without isolating
  `ZIM_HOME` too.
- Tests check behaviour, never the owner's chosen config values.
- Do not patch Lig's generated `pre.zsh`/`post.zsh`; do not file upstream now.
- Gates: `mise run test:specs`, `hk check --all`, `mise run zsh:verify`.

## Review Focus

1. Another alias whose head is `g` (`gst`, `gcan`, …) must still run git and complete: the Task 1 test covers `gst `
   as well as `gca --no-`.
2. `g` typed alone, then Tab, must offer git's subcommands: covered by the Task 1 test (`g ` line).
3. `sudo g status` no longer expands `g` (accepted loss, spec): Task 1 step 6 checks no repo file relies on it.
4. A Rex tab restored after Rex restarts (its server keeps the terminal) must still have the popup: Task 3 step 4.
5. The Rex workaround must not break Ghostty, `zsh -c`, or a shell without a terminal: Task 3 step 3 keeps the
   existing `lig.zsh` tests green, and step 4 retests Ghostty by hand.

---

### Task 0: Branch

- [ ] **Step 1:** Create branch `fix/lig-alias-rex` from `main` in the current folder (no worktree, so the owner validates in their own environment);
  commit the spec and this plan there: `docs(lig): Add the alias and Rex popup design and plan`.
- [ ] **Step 2:** Capture the zsh parity baseline before any change: `./script/zsh-verify.sh baseline`.
  Expected: `captured …: lic=N lines, ic=N lines`.

### Task 1: `g` as a regular alias

**Files:**
- Modify: `config/zsh/opt/aliases/git.zsh:6`
- Test: `test/integration/bootstrap/lig.spec.ts` (new `describe` after `config/lig/specs`)

**Interfaces:** none consumed or produced.

- [ ] **Step 1: Write the failing test**

New `describe.skipIf(!Bun.which("lig"))("git aliases through Lig", …)`. It reads the aliases zsh would report to Lig
from the real file, and asks the real Lig to complete through them:

```ts
// What _lig_precmd sends Lig: `$aliases` only (global aliases are not included).
const reported = () => {
  const p = Bun.spawnSync(["zsh", "-f", "-c",
    `source ${join(REPO, "config/zsh/opt/aliases/git.zsh")}; for k v in \${(kv)aliases}; print -r -- "$k=$v"`],
    { stdout: "pipe" });
  return p.stdout.toString().trim().split("\n").flatMap((a) => ["--alias", a]);
};
const labels = (line: string) => /* lig complete …reported() line, rows → labels, as in config/lig/specs */;

it("complete git's options through gca", () => expect(labels("gca --no-")).toContain("--no-verify"));
it("complete git's subcommands through g", () => expect(labels("g ")).toContain("commit"));
it("complete through other g aliases", () => expect(labels("gst --")).toContain("--short"));
```

Reuse the existing `labels` helper shape (row → second column); factor a shared `labels(args, line)` if both
describes need it.

- [ ] **Step 2: Run it, expect failure**

Run: `cd test && bun test integration/bootstrap/lig.spec.ts -t "git aliases"`
Expected: 3 FAIL (Lig gets no `g`, so no suggestions).

- [ ] **Step 3: Implement** — `config/zsh/opt/aliases/git.zsh:6`: `alias -g g=git` → `alias g=git`.

- [ ] **Step 4: Run it, expect pass** — same command; 3 PASS.

- [ ] **Step 5: Parity** — `./script/zsh-verify.sh parity`.
  Expected: the only difference is `g` moving from `### GLOBALALIAS` to `### ALIASES`, in both `lic` and `ic`.
  Then re-capture: `./script/zsh-verify.sh baseline`.

- [ ] **Step 6: Nothing relies on `g` being global**
  Run: `grep -rnE '(\||&&|;|sudo|xargs|\$\()\s*g\s' config script test`
  Expected: no hits.

- [ ] **Step 7: Manual check in Ghostty** (owner, a new tab): `gca --no-<TAB>` inserts `--no-verify` with no `\`;
  `git commit --amend --no-<TAB>` unchanged.

- [ ] **Step 8: Commit**

```bash
g add config/zsh/opt/aliases/git.zsh test/integration/bootstrap/lig.spec.ts
g commit -m "fix(zsh): Make g a regular alias so Lig completes git aliases"
```

### Task 2: Diagnose Rex

No code. Output: the diagnosis, written into the spec's Bug 2 section, and a workaround chosen with the owner.

- [ ] **Step 1:** Owner opens a new Rex tab and runs:

```zsh
print -r -- "TTY=$TTY LIG_TTY=${LIG_TTY-unset} LIG_DISABLE=${LIG_DISABLE-unset} TERM=$TERM \
TERM_PROGRAM=${TERM_PROGRAM-unset} ZDOTDIR=${ZDOTDIR-unset} REX_BLOCK=${REX_BLOCK-unset} \
loaded=${_lig_loaded-no} parent=$(ps -o comm= -p $PPID)"; [[ -t 0 && -t 1 ]] && print tty-ok
```

and the same in a Ghostty tab, for comparison.

- [ ] **Step 2: Classify**
  - `parent` is not `lig` and `LIG_TTY` unset → Lig never wrapped the shell. Find which `pre.zsh` guard fails
    (`~/.cache/dots/lig/pre.zsh`): run its conditions one by one in the Rex tab, and
    `/opt/homebrew/opt/lig/bin/lig shell-path $$; echo $?`. Check whether Rex's `ZDOTDIR` integration sources
    `.zshrc` so that `lig::pre` runs (add `print lig::pre` temporarily at its top).
  - `parent` is `lig` but `loaded=no` → `lig::post` failed: `LIG_TTY` vs `TTY` mismatch (Rex's server owns the PTY).
  - `parent` is `lig` and `loaded=1` → Lig runs; the popup's drawing is lost. Report to owner as a likely upstream/Rex
    issue; capture a Rex screenshot while typing `cd ` with `LIG_LOG`/debug output if Lig offers it (`lig --help`).
- [ ] **Step 3:** Write the finding into the spec (Bug 2: "Cause"), propose the workaround with its trade-off, and
  get the owner's choice. Commit the spec: `docs(lig): Record why the popup is missing in Rex`.

### Task 3: Rex workaround

Its exact change comes from Task 2; the shape below holds for any guard or environment fix in `lig.zsh`.

**Files:**
- Modify: `config/zsh/opt/rc.d/lig.zsh`
- Test: `test/integration/bootstrap/lig.spec.ts` (`describe("config/zsh/opt/rc.d/lig.zsh")`)

- [ ] **Step 1: Write the failing test** — one `it` that reproduces Rex's condition found in Task 2 (its environment
  variables passed to the existing `shell()` helper) and expects `pre=1 post=1`.
- [ ] **Step 2: Run it, expect failure** — `cd test && bun test integration/bootstrap/lig.spec.ts -t "Rex"`.
- [ ] **Step 3: Implement the chosen workaround; run the whole file** — all of `lig.spec.ts` passes (Ghostty,
  `zsh -c`, no-terminal cases unchanged).
- [ ] **Step 4: Manual check** (owner): new Rex tab, `cd <TAB>` shows the popup; quit and reopen Rex, the restored tab
  still shows it; Ghostty still shows it.
- [ ] **Step 5: Commit** — `fix(zsh): <what the workaround does> so Lig's popup shows in Rex`, staging the two files.

### Task 4: Record the upstream follow-ups

- [ ] **Step 1: Reproduce the trailing `\`** with a command that has no Lig spec and completes through zsh (find one:
  `lig complete "<cmd> --"` prints `0 suggestions` while zsh completes it). Note the line typed, the match zsh
  produced, and what Lig inserted.
- [ ] **Step 2:** Add tasks with `xc` (repo root), tags `lig,upstream`:
  - `xc add "Lig upstream: send global aliases (\$galiases) to lig; then restore alias -g g=git" -t lig,upstream -c "<Task 1 finding>"`
  - `xc add "Lig upstream: shell completer inserts a trailing backslash" -t lig,upstream -c "<Step 1 reproduction>"`
  - If Task 2 found a Lig-side cause: `xc add "Lig upstream: popup in Rex" -t lig,upstream -c "<Task 2 finding>"`
- [ ] **Step 3: Gates** — `mise run test:specs`, `hk check --all`, `mise run zsh:verify`: all pass.
- [ ] **Step 4: Commit** — `g add TODO.yaml`; `chore(todo): Track Lig upstream reports`.
