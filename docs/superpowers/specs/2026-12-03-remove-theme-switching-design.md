# Remove theme switching — design

## Intent

`config/theme` holds five switchable themes, a TOML reader, a state link and two tasks, yet the owner runs one
combination: `tokyonight-storm` for every tool and `tokyonight-storm-custom` for eza's and ls's colours. Keep that
combination as fixed files in `config/dots/theme/` and remove the switching, its tasks and its docs.

## Scope

`config/theme` and what exists only for it. Code outside it changes only to point at the new folder.

## Goals

- `config/dots/theme/` holds the eight files in use, moved with `git mv` (history follows):
  from `tokyonight-storm`: `env.zsh`, `env.bash`, `theme.ghostty`, `zsh-patina.toml`, `lig.toml`;
  from `tokyonight-storm-custom`: `eza.sh`, `eza/`, `ls_colors`.
- `lig.toml` carries the owner's uncommitted edit (`complete_commands = true`, `accept = ["tab"]`,
  `accept_and_run = ["enter"]`), formatted by taplo.
- Shells, Ghostty, Lig, zsh-patina, bat and eza show exactly the colours they show today.
- No theme choice anywhere: no `[theme]` table, reader, state link, `current` link, unknown-theme warning or
  `zsh-patina restart` on a switch.

## Non-goals

- Renaming `DOTS_THEME_DIR` / `DOTS_EZA_DIR` (zsh-patina's config and `eza.sh` read them) or `rc.d/theme.zsh`.
- Changing any colour, Ghostty's other settings (its `theme = …` line stays), or anything outside the scope.
- An automatic cleanup of the old links on other machines.

## Anti-goals

- A test that pins colour values (memory: no tests pinning config values).
- A zsh started by a test or check on the owner's real `HISTFILE` (memory: protect the zsh history).
- A shell start that runs a process to find its colours.

## Approaches

1. **`git mv` the files in use, simplify the consumers, delete the rest (chosen).** History follows the files;
   only pointers change outside the scope.
2. Fresh copies into `config/dots/theme/`: loses the files' history.
3. Inline the colours into `env.zsh` and the tools' own configs: reaches outside `config/theme`, which the owner
   scoped out.

## The how, as decided

- **Layout:** `config/dots/theme/` (owner's pick), beside `config/dots/hotkeys.json`. `~/.config/dots` is already
  linked, so the folder reaches `~/.config/dots/theme`.
- **Delete:** everything else in `config/theme` (the other four themes, the unused files of the two above,
  `config.zsh`, `tasks.toml` with `theme:build`, `README.md`); `.mise/tasks/theme/icons.ts` (`theme:icons`); `vivid` from
  `config/homebrew/Brewfile`; `config/dots/config.toml` (it held only `[theme]`); the `"~/.config/theme"` entry in
  `config/mise/conf.d/dotfiles.toml`. Both tasks go (owner's pick): `eza/theme.yml` becomes hand-edited.
- **zsh (`config/zsh/opt/rc.d/theme.zsh`):** `theme::palette` keeps its name, place in `.zshrc` (before Zim, for p10k)
  and the generic exports at its top (`DIRSTACKSIZE`, `PAGER`, …, `unset EZA_COLORS …`). It exports
  `DOTS_THEME_DIR=${DOTS_THEME_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/dots/theme}` and `DOTS_EZA_DIR=$DOTS_THEME_DIR`,
  then sources `env.zsh` and `eza.sh` when readable; a missing folder (a bare container) exports nothing, as today.
  Everything about `config.zsh`, the link and the warning goes.
- **bash (`config/bash/bashrc`):** the same, with `env.bash`.
- **Ghostty and Lig:** the repo's `config/ghostty/auto` and `config/lig/config.toml` become links straight into
  `config/dots/theme` (relative, like today's), so `config-file = ?auto/theme.ghostty` keeps working.
- **zsh-patina:** `config/zsh-patina/config.toml` keeps `file:$DOTS_THEME_DIR/zsh-patina.toml`; its comment changes.
- **Tests:** `test/integration/bin/theme.spec.ts` and `test/integration/bootstrap/theme-env.spec.ts` give way to one
  spec that checks behaviour only: zsh and bash export `DOTS_THEME_DIR` pointing at a readable folder, `LS_COLORS`
  non-empty and `EZA_CONFIG_DIR` set; `config/ghostty/auto/theme.ghostty` and `config/lig/config.toml` resolve to files
  in `config/dots/theme`; no `config/theme` left. `lig.spec.ts` and `warn-highlight.spec.ts` stop naming
  `config/theme/themes` and use `config/dots/theme`.
- **Docs:** `docs/THEME.md` keeps its name (links stay): the switching parts go (themes list, `[theme]`, adding a
  theme, the tasks); the table of which file holds each tool's colours points at `config/dots/theme/`; its other
  sections stay. Also the README (intro, Quick reference "Shell: theme and completion" lines, docs list),
  `docs/GLOSSARY.md` (Theme, Current theme, Dots config), `AGENTS.md`'s THEME.md line, `config/lig/README.md`, and
  comments in `config/bat/bat.conf`, `config/zsh-patina/config.toml`, `config/zsh/tasks.toml`, `config/zsh/.zshrc`,
  `config/zsh/.p10k.zsh`. `docs/superpowers/` and `docs/blog/` keep their history.
- **This machine, once, after the change:** remove `~/.config/theme` and `~/.local/state/dots/theme`; restart
  `zsh-patina` once; check in a pty shell (throwaway `HISTFILE`) that the colours, Ghostty's include and Lig's config
  load.

## Left to the builder

- Which generic lines of `theme::palette` and of bash's block stay verbatim; wording of trimmed docs.
- `config/ghostty/auto/env.*`, `eza.sh`, `ls_colors`, `zsh-patina.toml` showed up in a grep through the `auto` link:
  confirm nothing else in `config/ghostty` depends on the link's other files.

## Done when

- `rg 'config/theme|theme/current|DOTS_THEMES_DIR|DOTS_THEME_LINK|DOTS_CONFIG|theme:build|theme:icons|vivid'` outside
  `docs/superpowers/`, `docs/blog/` and `.git` finds nothing.
- `mise run test:specs`, `hk check --all`, `mise doctor project`, `mise run zsh:verify` (syntax) pass.
- A new Ghostty tab looks as before: prompt colours, `ls`/`la` colours, bat, fzf, Lig's popup, zsh-patina.
