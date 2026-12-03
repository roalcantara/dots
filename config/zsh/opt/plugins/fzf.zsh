#!/usr/bin/env zsh

# Settings for fzf's own widgets (Ctrl-T, Alt-C, Ctrl-R).
# Loaded after Zim's fzf module so these exports win.
# https://github.com/junegunn/fzf#settings

# Use eza for the FZF directory listing
export FZF_DEFAULT_COMMAND='eza --color=always --classify --group-directories-first --long --icons -a'
export FZF_DEFAULT_OPTS="
      --cycle
      --ansi
      --inline-info
      --keep-right
      --marker '✔'
      --pointer '▶'
      --margin 1,1
      --color dark
      $FZF_THEME_OPTS
      --prompt '❯ '
      --height=40%
      --tiebreak 'chunk'
      --bind 'tab:down,btab:up'"

# - [CTRL-T] $($FZF_CTRL_T_COMMAND) to get a list of files and directories and paste them onto the command-line
#  Preview file with bat (https://github.com/sharkdp/bat)
#  [CTRL /] Change preview window position
#  [CTRL Y] Copy command into clipboard
#  [CTRL E] Edit command in $EDITOR
export FZF_CTRL_T_COMMAND="fd
      --type file
      --ignore-case
      --color=always
      --hidden
      --follow
      --exclude .git"
export FZF_CTRL_T_OPTS="
      --walker-skip .git,node_modules,target
      --color header:bold
      --select-1 --exit-0 --marker ⇒
      --prompt 'Pick File or Directory ❯'
      --header '[^ y] copy command into clipboard'
      --preview 'if [[ -d {} ]]; then eza --group-directories-first --color=always -1F -- {}; else bat --color=always --line-range :500 -- {}; fi'
      --bind 'tab:down,btab:up'
      --bind 'ctrl-/:change-preview-window(down|hidden|)'
      --bind 'ctrl-e:execute(echo {+} | xargs -o '${EDITOR}' -)+abort'
      --bind 'ctrl-y:execute-silent(echo {+} | pbcopy)'"

# ALT-C	  cd into the selected directory
#     Print tree structure in the preview window
#     CTRL+Y  => copy path into clipboard
# https://github.com/junegunn/fzf?tab=readme-ov-file#fuzzy-completion-for-bash-and-zsh
# https://github.com/junegunn/fzf?tab=readme-ov-file#settings
export FZF_ALT_C_COMMAND='eza --color=always --classify --group-directories-first --long --icons -a'
export FZF_ALT_C_OPTS="
      --walker-skip .git,node_modules,target
      --color header:bold
      --select-1 --exit-0
      --prompt 'CD Directory ❯'
      --bind 'tab:down,btab:up'
      --bind 'ctrl-y:execute-silent(echo {+} | pbcopy)'
      --preview 'eza --color=always --classify --group-directories-first --binary --long --icons --header --modified --time-style=iso -a --git {}'
      --header '[^ Y] copy path into clipboard'"

# CTRL-R	  Paste the selected command from history into the command line
# https://github.com/junegunn/fzf?tab=readme-ov-file#fuzzy-completion-for-bash-and-zsh
# https://github.com/junegunn/fzf?tab=readme-ov-file#settings
# export FZF_CTRL_R_OPTS="
#       --prompt 'Selected command from history ❯ '
#       --header '[^ y] copy command into clipboard'
#       --preview '(highlight -O ansi -l {} 2> /dev/null || bat --color=always --line-range :50 {} 2> /dev/null || cat {} || tree -C {}) 2> /dev/null | head -200'
#       --bind 'tab:down,btab:up'
#       --bind 'ctrl-y:execute-silent(echo {+} | pbcopy)'"

# Zim's fzf module binds Tab (^I) to fzf-completion, which defaults to the ** trigger even
# with FZF_COMPLETION_TRIGGER unset and does not match Lig's *complete* widget guard.
# Restore zsh's own completion widget on Tab.
bindkey '^I' "${fzf_default_completion:-expand-or-complete}"
