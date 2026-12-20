#!/usr/bin/env zsh

# $ZDOTDIR/.zprofile (~/.zprofile links here, so installers that append to it edit this file)
# When zsh reads it (zsh(1), STARTUP/SHUTDOWN FILES): login shells only (a terminal tab, `zsh -l`, `zsh -lc`), after
# .zshenv and before .zshrc. Scripts and plain `zsh -c` never read it.
# What belongs here: environment a login session sets once, with no output and no terminal input.
# https://zsh.sourceforge.io/Intro/intro_3.html

# Android SDK Tools: adb, sdkmanager and the emulator on PATH, from Android Studio's default SDK folder; each folder is
# added once, so a nested login shell does not repeat it.
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
for d in "$ANDROID_HOME/platform-tools" "$ANDROID_HOME/cmdline-tools/latest/bin" "$ANDROID_HOME/emulator"; do
  case ":$PATH:" in
    *":$d:"*) ;;
    *) export PATH="$d:$PATH" ;;
  esac
done
