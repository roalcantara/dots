#!/usr/bin/env zsh

# $ZDOTDIR/.zprofile (~/.zprofile links here, so installers that append to it edit this file)
# When zsh reads it (zsh(1), STARTUP/SHUTDOWN FILES): login shells only (a terminal tab, `zsh -l`, `zsh -lc`), after
# .zshenv and /etc/zprofile, before .zshrc. Scripts and plain `zsh -c` never read it; they inherit what it exports.
# What belongs here: environment a login session sets once, with no output and no terminal input. PATH is built here,
# after /etc/zprofile's path_helper has put the system folders (/etc/paths, /etc/paths.d) first, so the folders below
# land in front of them; IDEs and agents resolve their environment with `zsh -lc`, which reads this file and not .zshrc.
# https://zsh.sourceforge.io/Intro/intro_3.html

# path (PATH) and fpath keep only the first copy of a repeated entry, so a nested login shell or a line an installer
# appends below adds nothing twice.
typeset -gU path fpath
# Tells every child shell an ancestor ran this file: .zshrc runs it itself in a non-login shell that has no such
# ancestor (a Linux desktop terminal under a session that never ran a login shell).
export DOTS_ZPROFILE=1

# USER FOLDERS {
# Where user-level installs put their commands, ahead of the system folders. go and cargo installs (brew bundle
# `go`/`cargo` entries) land in $GOPATH/bin and $CARGO_HOME/bin, so mdschema beats macOS' /usr/bin/mdschema; brew is
# prepended after these (below), so cargo's rustup proxies never shadow brew's `cargo`.
path=(${XDG_LOCAL_BIN_DIR:-$HOME/.local/bin} ${NPM_CONFIG_PREFIX:-$XDG_DATA_HOME/npm}/bin ${PNPM_HOME:-$XDG_DATA_HOME/pnpm} /usr/local/{bin,sbin} $HOME/.turso ${GOPATH:-$XDG_DATA_HOME/go}/bin ${CARGO_HOME:-$XDG_DATA_HOME/cargo}/bin $path)
# }

# HOMEBREW | https://docs.brew.sh/Manpage#shellenv-shell- {
# mise's brew: packages fill the prefix without installing brew itself, so the prefix is found by its folders.
if [[ -d /opt/homebrew || -d /home/linuxbrew/.linuxbrew || -d /usr/local/Homebrew || -e /usr/local/bin/brew ]]; then
  # The prefix: /opt/homebrew on Apple silicon, /home/linuxbrew/.linuxbrew on Linux, /usr/local on Intel Macs.
  export HOMEBREW_PREFIX=${HOMEBREW_PREFIX:-$(if [[ -d /opt/homebrew ]]; then echo "/opt/homebrew"; elif [[ -d /home/linuxbrew/.linuxbrew ]]; then echo "/home/linuxbrew/.linuxbrew"; else echo "/usr/local"; fi)}
  # Shortcuts into the prefix, read by scripts in config/bin.
  export HOMEBREW_BIN=$HOMEBREW_PREFIX/bin
  export HOMEBREW_SHARE=$HOMEBREW_PREFIX/share
  export HOMEBREW_OPT=$HOMEBREW_PREFIX/opt
  export HOMEBREW_NO_ENV_HINTS=1                # brew stops printing hints about environment variables
  export HOMEBREW_NO_ANALYTICS=1                # brew sends no usage analytics
  export HOMEBREW_BUNDLE_FILE=$HOME/.local/share/dots/config/homebrew/Brewfile  # `brew bundle` uses the repo's Brewfile from any directory
  export HOMEBREW_BAT=true                      # `brew cat` shows formulae through bat
  export HOMEBREW_BUNDLE_DUMP_NO_VSCODE=1       # `brew bundle dump` leaves VS Code extensions out
  # The line Homebrew's installer asks for: adds brew's bin, sbin, man and info paths and its zsh completions folder,
  # and exports its own HOMEBREW_* variables. Guarded, so a prefix without a brew binary (mise's brew:) still works.
  [[ -x $HOMEBREW_BIN/brew ]] && eval "$("$HOMEBREW_BIN"/brew shellenv)"
  # Keg-only formulae whose tools should win over macOS's (ruby, curl, GNU awk, …), then brew itself, ahead of all.
  path=(
    $HOMEBREW_PREFIX/opt/{ruby,gems,curl,rustup,awscli@1}/bin
    $HOMEBREW_PREFIX/opt/gawk/libexec/gnubin
    $HOMEBREW_PREFIX/{bin,sbin}
    $path
  )
fi
# }

# Android SDK Tools: adb, sdkmanager and the emulator on PATH, from Android Studio's default SDK folder. Prepended even
# when inherited: typeset -U keeps the front copy, so a nested login shell moves them back ahead of path_helper's
# system dirs. (N/) skips a folder that does not exist (Linux, a Mac without Android Studio).
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
path=("$ANDROID_HOME"/{emulator,cmdline-tools/latest/bin,platform-tools}(N/) $path)
