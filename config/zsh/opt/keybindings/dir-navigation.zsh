#!/usr/bin/env zsh
# Directory keys (docs/THEME.md, "Directory keys"). Alt+←/→/↑ run Oh My Zsh's dirhistory widgets (.zimrc); this file
# binds every key in the table below, including Alt+↓ and Alt+z.
# No widget here is named *complete*, *expand* or *history*: Lig reads those names to hide its popup.

# One row per key sequence: sequence, the chip and label keys-hint.zsh shows, widget. The hint shows each chip once,
# in this order. Ghostty and Rex send Option+←/→ as ^[b/^[f (the bytes of Alt+b/Alt+f), VS Code as ^[[1;3D/C, so
# both forms are bound: Alt+b/Alt+f walk the folder history too, and the word jumps stay on Ctrl/Shift+←/→.
typeset -ga _dots_dir_keys=(
  '^[[1;3D' '⌥←' Back    dirhistory_zle_dirhistory_back
  '^[b'     '⌥←' Back    dirhistory_zle_dirhistory_back
  '^[[1;3A' '⌥↑' Up      dirhistory_zle_dirhistory_up
  '^[[1;3B' '⌥↓' Into    _dots_dir_down
  '^[[1;3C' '⌥→' Forward dirhistory_zle_dirhistory_future
  '^[f'     '⌥→' Forward dirhistory_zle_dirhistory_future
  '^[z'     '⌥z' Jump    _dots_dir_jump
)

# Redraw the prompt for the new directory without running the line: precmd hooks (p10k, Lig) refresh what they show.
_dots_dir_redraw() {
  local hook
  for hook in precmd $precmd_functions; do
    (( $+functions[$hook] )) && $hook
  done
  zle reset-prompt
}

# ⌥↓ Into one of the folders directly here (hidden ones too), listed by eza with its icons and colours, no preview:
# straight in when there is only one, otherwise picked with fzf. Plain names when eza is missing.
_dots_dir_down() {
  local -a dirs=(*(N/D))
  (( $#dirs )) || return 0
  local line
  if (( $+commands[eza] )); then
    # The `.` matters: in a widget stdin is not a terminal, and eza then lists the paths read from it (none).
    line=$(command eza --only-dirs -1 -a --no-quotes --icons=always --color=always . |
      fzf --ansi --select-1 --exit-0 --no-preview --height=40% --prompt='↓ ')
    line=${line//$'\e'\[[0-9;]#m/} # drop the colours
    line=${line#* }                # and the icon before the name
  else
    line=$(print -rl -- $dirs | fzf --select-1 --exit-0 --no-preview --height=40% --prompt='↓ ')
  fi
  [[ -n $line && -d $line ]] && cd -- $line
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
  local seq chip label widget
  for seq chip label widget in $_dots_dir_keys; do
    (( $+widgets[$widget] )) || continue # dirhistory missing (zimfw not yet installed)
    bindkey -M emacs $seq $widget
    bindkey -M viins $seq $widget
  done
  bindkey -M emacs . _dots_dot_expand
  bindkey -M viins . _dots_dot_expand
}
