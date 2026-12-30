# Install through native `mise bootstrap --from` — design

Date: 2026-12-23 · Branch: `fix/install-omarchy` · Supersedes the `install` and package-refresh parts of
`docs/superpowers/specs/2026-12-23-install-omarchy-design.md` (its goals, anti-goals, Arch image, package list,
nvim/ghostty and docs decisions still hold).

## Intent

Fix `install` for good, not only for one VM: the one-liner stays
(`curl -fsSL https://raw.githubusercontent.com/roalcantara/dots/main/install | bash`), but `install` shrinks to what
mise cannot do itself, and everything else becomes declared dots config that a plain `mise bootstrap` also runs.
"Install takes care of every precondition" (owner): stale package lists, an Omarchy system update, a reboot, the age
key, the private history.

## What the spike established (2026-12-23)

| Question | Result | Evidence |
| --- | --- | --- |
| Clone, link `~/.config/mise`, branch, update | Native: `mise bootstrap --from <url>[?ref=<branch>] --from-dir <dir> --config-dir config/mise`; mise never switches an existing checkout's branch, `--update` fast-forwards the branch it is on (the rule `b4ce7df7` built by hand) | mise docs, `bootstrap/from-repository.md` |
| `git` missing | Native: `--from` with `--yes` installs it through the system package manager | same |
| History with `--adopt` in that layout | **Refused** on a fresh machine: `~/.config/mise has origin ".../dots.git", expected ".../dots-history.git"` | spike, throwaway `HOME` |
| History restored from inside the run | **Works**: `mise dot origin set <history> --sync fetch-only` adopts the remote history on a machine with none ("nothing new to publish"); `mise dot pull --dry-run` lists every `~/.config/ssh` and `~/.config/gnupg` file as `create` | spike, throwaway `HOME`, dry run |
| Age key as a declared secret | No write-if-missing for a plain file: `[bootstrap.files]` has none, `merge = "missing"` needs a structured file. Every plain `mise bootstrap` would stop for the key | mise docs, `bootstrap/files.md`, `dotfiles/edits.md` |
| Real `~/.ssh`, `~/.bashrc`, Omarchy's `~/.config/nvim` | `--force-dotfiles` moves the old file or folder into mise's state directory before linking (docs) | `dotfiles/managed.md` › Backups |
| Logging with `MISE_LOG_FILE` | **No**: task output never reaches the file (tested; the file stayed empty) | local test |
| Trust | `--from` trusts the config for that run only | `from-repository.md` |
| Omarchy refresh | Direct `pacman -Syu` is blocked by an Omarchy hook ("Woah partner"); `omarchy update -y` is unattended, never reboots, still needs sudo; a reboot is needed when the running kernel's modules are gone or `~/.local/state/omarchy/reboot-required` exists | VM run; `basecamp/omarchy` `bin/omarchy-update*` |
| Plain Arch refresh | `mise bootstrap --update` plus `system_packages.pacman_full_upgrade = true` runs one `pacman -Syu` when a package is missing; the setting exists from **mise 2026.12.16** (2026-12-23) | mise docs, `bootstrap/packages/pacman.md`; `settings.toml` at `v2026.12.16` |

## Goals

- `install` has five parts only: log the run, get its own mise, unlock sudo, log in to GitHub, hand over to
  `mise bootstrap --from …`.
- Every other precondition is a dots bootstrap step or mise config, so `mise bootstrap` on a fresh clone works too.
- The age key is asked for once, by mise's run, only when missing; never again on a rerun or a later bootstrap.
- The private history is restored inside the run, never published from a fresh machine.
- Omarchy: refreshed through `omarchy update -y`; when it needs a reboot, the run stops and says how to continue.
- Plain Arch: refreshed by mise's full upgrade. Debian/Ubuntu, macOS: `--update`.
- Rerun is the recovery: `bash ~/.local/share/dots/install` (the checkout's own `install`, so the same branch) or the
  one-liner; no cleanup.

## Non-goals and anti-goals

- No new mise-like machinery in dots where mise has the feature (clone, link, branch, update, git, backups).
- Never publish history from a machine that has not pulled it (`fetch-only` until the pull is done).
- Never bypass Omarchy's update path (`OMARCHY_ALLOW_DIRECT_PACMAN`), never reboot on the owner's behalf.
- Never print the age key or a decrypted file; never write the key anywhere but `config/age/keys.txt` (git-ignored).

## Approaches (picked by the owner)

- **History: Y (fully native), picked.** Restore it from a dots step with `mise dot origin set … --sync fetch-only`
  and `mise dot pull`. Rejected: X, adopting the history in `install` before the `--from` run (works, but keeps the
  age-key prompt and a second bootstrap in `install`).
- **Age key: a dots step, picked**, since mise has no write-if-missing for a plain file. Rejected: a
  `[bootstrap.secrets]` input with `--prompt-secrets` (every later plain `mise bootstrap` would stop for it); moving
  the key into a structured file for `merge = "missing"` (age and SOPS read only the plain identity file).
- **Logging: keep `install`'s `tee`**, and with it the sudo unlock (both built in `b9fc6d02`). Rejected:
  `MISE_LOG_FILE` (misses task output).
- **Getting mise: `install`'s own download with a pinned version, picked.** `MISE_VERSION` defaults to the
  version `min_version` names (mise.run reads it), so `install` never falls back to an older release inside mise.run's
  24-hour minimum release age, and stays in step with the config. Rejected: `mise generate install-script` (a
  committed `bin/mise` that downloads a pinned mise into mise's data directory): `install` arrives alone through
  `curl` and would have to fetch it too, the copy would not land in `~/.local/bin` where `# mise-cleanup:` swaps it
  for Homebrew's, and regenerating it overwrites any edit.
- **Omarchy refresh: a pre-packages step, picked**, so `install` and plain `mise bootstrap` behave the same.
  Rejected: an `install`-only block (to be moved later anyway).

## Design

### `install` (what stays)

1. Log: `tee` into `~/.local/state/dots/logs/` (as now).
2. `# mise-own:` its own mise in `~/.local/bin` (as now, `30fba2a7`), pinned:
   `MISE_VERSION="${MISE_VERSION:-v<min_version>}"`, the same version as `min_version` in `config/mise/config.toml`
   (a spec keeps the two equal).
3. `# sudo-unlock:` (as now, `b9fc6d02`), before the bootstrap.
4. GitHub: `gh auth login` and the run-scoped credential helper env (as now). `dots` is public; the helper is for
   the history fetch inside the run, so the `container` profile (no `history` step) skips both. That lets CI run
   `install` itself with `DOTS_PROFILE=container`, testing the real hand-over end to end.
5. Hand over (one run):

   ```sh
   mise bootstrap --from "$REPO${DOTS_BRANCH:+?ref=$DOTS_BRANCH}" --from-dir "$DOTS" --config-dir config/mise \
     -E "$PROFILE" --save-env --yes --force-dotfiles [--update] [--skip user, container only]
   ```

   - `--update` everywhere except Omarchy (`command -v omarchy`): there the Omarchy step refreshes, and mise's
     `pacman -Syu` would hit Omarchy's hook.
   - Omarchy, being without `--update`, also loses what `--update` does to the checkout. Review finding
     (2026-12-24): reruns on the VM would apply the new `install` to a stale checkout and ignore `DOTS_BRANCH`. So
     `# omarchy-checkout:` (Omarchy only, checkout present) checks out `DOTS_BRANCH` (else stays on its branch) and
     fast-forwards it before the hand-over; dirty, detached or diverged checkouts are kept. It must stay in
     `install`: mise reads the config from the checkout as it starts. Mise 2026.12.15 has no checkout-only update.
   - `--force-dotfiles` on every profile: mise backs up what it replaces (verify first, below).
   - `DOTS_BRANCH` becomes `?ref=<branch>`: per mise's docs ("Bootstrap project"), with `--update` mise checks that
     branch out and fast-forwards it, so `DOTS_BRANCH` switches an existing checkout; unset, the checkout stays on
     its branch (`--update` fast-forwards it). Verify that this also holds with `--config-dir` (check 3).
   - `--save-env` writes `config/mise/miserc.local.toml` through the link (the old reason for writing it by hand,
     a temporary `~/.config/mise`, is gone).
6. `# mise-cleanup:` (as now).

Removed from `install`: the apt `git`/`flatpak` pre-steps, the clone and `# checkout-update:` block (including the
`b4ce7df7` branch default), the age-key prompt, the `config.local.toml` recipients (already in `config.toml`), the
temporary `~/.config/mise` and `age.txt`, the `# age-link:` and `# gh-link:` blocks (moved into steps), the
`--adopt` run, `mise trust`, the hand-written `miserc.local.toml`, the `.bashrc`/`.ssh` move-aside loop. Their specs
go with them or move to the steps that take the logic over.

### New and changed bootstrap parts

All parts are hidden step files under `.mise/tasks/bootstrap/`, listed in `vars.dots_setup_parts`
(`config/mise/conf.d/tasks.toml`), run from the phase hooks in `config/mise/conf.d/bootstrap.toml`, as today.

- **pre-packages hook: `apt omarchy age`** (order matters: refresh, then ask for the key before the long installs).
  - `omarchy` (`bootstrap:omarchy:update`): skips unless `omarchy` is on `PATH`; runs `omarchy update -y` only when
    a system package is missing (`mise bootstrap packages status` with its missing-only exit code; builder confirms
    the flag); then, if Omarchy's reboot conditions hold, prints
    `Omarchy updated the system and needs a reboot. Reboot, then continue with: bash ~/.local/share/dots/install`
    and exits non-zero, which stops the run.
  - `age` (`bootstrap:age:key`, desktop): when `config/age/keys.txt` is missing or empty, read `DOTS_AGE_KEY` or ask
    on `/dev/tty` (hidden), require `AGE-SECRET-KEY-1…`, write it `0600`; then link `~/.config/age` →
    `config/age` when that path is a link or missing (the old `# age-link:` logic), so `age.identity_files` resolves
    before the dotfiles phase. No terminal and no `DOTS_AGE_KEY`: fail with a message naming `DOTS_AGE_KEY`.
- **pre-dotfiles hook: `history app-files`**.
  - `history` (`bootstrap:history:restore`, desktop): skips when `mise dot origin` already names the history
    repository. Otherwise `mise dot origin set <history> --sync fetch-only`, `mise dot pull`, then
    `mise dot origin set <history> --sync sync`. The history URL lives in one place (a `vars` entry), as
    `DOTS_HISTORY` does today, with `DOTS_HISTORY` overriding it.
  - `app-files` (`bootstrap:dotfiles:move-aside`): gains the old `# gh-link:` logic: a real `~/.config/gh` with a
    `hosts.yml` and no `config/gh/hosts.yml` → copy the login into `config/gh` (`0600`) before the dotfiles phase
    links `~/.config/gh`. The Linux nvim/ghostty/git loop (`722fcb7f`) is removed if the backup check below passes
    (mise's backups replace it); the macOS VS Code/Karabiner moves stay (apps rewrite them after install).
- **trust:** one step in the final `bootstrap` task runs `mise trust -q {{ vars.dots }}/config` (later shells need
  it; `--from` trusts only the run).

### mise config

- `config/mise/config.toml`: `min_version = "2026.12.16"`; `[settings]` `system_packages.pacman_full_upgrade = true`.
  Do not commit either until mise 2026.12.16 is in Homebrew (the owner's Mac) and past mise.run's 24-hour minimum
  release age (CI's `distros/bootstrap.sh` installs the latest release on purpose), so after 2026-12-24 18:15 UTC:
  an older mise rejects the whole settings file (seen on 2026-12-23). The `install` pin moves with `min_version`.
- The history URL as a var in `config/mise/conf.d/vars.yaml` (or `tasks.toml` vars), read by the `history` step.

### Verify before relying on it (builder, first task)

1. `--force-dotfiles` backs up a real `~/.ssh` folder with a key file instead of deleting it: in a temp `HOME`, a
   `[dotfiles]` symlink entry over a real folder, `mise dot apply --force`, then the file is under mise's state
   directory. If it is deleted, keep `install`'s move-aside loop for `.bashrc .profile .zshenv .ssh .gnupg` (as a
   step) and the Linux loop, and drop `--force-dotfiles` on hosts.
   - Result (2026-12-24): **Deleted — no backup created.** On mise 2026.12.15, both `mise dot apply --force --yes`
     and `mise bootstrap --only dotfiles --force-dotfiles --yes` over a real `~/.ssh-test` (containing `id_test`) and
     a real `~/.bashrc-test` ran `rm -rf ~/.ssh-test` and `rm ~/.bashrc-test` before `ln -sf`; neither file appeared
     under `MISE_STATE_DIR` or `HOME`. **Fallback triggered:** keep the `.bashrc .profile .zshenv .ssh .gnupg`
     move-aside loop (in `app-files`) and the Linux `~/.config/{nvim,ghostty,git}` loop, and drop `--force-dotfiles`
     on hosts.
2. `mise bootstrap packages status` exit code for "something missing".
   - Result (2026-12-24): `mise bootstrap packages status` exits `0` whether packages are missing or installed.
     `mise bootstrap packages status --missing` exits `1` when any package is missing (`brew
     dots-nonexistent-pkg-xyz-99999 missing`) and `0` when all are installed (`brew git 2.98.0 installed`).
3. `?ref=<branch>` with `--update` switches an existing `--from-dir` checkout made with `--config-dir` to that branch
   (local repos in a temp `HOME`; no network). If it refuses, document "switch the checkout first" instead.
   - Result (2026-12-24): **Switches.** `mise bootstrap --from file://<bare>?ref=main --from-dir <t>/dots
     --config-dir config/mise --yes` cloned `main` and linked `~/.config/mise -> <t>/dots/config/mise`; rerunning
     with `?ref=other --update --yes` exited `0` and switched `<t>/dots` to `other`; rerunning with no `?ref=` and
     `--update --yes` exited `0` and stayed on `other`. Without `--update`, `?ref=other` left the existing checkout
     on `main`.
4. A real `mise dot pull` decrypts with the key at `config/age/keys.txt` through the `~/.config/age` link: only on
   the owner's VM (needs the real key and history), as part of the final VM run.

## Order of work

1. Verifications 1–3; record results in the commit body of the first step that relies on them.
2. Steps `age`, `history`, `omarchy`, `trust`; `app-files` gh logic; hooks and parts table; specs per step.
3. `install` slimmed to the five parts; specs for what remains and for the hand-over flags.
4. Containers: Arch and Debian images still build and pass (`distros/bootstrap.sh` unchanged unless the steps need
   it; the container profile skips `age` and `history`).
5. Docs: README Install (what install does, the reboot-and-continue line, where mise keeps backups), BOOTSTRAP
   (overview, steps table, Gotchas), REINSTALL runbook.
6. After mise 2026.12.16 is generally available: `min_version`, `pacman_full_upgrade`, the `--update` hand-over spec.
7. Owner's VM run over its current state, then on a fresh Omarchy VM if possible.

## Left to the builder

- Exact names of vars and step files beyond those above; message wording; spec layout per step.
- How the `omarchy` step reads Omarchy's reboot conditions (replicate the two checks or call
  `omarchy update restart --reboot-only` and inspect its output).
