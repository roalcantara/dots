# 0006. mise is the standalone ~/.local/bin/mise, not Homebrew's

- Status: accepted
- Date: 2026-12-27

## Context

`[bootstrap.services.mise-history]` (`builtin = "history-watch"`, `config/mise/config.toml`) runs `mise dot watch` as a
systemd user unit on Linux and a LaunchAgent on macOS. mise writes the resolved path of the mise that applies the
service into that definition, following links. Homebrew's mise resolves to `<prefix>/Cellar/mise/<version>/bin/mise`.
`brew upgrade` deletes that path, so the watcher stops starting and history sync stops without any error.

Evidence, on an Omarchy host with mise 2026.12.17 from Homebrew (2026-12-27): `mise bootstrap services status` reports
the unit `unchanged` when run by Homebrew's mise or by a `~/.local/bin/mise` link to it, and `installed, differs`
when run by `/usr/bin/mise`. The unit's `ExecStart` named `Cellar/mise/2026.12.17`. Neither
`__MISE_BOOTSTRAP_DURABLE_MISE__` nor `HOMEBREW_PREFIX`/`MISE_BREW_*` changes the path, and the services schema has no
option to set it.

The first fix (commit 41f943cb) kept Homebrew's mise. `install` linked `~/.local/bin/mise` to it, and a systemd drop-in
(`~/.config/systemd/user/dev.mise.mise-history.service.d/50-dots-mise-path.conf`) overrode `ExecStart` with
`%h/.local/bin/mise dot watch`. That fix fell short in two ways. macOS has no drop-in equivalent for a LaunchAgent.
And zsh puts Homebrew's `bin` ahead of `~/.local/bin` (`.zprofile`, [ADR 0005](0005-zsh-startup-global-rc-files.md)),
so any `mise bootstrap` run from a shell runs Homebrew's mise and writes the `Cellar` path into the unit again. On
Linux only the drop-in hid it.

## Decision

The only mise is the standalone build that `install` downloads to `~/.local/bin/mise`. It is a regular file, and
`mise self-update` replaces it in place. The Brewfile does not list mise. On hosts that still have Homebrew's mise,
`install` uninstalls it after the bootstrap, rebuilds the shims with the standalone one, and reinstalls the dots git
hooks (hk writes the mise path into them). Two more places held the old path: zim-mise's cached `mise activate`
script, rebuilt by `zim::mise_cache` once it names another mise, and other repos' hk hooks. Every service mise writes
then names a path that no update removes, on every platform, with no per-platform override. The link and the drop-in
from 41f943cb are gone. `install` replaces a `~/.local/bin/mise` link with a download, and removes the old drop-in from
hosts that have it, then restarts the watcher.

Alternatives that lost:

- Keep Homebrew's mise, keep the Linux drop-in, and add a dots LaunchAgent on macOS
  (`[bootstrap.macos.launchd.agents]`, running `~/.local/bin/mise dot watch`). That means two mechanisms where one
  will do. The builtin service would have to be turned off on macOS, and `mise dot status` reads the builtin to tell
  whether edits are saved automatically. Shell-run bootstraps would still write `Cellar` paths into any other service
  mise renders.
- Ask mise upstream for a stable executable path for builtin services. It is still worth raising, but it fixes nothing
  today, and this decision holds either way.

## Consequences

- mise updates itself once a day (`self_update.auto`, `config/mise/config.toml`; added 2026-12-27), or on demand with
  `mise self-update` or `mise bootstrap --self-update`, never through `brew upgrade`. Bootstrap's
  `brew bundle` runs with `--no-upgrade`, so it never upgraded mise anyway.
- `install` keeps an existing `~/.local/bin/mise` that is at `MISE_VERSION` or newer, and downloads `MISE_VERSION` over
  an older one (amended 2026-12-27: it kept any version, so each `min_version` bump stopped reruns on other machines).
- If Homebrew's mise comes back (a manual `brew install mise`, or a formula that depends on it), it shadows
  `~/.local/bin/mise` in zsh, and the next shell-run `mise bootstrap` writes a `Cellar` path again.
  `mise doctor project` (`mise-path`) reports that case, along with a `~/.local/bin/mise` link and a watcher whose
  unit or LaunchAgent names `Cellar/mise/`.
- Verified on Linux by specs and by the evidence above. On macOS the LaunchAgent path follows from the same logic but
  was not run. Check it there with `plutil -p ~/Library/LaunchAgents/dev.mise.mise-history.plist` after
  `mise bootstrap services apply`, and again after `mise self-update`.
