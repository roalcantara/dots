#!/usr/bin/env zsh

# $ZDOTDIR/.zlogin
# When zsh reads it (zsh(1), STARTUP/SHUTDOWN FILES): login shells only, last, after .zshrc.
# What belongs here: commands to run once a login shell is fully set up (fortune, a message of the day). It should not
# change the shell environment: options, aliases and variables go in .zshenv, .zprofile or .zshrc. One exception below.
# https://zsh.sourceforge.io/Intro/intro_3.html

# Installers append lines such as `eval "$(brew shellenv)"` or `export PATH=...` to ~/.zprofile (config/zsh/.zprofile).
# Assigning the PATH string skips `typeset -U path`, so the dirs it prepends appear twice and jump ahead of the order
# .zprofile built. This is the first file to run after .zprofile in every login shell: drop the repeats, keeping each
# dir's last place, which is where .zprofile put it. (Oa) reverses the array, (u) keeps first occurrences.
path=(${(Oa)${(u)${(Oa)path}}})
