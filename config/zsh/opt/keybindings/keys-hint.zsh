#!/usr/bin/env zsh
# A reminder of the directory keys under an empty prompt, as dim rounded chips (docs/THEME.md, "Directory keys"):
#   ⌥← Back   ⌥↑ Up   ⌥↓ Into   ⌥→ Forward   ⌥z Jump
# Shown by Alt+/, and by holding Option alone for a second: Karabiner sends Alt+F19 then (config/karabiner/src/build.ts),
# since a terminal tells the shell nothing about Option on its own. Built from _dots_dir_keys (dir-navigation.zsh);
# colours from the theme's DOTS_HINT_*_STYLE (config/dots/theme/env.zsh).
#
# Ghost text: while it is up, zsh reads keys in the _dots_hint keymap, where every byte first takes the hint away and
# is then replayed in the normal keymap. No widget ever runs with the hint on the line, so none can paste it (→ and
# End accept an autosuggestion from the same place).

# Alt+/, then Alt+F19 and F19 (what Karabiner's held Option arrives as). Change the hidden key here and in build.ts.
typeset -ga _dots_keys_hint_seqs=('^[/' '^[[33;3~' '^[[33~')
typeset -g _dots_keys_hint_text=

_dots_keys_hint() {
  [[ -z $BUFFER ]] || return 0 # zsh-autosuggestions owns POSTDISPLAY on a non-empty line
  local key_style=${DOTS_HINT_KEY_STYLE:-fg=#737AA2,bg=#292E42}
  local cap_style=${DOTS_HINT_CAP_STYLE:-fg=#292E42}
  local label_style=${DOTS_HINT_LABEL_STYLE:-fg=#565F89}
  local text=$'\n  ' seq chip label widget
  local -a seen marks
  # Offsets in region_highlight's P form count from the start of PREDISPLAY.
  local -i base=$(( $#PREDISPLAY + $#BUFFER )) at
  for seq chip label widget in $_dots_dir_keys; do
    (( ${seen[(Ie)$chip]} )) && continue
    (( $#seen )) && text+='   '
    seen+=($chip)
    at=$(( base + $#text ))
    marks+=("P$at $(( at + 1 )) $cap_style,memo=dots-keys-hint")
    marks+=("P$(( at + 1 )) $(( at + 1 + $#chip )) $key_style,memo=dots-keys-hint")
    marks+=("P$(( at + 1 + $#chip )) $(( at + 2 + $#chip )) $cap_style,memo=dots-keys-hint")
    marks+=("P$(( at + 3 + $#chip )) $(( at + 3 + $#chip + $#label )) $label_style,memo=dots-keys-hint")
    text+=$''"$chip"$''" $label" # Nerd Font half-circles round the chip
  done
  _dots_keys_hint_text=$text
  POSTDISPLAY=$text
  region_highlight+=($marks)
  zle -K _dots_hint
  zle -R
}

# Take the hint off the screen (its text and its highlights only).
_dots_keys_hint_off() {
  [[ -n $_dots_keys_hint_text ]] || return 0
  region_highlight=(${region_highlight:#*memo=dots-keys-hint})
  [[ $POSTDISPLAY == $_dots_keys_hint_text ]] && POSTDISPLAY=
  _dots_keys_hint_text=
}

# Any key while the hint is up: hint off, normal keymap back, then the key again as if typed now.
_dots_keys_hint_dismiss() {
  _dots_keys_hint_off
  zle -K main
  zle -U -- "$KEYS"
}

# Before each redraw: a safety net for whatever bypasses the keymap (Ctrl-C's send-break), once another widget ran.
_dots_keys_hint_clear() {
  [[ $LASTWIDGET == _dots_keys_hint ]] && return 0
  _dots_keys_hint_off
}

zle -N _dots_keys_hint
zle -N _dots_keys_hint_dismiss
zle -N _dots_keys_hint_clear
autoload -Uz add-zle-hook-widget && add-zle-hook-widget line-pre-redraw _dots_keys_hint_clear

() {
  local seq
  for seq in $_dots_keys_hint_seqs; do
    bindkey -M emacs $seq _dots_keys_hint
    bindkey -M viins $seq _dots_keys_hint
  done
  # Every single byte, and nothing longer: see the note at the top.
  bindkey -N _dots_hint
  bindkey -M _dots_hint -R '^@-^?' _dots_keys_hint_dismiss
  bindkey -M _dots_hint -R $'\x80-\xff' _dots_keys_hint_dismiss
}
