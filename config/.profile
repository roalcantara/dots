# The following lines were added by Docker Desktop to add commands to your PATH.
# Rewritten to use $HOME and to skip a missing folder: this file is shared by every machine and container. The markers
# stay so Docker Desktop sees its section and does not append it again.
[ -d "$HOME/.docker/bin" ] && export PATH="$PATH:$HOME/.docker/bin"
# End of Docker Desktop section.

## 🚀 XDG|ZSH ENVIRONMENT SETUP & OPTIMIZATION {
# ⚡️ XDG ENVIRONMENT SETUP - Smart caching system for BLAZING FAST shell startup
export XDG_CONFIG_HOME=$HOME/.config
export XDG_CACHE_HOME=$HOME/.cache
export XDG_DATA_HOME=$HOME/.local/share
export XDG_STATE_HOME=$HOME/.local/state
# Keep the session's own runtime dir: on Linux, systemd sets /run/user/$UID, where the user D-Bus lives (overriding it
# breaks GNOME Terminal after a reboot: "Failed to connect to user scope bus"). macOS and containers get a fallback.
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/tmp/runtime-$UID}
# The Herdr app starts herdr-core without XDG_RUNTIME_DIR, so its socket is under XDG_STATE_HOME.
[ "$(uname -s)" = Darwin ] && export HC_SOCKET=${HC_SOCKET:-$XDG_STATE_HOME/herdr-core/default/default.sock}
export XDG_LOCAL_DIR=$HOME/.local
export XDG_LOCAL_BIN_DIR=$HOME/.local/bin
export XDG_PROJECTS_DIR=$HOME/Projects
export XDG_WORKSPACE_DIR=$HOME/Work
export XDG_DESKTOP_DIR=$HOME/Desktop
export XDG_DOWNLOAD_DIR=$HOME/Downloads
export XDG_TEMPLATES_DIR=$HOME/Templates
export XDG_PUBLICSHARE_DIR=$HOME/Public
export XDG_DOCUMENTS_DIR=$HOME/Documents
export XDG_MUSIC_DIR=$HOME/Music
export XDG_PICTURES_DIR=$HOME/Pictures
export XDG_VIDEOS_DIR=$HOME/Movies
# zsh's folders. zsh reads every startup file after .zshenv from ZDOTDIR; a ZDOTDIR or ZIM_HOME the shell already has
# (a worktree's test run) is kept. ZDOTDIR=$HOME is not kept: it is zsh's own default, and VS Code's shell integration
# passes it when it was started from the Dock, which would load ~/.zshrc and skip the config.
case ${ZDOTDIR:-} in "" | "$HOME") ZDOTDIR=$HOME/.config/zsh ;; esac
export ZDOTDIR
export ZSH_CACHE_DIR=$HOME/.cache/zsh                     # zsh caches
export ZSH_COMPCACHE=$HOME/.cache/zsh/compcache           # completion cache (env.zsh's cache-path)
export ZSH_COMPDUMP=$HOME/.cache/zsh/compcache/.zcompdump # compinit's dump of every completion function
export ZIM_HOME=${ZIM_HOME:-$HOME/.local/state/zim}       # zimfw, its modules and the init.zsh it builds
export zdumpfile=$HOME/.cache/zsh/compcache/.zcompdump    # the same dump, under the name zim::dumpfile reads
# Both must exist before zsh writes to them. Runs in every shell that reads .profile: one mkdir process each time.
mkdir -p $ZSH_COMPCACHE $ZIM_HOME
# }

# LM Studio CLI (lms), when installed. Its installer writes a copy with the home folder hardcoded.
if [ -d "$HOME/.lmstudio/bin" ]; then
  export PATH="$PATH:$HOME/.lmstudio/bin"
fi

# Deja | Predictive inline suggestions
# https://github.com/geo-fer/deja
# The autosuggestion engine (.zimrc): deja unless the caller chose another, as the zsh specs and zsh-verify do
# (DOTS_SUGGEST=autosuggestions keeps zsh-autosuggestions and never loads the live deja).
export DOTS_SUGGEST="${DOTS_SUGGEST:-deja}"
