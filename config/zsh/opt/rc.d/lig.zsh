#!/usr/bin/env zsh
# Lig, the completion popup (docs/THEME.md): sources its cached zsh integration, written by `mise run zsh:lig`.
# Loaded by .zshrc; defines functions only — nothing runs at load time. No lig process starts here, except once after
# a lig upgrade, to rebuild the cache (lig::_rebuild).
#DECLARES lig::pre  lig::post

# True when the cached block $1 (pre or post) can be sourced: lig is installed, not disabled, the block exists, and
# the cache came from this lig binary (${lig:A} resolves the Homebrew link without a process).
lig::_fresh() {
  local cache=${DOTS_LIG_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/dots/lig} from lig=${commands[lig]-} dir
  # lig::pre runs before env.zsh puts Homebrew on PATH, and terminals such as Ghostty start zsh with only the system
  # folders: look in Homebrew's bin as well.
  if [[ -z $lig ]]; then
    for dir in ${=DOTS_LIG_DIRS:-/opt/homebrew/bin /home/linuxbrew/.linuxbrew/bin}; do
      [[ -x $dir/lig ]] && { lig=$dir/lig; break }
    done
  fi
  [[ -z ${LIG_DISABLE-} && -n $lig && -r $cache/$1.zsh && -r $cache/bin ]] || return 1
  read -r from < $cache/bin
  [[ $from == ${lig:A} ]] && return 0
  # Another lig made the cache (brew upgrade): rebuild it from this one, as `mise run zsh:lig` does, so no upgrade
  # path needs a step to remember. Only this first shell after an upgrade runs lig. Each file goes in whole (write,
  # then rename), so tabs reopening together never source half a block.
  lig::_rebuild $cache $lig && return 0
  # The rebuild failed: start without the popup rather than source stale code, and say how to fix it, once per
  # shell (LIG_DISABLE also keeps lig::post and child shells out).
  print -u2 -r -- "lig: upgraded; run \`mise run zsh:lig\` (this shell starts without the popup)"
  export LIG_DISABLE=1
  return 1
}

# Write Lig's zsh blocks into cache $1 from lig binary $2, then record the binary; on any failure, leave the cache as
# it was (the temporary files go).
lig::_rebuild() {
  local cache=$1 lig=$2 block
  for block in pre post; do
    # Empty output counts as a failure: empty blocks would mean no popup, and no message.
    $lig init zsh $block > $cache/$block.zsh.$$ 2>/dev/null && [[ -s $cache/$block.zsh.$$ ]] \
      || { command rm -f $cache/{pre,post}.zsh.$$; return 1 }
  done
  print -r -- ${lig:A} > $cache/bin.$$ || { command rm -f $cache/{pre,post}.zsh.$$ $cache/bin.$$; return 1 }
  command mv -f $cache/pre.zsh.$$ $cache/pre.zsh && command mv -f $cache/post.zsh.$$ $cache/post.zsh && command mv -f $cache/bin.$$ $cache/bin
}

#ABOUT Restart this interactive shell inside Lig's PTY (Lig's own guards skip scripts, `zsh -c` and non-terminals).
#ORDER First in .zshrc, before p10k's instant prompt: the block execs `lig shell`, which starts zsh again.
lig::pre() {
  # `zsh -ic 'cmd'` and `zsh -i file` from a terminal pass Lig's own guards (interactive, a terminal), but the exec
  # would start a fresh shell and drop the command or script: leave them alone.
  [[ -z ${ZSH_EXECUTION_STRING-} && -z ${ZSH_SCRIPT-} ]] || return 0
  lig::_fresh pre && source ${DOTS_LIG_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/dots/lig}/pre.zsh
  return 0
}

#ABOUT Connect zle to Lig's popup: report the line, accept insertions, answer completion queries.
#ORDER Last in .zshrc, after every other zle widget and hook.
lig::post() {
  lig::_fresh post && source ${DOTS_LIG_CACHE:-${XDG_CACHE_HOME:-$HOME/.cache}/dots/lig}/post.zsh
  return 0
}
