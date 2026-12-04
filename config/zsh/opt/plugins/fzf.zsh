#!/usr/bin/env zsh

# Settings for fzf's own widgets (Ctrl-T, Ctrl-R) and every fzf. Alt-C is opt/keybindings/fzf_alt_c_command.zsh's.
# Loaded after Zim's fzf module so these exports win; the file lists fzf reads (FZF_DEFAULT_COMMAND, FZF_ALT_C_COMMAND)
# stay the module's: plain paths from bfs, fd or rg.
# https://github.com/junegunn/fzf#settings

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

# CTRL-T  paste the picked files onto the line. Ctrl-/ moves the preview, Ctrl-Y copies, Ctrl-E opens in $EDITOR.
# One line: fzf runs it with `sh -c`, where a newline would start a new command.
export FZF_CTRL_T_COMMAND='fd --type file --ignore-case --color=always --hidden --follow --exclude .git'
# The preview fzf-tab had: a folder as `la` lists it ($DOTS_LA_CMD, opt/aliases/ls.zsh), a text file (any encoding but
# binary) in bat, anything else as `file` names it. Double quotes only, as it sits in single quotes below; fzf quotes {}.
_dots_fzf_preview_path="f={}; if [ -d \"\$f\" ]; then ${DOTS_LA_CMD:-ls -la} \"\$f\";
  elif [ -f \"\$f\" ] && [ \"\$(file -b --mime-encoding \"\$f\" 2>/dev/null)\" != binary ]; then
    bat --style=numbers,changes --color=always --line-range :300 \"\$f\" 2>/dev/null || file -b \"\$f\";
  else file -b \"\$f\"; fi"
export FZF_CTRL_T_OPTS="
      --walker-skip .git,node_modules,target
      --color header:bold
      --select-1 --exit-0 --marker ⇒
      --prompt 'Files ❯ '
      --header '[^ y] copy into clipboard'
      --preview '${_dots_fzf_preview_path}'
      --bind 'tab:down,btab:up'
      --bind 'ctrl-/:change-preview-window(down|hidden|)'
      --bind 'ctrl-e:execute(echo {+} | xargs -o \"\$EDITOR\" -)+abort'
      --bind 'ctrl-y:execute-silent(echo {+} | pbcopy)'"
unset _dots_fzf_preview_path

# CTRL-R  paste a command from history onto the line. Newest first under the prompt, without history numbers; the
# preview shows the whole command, coloured and wrapped; Ctrl-Y copies it.
export FZF_CTRL_R_OPTS="
      --layout=reverse
      --color header:bold
      --prompt 'History ❯ '
      --header '[^ y] copy into clipboard'
      --with-nth 2..
      --preview 'echo {2..} | bat --language=zsh --style=plain --color=always'
      --preview-window 'down:3:wrap'
      --bind 'ctrl-y:execute-silent(echo -n {2..} | pbcopy)+abort'"

# Zim's fzf module binds Tab (^I) to fzf-completion, which defaults to the ** trigger even
# with FZF_COMPLETION_TRIGGER unset and does not match Lig's *complete* widget guard.
# Restore zsh's own completion widget on Tab.
bindkey '^I' "${fzf_default_completion:-expand-or-complete}"
