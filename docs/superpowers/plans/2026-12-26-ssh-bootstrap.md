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
`config/mise/conf.d/bootstrap.toml`, `test/integration/bootstrap/ssh-agent.spec.ts` (new), `docs/BOOTSTRAP.md`.

- [ ] Spec first, with stub `systemctl`, `ssh-add`, `ssh-keygen` on `PATH` and a fake unit dir
      (`DOTS_SYSTEMD_USER_DIR`) and runtime dir (`XDG_RUNTIME_DIR`):
      - exits 0 without calls on macOS (`DOTS_UNAME=Darwin`) and under the container profile;
      - picks `gcr-ssh-agent.socket` when its unit file exists, else `ssh-agent.socket`; enables it, stops the other;
      - links `~/.ssh/agent` to `$XDG_RUNTIME_DIR/gcr/ssh` or `$XDG_RUNTIME_DIR/ssh-agent.socket`, replacing only a
        link, never a real file;
      - skips `ssh-add` when the key's fingerprint is already listed; without a terminal prints the `ssh-add` command;
      - a second run makes no changes.
- [ ] Run it: fails (no step).
- [ ] Swap the link (spec decision): in `~/.config/ssh`, replace the `config` link by the file it points to and make
      `keys/config` a link to `../config`; `ssh -G github.com` still exits 0; `mise dot save`.
- [ ] Write the step, header like `ssh/keychain.sh` (`#MISE hide=true`, `extends="bootstrap_step"`, `raw=true`,
      `#DOTS artifact=-`), sourcing `_lib.sh`, `has_profile desktop || exit 0`, `bootstrap_init`, `is_macos && exit 0`.
- [ ] Add `bootstrap:ssh:agent` after `bootstrap:ssh:keychain` in the `secrets` line of `vars.dots_setup_parts`, help
      text "… SSH Keychain (macOS) or agent (Linux)".
- [ ] `config/mise/conf.d/bootstrap.toml`: `[bootstrap.ssh.config."*"]` `identity_agent = "~/.ssh/agent"`,
      `os = ["linux"]`, with a comment pointing at the step.
- [ ] Spec, `bootstrap-structure.spec.ts`, `part-order.spec.ts`, `dots-setup.spec.ts` pass.
- [ ] On this machine: `mise run bootstrap:ssh:agent`, then `ssh -T git@github.com` and a signed `git commit --dry-run`
      equivalent (`echo t | ssh-keygen -Y sign …`) work.
- [ ] `docs/BOOTSTRAP.md`: add the step's row next to `bootstrap:ssh:keychain`.
- [ ] `feat(ssh): Start an SSH agent on Linux`.

## Task 4: Doctor check for the signing key

Files: `.mise/tasks/doctor/ssh-signing.sh` (new), `config/mise/conf.d/tasks.toml` (`[doctor.checks.ssh-signing]`),
`test/integration/bootstrap/doctor-checks.spec.ts`, `docs/DOCKER.md` (doctor checks list).

- [ ] Spec first (pattern: `doctor-checks.spec.ts`): "does not apply" under the container profile; fails naming
      `mise run dots setup history secrets` when the signing key file is missing; fails naming `ssh-add` when the agent
      lacks it; fails when `ssh -G github.com` fails; passes otherwise.
- [ ] Run it: fails.
- [ ] Write the task and the check.
- [ ] Spec passes; `mise doctor project` passes on this machine after Task 3.
- [ ] `feat(doctor): Check the SSH signing key`.

## Task 5: Public Host entries in TOML

Files: `config/mise/conf.d/bootstrap.toml`, `config/ssh/keys/config` (encrypted), live `~/.config/ssh/config`.

- [ ] Add `[bootstrap.ssh.config.github]` and `[bootstrap.ssh.config.bitbucket]` (`hostname`, `identity_file`,
      `identities_only = true`), copied from the encrypted file's two entries.
- [ ] In `config/ssh/keys/config`: insert `IgnoreUnknown UseKeychain` before `Host *`, delete the `github` and
      `bitbucket` entries. Edit with a script that touches only those lines; do not print the file.
- [ ] Same edit in `~/.config/ssh/config` (history copy) when it exists.
- [ ] `ssh -G -F config/ssh/keys/config github.com` exits 0; `mise bootstrap ssh apply --dry-run` shows only the
      region; apply; `ssh -G github` resolves `github.com` and the GitHub key; `ssh -T git@github.com` authenticates.
- [ ] `g show :config/ssh/keys/config | head -3` is still SOPS-encrypted after staging (`mise doctor project`'s
      `sops-encrypted` check passes).
- [ ] `mise dot save` records the history copy.
- [ ] `feat(ssh): Declare public Host entries in mise`.

## Task 6: Gates

- [ ] `mise run test:specs`, `hk check --all`, `mise doctor project` green.
- [ ] Bootstrap changed: `mise run build --local --distro debian --tag ssh` and
      `mise run test --image dots:debian-ssh` pass (and `--distro arch`).
- [ ] Tell the owner the result, and the `rds-tunnel` `IdentityFile ec2-user` note from the spec.
