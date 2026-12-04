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

  # No theme folder (a bare container, say): export nothing and keep each tool's own colours.
  DOTS_THEME_DIR=${DOTS_THEME_DIR:-${XDG_CONFIG_HOME:-$HOME/.config}/dots/theme}
  if [[ -r "$DOTS_THEME_DIR/env.zsh" ]]; then
    export DOTS_THEME_DIR DOTS_EZA_DIR="$DOTS_THEME_DIR"
    source "$DOTS_THEME_DIR/env.zsh"
    [[ -r "$DOTS_EZA_DIR/eza.sh" ]] && source "$DOTS_EZA_DIR/eza.sh"
  else
    unset DOTS_THEME_DIR
    # zsh-patina's config.toml expands $DOTS_THEME_DIR; without a theme folder let it keep its built-in default.
    export ZSH_PATINA_CONFIG_PATH=${ZSH_PATINA_CONFIG_PATH:-/dev/null}
  fi
  return 0
}

theme::palette
