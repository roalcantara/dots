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

# Option held (not Alt+/): a watcher clears the hint when Option is let go, and nothing is sent to the terminal.
# One osascript asks macOS for Option's state (NSEvent.modifierFlags, bit 19) every 50 ms and prints `up` once it is
# released, or after 30 s. zsh hears that on a file descriptor (zle -F). No osascript (Linux): the next key clears it.
typeset -g _dots_keys_hint_fd= _dots_keys_hint_pid=
typeset -g _dots_keys_hint_jxa='ObjC.import("AppKit"); var n = 0;
while (($.NSEvent.modifierFlags & (1 << 19)) && n < 600) { delay(0.05); n++ } "up"'
zmodload -F zsh/system p:sysparams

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
  _dots_keys_hint_watch
  zle -R
}

_dots_keys_hint_watch() {
  [[ -z $_dots_keys_hint_fd && $KEYS != $'\e/' ]] || return 0
  (( $+commands[osascript] )) || return 0
  # The subshell prints its pid first, so a clear can stop it (and its osascript, via the trap).
  exec {_dots_keys_hint_fd}< <(
    trap 'kill $! 2>/dev/null; exit 0' TERM
    print -r -- $sysparams[pid]
    osascript -l JavaScript -e "$_dots_keys_hint_jxa" &
    wait $!
  )
  read -r -u $_dots_keys_hint_fd _dots_keys_hint_pid
  zle -F -w $_dots_keys_hint_fd _dots_keys_hint_released
}

_dots_keys_hint_unwatch() {
  [[ -n $_dots_keys_hint_fd ]] || return 0
  zle -F $_dots_keys_hint_fd 2>/dev/null
  exec {_dots_keys_hint_fd}<&-
  [[ -n $_dots_keys_hint_pid ]] && kill $_dots_keys_hint_pid 2>/dev/null
  _dots_keys_hint_fd= _dots_keys_hint_pid=
}

# Option let go: the watcher's descriptor became readable (or closed). zsh puts back the hint's keymap after a
# descriptor handler, whatever it selects, so the next key leaves it: _dots_keys_hint_dismiss replays that key.
_dots_keys_hint_released() {
  _dots_keys_hint_off
  zle -R
}

# Take the hint off the screen (its text and its highlights only).
_dots_keys_hint_off() {
  _dots_keys_hint_unwatch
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
zle -N _dots_keys_hint_released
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
