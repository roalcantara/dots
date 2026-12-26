#!/usr/bin/env bash
# Verification harness for the ZSH/ZIM restructure.
# Design: commit 5363d1a (docs/superpowers/specs/2026-09-17-zsh-zim-restructure-design.md, in git history only).
set -euo pipefail

# The zsh on PATH (Homebrew's on macOS, the system's on Linux) unless ZSH_BIN names another.
ZSH_BIN="${ZSH_BIN:-$(command -v zsh || true)}"
if [[ -z $ZSH_BIN || ! -x $ZSH_BIN ]]; then
  echo "zsh-verify: no zsh found; install it or set ZSH_BIN" >&2
  exit 1
fi
OUT="${ZSH_VERIFY_DIR:-${TMPDIR:-/tmp}/zsh-verify}"
# DOTS_ZDOTDIR compares another config (a worktree's config/zsh); DOTS_ZIM_HOME gives it its own zim home, under $HOME
# (zim::foreign skips one outside it), so a run never rebuilds the live one.
ZDOT="${DOTS_ZDOTDIR:-$HOME/.config/zsh}"
if [[ $ZDOT != "$HOME/.config/zsh" && -z ${DOTS_ZIM_HOME:-} ]]; then
  echo "zsh-verify: DOTS_ZDOTDIR=$ZDOT needs DOTS_ZIM_HOME (a zim home under \$HOME), or the run rebuilds the live zim" >&2
  exit 2
fi
ZIM_ENV=()
[[ -n ${DOTS_ZIM_HOME:-} ]] && ZIM_ENV=("ZIM_HOME=$DOTS_ZIM_HOME")
# Every shell it starts writes a throwaway history (env::options reads DOTS_HISTFILE), never the owner's. A fixed path
# under OUT, so the HIST line of the dump is the same in the baseline and in every parity run.
ZIM_ENV+=("DOTS_HISTFILE=$OUT/history")
# The autosuggestion engine, set outright: .profile defaults every shell to deja, and deja keeps its database and
# daemon under the real $HOME. deja runs only with a sandbox's init file (DOTS_DEJA_INIT); otherwise zsh-autosuggestions.
if [[ -n ${DOTS_DEJA_INIT:-} ]]; then
  ZIM_ENV+=("DOTS_SUGGEST=${DOTS_SUGGEST:-deja}")
else
  [[ ${DOTS_SUGGEST:-} == deja ]] \
                                  && echo "zsh-verify: no DOTS_DEJA_INIT (a sandbox's init.zsh): running zsh-autosuggestions, not the live deja" >&2
  ZIM_ENV+=("DOTS_SUGGEST=autosuggestions")
fi
[[ -n ${DOTS_DEJA_INIT:-} ]] && ZIM_ENV+=("DOTS_DEJA_INIT=$DOTS_DEJA_INIT")
# Interactive shells get the full dump; the shells apps and scripts start get the environment only. *-inherit start
# with the PATH launchd gives GUI apps, the rest with none.
MODES=(lic ic lc c lc-inherit c-inherit)
INHERIT_PATH=/usr/bin:/bin:/usr/sbin:/sbin

dump_script()
              {
  cat << 'EOF'
{
  echo "### DUMP"
  echo "### OPTIONS";     setopt | sort
  echo "### ENV";         export | sed 's/=.*//' | sort
  echo "### ALIASES";     alias    | sed 's/=.*//' | sort
  echo "### GLOBALALIAS"; alias -g | sed 's/=.*//' | sort
  echo "### SUFFIXALIAS"; alias -s | sed 's/=.*//' | sort
  echo "### FUNCTIONS";   print -l ${(ko)functions} | sort
  echo "### WIDGETS";     print -l ${(ko)widgets}   | sort
  echo "### BINDKEYS";    bindkey | sort
  echo "### PATH";        print -l $path
  echo "### FPATH";       print -l $fpath
  echo "### HOOKS";       print -l precmd:$precmd_functions preexec:$preexec_functions chpwd:$chpwd_functions
  echo "### ZSTYLE";      zstyle -L | sort
  echo "### HIST";        print -r -- $HISTFILE $HISTSIZE $SAVEHIST
  echo "### ZIM";         print -r -- zimfw=${+functions[zimfw]} ZIM_HOME=$ZIM_HOME
  echo "### COMPLETION";  print -r -- comps=$(( ${#_comps} > 0 )) git=${+_comps[git]} mise=${+_comps[mise]} xc=${+_comps[xc]} compdef=${+functions[compdef]}
  echo "### PROMPT";      print -r -- p10k=${+functions[p10k]} etc_zshrc_ps1=$([[ ${PROMPT:-$PS1} == '%n@%m %1~ %# ' ]] && echo 1 || echo 0)
} 2>/dev/null
# Only now point the history at /dev/null: the HIST line above reports what the config set, and the shell saves its
# history on exit.
HISTFILE=/dev/null SAVEHIST=0
EOF
}

# The environment of a shell that apps and scripts start: no ZLE, no prompt.
env_script()
             {
  cat << 'EOF'
{
  echo "### DUMP"
  echo "### PATH"; print -l $path
  echo "### HIST"; print -r -- $HISTFILE $HISTSIZE $SAVEHIST
  echo "### ENV";  export | sed 's/=.*//' | sort
} 2>/dev/null
HISTFILE=/dev/null SAVEHIST=0
EOF
}

# Strip the per-run counter fast-syntax-highlighting bakes into saved widget names.
normalise()
            {
              sed -E 's/orig-s[0-9]+-r[0-9]+-/orig-SESSION-/g'
}

capture()
          { # capture <destdir>
  local dest=$1 ds es
                         mkdir -p "$dest"
  ds="$dest/.dump.zsh" es="$dest/.env.zsh"
  dump_script > "$ds"
                       env_script > "$es"
  local mode flag script raw
  local -a extra
  for mode in "${MODES[@]}"; do
    flag=-${mode%-inherit} script=$es extra=()
    [[ $mode == lic || $mode == ic ]] && script=$ds
    [[ $mode == *-inherit ]] && extra=("PATH=$INHERIT_PATH")
    raw="$dest/.$mode.raw"
    env -i HOME="$HOME" TERM=xterm-256color ZDOTDIR="$ZDOT" "${ZIM_ENV[@]}" "${extra[@]}" \
      "$ZSH_BIN" "$flag" "source $script; zshexit_functions=()" > "$raw" 2> "$dest/$mode.startup" || true
    # Whatever the shell printed before the dump began is startup output too.
    sed '/^### DUMP$/,$d' "$raw" >> "$dest/$mode.startup"
    sed -n '/^### DUMP$/,$p' "$raw" | normalise > "$dest/$mode.txt"
    rm -f "$raw"
  done
  rm -f "$ds" "$es"
  printf 'captured %s:' "$dest"
  for mode in "${MODES[@]}"; do printf ' %s=%s' "$mode" "$(wc -l < "$dest/$mode.txt" | tr -d ' ')"; done
  echo
}

cmd_baseline()
               {
                 capture "$OUT/baseline"
}

cmd_parity()
             {
  [[ -d $OUT/baseline ]] || {
                              echo "no baseline; run: $0 baseline" >&2
                                                                        exit 2
  }
  capture "$OUT/current"
  local mode rc=0
  for mode in "${MODES[@]}"; do
    if diff -u "$OUT/baseline/$mode.txt" "$OUT/current/$mode.txt" > "$OUT/$mode.diff"; then
      echo "PARITY OK    zsh -$mode"
    else
      echo "PARITY DIFF  zsh -$mode  ($(grep -c '^[+-][^+-]' "$OUT/$mode.diff") changed lines) -> $OUT/$mode.diff"
      rc=1
    fi
    if [[ -s $OUT/current/$mode.startup ]]; then
      echo "STARTUP OUT  zsh -$mode  printed during startup -> $OUT/current/$mode.startup"
      rc=1
    fi
  done
  return $rc
}

cmd_bench()
            {
  mkdir -p "$OUT"
  # ZDOTDIR and, when set, the experiment's ZIM_HOME: timing a worktree must not rebuild the live zim.
  local z="$ZSH_BIN" d="$ZDOT${DOTS_ZIM_HOME:+ ZIM_HOME=$DOTS_ZIM_HOME}"
  hyperfine --warmup 5 --runs 25 --style basic --export-json "$OUT/bench.json" \
    -n 'zsh -c            (agent/non-interactive)' "env ZDOTDIR=$d $z -c 'HISTFILE=/dev/null; exit'" \
    -n 'zsh -lc           (login, non-interactive: IDEs, agents)' "env ZDOTDIR=$d $z -lc 'HISTFILE=/dev/null; exit'" \
    -n 'zsh -ic           (interactive, non-login)' "env ZDOTDIR=$d $z -ic 'HISTFILE=/dev/null; exit'" \
    -n 'zsh -lic plain'                             "env -u TERM_PROGRAM ZDOTDIR=$d $z -lic 'HISTFILE=/dev/null; exit'" \
    -n 'zsh -lic ghostty'      "env TERM_PROGRAM=ghostty ZDOTDIR=$d $z -lic 'HISTFILE=/dev/null; exit'" \
    -n 'zsh -lic vscode'       "env TERM_PROGRAM=vscode ZDOTDIR=$d $z -lic 'HISTFILE=/dev/null; exit'" \
    -n 'zsh -lic vscode+inject' "env TERM_PROGRAM=vscode VSCODE_INJECTION=1 ZDOTDIR=$d $z -lic 'HISTFILE=/dev/null; exit'" \
    -n 'zsh -lic warp'         "env TERM_PROGRAM=WarpTerminal ZDOTDIR=$d $z -lic 'HISTFILE=/dev/null; exit'"
}

cmd_syntax()
             {
  local f rc=0
  for f in "$ZDOT"/.zshenv "$ZDOT"/.zprofile "$ZDOT"/.zshrc "$ZDOT"/.zimrc "$ZDOT"/.zlogin "$ZDOT"/.zlogout; do
    [[ -r $f ]] || continue
    if "$ZSH_BIN" -n "$f"; then echo "syntax OK    $f"; else
                                                             echo "syntax FAIL  $f"
                                                                                     rc=1
    fi
  done
  return $rc
}

case "${1:-}" in
  baseline) cmd_baseline ;;
  parity)   cmd_parity ;;
  bench)    cmd_bench ;;
  syntax)   cmd_syntax ;;
  *)
     echo "usage: $0 {baseline|parity|bench|syntax}" >&2
                                                          exit 2
                                                                 ;;
esac
