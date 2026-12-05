---
title: Shell theme
description: Fixed Tokyo Night Storm colours for the shell-side tools, in config/dots/theme/
---

# Shell theme

> Last reviewed: 2026-12-03

Every shell-side tool takes its colours from the fixed theme in [`config/dots/theme/`](../config/dots/theme/):
Tokyo Night Storm ([folke/tokyonight.nvim](https://github.com/folke/tokyonight.nvim)) with hand-edited `ls_colors`
and `eza` palettes.

## Theme folder

[`config/dots/theme/`](../config/dots/theme/) holds one small file per tool (reached via `~/.config/dots/theme`):

| File | Read by |
| --- | --- |
| `theme.ghostty` | Ghostty, through its `config-file = ?auto/theme.ghostty` include (`config/ghostty/auto` → `../dots/theme`) |
| `env.zsh` | zsh, at startup (`config/zsh/opt/rc.d/theme.zsh`) |
| `env.bash` | bash, at startup (`config/bash/bashrc`) |
| `ls_colors` | zsh and bash (`LS_COLORS`), through `eza.sh` (hand-edited) |
| `eza.sh` | zsh and bash: `EZA_CONFIG_DIR`, `EZA_COLORS` and `LS_COLORS` |
| `eza/theme.yml` | eza, through `EZA_CONFIG_DIR` (hand-edited, with [nvim-web-devicons](https://github.com/nvim-tree/nvim-web-devicons) icon colours) |
| `zsh-patina.toml` | zsh-patina, through `theme = "file:$DOTS_THEME_DIR/zsh-patina.toml"` |
| `lig.toml` | Lig, as its whole config (`config/lig/config.toml` → `../dots/theme/lig.toml`) |

At startup, `config/zsh/opt/rc.d/theme.zsh` (and the `THEME` block in `config/bash/bashrc`) exports
`DOTS_THEME_DIR` and `DOTS_EZA_DIR` pointing at `${XDG_CONFIG_HOME:-$HOME/.config}/dots/theme`, then sources
`env.zsh` (or `env.bash`) and `eza.sh`. No subprocess runs. An inherited `DOTS_THEME_DIR` wins only while its folder
exists, so a stale path from an older parent falls back to the default. Without the folder (a bare container, say),
the shells export no colours and leave each tool on its own; zsh also exports `ZSH_PATINA_CONFIG_PATH=/dev/null`, so
zsh-patina runs on its built-in defaults instead of failing on the unset `$DOTS_THEME_DIR`.

The `zsh-patina` CLI expands `$DOTS_THEME_DIR` from `config/zsh-patina/config.toml`, so run
`zsh-patina list-themes` or `zsh-patina check` from zsh (or set `DOTS_THEME_DIR` first), and run
`zsh-patina restart` after editing `zsh-patina.toml`. Custom bat themes live in
[`config/bat/themes/`](../config/bat/themes/) (Apache-2.0); bootstrap runs `bat cache --build`.

## What reads the theme

| Tool | File | How |
| --- | --- | --- |
| bat | `env.zsh`, `env.bash` | `BAT_THEME` |
| delta | `env.zsh` | `BAT_THEME` (its own `syntax-theme` is gone) |
| fzf | `env.zsh` | `FZF_THEME_OPTS` |
| zsh-autosuggestions | `env.zsh` | `ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE` |
| eza (and `la`) | `eza.sh`, `eza/theme.yml` | `EZA_CONFIG_DIR` → `eza/theme.yml`, plus `EZA_COLORS` |
| zsh and bash listings | `ls_colors` | `LS_COLORS`, sourced by `eza.sh` |
| mise | `env.zsh`, `env.bash` | `MISE_COLOR_THEME` |
| glow | `env.zsh`, `env.bash` | `GLOW_STYLE` |
| zsh-patina | `zsh-patina.toml` | `theme = "file:$DOTS_THEME_DIR/zsh-patina.toml"` |
| powerlevel10k | `env.zsh` | `DOTS_P10K_*` |
| Ghostty | `theme.ghostty` | its `config-file = ?auto/theme.ghostty` include |
| Lig | `lig.toml` | [`config/lig/config.toml`](../config/lig/config.toml) links to `config/dots/theme/lig.toml`; open tabs recolour live |

## Tab menus

Completions pop up under the cursor as you type, from [Lig](https://github.com/KevenGoncalves/lig): Fig's specs for
about 800 commands, and zsh's own completion for the rest (`completers = ["shell"]`, so `xc` comes from `_xc` and
the `config/bin` scripts from their usage completions). Specs in [`config/lig/specs`](../config/lig/specs) replace a
built-in one: `brew.json` adds `brew bundle`, which Fig's brew spec lacks ([`config/lig/README.md`](../config/lig/README.md)).

- `Tab` and `Enter` accept the highlighted candidate; `Down`/`Ctrl-N` and `Shift-Tab`/`Up`/`Ctrl-P` move through
  the list; `Esc` closes the popup; `Ctrl-Space` opens and closes it (including on command names).
- `config/zsh/opt/rc.d/lig.zsh` sources Lig's integration from a cache (`mise run zsh:lig`, run by bootstrap): no
  `lig` process at startup. After `brew upgrade lig` the first shell rebuilds the cache from the new binary; only if
  that fails does it start without the popup and say to rerun the task. Shells already open keep the old blocks
  until closed (Rex keeps its sessions across `Cmd-Q`: `rex server stop` ends them).
- Dot files show without typing the dot first, and on `cd` one `Enter` picks a folder and goes into it.
- Lig's history (`Ctrl-R`) and its online package search are off. Lig keeps every command but those typed with a
  leading space, past `HISTORY_FILTER_EXCLUDE`, so fzf keeps `Ctrl-R`, and also `Ctrl-T` and `Alt-C`: Lig has no
  search through subfolders.
- `LIG_DISABLE=1 zsh` starts a shell without Lig; scripts, `zsh -c` and the Docker images never enter it.

`Tab` is Lig's alone. With the popup open, Lig takes it (accept); when it reaches zsh (the popup closed, a blank
line, or Lig not running) it does nothing, so zsh's own completion menu never opens from `Tab`:
`config/zsh/opt/keybindings/tab-complete.zsh` binds it to a no-op, replacing the `**` completion Zim's fzf module
binds. `Ctrl-Space` or typing brings Lig's popup back. Lig has no previews.

`file-list all` is gone from `config/zsh/opt/rc.d/env.zsh`, so file candidates stay one row per name instead of
`ls -l` lines.

## Directory keys

| Keys | What they do |
| --- | --- |
| `..` + `Enter` | Up one level (zsh's `AUTO_CD`); a third dot makes it `../..` |
| `⌥↑` | Up to the parent folder |
| `⌥←` / `⌥→` | Back and forward through the folders visited ([dirhistory](https://github.com/ohmyzsh/ohmyzsh/tree/master/plugins/dirhistory)) |
| `⌥↓` | Into one of the folders directly here: straight in when there is one, otherwise an `eza` list in fzf |
| `⌥z` | zoxide's picker (`cdi`; `cd` itself is zoxide's) |
| Hold `⌥` 1 s, or `Alt-/` | The keys as dim chips under an empty prompt: `⌥← Back ⌥↑ Up ⌥↓ Into ⌥→ Forward ⌥z Jump` |

- Every `.` is typed by `_dots_dot_expand` (`dir-navigation.zsh`). Lig hides its popup after a widget named
  `*expand*`, so `..` is no longer matched against command names (`binhex5.34.pl`…) and run by `Enter`. The `../..`
  expansion only happens to a `..` that starts the line or follows a space, so `go test ./...` and `git diff a...b`
  stay as typed. Backspace on `../..` gives `..` back (Zim's `double-dot-contract`, from `zim::input` in
  `config/zsh/opt/rc.d/zim.zsh`).
- Ghostty and Rex send `⌥←`/`⌥→` as `^[b`/`^[f`, the same bytes as `Alt-b`/`Alt-f`, and VS Code as `^[[1;3D`/`^[[1;3C`.
  `config/zsh/opt/keybindings/dir-navigation.zsh` binds both to the folder history, so `Alt-b`/`Alt-f` move through
  folders too; the word jumps are `Ctrl-←`/`Ctrl-→` and `Shift-←`/`Shift-→`. The same file holds the key table that
  the hint is drawn from.
- The hint (`keys-hint.zsh`) is ghost text: while it is up, every key first takes it away and is then replayed, so no
  key (`→`, `End`) can paste it into the line. Its colours are the theme's `DOTS_HINT_KEY_STYLE`,
  `DOTS_HINT_CAP_STYLE` and `DOTS_HINT_LABEL_STYLE` (`config/dots/theme/env.zsh`). The chips' rounded ends are Nerd Font
  glyphs.
- A terminal tells zsh nothing about `⌥` on its own, so Karabiner sends `Alt-F19` when `⌥` is held alone for a second
  in Ghostty, Rex or VS Code (`optionHoldRule` in `config/karabiner/src/build.ts`). zsh then starts one `osascript`
  that asks macOS whether `⌥` is still down, every 50 ms. When you let go, the hint goes, and nothing is sent on
  release. `Alt-/` shows the hint without a watcher, and it goes on the next key. Karabiner's rule only knows the app,
  not what runs in it: anything other than this zsh at a prompt (bash, a REPL, an ssh session) gets that `Alt-F19`
  too, and may type it as text.
- Checking a terminal: `command cat -v`, then the keys. `⌥↑` should print `^[[1;3A`, `⌥←` `^[b` or `^[[1;3D`, and a held
  `⌥` `^[[33;3~`. In VS Code this needs `terminal.integrated.macOptionIsMeta`, and in Ghostty `macos-option-as-alt`;
  both are set.

## Risky commands

While you type, `rm -rf`, `sudo rm`, `git push --force`, `git reset --hard`, `git clean -f`, `chmod -R 777`,
`dd of=/dev/…` and `mkfs` paint the command and its flags in the theme's `DOTS_WARN_STYLE` (red background,
crust text, bold) over zsh-patina's own colours — `rm -rf` is cued in `rm -rf build/`, the path is not, and for
`dd` the span ends at the `of=/dev/…` argument. For `sudo rm` the cue covers `rm` alone, so `sudo` keeps its usual
colour. The cue leaves `rm x`, `rm -f x` and a name that merely mentions a command (`cat rm-rf-notes.txt`) alone.

This is a `line-pre-redraw` hook (`config/zsh/opt/plugins/warn-highlight.zsh`) registered after zsh-patina. Option
(a) from the spec — zsh-syntax-highlighting's pattern highlighter — is not available here: zsh-patina is the
highlighter and zsh-syntax-highlighting is not loaded, so the pattern highlighter would have meant a second
highlighting engine. zsh-patina removes only its own `memo=zsh_patina` regions, so the warning entry layers on top.

The community recipe for this cue is zsh-syntax-highlighting's pattern highlighter,
`ZSH_HIGHLIGHT_PATTERNS+=('rm -rf *' 'fg=white,bold,bg=red')`; Prezto's example is `'rm*-rf*'` in the same style.
Both paint the whole match, operands included, so the narrower span here is a deliberate improvement rather than a
divergence: a pattern cannot tell `rm -rf build/` from `rm -rf` alone, and a literal glob cannot follow `-r -f`,
`sudo rm` or a command after `;`. zsh-patina offers no pattern API of its own
([README](https://github.com/michel-kraemer/zsh-patina)); issue
[#95](https://github.com/michel-kraemer/zsh-patina/issues/95) documents that a `line-pre-redraw` hook registered
after it wins on overlap, which is how this hook layers. Zsh 5.10 adds `layer=NN` to `region_highlight` for explicit
precedence; once the images and Homebrew carry it, the hook can stop relying on load order.

## Safety net

`rm` in an interactive shell is [gomi](https://gomi.dev): files move to a trash you can restore from instead of
being unlinked. `config/zsh/opt/aliases/safety.zsh` and `config/bash/bashrc` alias it only when `gomi` is on
`PATH`; scripts, `zsh -c` and `bash -c` keep the real `rm`, and `\rm` or `command rm` deletes immediately.

```sh
rm notes.md              # moves notes.md to the trash
gomi --restore           # pick a trashed file and put it back
gomi --dry-run=table --prune=30d   # what --prune=30d would remove
```

On macOS and on Linux gomi uses the freedesktop trash: `$XDG_DATA_HOME/Trash` (`~/.local/share/Trash` by default),
the file under `files/` and its original path and deletion time under `info/`. On macOS it does not use `~/.Trash`.
Nothing empties the trash on a schedule; `gomi --prune=<duration>` does, and `--dry-run` shows the list first.
