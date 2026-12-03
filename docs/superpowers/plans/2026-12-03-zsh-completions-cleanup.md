# Zsh completions cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep in `config/zsh/opt/completions` only what nothing else provides, with a working first Tab for `gopass`,
`bun` and `pass`.

**Architecture:** `lazy-completion` (a local ZIM module) takes over `gopass` and `bun`, and `_pass` delegates to
whatever completes `gopass`. Then the 32 files go.

**Tech Stack:** zsh completion system, ZIM, Bun specs, hk.

**Spec:** [2026-12-03-zsh-completions-cleanup-design.md](../specs/2026-12-03-zsh-completions-cleanup-design.md)

## Global Constraints

- Branch `chore/setup-herdr`, no worktree: `~/.config/zsh` links to this checkout, and Task 3 tests it.
- Git only through `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`. Stage named paths only. No push.
- Conventional Commits: capitalized description, subject up to 50 characters, then the session's `Co-Authored-By` line.
- Never write to the owner's zsh history: an interactive test shell gets a throwaway `HISTFILE` first.
- Leave alone: the 15 generated `#USAGE` files, `_bundler`, `gen`.

## Review Focus

- **`pass` before `gopass` has loaded:** its first Tab loads gopass's completion and offers it (Task 3, Step 2).
- **`SHELL` is bash inside zsh:** `bun` still completes (Task 1, Step 1).
- **`fabric`, an alias of `fabric-ai`:** still completes, through Homebrew's `_fabric-ai` (Task 3, Step 2).
- **A completion dump that lists deleted files:** a new shell starts with no error (Task 3, Step 2).
- **`gopass` or `bun` not installed** (the container profile): Tab says so. The spec already tests "a missing tool".

---

### Task 1: First Tab for gopass, bun and pass

**Files:**
- Modify: `config/zsh/opt/zim/lazy-completion/functions/_lazy_completion:6`, `config/zsh/.zimrc:34-39`,
  `config/zsh/opt/completions/_pass`
- Test: `test/integration/bootstrap/xc-completion.spec.ts`

**Interfaces:**
- Consumes: the spec's existing `tab(body)` helper and `ROOT`.
- Produces: `lazy-completion` bindings for `gopass` and `bun`. Task 2 relies on them before it deletes `_gopass` and `_bun`.

- [ ] **Step 1: Write the failing tests.** Inside `describe("lazy zsh completion")`:

```ts
  it("runs the tool with SHELL=zsh, which bun reads instead of its argument", () => {
    expect(tab(`echo "_tool() { print $SHELL }; compdef _tool tool"`)).toBe("zsh\nbound: _tool\n");
  });
```

Before `describe("xc zsh completion")`:

```ts
describe.skipIf(!Bun.which("zsh"))("_pass", () => {
  it("completes as gopass on the first Tab", () => {
    const r = Bun.spawnSync(["zsh", "-fc", `
      fpath=(${join(ROOT, "config/zsh/opt/completions")} $fpath); autoload -Uz compinit; compinit -D -u
      _fake() { print -r -- "$service: $words" }; compdef _fake gopass
      service=pass words=(pass show '') CURRENT=3; eval "$_comps[pass]"`]);
    expect(r.stdout.toString()).toBe("gopass: gopass show \n");
  });
});
```

- [ ] **Step 2: See them fail.** Run `bun test test/integration/bootstrap/xc-completion.spec.ts`. Expected: `2 fail`, only
  these two.
- [ ] **Step 3: Implement.**
  - `_lazy_completion`: `script=$(SHELL=zsh command "$@" 2>/dev/null)`.
  - `_pass`, whole file:

    ```zsh
    #compdef pass
    # pass is gopass (a symlink): complete it as gopass.
    words[1]=gopass
    _normal
    ```

  - `.zimrc`: add `'gopass completion zsh'` and `'bun completions zsh'` after `'xc completion zsh'`, one per line, with a
    trailing `\` on every line but the last. The comment above also allows a tool whose packaged completion offers
    nothing on the first Tab (`gopass`, `bun`).
- [ ] **Step 4: See them pass.** Same command: `0 fail`. Then `zsh -n config/zsh/.zimrc`: no output.
- [ ] **Step 5: Commit** the four files: `fix(zsh): Complete gopass, bun and pass on first Tab`.

### Task 2: Delete the 32 files and update the docs

**Files:**
- Delete, in `config/zsh/opt/completions/`:
  - Homebrew ships one: `_bun _dprint _fabric _fabric-ai _glow _gopass _omp _tldr _tv`
  - No tool: `_busted _bw _cheat _d _doppler _dotnet _eksctl _ghcp _gotask _gt _mac _molecule _op _orb _orbctl
    _rsvg-convert _shtab _specify _tws _wsh _xcodes _y _zlua`
- Modify: `config/zsh/README.md:42-43`, `docs/superpowers/research/2026-12-03-zsh-completions-spike.md` (Recommendation,
  Follow-up Actions)

- [ ] **Step 1: Delete** with `g rm`, naming each file. Check: `ls config/zsh/opt/completions | wc -l` prints 17.
- [ ] **Step 2: Update both docs** with the same order:
  1. The packaged completion, with no copy here, unless its first Tab does nothing.
  2. `lazy-completion`, if the tool can print one.
  3. A file in `opt/completions/`.

  In the spike, tick "Review the eight copies…" and say that the Debian image was not checked: the container profile
  installs none of the eight tools.
- [ ] **Step 3: Test.** `bun test test/integration/bin/usage-completions.spec.ts test/integration/bootstrap/xc-completion.spec.ts`:
  `0 fail`.
- [ ] **Step 4: Commit** the named paths: `chore(zsh): Remove duplicate and unused completions`.

### Task 3: Verify in the real shell

**Files:** none, unless a check fails.

- [ ] **Step 1: Run the gates.** `mise run test:specs`, `hk check --all` and `mise doctor project` exit 0. Run
  `mise run zsh:verify` and report its result: its parity check has no baseline.
- [ ] **Step 2: Press Tab once per tool,** each in a new interactive zsh on a pty, with a throwaway `HISTFILE` and Enter
  never pressed after the tool's line: `gopass`, `bun`, `pass`, `fabric`, `fabric-ai`, `dprint`, `glow`, `omp`, `tldr`, `tv`,
  `xc`, `dots`. Expected: candidates from the tool, not file names, and no error at startup. `pass` gets a shell where
  `gopass` was never completed. Compare `wc -lc ~/.local/share/zsh/.zsh_history` before and after: equal.
- [ ] **Step 3: Report** what passed, what failed, and what was not run (the Debian image, if Docker is stopped).
