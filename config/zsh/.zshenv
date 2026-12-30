#!/usr/bin/env zsh
# shellcheck shell=bash disable=SC1094,SC2139,SC2046,SC1090,SC2154,SC2155,SC2206,SC2012,SC1083,SC1091,SC2086,SC2034

# ~/.zshenv (a link to config/zsh/.zshenv) and $ZDOTDIR/.zshenv
# When zsh reads it (zsh(1), STARTUP/SHUTDOWN FILES): every zsh, login or not, interactive or not, scripts included,
# right after /etc/zshenv and before .zprofile and .zshrc; only `zsh -f` skips it. The first run reads ~/.zshenv; once
# .profile has set ZDOTDIR, zsh reads every later file from there.
# What belongs here: exports every program needs, with no output, no terminal access and no subprocess, because it
# costs every `zsh -c` an app or script starts. Interactive setup goes in .zshrc.
# Trace which files a shell reads: zsh --sourcetrace -lic exit
# https://zsh.sourceforge.io/Intro/intro_3.html | https://github.com/jimeh/dotfiles/blob/main/zshenv

## 🔖 PROFILING/TRACING/DEBUGGING {
# Startup profile, printed by sys::profiling (zim.zsh) once .zshrc finishes:
#   z_prof=1 "$SHELL" -ilc exit
#   z_prof=1; for _ in $(seq 1 10); do /usr/bin/time "${SHELL}" -ilc exit; done
# Line-by-line trace into $ZDOTDIR/tmp/benchmark.<pid>.start.log, with the profile beside it:
#   z_prof=1 z_trace=1 "$SHELL" -ilc exit
[ -n "$z_prof" ] && zmodload zsh/zprof
if [[ -n "$z_trace" ]]; then
  # Each traced line starts with the time, the file and the line number
  PS4=$'%D{%H:%M:%S} ${(%):-%N:%i}> ' # %N: file or function, %i: line
  # Keep the terminal's stderr on fd 3 (sys::profiling restores it) and send the trace to a per-shell log, in tmp/
  # beside this file's real location: ZDOTDIR is not set yet, and a worktree's run must not log into the live config.
  z_trace_dir=${${(%):-%x}:A:h}/tmp
  [[ -d $z_trace_dir ]] || mkdir -p $z_trace_dir
  exec 3>&2 2>>$z_trace_dir/benchmark.$$.start.log
  unset z_trace_dir
  setopt xtrace prompt_subst
fi

## 🔒 SETTINGS OTHER STARTUP FILES READ {
# Exported here, before any other startup file runs, so the files that read them see them.
export skip_global_compinit=1          # Debian/Ubuntu's /etc/zsh/zshrc skips its compinit: zim's completion module runs it once
export MAILCHECK=0                     # Never check for new mail between prompts
export DEBIAN_PREVENT_KEYBOARD_CHANGES=1 # Debian's /etc/zsh/zshrc leaves the key bindings to this config
export SHELL_SESSIONS_DISABLE=1        # macOS Terminal.app's /etc/zshrc_Apple_Terminal saves no per-tab sessions in $ZDOTDIR (the repo)
export NVM_LAZY_LOAD=1                 # zsh-nvm (if ever loaded) defers loading nvm until first use
export NVM_COMPLETION=true             # and still offers its completion
# }

## 🔓 THE SYSTEM-WIDE STARTUP FILES RUN {
# GLOBAL_RCS stays on (zshoptions(1)), so zsh reads /etc/zprofile, /etc/zshrc and /etc/zlogin around this config's
# files. On macOS /etc/zprofile runs path_helper (PATH from /etc/paths and /etc/paths.d) before .zprofile, which then
# puts brew and the user folders in front: the order Homebrew's installer expects. /etc/zshrc's HISTFILE, HISTSIZE,
# SAVEHIST, key bindings and PS1 are overridden later by env::options, zim and powerlevel10k; its `disable log` (the
# builtin hid /usr/bin/log) is kept. On Debian, skip_global_compinit (above) stops /etc/zsh/zshrc's compinit.
# NO_MAILWARN and NO_MAILWARNING are aliases of the same option; set once in zim::overrides (zim.zsh).
# }

## 🌐 LOCALE {
# One UTF-8 English locale for every program; LC_COLLATE=C sorts by byte value, so `ls` and `sort` put capitals and
# dotfiles first, the same on macOS and Linux. LC_ALL overrides every other LC_* variable, including LC_COLLATE: this
# sets both so either can be dropped without surprise.
# https://pubs.opengroup.org/onlinepubs/7908799/xbd/envvar.html
export LC_ALL=en_US.UTF-8
export LANG=en_US.UTF-8
export LC_CTYPE=en_US.UTF-8
export LC_COLLATE=C
# }

## 🐞 COMPINIT DEBUGGING {
# Print where compinit is called from, to find a second caller:
#   z_debug=1 "$SHELL" -ilc exit
# https://github.com/zimfw/zimfw/wiki/Troubleshooting#completion-is-not-working
if [[ -n "$z_debug" ]]; then
  autoload -Uz +X compinit
  functions[compinit]=$'print -u2 \'compinit being called at \'${funcfiletrace[1]}
  '${functions[compinit]}
fi
# }

## 📁 XDG AND ZSH FOLDERS {
# .profile (POSIX sh, shared with bash) exports the XDG base folders, ZDOTDIR and ZIM_HOME. It is read from beside
# this file's real location (config/.profile), so a checkout started with its own ZDOTDIR (a worktree) loads its own;
# ~/.profile links to the same file in normal use.
if [[ -f ${${(%):-%x}:A:h:h}/.profile ]]; then
  source ${${(%):-%x}:A:h:h}/.profile
elif [[ -f $HOME/.profile ]]; then
  source $HOME/.profile
fi
# }

## 🔑 GNUPG TTY {
# gpg's pinentry needs the controlling terminal. $TTY is a native zsh parameter
# identical to tty(1) but with no subprocess, so this is free and can live here
# where every shell kind sees it: -lc, -lic and -ic all need it.
[[ -n $TTY ]] && export GPG_TTY=${GPG_TTY:-$TTY}
# }

## 📦 TOOL ENVIRONMENT {
# Pure environment: no output, no tty access, no subprocesses. Here (not .zprofile) so every shell, login or not, gets
# it. Most of it moves each tool's files from $HOME into the XDG folders; every value keeps one the parent exported.

# LESS | https://www.greenwoodsoftware.com/less/ {
  export LESS=${LESS:-"-RF"}                                            # -R: show colours, -F: quit when the text fits one screen
  export LESS_HOME=${LESS_HOME:-$XDG_CONFIG_HOME/less}                  # less config folder
  export LESS_CACHE_HOME=${LESS_CACHE_HOME:-$XDG_CACHE_HOME/less}       # less cache folder
  export LESSKEY=${LESSKEY:-$LESS_CACHE_HOME/keys}                      # compiled key bindings (lesskey)
  export LESSHISTFILE=${LESSHISTFILE:-$XDG_CACHE_HOME/history/lesshist} # search and command history, instead of ~/.lesshst
  export LESS_ADVANCED_PREPROCESSOR=${LESS_ADVANCED_PREPROCESSOR:-1}    # lesspipe also handles archives and documents
# }

# MISE | https://mise.jdx.dev {
  # Tool version manager (replaces asdf, nvm, pyenv, rbenv): where its global config, cache and installs live.
  export MISE_GLOBAL_CONFIG_FILE=${MISE_GLOBAL_CONFIG_FILE:-$XDG_CONFIG_HOME/mise/config.toml}
  export MISE_CACHE_DIR=${MISE_CACHE_DIR:-$XDG_CACHE_HOME/mise}
  export MISE_DATA_HOME=${MISE_DATA_HOME:-$XDG_DATA_HOME/mise}
  # hk evaluates its pkl config with its built-in Rust evaluator, so no pkl binary is needed
  # https://hk.jdx.dev/getting_started.html#installation | https://hk.jdx.dev/pkl_introduction.html
  export HK_PKL_BACKEND=pklr
# }

# GNUPG | https://gnupg.org {
  # GnuPG (signed git commits, sops) keeps its keyring and config here instead of ~/.gnupg
  # https://gnupg.org/documentation/manuals/gnupg/GPG-Configuration.html
  export GNUPGHOME=${GNUPGHOME:-$XDG_CONFIG_HOME/gnupg}
# }

# NPM | https://docs.npmjs.com {
  # `npm config ls -l` lists every npm setting and where it comes from.
  # User config file, instead of ~/.npmrc (https://docs.npmjs.com/cli/using-npm/config#userconfig)
  export NPM_CONFIG_USERCONFIG=${NPM_CONFIG_USERCONFIG:-$XDG_CONFIG_HOME/npm/.npmrc}
  # Where `npm install -g` puts packages: binaries in ${prefix}/bin (on PATH via .zprofile), modules in ${prefix}/lib
  export NPM_CONFIG_PREFIX=${NPM_CONFIG_PREFIX:-$XDG_DATA_HOME/npm}
  # npm's cache and logs, instead of ~/.npm
  export NPM_CONFIG_CACHE=${NPM_CONFIG_CACHE:-$XDG_CACHE_HOME/npm}
  # Node CLIs stop checking for and announcing their own updates (https://npmjs.com/package/update-notifier#user-settings)
  export NO_UPDATE_NOTIFIER=${NO_UPDATE_NOTIFIER:-1}
  # NODE | https://nodejs.org/api/cli.html#node_no_warningsone
  export NODE_NO_WARNINGS=${NODE_NO_WARNINGS:-1} # node prints no process warnings (deprecations, experimental features)
# }

# RUBY | https://ruby-lang.org {
  # Where `gem install` puts gems (`gem env gempath` shows the search path)
  # https://guides.rubygems.org/command-reference/#gem-environment
  export GEM_HOME=${GEM_HOME:-$XDG_DATA_HOME/gems}

  # RBENV | Ruby version manager: its versions and shims (https://github.com/rbenv/rbenv)
  export RBENV_ROOT=${RBENV_ROOT:-$XDG_DATA_HOME/rbenv}
# }

# CARGO | https://doc.rust-lang.org/cargo | https://doc.rust-lang.org/cargo/guide/cargo-home.html {
  # Rust's package manager and toolchain installer: registry cache, `cargo install` binaries (bin/, on PATH via
  # .zprofile) and installed toolchains, instead of ~/.cargo and ~/.rustup
  export CARGO_HOME=${CARGO_HOME:-$XDG_DATA_HOME/cargo}
  export RUSTUP_HOME=${RUSTUP_HOME:-$XDG_DATA_HOME/rustup}
# }

# PNPM | https://pnpm.io {
  # pnpm's global store and global binaries (on PATH via .zprofile)
  export PNPM_HOME=${PNPM_HOME:-$XDG_DATA_HOME/pnpm}
# }

# JQ | https://jqlang.org {
  # jq's output colours, one per JSON type: null, false, true, numbers, strings, arrays, objects
  # https://jqlang.org/manual/#colors
  export JQ_COLORS=${JQ_COLORS:-"1;30:0;37:0;37:0;37:0;32:1;37:1;37"}
# }

# RIPGREP | https://github.com/BurntSushi/ripgrep {
  # rg reads its default flags from this file (rg has no default config path)
  export RIPGREP_CONFIG_PATH=${RIPGREP_CONFIG_PATH:-$XDG_CONFIG_HOME/ripgrep/.ripgreprc}
# }

# BAT | https://github.com/sharkdp/bat {
  # bat's config folder (themes, syntaxes) and its default-flags file
  export BAT_CONFIG_HOME=${BAT_CONFIG_HOME:-$XDG_CONFIG_HOME/bat}
  export BAT_CONFIG_PATH=${BAT_CONFIG_PATH:-$BAT_CONFIG_HOME/bat.conf}
# }

# GLOW | https://github.com/charmbracelet/glow {
  # glow's (terminal markdown reader) config file
  export GLOW_CONFIG_PATH=${GLOW_CONFIG_PATH:-$XDG_CONFIG_HOME/glow/conf.yml}
# }

# GOPASS | https://github.com/gopasspw/gopass {
  # gopass's config and the password store it reads (pass-compatible)
  export GOPASS_CONFIG_HOME=${GOPASS_CONFIG_HOME:-$XDG_CONFIG_HOME/gopass}
  export GOPASS_CONFIG=${GOPASS_CONFIG:-$GOPASS_CONFIG_HOME/config}
  # No GOPASS_HOMEDIR: it makes gopass ignore XDG_RUNTIME_DIR and keep its age agent's socket in ~/.run, which survives
  # a reboot. The agent will not start over a stale socket, so every gopass call (fnox's prompt hook) then waits 2 s.
  export PASSWORD_STORE_DIR=${PASSWORD_STORE_DIR:-$XDG_DATA_HOME/gopass/password-store}
  export PASSWORD_STORE_CLIP_TIME=${PASSWORD_STORE_CLIP_TIME:-45} # seconds before a copied password is cleared
  export PASSWORD_STORE_ENABLE_EXTENSIONS=${PASSWORD_STORE_ENABLE_EXTENSIONS:-true} # pass runs extensions from the store
# }

# WAKATIME | https://github.com/wakatime/wakatime-cli {
  # wakatime's config and logs, instead of ~/.wakatime*
  export WAKATIME_HOME=${WAKATIME_HOME:-$XDG_CONFIG_HOME/wakatime}
# }

# GO | https://go.dev {
  # Go's workspace: module cache and `go install` binaries (bin/, on PATH via .zprofile), instead of ~/go
  export GOPATH=${GOPATH:-$XDG_DATA_HOME/go}
# }

# PUPPETEER | https://pptr.dev/api/puppeteer.configuration {
  # Puppeteer's config file, browser download cache and temp profiles; it downloads its browser on install and gives
  # up on a launch after 30 s
  export PUPPETEER_CONFIG=${PUPPETEER_CONFIG:-$XDG_CONFIG_HOME/puppeter/config.yml}
  export PUPPETEER_CACHE_DIR=${PUPPETEER_CACHE_DIR:-$XDG_CACHE_HOME/puppeteer}
  export PUPPETEER_TMP_DIR=${PUPPETEER_TMP_DIR:-$XDG_DATA_HOME/puppeteer}
  export PUPPETEER_SKIP_DOWNLOAD=false
  export PUPPETEER_TIMEOUT=30000
# }
# }
