# Bootstrap review: `install` to the last `mise bootstrap` step

- Date: 2026-12-27
- Reviewed: `fix/install-omarchy` @ `715077d5`
- Fixes: F1 to F9 on the local branch `fix/install-review`
- mise: docs and source at `v2026.12.18` (installed), release notes `v2026.12.15` to `v2026.12.19`

**Question:** where does the install flow break, which custom steps does mise now cover, and what do similar projects do
better?

**Answer:** the design holds: `mise bootstrap --from … --config-dir` is the documented way to keep mise's config inside a
dotfiles checkout. Nine faults needed fixing, mostly in reruns and in handling `~/.ssh`. The largest gap against similar
projects is testing: no CI job runs `install` on macOS, or runs it twice.

"Reproduced" means run in a throwaway `HOME` with stubbed `mise` and `sudo`. "By reading" means it follows from the code
or docs and was not run.

## Faults

### F1. A leftover reboot marker hides the real result (high, reproduced)

`install` reads `~/.local/state/dots/reboot-required` but never clears it before the run. `bootstrap:omarchy:update` also
writes it under a plain `mise bootstrap` or `mise run dots setup`, where nothing removes it. On the next `install`:

| `mise bootstrap` result | `install` says | Exit | Keys restored |
| --- | --- | --- | --- |
| succeeds | "reboot needed" | 0 | no |
| fails (exit 7) | "reboot needed" | 0 | no |

**Fix:** remove the marker at the start of `install`. Tried on a copy: the run then ends with `install: done` and
restores the keys.

### F2. An old `~/.local/bin/mise` blocks every rerun (high, reproduced)

`install` downloads mise only when the file is missing or a link. ADR 0006 accepts that `MISE_VERSION` pins only the first
download, but `min_version` has since become a hard floor. With mise 2026.12.10 and today's config:

```text
mise ERROR mise version 2026.12.16 is required, but you are using 2026.12.10
```

Each `min_version` bump therefore stops `install` on every other machine until someone runs `mise self-update` by hand.
That command does work under the newer config.

**Fix:** download the pinned version when the installed one is older; never downgrade. Update ADR 0006's consequence.

### F3. `move-aside` can take `~/.ssh` away (high, reproduced)

[`move-aside.sh`](../../../.mise/tasks/bootstrap/dotfiles/move-aside.sh) moves a real `~/.ssh` unless
`mise dot status` shows a connected history. Two cases go wrong:

- **A host you reach over SSH:** `~/.ssh/authorized_keys` is moved too. New key logins fail from then on, unless the
  history restores that file.
- **A connected machine where `mise dot status` fails:** an error reads as "not connected", so the live, tracked `~/.ssh`
  is moved. `bootstrap:history:restore` then skips when it sees a connected history, so nothing puts it back. How the
  history watcher would treat the missing files was not tested.

On a fresh machine it also moves the `~/.ssh/config` that `[bootstrap.ssh]` wrote a few steps earlier (by reading).

**Fix:** leave `~/.ssh` alone when the status command fails, and keep `authorized_keys` in place.

### F4. Plain Arch gets a partial upgrade (medium, by reading)

`install` passes `--update` everywhere but Omarchy. On Arch that runs `pacman -Sy` and then `pacman -S <packages>`, which
Arch does not support. `system_packages.pacman_full_upgrade` fixes it and is `false` here. This is Task 9 of the
[install plan](../plans/2026-12-24-install-native-mise.md); its gate is open.

### F5. The first macOS install cannot clone `kb-raycast` (medium, by reading)

[`tiling/checks.sh`](../../../.mise/tasks/bootstrap/tiling/checks.sh) clones a private repository from
`git@github.com:`, but the SSH keys arrive only after `mise bootstrap` ends. The clone warns, and `install` then reruns
only `history secrets`, so it stays missing until the next full bootstrap.
[`gopass/store.sh`](../../../.mise/tasks/bootstrap/gopass/store.sh) already avoids this with HTTPS and the `gh` login.

**Fix:** clone over HTTPS the same way.

### F6. A cut-off download can run half a command (low, reproduced)

Under `curl | bash`, bash runs lines as they arrive. Cut inside the hand-over command, the script ran
`mise bootstrap --from <url>` without `--from-dir`, `--config-dir` or a profile, and exited 0. Most other cut points end in
a syntax error.

**Fix:** put the body in `main()` and call it on the last line.

### F7. A failed GitHub login ends without a next step (low, reproduced)

If `gh auth login` fails or is cancelled, `set -e` ends `install` before its "setup failed; fix it, then…" message.

**Fix:** print the same guidance there.

### F8. Files in `~/.ssh` before the first run block the key restore (high, reproduced)

Found by the container test after F3. mise tracks `~/.ssh`, so a file already there makes it save checkpoints on this
machine. `mise dot origin set` then refuses to connect ("local and origin histories are unrelated"), on every rerun, and
no SSH or GPG key arrives.

**Fix:** on a machine never connected, move mise's local history to
`~/.local/state/dots/pre-install-<timestamp>/mise-history`, then connect. Nothing is deleted. Checked with the real mise
and a running watcher.

### F9. Omarchy asks for the `sudo` password twice in a row (medium, reproduced)

`sudo` accepts a ticket only on the terminal where it was given. `omarchy update` re-runs itself in `script` to keep a
log, which is a new terminal, so it asks again right after `install` did; a reboot in the middle makes that four times.
`install` also stopped refreshing the ticket after one failed refresh, and never started when a ticket was already there.

**Fix:** run the update with `OMARCHY_UPDATE_LOGGED=1`, as Omarchy's channel switch does, and keep refreshing. In an Arch
container with real `sudo` and a stand-in for `omarchy update`, the prompts went from two to one. A reboot still costs one.

## Why the specs missed these

All 85 `install-*`, `move-aside-*` and `history-restore` tests pass. The `install` specs mostly extract one marked block
and run it alone, so nothing covers state left by an earlier run. `install-mise-own.spec.ts` asserts that an existing mise
is reused, which is F2 written down as intended behaviour.

**Fix:** add one spec that runs the whole script with stubs: fresh, rerun, failed, reboot stop, leftover marker.

## Custom steps against mise today

| Step | Verdict | Why |
| --- | --- | --- |
| Manual `xcode-select --install` (README) | **mise does this** | `mise --no-config bootstrap macos command-line-tools apply` runs before the clone, with no dialog |
| `history` in the pre-dotfiles hook | **Remove** | mise marks every bootstrap run, so the step always defers or has nothing to do |
| `dots_profiles` and the `mise_env` fallbacks | **Simplify** | Since 2026.12.17, a `mise` started by a hook keeps `-E`; needs `min_version` raised |
| `move-aside` loops for shell files, nvim, ghostty, git, karabiner and VS Code | **Mostly covered** | `--force-dotfiles` now keeps backups; plain `mise bootstrap` would need the flag too |
| Cloning `kb-raycast` and the gopass store | **Could move** | `[bootstrap.repos]` has `optional = true`; no `os` key, so it needs a platform config file |
| `omarchy-checkout` block | **Still needed** | `--update` moves the checkout and refreshes packages together |
| Log `tee` and `sudo` unlock | **Still needed** | mise prompts for `sudo` only when stderr is a terminal |
| `age:key` | **Still needed** | `[bootstrap.secrets]` feeds templates; it does not write a plain file only when missing |
| Homebrew and the Brewfile | **Keep** | Decided earlier (reasons in `conf.d/system.toml`); nothing found here reopens it |
| Docker group, apt options, SSH agent, Keychain | **Still needed** | No matching section found in the docs |

## Similar projects

Read on 2026-12-27, not run. Stars are from the GitHub API that day.

| Project | Built on | Worth borrowing |
| --- | --- | --- |
| [risu729/dotfiles](https://github.com/risu729/dotfiles) (6) | mise bootstrap | Installer runs **twice** in CI, on Linux and macOS; `main()` guard; checks the mise version; installs the Command Line Tools |
| [nicknisi/dotfiles](https://github.com/nicknisi/dotfiles) (3,012) | mise bootstrap | `install.sh --dry-run`; tests a real hook with fake system commands |
| [mokevnin/dotfiles](https://github.com/mokevnin/dotfiles) (449) | mise bootstrap | `mise bootstrap --dry-run` on a macOS runner for each PR |
| [pmmmwh/dotfiles](https://github.com/pmmmwh/dotfiles) (21) | mise bootstrap | Same `--from --config-dir` hand-over, no wrapper script |
| [johnsyweb/dotfiles](https://github.com/johnsyweb/dotfiles) (13) | mise bootstrap | Same hand-over, no wrapper script |
| [geerlingguy/mac-dev-playbook](https://github.com/geerlingguy/mac-dev-playbook) (7,060) | Ansible | Full run on two macOS versions, then a second run that must change nothing |
| [felipecrs/dotfiles](https://github.com/felipecrs/dotfiles) (397) | chezmoi | Container tests across several distributions and variants |
| [twpayne/dotfiles](https://github.com/twpayne/dotfiles) (476) | chezmoi | About 25 lines that end in `exec chezmoi init` |
| [thoughtbot/laptop](https://github.com/thoughtbot/laptop) (8,551) | Shell | An exit trap that always reports failure |

Omarchy was cloned too, but its installer was not reviewed.

This repo is ahead of most of them on secrets, encrypted history and reboot handling. That also
accounts for much of its longer `install`.

## Improvements, in suggested order

1. **CI: run `install` twice** in the Debian and Arch jobs. Cheap, and it covers reruns, where F1 and F2 live.
2. **CI: a macOS job.** Start with `mise bootstrap --dry-run`; a full run on a macOS runner can follow.
3. **Command Line Tools from `install`,** which removes the README's manual step.
4. **Remove `history` from the pre-dotfiles hook.**
5. **Raise `min_version` to 2026.12.17 or later** and drop the profile plumbing. Do this after F2, or it strands machines.
6. **One backup mechanism:** reduce `move-aside` to what `--force-dotfiles` cannot do (the `gh` login, `~/.ssh`, the
   `~/.agents/commands` folder). Needs a design decision, because plain `mise bootstrap` relies on it today.

## Docs that no longer match

- `README.md` says a plain `mise bootstrap` on a clone "behaves the same"; it defers the history restore.
- `config/mise/conf.d/bootstrap.toml` says hooks do not receive `MISE_ENV`; they do since 2026.12.17.
- `ssh/agent.sh` points to `conf.d/dotfiles.toml` for the `environment.d` file; it is in `conf.d/bootstrap.toml`.
- ADR 0006 says the macOS LaunchAgent path was not checked. It is right on this Mac:
  `dev.mise.mise-history` runs `~/.local/bin/mise`.

- `conf.d/system.toml` cites commit `da666c2`, which is not in this clone.

## Not covered

- No `install` run on a real machine; the Arch container test covers the fixes, and the Omarchy VM run (Task 10,
  Step 5) is still open.
- This Mac was only checked for drift: `mise bootstrap status --missing` exits 0.
