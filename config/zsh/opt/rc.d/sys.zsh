#!/usr/bin/env zsh
# Host and session concerns: secrets, runtime dir, profiling, benchmarking, cleanup.
# Sourced by .zshrc, so interactive shells only. Defines one function per step, then runs the steps in the list at the
# bottom.
#DECLARES sys::secrets  sys::fix_xdg_runtime_dir  sys::bench

#ABOUT Load the API keys from gopass through fnox (~/.config/fnox), quietly: the hook reports nothing.
#ORDER Runs the hook once now: `fnox activate` only registers it for the next prompt, and shells that never draw
#      one (`zsh -ilc env` from an editor, `zsh -ic nvim` from a launcher) would get no keys. Never prompts: a locked
#      store leaves the keys unset rather than blocking every new shell.
sys::secrets() {
  _has_command fnox || return 0
  export FNOX_SHELL_OUTPUT=${FNOX_SHELL_OUTPUT:-none} FNOX_NON_INTERACTIVE=${FNOX_NON_INTERACTIVE:-1}
  eval "$(fnox activate zsh)"
  (( $+functions[_fnox_hook] )) && _fnox_hook
}

#ABOUT Ensure XDG_RUNTIME_DIR exists and is private (0700).
#ORDER Anywhere before first use. Uses zsh/stat, so no subprocess on the happy path.
sys::fix_xdg_runtime_dir() {
  emulate -L zsh
  local dir=${XDG_RUNTIME_DIR:-}
  [[ -n $dir ]] || return 0
  [[ -d $dir ]] || command mkdir -p $dir 2>/dev/null || return 0

  # zsh/stat replaces the previous `stat --version` / /bin/stat probing, which
  # never worked on macOS (/bin/stat does not exist; BSD stat has no --version)
  # and so silently left the directory world-readable.
  zmodload -F zsh/stat b:zstat 2>/dev/null || return 0
  # zstat accepts only ONE +element per call, so query mode and uid separately.
  local -a mode uid
  zstat -A mode +mode -- $dir 2>/dev/null || return 0
  zstat -A uid  +uid  -- $dir 2>/dev/null || return 0

  # 8#NNN is required: with a leading zero zsh reads 0777 as DECIMAL 777.
  # BSD chmod/chown reject the -- separator, and $dir is always absolute here.
  (( (mode[1] & 8#777) == 8#700 )) || command chmod 700 $dir 2>/dev/null
  (( uid[1] == UID ))              || command chown $UID $dir 2>/dev/null
  return 0
}

#ABOUT Measure shell startup and interactive latency. Survives sys::purge.
#USAGE sys::bench [--startup|--latency|--modules]   (default: all available)
sys::bench() {
  emulate -L zsh
  setopt local_options no_unset
  local mode=${1:---all}
  local zdot=${ZDOTDIR:-$HOME/.config/zsh}
  local zsh_bin=${commands[zsh]:-/bin/zsh}

  if [[ $mode == (--all|--modules) ]]; then
    print -P "%B== rc.d module load cost ==%b"
    local f; local -F start fork total=0
    local -i reps=20
    zmodload zsh/datetime
    # Each module is sourced in a subshell so it cannot disturb this one. The
    # fork itself costs more than the parse, so measure and subtract it.
    start=$EPOCHREALTIME
    repeat $reps; do ( : ); done
    fork=$(( ($EPOCHREALTIME - start) * 1000 / reps ))
    for f in $zdot/opt/rc.d/*.zsh(N); do
      start=$EPOCHREALTIME
      repeat $reps; do ( source $f ) >/dev/null 2>&1; done
      local -F ms=$(( ($EPOCHREALTIME - start) * 1000 / reps - fork ))
      (( ms < 0 )) && ms=0
      total+=$ms
      printf '  %-18s %6.3f ms\n' ${f:t} $ms
    done
    printf '  %-18s %6.3f ms  (fork overhead %.3f ms, excluded)\n' TOTAL $total $fork
  fi

  if [[ $mode == (--all|--startup) ]]; then
    if (( $+commands[hyperfine] )); then
      print -P "\n%B== startup across terminal contexts ==%b"
      hyperfine --warmup 5 --runs 20 --style basic \
        -n 'non-interactive'  "env ZDOTDIR=$zdot $zsh_bin -c exit" \
        -n 'plain'            "env -u TERM_PROGRAM ZDOTDIR=$zdot $zsh_bin -lic exit" \
        -n 'vscode'           "env TERM_PROGRAM=vscode ZDOTDIR=$zdot $zsh_bin -lic exit" \
        -n 'warp'             "env TERM_PROGRAM=WarpTerminal ZDOTDIR=$zdot $zsh_bin -lic exit" \
        2>&1 | command grep -E 'Benchmark|Time '
    else
      print -u2 "sys::bench: hyperfine not installed - skipping startup matrix"
    fi
  fi

  if [[ $mode == (--all|--latency) ]]; then
    local zb
    for zb in $zdot/opt/zsh-bench/zsh-bench ~/zsh-bench/zsh-bench ${commands[zsh-bench]:-}; do
      if [[ -x $zb ]]; then
        print -P "\n%B== user-visible latency (zsh-bench) ==%b"
        $zb -i 10 2>/dev/null | command grep -E 'lag_ms|has_git_prompt'
        return 0
      fi
    done
    print -u2 "sys::bench: zsh-bench not found - clone https://github.com/romkatv/zsh-bench"
  fi
}

sys::secrets                 # API keys from gopass through fnox
sys::fix_xdg_runtime_dir     # private XDG_RUNTIME_DIR

# A failed background skills restore (bootstrap task) is reported once, then forgotten. Only a shell whose
# stderr is a terminal reports it: `zsh -ic exit >/dev/null` (bootstrap) or an editor resolving the shell
# environment would otherwise consume the notice unseen.
() {
  local f="${XDG_STATE_HOME:-$HOME/.local/state}/dots/skills-restore.failed"
  [[ -t 2 && -s $f ]] || return 0
  print -u2 "dots: agent skills restore incomplete: $(<$f) (retry: mise run skills:restore)"
  rm -f -- "$f"
}
