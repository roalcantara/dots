#!/usr/bin/env zsh
# ZIM lifecycle: what it needs beforehand, and what must outrank it afterwards.
# Sourced by .zshrc, so interactive shells only. Defines one function per step, then runs the steps in the list at the
# bottom.
#DECLARES zim::dumpfile  zim::input  zim::foreign  zim::mise_cache  zim::load  zim::overrides  term::prompt
#         sys::profiling  sys::purge

#ABOUT Tell ZIM where to write the completion dump.
#ORDER Before ZIM sources init.zsh.
zim::dumpfile() {
  # Read at runtime by ZIM's completion module, so it must be set here and
  # not in .zimrc (which only executes when ZIM rebuilds init.zsh).
  zstyle ':zim:completion' dumpfile "${zdumpfile:-${XDG_CACHE_HOME:-$HOME/.cache}/zsh/compcache/.zcompdump}"
}

#ABOUT Type every `.` through ZIM's double-dot-expand widget, so `..` + Enter changes directory.
#ORDER Before zim::load: ZIM's input module reads the style when init.zsh is sourced.
zim::input() {
  # Lig hides its popup after a widget named *expand*. With plain self-insert, Lig fuzzy-matched `..` against
  # command names (binhex5.34.pl, …) and Enter ran the first one; now Enter reaches zsh and AUTO_CD.
  # The widget also turns a leading `...` into `../..`, and only at the start of a word, so `a...b` is left alone.
  zstyle ':zim:input' double-dot-expand yes
}

#ABOUT True when ZIM_HOME belongs to another HOME: a shell started with a temporary HOME but the owner's environment.
#ORDER Before zim::mise_cache and zim::load, which both skip such a shell.
zim::foreign() {
  # ZIM_HOME comes from ~/.profile, so a shell started with HOME=$(mktemp -d) inherits the owner's. Its caches would
  # bake this shell's PATH (the temp HOME's shims, /npm, /cargo/bin) into every later terminal, and zim-mise rewrites
  # its cache on its own whenever mise is newer: the only safe move is to leave ZIM alone. The shell starts plain.
  [[ -n $ZIM_HOME && ${ZIM_HOME:A}/ != ${HOME:A}/* ]]
}

#ABOUT Refresh zim-mise's cached activate script and completions atomically.
#ORDER Before zim::load: zim-mise then finds both files fresh and skips its own write.
zim::mise_cache() {
  # zim-mise regenerates these whenever the mise binary is newer than them,
  # by truncating and rewriting in place (`>|`), then zcompiles the script.
  # Shells that start together right after `mise self-update` (Ghostty
  # restoring its tabs) write over each other and leave a spliced,
  # unparseable script behind. Writing to a per-shell temp file and renaming
  # it makes every update all-or-nothing; this function writes first, so
  # zim-mise finds both files fresh. It also rewrites a script that froze a
  # PATH or calls a mise other than this one (install's download keeps its
  # older release date), and drops zim-mise's .zwc on every rewrite. It keeps
  # zim-mise's "Regenerated completions" notice off the console, which would
  # otherwise trip p10k's instant-prompt warning.
  # Steady-state cost: two stat comparisons and one small file read, no fork.
  [[ -z "$MSYSTEM" ]] || return 0  # zim-mise patches the script itself there
  zim::foreign && return 0
  local mise=${commands[mise]} dir=$ZIM_HOME/modules/zim-mise
  [[ -n $mise && -d $dir ]] || return 0

  local act=$dir/mise-activate.zsh comp=$dir/functions/_mise first= script=
  # zim-mise writes the file itself when zimfw installs it, frozen line included: rewrite one that starts with it.
  [[ -r $act ]] && { read -r first < $act; script=$(<$act); }
  # The script calls mise by path. install swaps Homebrew's mise for a downloaded one that keeps its release date,
  # older than the cache, so the mtime alone kept hooks calling the deleted one: rewrite a cache naming another mise.
  if [[ ! -e $act || $act -ot $mise || $first == export\ (PATH|__MISE_ORIG_PATH)=* ||
    ( $script != *"$mise"* && $script != *"${mise:A}"* ) ]]; then
    # `mise activate zsh` begins with the PATH it ran with, frozen: `export __MISE_ORIG_PATH='…'` (no mise state
    # inherited, as here) or `export PATH='…'`. Dropped: cached, it would give every later shell this one's PATH (a thin
    # one, a temp HOME's, a container build's) instead of the PATH .zprofile built or the shell inherited. The script's
    # own fallback then sets __MISE_ORIG_PATH from each shell's PATH, and mise's hook adds its tools to it. mise's
    # inherited state is unset so the hooks it writes do not depend on this shell's parent.
    # No zcompile, and drop zim-mise's: it compiles the frozen script it regenerates, and zsh compares the .zwc's
    # mtime in whole seconds, so a rewrite in the same second (terminals starting together) kept loading it.
    # pipefail: a failing `mise activate` keeps the old cache instead of a half-written one.
    (setopt pipefail; unset -m '__MISE_*'; $mise activate zsh 2>/dev/null | command grep -Ev "^export (PATH|__MISE_ORIG_PATH)=") >|$act.$$ \
      && command mv -f $act.$$ $act && command rm -f $act.zwc
    command rm -f $act.$$
  fi
  if [[ ! -e $comp || $comp -ot $mise ]]; then
    command mkdir -p ${comp:h}
    $mise complete --shell zsh >|$comp.$$ 2>/dev/null && command mv -f $comp.$$ $comp
    command rm -f $comp.$$
  fi
  return 0
}

#ABOUT Re-assert settings that ZIM's modules would otherwise win.
#ORDER After ZIM. Must NOT use `emulate -L zsh`: it sets options globally.
zim::overrides() {
  # ZIM's modules set options and completion styles as they load. Anything
  # we want to outrank them must run here, after init.zsh. Keep this block
  # as the single place where ZIM defaults are overridden.

  # mise re-runs `mise hook-env` on EVERY prompt (measured 8.3ms steady-state).
  # Its chpwd hook already covers directory changes, which is what actually
  # invalidates the environment in practice, so drop the precmd hook and keep
  # chpwd. This preserves the env vars mise exports (GOROOT, GOBIN, per-project
  # [env] such as LUA_PATH) that `mise activate --shims` would NOT set.
  # Trade-off: editing a mise config without changing directory needs a manual
  # refresh -> use `mise-refresh`.
  if (( ${+functions[_mise_hook_precmd]} )); then
    autoload -Uz add-zsh-hook
    add-zsh-hook -d precmd _mise_hook_precmd
    mise-refresh() { _mise_hook --force }
  fi

  # ZIM's environment module sets NO_CLOBBER. It breaks `>` over an existing
  # file for every script and tool that assumes zsh's default, including
  # Claude Code. Scripts wanting protection opt in with `set -o noclobber`.
  setopt CLOBBER

  # Set once here; .zshenv previously set the same option three times.
  setopt no_mail_warning

  # Completion styles and ZIM overrides: zsh's navigable menu is the fallback
  # when Lig's popup is closed or Lig is not running, and the descriptions
  # format names its groups.
  zstyle ':completion:*' menu yes select
  zstyle ':completion:*:descriptions' format '[%d]'
  # Here, not in env.zsh: theme.zsh exports LS_COLORS after env::options runs.
  zstyle ':completion:*' list-colors ${(s.:.)LS_COLORS}
  zstyle ':completion:*' squeeze-slashes no
  zstyle ':completion:*' matcher-list '' 'm:{a-zA-Z}={A-Za-z}' 'r:|[._-]=* r:|=*' 'l:|=* r:|=*'

  # the prompt module sets this to 1; we want the right prompt flush to the edge.
  export ZLE_RPROMPT_INDENT=0

  # Terminals that draw their own prompt get a plain one. PROMPT is
  # deliberately NOT exported: the prompt module assigns a command substitution
  # into it, which would then leak into every child process.
  if [[ -n "$ZSH_MINIMAL_TERMINAL" ]]; then
    setopt prompt_subst
    PROMPT='❯ '
    RPROMPT=''
    PS1="$PROMPT"
  fi
}

#ABOUT Bootstrap zimfw and source the generated init.zsh.
#ORDER After zim::dumpfile, before zim::overrides.
zim::load() {
  local zdot=${ZDOTDIR:-$HOME/.config/zsh}
  [[ -e $zdot/.zimrc ]] || return 0
  zim::foreign && return 0

  # This function runs after .zshrc's instant-prompt preamble, so anything it
  # writes to the console makes p10k warn about "console output during zsh
  # initialization" on the next start. Neither step below is silent when it
  # actually runs: wget reports download failures, and `zimfw init` prints
  # clone/build progress whenever .zimrc gained a module. Both are rare, both
  # are uninteresting when they succeed -- so their output goes to a log, and
  # only a real failure is allowed to reach the terminal.
  local zlog=$zdot/tmp/zim-bootstrap.log

  if [[ ! -e $ZIM_HOME/zimfw.zsh ]]; then
    command mkdir -p $ZIM_HOME ${zlog:h}
    # >| overrides NO_CLOBBER: zim::overrides has not run yet to turn it off.
    # curl first: macOS ships curl but not wget (a fresh Mac failed here); Linux has curl from the apt list.
    local zurl=https://github.com/zimfw/zimfw/releases/latest/download/zimfw.zsh
    if ! { if (( $+commands[curl] )); then command curl -fsSL -o $ZIM_HOME/zimfw.zsh $zurl
           else command wget -q -O $ZIM_HOME/zimfw.zsh $zurl; fi } >|$zlog 2>&1; then
      print -u2 "zim::load: could not download zimfw.zsh - see $zlog"
      return 1
    fi
  fi
  if [[ ! $ZIM_HOME/init.zsh -nt $zdot/.zimrc ]]; then
    command mkdir -p ${zlog:h}
    if ! source $ZIM_HOME/zimfw.zsh init -q >|$zlog 2>&1; then
      print -u2 "zim::load: zimfw init failed - see $zlog"
      return 1
    fi
  fi
  [[ -f $ZIM_HOME/init.zsh ]] && source $ZIM_HOME/init.zsh
  return 0
}

#ABOUT Load the powerlevel10k configuration (.p10k.zsh, written by `p10k configure`).
#ORDER After ZIM, which sources the theme.
term::prompt() {
  [[ ! -f ${ZDOTDIR:-$HOME/.config/zsh}/.p10k.zsh ]] || source ${ZDOTDIR:-$HOME/.config/zsh}/.p10k.zsh
}

#ABOUT Finish a zprof/xtrace profiling run. No-op unless z_prof or z_trace is set.
sys::profiling() {
  # .zshenv started the run (zmodload zsh/zprof, and for z_trace an xtrace log on fd 2); this ends it and prints or
  # saves the report.
  if [[ -n "$z_prof" ]]; then
    if [[ -n "$z_trace" ]]; then
      unsetopt XTRACE
      exec 2>&3 3>&-
      zprof >$ZDOTDIR/tmp/benchmark.$$.prof.log
    else
      zprof
    fi
    zmodload -u zsh/zprof
  elif [[ -n "$z_trace" ]]; then
    unsetopt XTRACE
  fi
}

#ABOUT Drop the one-shot setup functions once startup is complete.
#ORDER Last. Keeps _has_command, mise-refresh and sys::bench, which stay useful interactively.
sys::purge() {
  local -a keep=(sys::bench)
  local f
  for f in ${(k)functions[(I)(env|theme|term|zim|sys)::*]}; do
    (( ${keep[(Ie)$f]} )) && continue
    unfunction $f 2>/dev/null
  done
  # This unfunctions sys::purge itself, which is safe while it runs. The
  # explicit `return 0` matters: .zshrc's final status becomes the shell's,
  # so a failing last command makes `zsh -ic cmd` exit non-zero.
  return 0
}

zim::dumpfile                # where ZIM writes .zcompdump
zim::input                   # Lig-safe `..` (double-dot-expand)
zim::mise_cache              # refresh zim-mise caches atomically (concurrent-start safe)
zim::load                    # bootstrap zimfw and source its generated init.zsh
zim::overrides               # settings that must outrank ZIM's modules
term::prompt                 # powerlevel10k configuration
sys::profiling               # zprof teardown (no-op unless z_prof is set)
sys::purge                   # drop the one-shot setup functions
