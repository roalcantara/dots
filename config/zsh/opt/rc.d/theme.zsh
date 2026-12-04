#!/usr/bin/env zsh
# Shell theme: sources the fixed theme files in config/dots/theme (env.zsh and eza.sh).
# Loaded by .zshrc; no process runs, and a missing folder leaves tools on their own colours.
#DECLARES theme::palette

#ABOUT Export the shell theme's values (BAT_THEME, FZF_THEME_OPTS, LS_COLORS, …) from config/dots/theme.
#ORDER Before ZIM: powerlevel10k reads the DOTS_P10K_* colours at load.
theme::palette() {
  export DIRSTACKSIZE=${DIRSTACKSIZE:-100}
  export PAGER=${PAGER:-"less -FREXi"}
  export BROWSER=${BROWSER:-"open"}
  export MANROFFOPT=${MANROFFOPT:-"-c"}
  export CLICOLOR=${CLICOLOR:-1}

  # eza prefers EZA_COLORS (and the legacy EXA_COLORS) to eza/theme.yml, and the pre-theme palette
  # exported these: apps started before the change still pass them on. The theme owns these colours.
  unset EZA_COLORS EXA_COLORS LSCOLORS

  # An inherited DOTS_THEME_DIR is kept only while its folder is there: a shell started before the theme moved passes
  # on a dead path. No theme folder at all (a bare container, say): export nothing, each tool keeps its own colours.
  local dir=${XDG_CONFIG_HOME:-$HOME/.config}/dots/theme
  [[ -n $DOTS_THEME_DIR && -r $DOTS_THEME_DIR/env.zsh ]] && dir=$DOTS_THEME_DIR
  if [[ -r $dir/env.zsh ]]; then
    export DOTS_THEME_DIR=$dir DOTS_EZA_DIR=$dir
    # A shell without the folder pointed zsh-patina at /dev/null (below); this one has a theme to give it.
    [[ $ZSH_PATINA_CONFIG_PATH == /dev/null ]] && unset ZSH_PATINA_CONFIG_PATH
    source "$dir/env.zsh"
    [[ -r $dir/eza.sh ]] && source "$dir/eza.sh"
  else
    unset DOTS_THEME_DIR DOTS_EZA_DIR
    # zsh-patina's config.toml expands $DOTS_THEME_DIR and errors without it: run on its built-in defaults instead.
    export ZSH_PATINA_CONFIG_PATH=${ZSH_PATINA_CONFIG_PATH:-/dev/null}
  fi
  return 0
}

theme::palette
