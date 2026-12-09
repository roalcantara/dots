# Lig

`config.toml` links to [`config/dots/theme/lig.toml`](../dots/theme/lig.toml); the guide is
[`docs/THEME.md`](../../docs/THEME.md).

## Specs

`specs/` holds user specs, which replace Lig's built-in spec for the same command (they are not merged).

- `brew.json` is Lig's built-in brew spec (`lig specs new brew`) plus one `bundle` entry, because the built-in spec
  has no `brew bundle`. That entry loads `brew-bundle.json` (`"loadSpec": "brew-bundle"`).
- `brew-bundle.json` lists `brew bundle`'s subcommands and flags, taken from Homebrew's generated fish completion
  (`$(brew --repository)/completions/fish/brew.fish`), which has each subcommand's own flags.
- `rex.json` is generated: `mise run lig:spec rex` reads every `rex … --help` page
  ([`.mise/tasks/lig/spec.ts`](../../.mise/tasks/lig/spec.ts)) and writes the whole command tree, with aliases, options
  and global options. `lig specs new rex --from-help` reads only the top page, and only its first group of commands.
  Rerun it after a Rex upgrade, then `lig specs check rex`. The task works for other commands whose help has cobra's
  layout (`mise run lig:spec <command>`).

After a Lig upgrade, `lig specs new brew --force` refreshes `brew.json`; add the `bundle` entry back. Check the
files with `lig specs check`.
