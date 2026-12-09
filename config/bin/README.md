# Portable CLI tools (`config/bin`)

Portable executable scripts and CLI helpers linked to `~/.local/bin/`.

## Overview

Scripts placed in `config/bin` are standalone executables available on `$PATH`. Unlike shell functions, they can be invoked across subshells, background runners, and tools like `fzf --preview` or `xargs`.

During `mise bootstrap`, all executable scripts in `config/bin/` are symlinked into `~/.local/bin/`.

## Tools

| Tool | Purpose | Example |
| --- | --- | --- |
| [`xc-fabric`](xc-fabric) | Fabric AI pattern runner with fzf picker and terminal UI | `xc-fabric ls --raw` |
| [`xc-git`](xc-git) | Git helpers (branch preview, fixup suggestions, fzf log) | `xc-git fixup-suggest --dry-run .` |
| [`xc-puts`](xc-puts) | Formatted, colored console output for scripts | `xc-puts --green "Done"` |
| [`xc-sec`](xc-sec) | Redact sensitive information in files with backups | `xc-sec --help` |
| [`xc-toast`](xc-toast) / [`toast`](toast) | Terminal toast overlay notifications | `toast "Build completed" 2` |
| [`xcg`](xcg) | Interactive Git branch manager using fzf | `xcg` |
| [`barrel`](barrel) | TypeScript/JavaScript barrel (`index.ts`) export generator | `barrel ./src -r` |
| [`recase`](recase) | File and string naming convention converter | `recase MyFile.ts --kebab` |
| [`gen`](gen) | Shell completion generator from command usage specs | `gen mycmd` |
| [`dots`](dots) | Dotfiles manager and runtime diagnostics | `dots env` |
| [`gitx`](gitx) | Interactive Git rebase and history dispatcher | `gitx fzl` |
| [`psc`](psc) / [`pss`](pss) | Gopass secret copier (`psc`) and revealer (`pss`) | `psc github/token` |
| [`zsys`](zsys) | Path, environment, and system diagnostics | `zsys --help` |
| [`yb`](yb) | macOS Yabai tiling manager helper | `yb --help` |
| [`sptrack`](sptrack) | Superpowers plan tracker column for Rex (⌥⌘S) | `sptrack --once` |

## Authoring conventions

`sptrack` is the one Bun exception: it is `#!/usr/bin/env bun` with no `#USAGE` block (it parses
arguments with `node:util` `parseArgs`) and keeps its modules in `src/sptrack/`.
Its modules come from [`package.json`](package.json), installed by `mise run -C config/bin deps` (and `mise bootstrap`).

Scripts in this directory use the [Usage CLI](https://usage.jdx.dev) specification with inline `#USAGE` annotations and native shebang:

```zsh
#!/usr/bin/env -S usage zsh
# shellcheck shell=bash disable=SC2154,SC2168

#USAGE version "0.1.0"
#USAGE about "One-line summary of tool"
#USAGE arg "<file>" help="Input file path"
#USAGE flag "-f --force" help="Force execution"
#USAGE example "xc-sample input.txt --force"

set -euo pipefail

FILE="${usage_file:-}"
FORCE="${usage_force:-false}"

# Command implementation
```

Tab completion comes from the same spec: `mise run zsh:completions:usage [script]` writes
`config/zsh/opt/completions/_<script>` with the spec embedded, so completing never runs the script. Rerun it after
editing a `#USAGE` block; `test/integration/bin/usage-completions.spec.ts` fails on a stale completion.

## sptrack

`sptrack` shows where a Superpowers plan stands in a side column beside an agent pane in Rex or Ghostty.

- **What drives the card:** The plan's step checkboxes (`- [ ]` / `- [x]`) drive progress, the current task, the stepper stage, and Done. When an SDD run log exists under `.superpowers/sdd/<plan>/progress.md`, it adds the running phase, Quiet, the final review status, and its own completed-task count beside the plan's count without ever overriding the plan's ticks. `sptrack` is read-only and never writes files.
- **Keys:** `o` opens the active plan at its current task heading in a new Rex split running `$VISUAL` / `$EDITOR` (when launched with `--block`), `⌥⌘S` toggles the column in Rex, and `q` or `Ctrl+C` quit. Mouse reporting is never enabled, so drag-to-select copies text normally.
- **Ticking rule:** Agents tick a task's steps (`- [x]`) in the plan file as each task completes; `sptrack` reads the working tree directly, so ticks appear as soon as the plan is saved.

## Tasks

Tasks defined in `config/bin/mise.toml`:

```sh
mise run deps     # Install the Bun modules config/bin's scripts need
mise run setup    # Ensure xc-fabric dependencies (fabric-ai, bat, fzf)
```
