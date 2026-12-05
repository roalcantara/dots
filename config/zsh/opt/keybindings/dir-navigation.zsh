#!/usr/bin/env zsh
# Directory keys (docs/THEME.md, "Directory keys"). Alt+←/→/↑ come from Oh My Zsh's dirhistory (.zimrc); this file
# binds Alt+↓ and Alt+z, and gives Alt+b/Alt+f back to the word jumps, which dirhistory takes in Ghostty.
# No widget here is named *complete*, *expand* or *history*: Lig reads those names to hide its popup.

# One row per key: sequence, the glyph keys-hint.zsh shows, widget. The hint reads this table in this order.
typeset -ga _dots_dir_keys=(
  '^[[1;3D' '←' dirhistory_zle_dirhistory_back
  '^[[1;3A' '↑' dirhistory_zle_dirhistory_up
  '^[[1;3B' '↓' _dots_dir_down
  '^[[1;3C' '→' dirhistory_zle_dirhistory_future
  '^[z'     'z' _dots_dir_jump
)

# Redraw the prompt for the new directory without running the line: precmd hooks (p10k, Lig) refresh what they show.
_dots_dir_redraw() {
  local hook
  for hook in precmd $precmd_functions; do
    (( $+functions[$hook] )) && $hook
  done
  zle reset-prompt
}

# ⌥↓ Into a subdirectory (hidden ones too): straight in when there is only one, otherwise picked with fzf.
_dots_dir_down() {
  local -a dirs=(*(N/D))
  (( $#dirs )) || return 0
  local dir
  dir=$(print -rl -- $dirs | fzf --select-1 --exit-0 --height=40% --prompt='↓ ' \
    --preview 'eza --color=always --classify --group-directories-first --icons -a {}' --preview-window='right:45%')
  [[ -n $dir ]] && cd -- $dir
  _dots_dir_redraw
}

# ⌥z zoxide's interactive picker (`cdi`, as zoxide is initialised with --cmd cd). The typed line is kept.
_dots_dir_jump() {
  cdi <$TTY
  _dots_dir_redraw
}

# `.` Zim's double-dot-expand (zim::input in opt/rc.d/zim.zsh) turns `..` + `.` into `../..` after `/` and quotes too,
# which breaks `go test ./...`. This one expands only a `..` that starts the line or follows a space. Its name must
# stay *expand*: Lig hides its popup after such a widget, so `..` + Enter reaches AUTO_CD instead of a command name.
_dots_dot_expand() {
  if [[ $LBUFFER == (|*[[:space:]]).. && -z $RBUFFER ]]; then
    LBUFFER+=/..
  else
    LBUFFER+=.
  fi
}

zle -N _dots_dot_expand
zle -N _dots_dir_down
zle -N _dots_dir_jump

() {
  local seq glyph widget
  for seq glyph widget in $_dots_dir_keys; do
    (( $+widgets[$widget] )) || continue # dirhistory is absent in a minimal shell
    bindkey -M emacs $seq $widget
    bindkey -M viins $seq $widget
  done
  bindkey -M emacs . _dots_dot_expand
  bindkey -M viins . _dots_dot_expand
  # dirhistory binds these to back/forward when TERM_PROGRAM is ghostty or Apple_Terminal.
  bindkey -M emacs '^[b' backward-word
  bindkey -M emacs '^[f' forward-word
  bindkey -M viins '^[b' backward-word
  bindkey -M viins '^[f' forward-word
}
