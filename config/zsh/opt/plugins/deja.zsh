#!/usr/bin/env zsh
# deja: predictive ghost-text autosuggestions for zsh from its history (https://github.com/geo-fer/deja), loaded in
# place of zsh-autosuggestions when DOTS_SUGGEST=deja (experiment:
# docs/superpowers/specs/2026-12-20-deja-autosuggestions-experiment-design.md).
#
# Two phases, one file:
# - `keys`: .zimrc's deja zmodule sources this with `keys` just before deja's own plugin (deja.plugin.zsh), because
#   deja reads its key variables once, when it loads, and binds its defaults to any that are unset.
# - no argument: opt/plugins/init.zsh sources this last, after deja has loaded, for what must follow it.
# Tests load a sandbox's init file instead of the plugin (DOTS_DEJA_INIT, see below); the zmodule skips itself then.

# KEY MAP | deja's defaults collide with this setup's keys (https://github.com/geo-fer/deja#keys): an empty value
# leaves the key unbound, so Shift+←/→ stay the word jumps and Shift+↑ does not flip a setting every shell shares.
# Shift+Tab cycles deja's alternatives because Tab is Lig's; Ctrl+X is the toma/prefix key here, so the per-session
# toggle is the `deja on|off|toggle` function below instead.
_deja_keys() {
  export DEJA_CYCLE_KEY='^[[Z'
  export DEJA_TOGGLE_KEY=
  export DEJA_CYCLE_FUZZY_KEY=
  export DEJA_CYCLE_FUZZY_BACK_KEY=
  export DEJA_TOGGLE_EMPTY_KEY=
  # No suggestion once the line is longer than 20 characters: the cutoff zsh-autosuggestions had
  # (ZSH_AUTOSUGGEST_BUFFER_MAX_SIZE).
  export DEJA_BUFFER_MAX_SIZE=20
}

if [[ $1 == keys ]]; then
  _deja_keys
  unfunction _deja_keys
  return 0
fi

# Only with the switch on, the binary installed and a full terminal: .zimrc loads zsh-autosuggestions whenever this
# returns early (Warp, ZSH_MINIMAL_TERMINAL, gets neither), and deja's own init stands down if both load anyway.
if ! [[ $DOTS_SUGGEST == deja && -z $ZSH_MINIMAL_TERMINAL ]] || (( ! $+commands[deja] )); then
  unfunction _deja_keys
  return 0
fi

# Tests: DOTS_DEJA_INIT names a sandbox's init file (its own socket, database and binary wrapper). deja's plugin always
# sources ~/.local/share/deja/init.zsh, the owner's live deja, so the zmodule skips itself and this loads the sandbox's
# with the same keys first. Everywhere else the zmodule has already loaded deja.
if [[ -n $DOTS_DEJA_INIT ]]; then
  _deja_keys
  source $DOTS_DEJA_INIT
fi
unfunction _deja_keys
(( $+functions[_deja_toggle] )) || return 0

# deja skips commands matching HISTORY_IGNORE (zsh's own whole-line pattern, read each time it records a command), not
# zsh-history-filter's HISTORY_FILTER_EXCLUDE: quote each entry's glob characters, wrap it in *…* so it matches
# anywhere in the line (a secret inside a pipeline too), and join with |.
_deja_ignore=("${(@)${(@b)HISTORY_FILTER_EXCLUDE}/#/*}")
_deja_ignore=("${(@)_deja_ignore/%/*}")
export HISTORY_IGNORE="(${(j:|:)_deja_ignore})"
unset _deja_ignore

# The widgets deja's own lists miss here, appended after its init assigns them: a bracketed paste and the line
# editors clear the ghost, and vi's finds accept part of it, as zsh-autosuggestions did.
DEJA_CLEAR_WIDGETS+=(bracketed-paste push-line-or-edit up-line-or-search down-line-or-search)
DEJA_PARTIAL_ACCEPT_WIDGETS+=(vi-find-next-char vi-find-next-char-skip)
# deja's init already wrapped every widget with its own lists, and rebinds at a prompt only when the widget table
# changed: reset its count so the first prompt rebinds with the lists above even when nothing else adds a widget.
(( ${+_DEJA_BOUND_WIDGET_COUNT} )) && _DEJA_BOUND_WIDGET_COUNT=-1

# deja on|off|toggle: the per-session switch deja's own toggle widget flips (_DEJA_DISABLED, internal to deja's init);
# every other argument, like `deja --version` or `deja import`, reaches the binary.
deja() {
  case "$1" in
    on) unset _DEJA_DISABLED ;;
    off) typeset -g _DEJA_DISABLED=1 ;;
    toggle)
      if (( ${+_DEJA_DISABLED} )); then
        unset _DEJA_DISABLED
        print -r -- "deja: on"
      else
        typeset -g _DEJA_DISABLED=1
        print -r -- "deja: off"
      fi
      ;;
    *) command deja "$@" ;;
  esac
}
