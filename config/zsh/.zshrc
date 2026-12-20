#!/usr/bin/env zsh

# $ZDOTDIR/.zshrc (~/.zshrc links here, so installers that append to it edit this file)
# When zsh reads it (zsh(1), STARTUP/SHUTDOWN FILES): interactive shells only (a terminal tab, `zsh -i`, `zsh -ic`),
# after .zshenv and, for login shells, .zprofile. Scripts and `zsh -c` never read it.
# What belongs here: everything about using the shell: options, history, completion, key bindings, prompt, plugins.
# https://zsh.sourceforge.io/Intro/intro_3.html
#
# This file is a manifest, not an implementation. Each line sources one module in opt/rc.d/, which defines its steps
# as functions and runs them in the order listed at its bottom; the #ABOUT and #ORDER lines above each function say
# what it does and what it must run before or after. `sys::bench` measures startup.
zrc=${ZDOTDIR:-$HOME/.config/zsh}/opt/rc.d

# Lig's popup: restart this terminal's shell inside Lig, once, before anything prints.
source $zrc/lig.zsh          # cached Lig integration (mise run zsh:lig); no lig process at startup

lig::pre

# Powerlevel10k instant prompt: draws the last prompt from a cache at once, so the rest of this file runs behind it.
# Must stay near the top: anything that may require console input (password prompts, [y/n] confirmations) goes above
# it, and anything below that prints makes p10k warn about console output on the next start.
if [[ -r "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh" ]]; then
  source "${XDG_CACHE_HOME:-$HOME/.cache}/p10k-instant-prompt-${(%):-%n}.zsh"
fi

# PATH comes from .zprofile, which only login shells read; a non-login shell inherits it. One with no login ancestor
# (DOTS_ZPROFILE unset: a Linux desktop terminal under an X11 session, `docker exec … zsh`) builds it here instead.
[[ -o login || -n $DOTS_ZPROFILE ]] || source ${ZDOTDIR:-$HOME/.config/zsh}/.zprofile

# --- modules, in order: zim.zsh loads the framework (zim) last, after everything it reads ---
source $zrc/env.zsh          # shell identity, options, history, fpath, cdpath, manpath, EDITOR, VISUAL, GIT_EDITOR, vim aliases, GUM_LOG_* styling (PATH: .zprofile)
source $zrc/theme.zsh        # shell theme (config/dots/theme): LS_COLORS, BAT_THEME, FZF_THEME_OPTS, …
source $zrc/term.zsh         # terminal detection and shell integration
source $zrc/sys.zsh          # API keys from gopass through fnox, private XDG_RUNTIME_DIR
source $zrc/zim.zsh          # zim (plugins, completion), powerlevel10k configuration, zprof teardown, drop the one-shot setup functions

unset zrc

# Last, after every other zle widget and hook: connect the line editor to Lig's popup.
lig::post
