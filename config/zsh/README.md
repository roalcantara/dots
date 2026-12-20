# Zsh configuration

Modular Zsh configuration powered by [Zimfw](https://github.com/zimfw/zimfw) and [Powerlevel10k](https://github.com/romkatv/powerlevel10k).

## Overview

The configuration is organized under `config/zsh/`:

```text
config/zsh/
├── .zshrc               # Entrypoint sourcing modules and aliases
├── .zshenv              # Environment variables sourced for all shells
├── .zprofile            # Login shells: PATH, Homebrew, Android SDK (ADR 0005)
├── .zlogin              # Post-login execution
├── .zimrc               # Zim module declarations
├── .p10k.zsh            # Powerlevel10k prompt configuration
└── opt/
    ├── rc.d/            # Modular lifecycle scripts (functions only)
    ├── plugins/         # Plugin setup and configurations
    ├── keybindings/     # Custom ZLE keymaps and fuzzy-finder widgets
    ├── completions/     # Autoloadable shell completion functions
    ├── zim/             # Our own Zim modules, declared in .zimrc (lazy-completion)
    └── aliases/         # Command shortcuts grouped by domain
```

## Lifecycle modules (`opt/rc.d/`)

Each file under `opt/rc.d/` defines isolated functions that `.zshrc` invokes in a controlled sequence:

| Script | Purpose | Declares |
| --- | --- | --- |
| `env.zsh` | Shell options, history, fpath/cdpath/manpath, editor configuration, and gum's log styling (PATH and Homebrew are in `.zprofile`) | `env::core`, `env::options`, `env::paths`, `env::editor`, `env::gum`, `_has_command` |
| `term.zsh` | Terminal detection (Ghostty, Warp, etc.), minimal terminal mode gates, and shell integration (Rex: the working directory over OSC 7) | `term::profile`, `term::prompt`, `_term_osc7` |
| `theme.zsh` | Sources `config/dots/theme/env.zsh` and `eza.sh` (see [`docs/THEME.md`](../../docs/THEME.md)) | `theme::palette` |
| `lig.zsh` | Sources Lig's cached integration (`mise run zsh:lig`): `lig::pre` first in `.zshrc`, `lig::post` last; no `lig` process at startup, except to rebuild the cache once after a Lig upgrade | `lig::pre`, `lig::post` |
| `zim.zsh` | Zim completion dump location and atomic caching for `zim-mise` | `zim::dumpfile`, `zim::mise_cache`, `zim::load`, `zim::overrides` |
| `sys.zsh` | Secrets loading from gopass through fnox, private runtime directory permissions, one-time error alerts, and startup benchmarks | `sys::secrets`, `sys::fix_xdg_runtime_dir`, `sys::bench` |

## Adding aliases and functions

- **Aliases:** Add short commands to domain files under `opt/aliases/` (e.g. `git.zsh`, `docker.zsh`, `util.zsh`).
- **Completions:** pick the first that applies, in this order:
  1. **A package manager installs one:** use it, and keep no copy in `opt/completions/`; `opt/completions/` comes before Homebrew's `site-functions` on `fpath`, so a stale copy would hide it.
  2. **The tool prints one** (`xc completion zsh`): add the command to the `lazy-completion` list in `.zimrc`, unless its packaged completion already works on the first Tab. It loads on the first Tab of each shell, so upgrades need nothing.
  3. **Neither:** place a completion script prefixed with an underscore in `opt/completions/` (e.g. `_mytool`).
- **Complex scripts:** Executable helpers and CLI tools belong in `config/bin/`, not inline shell functions, so subshells and non-interactive scripts can invoke them.

## Benchmarking startup

Run the built-in startup benchmark:

```sh
sys::bench --startup
```
