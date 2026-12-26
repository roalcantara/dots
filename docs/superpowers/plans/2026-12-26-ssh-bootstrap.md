# SSH keys after `mise bootstrap` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking: tick each step (`- [x]`) when it is done, before the next task.

**Goal:** on a desktop machine, after `install`, git signs and pushes over SSH on macOS and Linux; a bootstrap that
stops early still restores the keys when it can, and says which command finishes the run.

**Architecture:** `install`'s `history-after` block learns to run after a partial bootstrap; a new Linux step
`bootstrap:ssh:agent` (in the `secrets` part) starts one agent and links `~/.ssh/agent` to it; `[bootstrap.ssh.config]`
points Linux hosts at that link and carries the public `github`/`bitbucket` entries; a doctor check reports a missing
or unloaded signing key and an unparsable SSH config.

**Tech Stack:** bash, mise bootstrap (TOML), Bun specs (`bun:test`), Docker.

**Spec:** `docs/superpowers/specs/2026-12-26-ssh-bootstrap-design.md`, the only source of decisions. Decide only what
it lists under "Left to the builder"; anything else undecided: stop and ask the owner.

## Global Constraints

- Git through the SOPS wrapper, under a name the profile does not define (it has a `g`):
  `sg() { command git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`.
- Stage named paths only; never `git add -A`, `git add .`, `git commit -a`. No push, no PR.
- Commits: Conventional Commits, capitalized description, header ≤ 50 chars, body lines ≤ 72, ending with
  `Co-Authored-By: <your model> <noreply@anthropic.com>`. One commit per task. Commits are signed: they need
  Task 0 done.
- Never print private keys or the decrypted `config/ssh/keys/config` beyond the lines a step edits. `rds-tunnel`
  never leaves the encrypted file (the repo is public).
- Uncommitted files you did not change belong to the owner: never stage, edit or revert them.
- Branch `fix/install-omarchy` (the work fixes its install path), in `~/.local/share/dots`.

## Task 0: Unblock signed commits (owner)

- [x] The owner runs `mise run dots setup history secrets` from `$HOME` (pulls `~/.config/ssh` from `dots-history`,
      asks the passphrases on the terminal).
- [x] `ssh-keygen -lf ~/.ssh/id_ed25519_github.pub` prints a fingerprint.
- [x] Commit the staged clipboard fix (`fix(nvim): Auto-detect the clipboard provider`, message in the session).

## Task 1: Spike the unknowns

The spec's "Verify before relying on it", on this Omarchy machine and in the desktop container. Record each result in
the spec under that heading (commit with the task).

- [x] `gcr-ssh-agent`: start `gcr-ssh-agent.socket`, `ssh-add` the GitHub key, then
      `echo t | ssh-keygen -Y sign -n git -f ~/.ssh/id_ed25519_github.pub` with `SSH_AUTH_SOCK=$XDG_RUNTIME_DIR/gcr/ssh`.
      Note whether the prompt offers unlock at login. If signing fails, the step uses OpenSSH's agent only.
- [x] Symlinked socket: `ln -s` the socket to `~/.ssh/agent`, `ssh -o IdentityAgent=~/.ssh/agent -T git@github.com`.
- [x] `mise bootstrap ssh apply --dry-run` with a test `[bootstrap.ssh.config."*"]` while `~/.ssh` is a symlink:
      refused or not.
- [x] Debian desktop image: `ls /usr/lib/systemd/user/ssh-agent.socket`. If missing, Task 3 declares the unit in
      `[bootstrap.linux.systemd.units]`. (Deferred to Task 6: no image built.)
- [x] `docs(spec): Record SSH bootstrap spike results`.

## Task 2: `install` restores secrets after a partial bootstrap

Files: `install` (block `history-after`), `test/integration/bootstrap/install-history-after.spec.ts`.

- [x] Spec first: replace "does nothing after a failed or stopped bootstrap" with
      - "restores after a failed bootstrap once ~/.ssh links to ~/.config/ssh", exit code stays bootstrap's;
      - "does nothing after a failure before the dotfiles phase (no ~/.ssh link)";
      - "prints the commands that finish the run after a failure" (`mise bootstrap --only task`, and
        `mise run dots setup history secrets` when the restore did not run).
- [x] Run it: the new cases fail.
- [x] Change the block: condition `[ -z "${bootstrap_status:-}" ] || [ "$(readlink "$HOME/.ssh")" = .config/ssh ]`
      (match how mise writes the relative link; check with `readlink ~/.ssh` on this machine), keep the first non-zero
      status, print the hints on failure.
- [x] `bun test test/integration/bootstrap/install-history-after.spec.ts` passes.
- [x] Update `docs/BOOTSTRAP.md` (the `history` row and the install section) to match.
- [x] `fix(install): Restore secrets after a partial run`.

## Task 3: `bootstrap:ssh:agent` on Linux

Files: `.mise/tasks/bootstrap/ssh/agent.sh` (new), `config/mise/conf.d/tasks.toml` (`secrets` part),
`config/mise/conf.d/dotfiles.toml` (environment.d entry), `test/integration/bootstrap/ssh-agent.spec.ts` (new),
`docs/BOOTSTRAP.md`.

- [x] Swap the link (first decision; superseded by Task 3b, harmless: same content).
- [x] Spec first, with stub `systemctl`, `ssh-add`, `ssh-keygen` (11 cases); it failed without the step.
- [x] Write the step; shellcheck and shfmt clean; spec passes.
- [x] Add `bootstrap:ssh:agent` after `bootstrap:ssh:keychain` in the `secrets` part; baseline order and docs specs.
- [x] Real run here: `gcr-ssh-agent.socket` enabled, `~/.ssh/agent` links to `/run/user/1000/gcr/ssh`.
- [x] Drop the `IdentityAgent` entry (second decision); write `~/.config/environment.d/50-dots-ssh-agent.conf` as a
      Linux `[bootstrap.files]` entry plus its directory (`[dotfiles]` has no `os`; mise does not create the parent);
      systemd's generator yields `SSH_AUTH_SOCK=/home/roalcantara/.ssh/agent`.
- [x] `docs/BOOTSTRAP.md` row and troubleshooting say `SSH_AUTH_SOCK`, not `IdentityAgent`.
- [x] `feat(ssh): Start an SSH agent on Linux`.

## Task 3b: Track `~/.ssh` in place

Files: `config/mise/config.toml`, `config/mise/conf.d/dotfiles.toml`, `config/mise/conf.d/bootstrap.toml`,
`.mise/tasks/bootstrap/dotfiles/move-aside.sh`, `test/integration/bootstrap/move-aside-home.spec.ts`, docs that name
`~/.config/ssh` (`grep -rn "config/ssh" README.md docs config/mise`).

- [x] Spec first: move-aside renames a real `~/.config/ssh` to `~/.ssh` when `~/.ssh` links to it; leaves a real
      `~/.ssh` alone; still moves `.bashrc`, `.profile`, `.zshenv`, `.gnupg` aside; second run changes nothing.
- [x] Config: track `~/.ssh` (encrypt, same excludes), drop the `~/.config/ssh` track entry and the `~/.ssh` link,
      directory entry `~/.ssh` `0700`.
- [x] Migrate here: stop the history watcher, `mise run bootstrap:dotfiles:move-aside`, `mise dot save`, start it.
      Check: `~/.ssh` is a real `0700` folder, `mise dot paths` lists `~/.ssh`, `mise dot status` has no conflict,
      signing and `ssh -T git@github.com` work.
- [x] Docs: README "Secrets", `docs/BOOTSTRAP.md` (move-aside row), `docs/REINSTALL.md`, comments.
- [x] Found on the way: the restic allowlist covered the keys only through `~/.config`; `~/.ssh` added. `install`'s
      partial-run check moved from the `~/.ssh` link to the `~/.gnupg` link (still made by the dotfiles phase).
- [x] `feat(ssh): Track ~/.ssh in place`.

## Task 4: Doctor check for the signing key

Files: `.mise/tasks/doctor/ssh-signing.sh` (new), `config/mise/conf.d/tasks.toml` (`[doctor.checks.ssh-signing]`),
`test/integration/bootstrap/doctor-checks.spec.ts`, `docs/BOOTSTRAP.md` (troubleshooting; `docs/DOCKER.md` has no
checks list).

- [x] Spec first: "does not apply" under the container profile; fails naming `mise run dots setup history secrets`
      when the signing key file is missing; fails naming `ssh-add` when the agent lacks it; fails when
      `ssh -G github.com` fails; passes otherwise.
- [x] Write the task and the check; spec passes; `mise doctor project` passes here.
- [x] `feat(doctor): Check the SSH signing key`.

## Task 5: Public Host entries in TOML

Files: `config/mise/conf.d/bootstrap.toml`, live `~/.ssh/config`.

- [x] `[bootstrap.ssh.config.github]` and `[bootstrap.ssh.config.bitbucket]` (`hostname`, `identity_file`,
      `identities_only = true`), copied from the live file.
- [x] Live `~/.ssh/config`: `IgnoreUnknown UseKeychain` first (present already), delete the two entries with a script
      that prints nothing else.
- [x] `mise bootstrap ssh apply --dry-run` shows only the region; apply; `ssh -G github` resolves `github.com` and the
      GitHub key; `ssh -T git@github.com` authenticates; `mise dot save`.
- [x] `feat(ssh): Declare public Host entries in mise`.

## Task 6: Gates

- [x] `mise run test:specs`, `hk check --all`, `mise doctor project`. Results (2026-12-26, Omarchy): doctor 5 passed;
      `hk check --all` green except taplo on the owner's uncommitted `config/mise/config.toml` edit; `test:specs`
      stops at a BDD scenario that fails on Omarchy (`/usr/bin/usage` 7.3.0 ahead of Homebrew's), so the Bun specs ran
      directly: 62 failures on HEAD, all also failing on 558184fd (90 there), none new.
- [ ] (Blocked: no access to the Docker socket here; the owner has the same problem.) Bootstrap changed: `mise run build --local --distro debian --tag ssh` and
      `mise run test --image dots:debian-ssh` pass (and `--distro arch`).
- [ ] Tell the owner the result, and the `rds-tunnel` `IdentityFile ec2-user` note from the spec.
