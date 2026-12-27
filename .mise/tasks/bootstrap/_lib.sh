#!/usr/bin/env bash
# Shared by every bootstrap step: paths, the profile, platform guards, warnings and logging.
# Sourced, never run. It only defines things and sets no shell options: each step chooses its own.

DOTS_DIR="${DOTS_DIR:-$HOME/.local/share/dots}"

# The step's profile list: --profile (backed by DOTS_PROFILE), else DOTS_ENV_PROFILES (this run's mise_env filtered to
# profile names, set by the bootstrap_step template), else desktop.
step_profiles()
                {
  printf '%s' "${usage_profile:-${DOTS_ENV_PROFILES:-desktop}}"
}

# Validate the step's profiles.
# Exits 2 on any name outside desktop, container.
validate_profile()
                   {
  local item items
  # read, not an unquoted $list, so a * in the profile is not expanded to file names.
  IFS=', ' read -r -a items <<< "$(step_profiles)"
  for item in ${items[@]+"${items[@]}"}; do
    [ -n "$item" ] || continue
    case "$item" in
      desktop | container) ;;
      *)
        printf 'bootstrap: unknown profile: %s (expected desktop or container)\n' "$item" >&2
        exit 2
        ;;
    esac
  done
}

# True when the step's profiles contain exactly this name (split on commas or spaces): desk does not match desktop.
has_profile()
              {
  validate_profile
  local target="$1" item items
  IFS=', ' read -r -a items <<< "$(step_profiles)"
  for item in ${items[@]+"${items[@]}"}; do
    [ "$item" = "$target" ] && return 0
  done
  return 1
}

is_macos()
           {
  [ "${DOTS_UNAME:-$(uname -s)}" = Darwin ]
}

# VS Code's user folder, where config/mise/conf.d/dotfiles.toml links its settings: Application Support on macOS, the
# Flathub app's own config folder on Linux (the Brewfile installs that build).
vscode_user_dir()
                  {
  if is_macos; then
    printf '%s\n' "$HOME/Library/Application Support/Code/User"
  else
    printf '%s\n' "$HOME/.var/app/com.visualstudio.code/config/Code/User"
  fi
}

# Soft failure: say what failed and carry on. Under DOTS_STRICT or CI, fail the phase instead, as today.
warn()
       {
  if [ -n "${DOTS_STRICT:-}${CI:-}" ]; then
    printf 'bootstrap: %s failed\n' "$1" >&2
    exit 1
  fi
  printf 'bootstrap: %s failed, continuing\n' "$1" >&2
}

# Make this phase's tools reachable before it runs a task: ~/.local/bin is not linked yet in early phases,
# Homebrew's prefix is where the packages land, and the log captures every step.
bootstrap_init()
                 {
  validate_profile
  export PATH="$HOME/.local/bin:$PATH"
  local b brew=""
  for b in "$(command -v brew || true)" /opt/homebrew/bin/brew /home/linuxbrew/.linuxbrew/bin/brew; do
    [ -n "$b" ] && [ -x "$b" ] && {
      brew="$b"
      break
    }
  done
  if [ -n "$brew" ]; then
    eval "$("$brew" shellenv)"
  fi
  if [ -r "$DOTS_DIR/script/bootstrap-log.sh" ]; then
    . "$DOTS_DIR/script/bootstrap-log.sh"
  fi
}
