# ZOXIDE | https://github.com/ajeetdsouza/zoxide
# A smarter cd command.
#
# Kept instead of the zim-zoxide module: zim-zoxide also caches the init script,
# but hardcodes `zoxide init zsh`, which gives z/zi rather than cd/cdi. Cache it
# against the binary here, the way zim-mise does.
#
# --cmd cd makes zoxide define cd() and cdi() directly; there is no z/zi.
# `cd!` (see opt/aliases/util.zsh) still reaches the real builtin.
if (( $+commands[zoxide] )); then
  () {
    local cachefile=${XDG_CACHE_HOME:-$HOME/.cache}/zsh/zoxide-init.zsh
    if [[ ! -e $cachefile || $cachefile -ot $commands[zoxide] ]]; then
      [[ -d ${cachefile:h} ]] || mkdir -p ${cachefile:h}
      $commands[zoxide] init zsh --cmd cd >| $cachefile
    fi
    source $cachefile
  }
fi
