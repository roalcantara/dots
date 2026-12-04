# Zsh completions cleanup

Status: approved 2026-12-03. Follows the [spike](../research/2026-12-03-zsh-completions-spike.md).

## Intent

`config/zsh/opt/completions` should hold only what nothing else provides, so completions follow tool upgrades with no
manual step. Its files come before Homebrew's on `fpath`, so an old copy there hides the current one.

## Goals

- Delete 32 of the 49 files:
  - **Homebrew ships one (9):** `_bun _dprint _fabric _fabric-ai _glow _gopass _omp _tldr _tv`.
  - **Tool not found on this Mac, the Brewfile or the mise config (23):** `_busted _bw _cheat _d _doppler _dotnet
    _eksctl _ghcp _gotask _gt _mac _molecule _op _orb _orbctl _rsvg-convert _shtab _specify _tws _wsh _xcodes _y _zlua`.
- Keep 17: the 15 generated from `#USAGE` specs, `_bundler` and `_pass`.
- `gopass`, `bun` and `pass` complete on the first Tab of a shell.

## Non-goals

- The generated `#USAGE` files and `zsh:completions:usage`; what `gen` does; the content of `_bundler`.
- A test that compares the folder with what a machine has installed.

## Constraints

- Homebrew's `_gopass` and `_bun` only register themselves when first loaded, so the first Tab offers nothing.
- `lazy-completion` binds after `compinit`, so it wins over Homebrew's file for the same tool.
- `bun completions` follows `$SHELL`, not its argument, and `SHELL` may be bash inside a zsh.

## Approaches

- **A. Delete only.** Smallest, but `gopass` loses its first Tab, and `bun` and `pass` keep failing theirs.
- **B. Delete, and fix the first Tab.** Two more `lazy-completion` entries and a new `_pass` body. **Picked**, because
  completions still come from the installed tool and none gets worse.
- **C. B plus a duplicate test.** Its result would depend on the machine.

## Design

1. Delete the 32 files.
2. `.zimrc`: add `'gopass completion zsh'` and `'bun completions zsh'` to the `lazy-completion` list. Its comment also
   allows a tool whose packaged completion does nothing on the first Tab.
3. `_lazy_completion`: run the tool's command with `SHELL=zsh`, as the Oh My Zsh bun plugin does.
4. `_pass`, below its `#compdef pass` line: `words[1]=gopass`, then `_normal`.
5. `config/zsh/README.md` and the spike's decision: a packaged completion comes first, unless its first Tab does nothing;
   then `lazy-completion`; then a file in `opt/completions/`.

## Verification

- A spec for `_pass`: its first Tab completes as `gopass`. Stubs only, so it needs no `gopass`.
- A spec for `_lazy_completion`: the tool sees `SHELL=zsh` whatever the shell's own `SHELL` is.
- By hand, in a real interactive zsh with a throwaway history file: the first Tab for all eight installed tools and `pass`.
- `mise run test:specs`, `hk check --all`, `mise doctor project`, `mise run zsh:verify` (its parity check has no baseline).

## Left to the builder

Commit split and exact comment wording.
