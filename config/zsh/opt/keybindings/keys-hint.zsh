#!/usr/bin/env zsh
# A reminder of the directory keys: `⌥←↑↓→ z`, dimmed under an empty prompt, gone on the next key.
# Shown by Alt+/, and by holding Option alone for a second: Karabiner sends Alt+F19 then (config/karabiner/src/build.ts),
# since a terminal tells the shell nothing about Option on its own. Built from _dots_dir_keys (dir-navigation.zsh).

# Alt+/, then Alt+F19 and F19 (what Karabiner's held Option arrives as). Change the hidden key here and in build.ts.
typeset -ga _dots_keys_hint_seqs=('^[/' '^[[33;3~' '^[[33~')
typeset -g _dots_keys_hint_text=

_dots_keys_hint() {
  [[ -z $BUFFER ]] || return 0 # zsh-autosuggestions owns POSTDISPLAY on a non-empty line
  local text='⌥' seq chip label widget glyph prev=
  local -a seen
  for seq chip label widget in $_dots_dir_keys; do
    (( ${seen[(Ie)$chip]} )) && continue
    seen+=($chip)
    glyph=${chip#⌥}
    if [[ $glyph == [←↑↓→] && $prev == [←↑↓→] ]]; then
      text+=$glyph
    elif [[ -z $prev ]]; then
      text+=$glyph
    else
      text+=" $glyph"
    fi
    prev=$glyph
  done
  _dots_keys_hint_text=$'\n  '$text
  POSTDISPLAY=$_dots_keys_hint_text
  local start=$(( $#PREDISPLAY + $#BUFFER ))
  region_highlight+=("P$start $(( start + $#POSTDISPLAY )) fg=8,memo=dots-keys-hint")
  zle -R
}

# Before each redraw: once another widget has run, take the hint away again.
_dots_keys_hint_clear() {
  [[ $LASTWIDGET == _dots_keys_hint ]] && return 0
  [[ -n $_dots_keys_hint_text ]] || return 0
  region_highlight=(${region_highlight:#*memo=dots-keys-hint})
  [[ $POSTDISPLAY == $_dots_keys_hint_text ]] && POSTDISPLAY=
  _dots_keys_hint_text=
}

zle -N _dots_keys_hint
zle -N _dots_keys_hint_clear
autoload -Uz add-zle-hook-widget && add-zle-hook-widget line-pre-redraw _dots_keys_hint_clear

() {
  local seq
  for seq in $_dots_keys_hint_seqs; do
    bindkey -M emacs $seq _dots_keys_hint
    bindkey -M viins $seq _dots_keys_hint
  done
}
