# Brewfile profiles: everything by default — design

## Intent

`config/homebrew/Brewfile` is the single list of every package on the machine, used in two ways:

1. By `mise bootstrap`, to set up a new Docker container (only the minimal shell set) or a new macOS/Linux desktop
   (the basic set, to speed up the first setup).
2. After setup, as the one place to manage **all** of the machine's dependencies, with plain `brew bundle`.

Today the Brewfile reads `HOMEBREW_DOTS_PROFILE` and defaults to `desktop` when it is unset. The interactive shell
never sets it, so a plain `brew bundle` stops before the DEVTOOLS tier: use 2 is broken. The `dev` profile, which
unlocked that tier, is the only way to get everything, and it leaks into the bootstrap as well.

## Goals

- `HOMEBREW_DOTS_PROFILE=container`: the Brewfile ends after `git-delta` (the minimal shell set).
- `HOMEBREW_DOTS_PROFILE=desktop`: the Brewfile ends after `com.discordapp.Discord` (the desktop set).
- Unset (any other use, including plain `brew bundle`, `check`, `cleanup`, `dump`): every entry.
- The `dev` profile is gone, with every reference to it.

## Non-goals

- Changing what a `container` bootstrap does.
- Changing the Brewfile's entries or their order (apart from the comments that describe the tiers).

## Anti-goals

- A plain `brew bundle` that silently installs less than the whole file.
- Moving any package out of the Brewfile.

## Approaches

- **A. Flip the default (picked).** One Brewfile, `HOMEBREW_DOTS_PROFILE` keeps the tier cut-offs, unset means
  everything. Smallest change, one readable file. Trade-off: a stray exported variable could still cut a run short,
  which is unlikely once nothing defaults to a profile.
- **B. Layered files.** `Brewfile.container` ⊂ `Brewfile.desktop` ⊂ `Brewfile` via `instance_eval` includes; the
  bootstrap passes `--file`. No variable to leak. Trade-off: the list splits across three files, and `cleanup`/`dump`
  with includes would need checking. Not picked: one file is worth more than the leak it prevents.

Names: the tiers reuse the existing mise profile names `container` and `desktop`, so no mapping is needed between the
bootstrap profile and the Brewfile tier.

## Design

### Brewfile

```ruby
profile = ENV["HOMEBREW_DOTS_PROFILE"]   # container | desktop | unset (everything)
# …minimal shell set (zoxide … git-delta)…
return if profile == "container"
# …desktop set (uv … com.discordapp.Discord)…
return if profile == "desktop"
# …everything else; `brew bundle add` appends here
```

The `profiles` list, the `dev`/`desktop` booleans and the `return unless dev` gate go. The header and tier comments
describe the new rule; the DEVTOOLS heading stays as a plain section heading; the comment on the `uv` entries no
longer says graphifyy and code-review-graph need Python 3.13.

### Bootstrap

- `.mise/tasks/bootstrap/brew/bundle.sh`: `bundle container` (fatal), stop for the `container` profile, otherwise
  `bundle desktop` (warns; fatal under `CI`/`DOTS_STRICT`). It passes `desktop`, not the profile list.
- `.mise/tasks/bootstrap/dev/python-tools.sh`: deleted. brew installs `uv` tools with the newest Homebrew Python,
  and both tools now install and run on Python 3.14 and 3.15 (checked 2026-12-04), so the Brewfile's `uv` entries
  cover them.
- `.mise/tasks/bootstrap/skills/restore.sh`: deleted as a bootstrap step; `mise run skills:restore` stays a
  regular task.

### `dev` removed everywhere

- `config/mise/conf.d/tasks.toml`: profile filters, `--profile` help, validation and the `dots profile` subcommand
  accept `desktop` and `container` only. `dots profile` keeps `desktop`, or is dropped if it no longer does anything
  `mise bootstrap -E desktop` does not (builder's call).
- `config/mise/conf.d/bootstrap.toml`, `.mise/tasks/bootstrap/_lib.sh`: same profile list.
- `config/mise/miserc.local.toml`: `env = ["desktop"]`.
- `.mise/tasks/doctor/profile-parts.sh`: checks desktop-only artifacts only.
- Docs: `README.md`, `docs/BOOTSTRAP.md`, `docs/DOCKER.md`, `config/kodexb/sources/dots.yml`.
- `install` keeps `DOTS_PROFILE` (desktop | container).

### Checks

- `test/integration/bootstrap/brewfile-profiles.spec.ts`: `container`, `desktop` and unset; unset includes an entry
  from the last tier (shellcheck), `desktop` does not; the "dev implies desktop" case goes.
- `post-packages.spec.ts`, `brew-steps.spec.ts`, `step-profile.spec.ts`, `dots-setup.spec.ts`,
  `bootstrap-lib.spec.ts`: no `dev`; `bundle.sh` calls `container` then `desktop`.
- `.github/workflows/preview.yml` `brewfile` job: `container`, `desktop` and unset.
- `.mise/tasks/doctor/container-tools.sh`: unchanged (`container`).

## Left to the builder

- Whether `dots profile` survives.
- Exact wording of comments and docs.
