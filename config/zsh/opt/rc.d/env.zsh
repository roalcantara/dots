#!/usr/bin/env zsh
# Shell environment: helpers, options, search paths, editor.
# Sourced by .zshrc, so interactive shells only. Defines one function per step, then runs the steps in the list at the
# bottom; scripts (`zsh -c`, `zsh file`) never see any of this.
#DECLARES env::core  env::options  env::paths  env::editor  env::gum  _has_command

# Predicate used by several modules. Defined at file scope so it is available
# as soon as this module loads, before any step runs.
# True only when every named command exists.
_has_command() {
  local _c
  for _c in "$@"; do
    command -v "$_c" >/dev/null 2>&1 || return 1
  done
  return 0
}

#ABOUT Identify the shell binary.
env::core() {
  # SHELL: the login shell programs start when they need one (vim's :!, git's pager hooks). Kept when already set.
  export SHELL=${SHELL:-"$(which zsh)"}
}

#ABOUT Set zsh shell options (globbing, history, completion, ZLE).
#ORDER Must NOT use `emulate -L zsh`: LOCAL_OPTIONS would revert these on return.
env::options() {
  # Each option links to its section of zshoptions(1): https://zsh.sourceforge.io/Doc/Release/Options.html
  # zim's environment module (https://github.com/zimfw/environment) sets more options when it loads, after this
  # function; zim::overrides (zim.zsh) wins over it where needed.

  # EXPANSION AND GLOBBING | https://zsh.sourceforge.io/Doc/Release/Options.html#Expansion-and-Globbing
  setopt bad_pattern       # A badly formed filename pattern is an error instead of being left as typed
  setopt brace_ccl         # Braces that are not a brace expansion become a character list: {a-c} -> a b c
  setopt numeric_glob_sort # Numeric filenames matched by a glob sort as numbers: file2 before file10
  # }

  # HISTORY | https://zsh.sourceforge.io/Doc/Release/Options.html#History
  # The history lives in XDG state (the Arch wiki's XDG guide location), outside the repo checkout ZDOTDIR points
  # into. Set here, not exported from .profile: an exported HISTFILE reaches bash, which would write plain lines into
  # zsh's extended-history file. Assigned outright so /etc/zshrc's ${ZDOTDIR:-$HOME}/.zsh_history never wins.
  # `typeset +x` first: a HISTFILE inherited from the environment (an old .profile exported one) stays exported when
  # reassigned. DOTS_HISTFILE points a throwaway shell (the test suite) at another file.
  typeset +x HISTFILE
  HISTFILE=${DOTS_HISTFILE:-${XDG_STATE_HOME:-$HOME/.local/state}/zsh/history}
  # Events kept in memory and in the file. /etc/zshrc sets 2000/1000 first; zim's environment module sets these same
  # values later, but a shell where zim fails to load would otherwise trim the file to 1000 events on exit.
  HISTSIZE=20000
  SAVEHIST=10000
  # Created on first use, so a shell that starts before `mise bootstrap` (a container, a fresh Mac) keeps its history.
  [[ -d ${HISTFILE:h} ]] || mkdir -p -m 700 ${HISTFILE:h}
  setopt bang_hist              # `!` starts csh-style history expansion: `!!` is the last command, `!git` the last git
  setopt extended_history       # The history file records each command's start time and duration (`: start:secs;cmd`)
  setopt inc_append_history     # Each command is appended to HISTFILE as soon as it is entered, not when the shell exits
  setopt hist_expire_dups_first # When the history is trimmed, events that have a duplicate go before unique ones
  setopt hist_ignore_all_dups   # A command that repeats an older one removes the older copy from the history list
  setopt hist_reduce_blanks     # Superfluous blanks are removed from each line before it is added to the history
  setopt hist_subst_pattern     # The :s and :& history modifiers match patterns instead of plain strings
  # Reads HISTFILE into this shell's history list now. Written when .zshenv set NO_RCS, under which zsh loaded nothing.
  [[ -r "$HISTFILE" ]] && fc -R "$HISTFILE"
  # On exit, rewrites HISTFILE from this shell's whole history list, on top of the incremental appends above.
  autoload -Uz add-zsh-hook
  zsh_history_save() {
    fc -W "$HISTFILE"
  }
  add-zsh-hook zshexit zsh_history_save
  # }

  # INPUT/OUTPUT | https://zsh.sourceforge.io/Doc/Release/Options.html#Input_002fOutput
  setopt hash_cmds   # Remember where each command was found, so the next run skips the PATH search
  setopt hash_dirs   # When a command is hashed, also hash its directory and every directory earlier in PATH
  setopt path_dirs   # Names with a slash are searched in PATH too: `X11/xinit` runs /usr/local/bin/X11/xinit
  setopt rc_quotes   # Inside single quotes, '' is a literal quote: 'Henry''s Garage'
  setopt short_loops # Short forms of for, repeat, select, if and function: `for f in *; print $f`

  # }

  # PROMPTING | https://zsh.sourceforge.io/Doc/Release/Options.html#Prompting
  setopt transient_rprompt # The right prompt is removed from a line once it is accepted, so copied scrollback is clean

  # SCRIPTS AND FUNCTIONS | https://zsh.sourceforge.io/Doc/Release/Options.html#Scripts-and-Functions
  setopt alias_func_def    # `name() {…}` may define a function even when `name` is also an alias (normally an error)
  setopt bsd_echo          # echo ignores backslash escapes unless given -e, like BSD echo(1); print is unaffected
  setopt sh_file_expansion # ~ expansion runs before parameter and brace expansion, as in sh; so `~$USER` stays literal
  setopt typeset_silent    # typeset on an existing parameter with no value does not print it (use -p to print)
  # }

  # JOB CONTROL | https://zsh.sourceforge.io/Doc/Release/Options.html#Job-Control
  setopt auto_resume # A one-word command that names a stopped or background job resumes it: `vim` brings vim back
  # }

  # ZLE | https://zsh.sourceforge.io/Doc/Release/Options.html#Zle
  setopt combining_chars # The terminal draws combining characters (e + U+0301 = é) in one cell, so the cursor stays put
  setopt no_beep         # The line editor never beeps on an error
  setopt no_flow_control # ^S and ^Q are not start/stop flow control in the editor, so they are free for key bindings
  # }

  # COMPLETION | https://zsh.sourceforge.io/Doc/Release/Options.html#Completion-4 {
  setopt auto_list        # An ambiguous completion lists the choices at once
  setopt auto_menu        # A second Tab in a row starts menu completion
  setopt auto_param_keys  # After a completed parameter name, typing `}` or `:` removes the space completion added
  setopt auto_param_slash # A completed parameter that names a directory gets a trailing slash instead of a space
  setopt complete_in_word # Completion works from the cursor in both directions instead of jumping to the word's end
  setopt glob_dots        # Globs match dotfiles without a leading `.` in the pattern
  setopt list_ambiguous   # When completion can insert an unambiguous prefix, it does so without listing first
  # }

  # NO_COLOR (https://no-color.org) turns colour off in every tool that honours it; a parent that exported it would
  # leave this shell's theme without colour.
  unset NO_COLOR
  # }

  # COMPLETION STYLES | zshcompsys(1): https://zsh.sourceforge.io/Doc/Release/Completion-System.html#Completion-System-Configuration {
  # zim's completion module and zim::overrides (zim.zsh) set more styles later; theirs win where both set one.
  zstyle ':completion:*' auto-description 'specify: %d'                                                        # Describe options that have no description from their argument
  zstyle ':completion:*' completer _expand _complete _correct _approximate _expand_alias _extensions _match    # Try in order: expand, complete, correct typos, approximate, expand aliases, by extension, by pattern
  zstyle ':completion:*' format 'Completing %d'                                                                # Heading above each group of matches
  zstyle ':completion:*' group-name ''                                                                         # Group matches by tag (files, commands, …) under their own heading
  zstyle ':completion:*' list-prompt '%S%M matches%s'                                                          # Prompt shown when a list is longer than the screen
  zstyle ':completion:*' select-prompt %SScrolling active: current selection at %p%s                           # Prompt shown while scrolling a menu selection
  zstyle ':completion:*' use-compctl false                                                                     # Ignore old compctl definitions
  zstyle ':completion:*' complete yes                                                                          # The _expand completer also completes, not only expands
  zstyle ':completion:*' case-sensitive no                                                                     # Matching ignores case
  zstyle ':completion:*' file-sort name                                                                        # Files are listed by name
  zstyle ':completion:*' accept-exact '*(N)'                                                                   # An exact match is accepted even when longer matches exist
  zstyle ':completion:*' accept-exact-dirs 'yes'                                                               # Path components that name an existing directory are taken as typed
  zstyle ':completion:*' special-dirs yes                                                                      # `.` and `..` are offered as directories
  zstyle ':completion:*' list-suffixes yes                                                                     # A partly typed path lists the possible completions of every ambiguous component
  zstyle ':completion:*' strip-comments yes                                                                    # Comments in option descriptions are removed from the list
  zstyle ':completion:*' list-dirs-first yes                                                                   # Directories are listed before other files
  zstyle ':completion:*' preserve-prefix '//[^/]##/'                                                           # A leading //server/ (network path) is kept as typed
  zstyle ':completion:*' use-cache on                                                                          # Completers that support it cache slow results (packages, hosts)
  zstyle ':completion:*' cache-path "$ZSH_COMPCACHE"                                                           # Where that cache lives (from .profile)
  zstyle ':completion::complete:*' rehash yes                                                                  # Re-scan PATH before completing commands, so new installs show up
  zstyle ':completion::complete:*' gain-privileges 1                                                           # Completing after sudo/doas may run the helper with privileges
  zstyle ':completion:*:functions' ignored-patterns '_*'                                                       # Completion functions (`_git`, …) are not offered as commands
  zstyle ':completion:*:match:*' original only                                                                 # The _match completer offers the typed word's matches only
  zstyle ':completion:*:*:cd:*' tag-order local-directories named-directories directory-stack path-directories # cd offers local dirs first, then named dirs, the stack, then cdpath
  zstyle ':completion:*:-tilde-:*' group-order 'named-directories' 'path-directories' 'users' 'expand'         # After ~: named dirs, then cdpath dirs, then users
  # kill completes this user's processes, with their CPU use, and colours the PIDs.
  zstyle ':completion:*:kill:*' command 'ps -u $LOGNAME -o pid,%cpu,tty,cputime,cmd'
  zstyle ':completion:*:*:kill:*:processes' list-colors '=(#b) #([0-9]#)*=0=01;31'
  zstyle ':completion:*:*:*:*:processes' command 'ps -u $LOGNAME -o pid,user,comm -w'                                      # Other commands that complete processes list this user's
  zstyle -e ':completion:*:approximate:*' max-errors 'reply=($((($#PREFIX+$#SUFFIX)/3>7?7:($#PREFIX+$#SUFFIX)/3))numeric)' # _approximate allows one typo per three typed characters, at most seven
}

#ABOUT Populate fpath, cdpath and manpath; tidy PATH repeats. PATH is built in .zprofile, for login shells; others inherit it.
env::paths() {
  # PATH repeats an installer's line in .zprofile left (see .zlogin), removed keeping .zprofile's order. Here, in login
  # shells, because mise prepends its tools later in .zshrc; .zlogin does it for non-interactive login shells.
  [[ -o login ]] && path=(${(Oa)${(u)${(Oa)path}}})
  # fpath (FPATH): where autoloaded functions and completions are searched; zim's own functions first.
  declare -gaU fpath=($ZIM_HOME/functions $fpath)
  # cdpath (CDPATH): directories `cd name` also looks in, so `cd zsh` works from anywhere.
  declare -gaU cdpath=($HOME $XDG_CONFIG_HOME $ZDOTDIR $cdpath)
  # manpath (MANPATH): exported so man and its children see the same list.
  export -a manpath=($manpath)
}

#ABOUT Select EDITOR/VISUAL/GIT_EDITOR, the vim aliases and the vi keymap.
env::editor() {
  # Neovim when installed, else vim, else vi. Every variable keeps a value the parent already exported.
  if _has_command nvim; then
    # Omarchy's session exports EDITOR="omarchy-launch-editor --inline", which opens its own default editor (plain
    # unless set) and puts a `--` before every argument. The shell wants Neovim, so drop the wrapper and any
    # variable a parent shell derived from it.
    local var
    for var in EDITOR VISUAL SUDO_EDITOR GIT_EDITOR LAUNCH_EDITOR; do
      [[ ${(P)var} == omarchy-launch-editor* ]] && unset $var
    done
    export EDITOR=${EDITOR:-"$(command -v nvim)"}
    export VIM_PATH=${VIM_PATH:-$XDG_CONFIG_HOME/nvim}      # Neovim's config folder
    export MYVIMRC=${MYVIMRC:-$VIM_PATH/init.lua}           # Its init file, as :echo $MYVIMRC shows it
    export NVIM_LOG_FILE=${NVIM_LOG_FILE:-$XDG_CACHE_HOME/nvim/.nvimlog} # Its log, kept in the cache
    alias vim=nvim
    alias vi=nvim
  else
    export EDITOR=${EDITOR:-"$(command -v vim || command -v vi)"}
    alias vi=vim
  fi
  export VISUAL=${VISUAL:-$EDITOR}                            # Full-screen editor that programs prefer over EDITOR
  export SUDO_EDITOR=${SUDO_EDITOR:-$EDITOR}                  # Editor `sudoedit` opens
  # git's commit-message editor: a vim starts in insert mode; any other editor or wrapper gets $EDITOR as it is.
  if [[ -z $GIT_EDITOR ]]; then
    case ${${EDITOR%% *}:t} in
      nvim | vim | vi) export GIT_EDITOR="$EDITOR -c 'startinsert'" ;;
      *) export GIT_EDITOR=$EDITOR ;;
    esac
  fi
  export LAUNCH_EDITOR=${LAUNCH_EDITOR:-$EDITOR}              # Editor that dev servers open on an error (launch-editor)
  # Line editor in vi mode (viins), which opt/keybindings binds to. zsh would infer it from a "vi" in EDITOR, but only
  # when zle loads, and /etc/zshrc's bindkey calls load it before this function runs: say it, don't infer it.
  bindkey -v
}

#ABOUT Export gum's log styling (GUM_LOG_*): the level, time, prefix, message, key, value and separator colours.
#ORDER After env::editor.
env::gum() {
  # `gum log` reads these for each part of a log line; an empty background is transparent.
  export GUM_LOG_LEVEL_FOREGROUND="#1E1E2E"     # level badge text
  export GUM_LOG_LEVEL_BACKGROUND="#CBA6F7"     # level badge fill
  export GUM_LOG_TIME_FOREGROUND="#585B70"      # timestamp
  export GUM_LOG_TIME_BACKGROUND=""
  export GUM_LOG_PREFIX_FOREGROUND="#1E1E2E"    # prefix badge text
  export GUM_LOG_PREFIX_BACKGROUND="#89B4FA"    # prefix badge fill
  export GUM_LOG_MESSAGE_FOREGROUND="#CDD6F4"   # message
  export GUM_LOG_MESSAGE_BACKGROUND=""
  export GUM_LOG_KEY_FOREGROUND="#94E2D5"       # key of a key=value pair
  export GUM_LOG_KEY_BACKGROUND=""
  export GUM_LOG_VALUE_FOREGROUND="#FAB387"     # value of a key=value pair
  export GUM_LOG_VALUE_BACKGROUND=""
  export GUM_LOG_SEPARATOR_FOREGROUND="#45475A" # the `=` between them
  export GUM_LOG_SEPARATOR_BACKGROUND=""
}

env::core                    # SHELL
env::options                 # options, history, completion styles
env::paths                   # fpath, cdpath, manpath
env::editor                  # EDITOR, VISUAL, GIT_EDITOR, vim aliases, vi keymap
env::gum                     # GUM_LOG_* styling
