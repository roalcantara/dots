#!/usr/bin/env zsh

# $ZDOTDIR/.zlogout
# When zsh reads it (zsh(1), STARTUP/SHUTDOWN FILES): when a login shell exits with exit, logout or end-of-file; not
# when it ends by exec'ing another program.
# What belongs here: cleanup at the end of a login session. Empty on purpose; zsh skips a missing file just as well.
# https://zsh.sourceforge.io/Intro/intro_3.html
