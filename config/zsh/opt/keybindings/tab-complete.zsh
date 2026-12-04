#!/usr/bin/env zsh
# Tab is Lig's: with its popup open, Lig takes Tab before zsh sees it (accept). When Tab reaches zsh (the popup closed,
# a blank line, or no Lig), it does nothing: no zsh completion menu. Ctrl-Space opens Lig's popup.
# Loaded after Zim's fzf module, which binds Tab to fzf-completion (the ** trigger): this binding replaces it.

# Not named *complete*: Lig's integration would take it for zsh's own menu and hide its popup.
_dots_tab_noop() { return 0 }
zle -N _dots_tab_noop
bindkey '^I' _dots_tab_noop

# Esc leaves zsh's menu, should another key open it, and puts the line back (Ctrl-G does the same).
zmodload -i zsh/complist
bindkey -M menuselect '^[' send-break
