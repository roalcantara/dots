#!/usr/bin/env zsh
# Tab when Lig's popup is closed, or without Lig: zsh's own menu (menu yes select, opt/rc.d/zim.zsh), made safe.
# Loaded after Zim's fzf module, which binds Tab to fzf-completion (the ** trigger): this binding replaces it.

# On a blank line, do nothing: zsh would list every command on PATH. Ctrl-Space shows Lig's command names instead.
# Named *complete* so Lig's integration hides its popup while zsh's menu is up.
_dots_tab_complete() {
  [[ -z ${BUFFER//[[:space:]]/} ]] && return 0
  zle complete-word
}
zle -N _dots_tab_complete
bindkey '^I' _dots_tab_complete

# Esc leaves zsh's menu and puts the line back as it was (Ctrl-G does the same).
zmodload -i zsh/complist
bindkey -M menuselect '^[' send-break
