# SSH keys after `mise bootstrap` Design

**Goal:** after `install` (or `mise bootstrap` plus `mise run dots setup history secrets`) on a desktop machine, macOS or
Linux, `git commit` signs and `git push` over SSH works, without a hand-run step, and a run that stops early says so
and names the one command that finishes it.

**Status:** approved by the owner on 2026-12-26 (parts 1 to 4 of the proposal).

## Why

On the Omarchy machine (2026-12-26) the clipboard bug in `config/nvim/lua/config/options.lua` failed the Neovim step,
so `mise bootstrap` exited non-zero. `install` runs `dots setup history secrets` only when bootstrap succeeded
(`install`, block `history-after`), so the private history was never pulled: `~/.ssh` links to an empty
`~/.config/ssh`, `mise dot status` shows no repository, and every signed commit fails with
`Couldn't load public key ~/.ssh/id_ed25519_github.pub`. Nothing said so: one optional step cost the SSH keys.

Two more gaps showed up:

- **Linux has no agent step.** Git signs through the agent (`user.signingkey` is the `.pub` file; `ssh-keygen -Y sign`
  fetches the private half from the agent). macOS has `bootstrap:ssh:keychain` and the `ssh-add` LaunchAgent; Linux
  has nothing, and the three keys are passphrase-protected.
- **The SSH config breaks Linux OpenSSH.** `config/ssh/keys/config` sets `UseKeychain yes` under `Host *`, an Apple-only
  option. Without `IgnoreUnknown UseKeychain`, Linux `ssh` rejects the whole file
  (`Bad configuration option: usekeychain`, exit 255).

## What mise offers (and does not)

From `mise bootstrap --help`, the schema in the mise binary (2026.12.16) and https://mise.jdx.dev/bootstrap/ssh.html:

- `[bootstrap.ssh.config."<pattern>"]` keeps `Host` entries in a marked region of `~/.ssh/config`, which must be a
  regular file. Keys: `hostname`, `user`, `port`, `identity_agent`, `identity_file`, `identities_only`, `os`. No
  `UseKeychain`, `AddKeysToAgent`, `LocalForward` or `IgnoreUnknown`.
- mise "never creates, reads, or copies a private key". Putting keys on disk stays with the private history
  (`[dotfiles]."~/.config/ssh"`, `mode = "track"`, `encrypt = true`).
- `[bootstrap.linux.systemd.units]` writes service and timer units (no socket units) to `~/.config/systemd/user`.
- `[bootstrap.ssh.authorized_keys]` is for machines others log in to; out of scope.

## Design

### 1. `install` finishes the secrets after a partial bootstrap

- The `history-after` block runs when bootstrap succeeded **or** when it failed after the dotfiles phase, detected by
  `~/.ssh` being a link to `~/.config/ssh` (the dotfiles phase made it). Before that phase there is no `~/.ssh` link
  and nothing to restore into, so it stays skipped.
- `install` still exits with bootstrap's status (the first failure wins), so a failed run never looks green.
- When bootstrap failed, `install` prints which part to rerun:
  `mise bootstrap --only task` for the failed steps, and, if the history step did not run,
  `mise run dots setup history secrets`.

### 2. A Linux agent that remembers the passphrase

- New step `bootstrap:ssh:agent` (`.mise/tasks/bootstrap/ssh/agent.sh`, desktop profile, Linux only), added to the
  `secrets` part after `bootstrap:ssh:keychain`. It:
  1. picks the agent: `gcr-ssh-agent.socket` when that user unit is installed (GNOME Keyring's agent, which saves the
     passphrase in the login keyring, the Linux counterpart of Keychain), else OpenSSH's `ssh-agent.socket`;
  2. enables and starts that socket (`systemctl --user enable --now`), and stops the other one if it is running, so a
     single agent holds the keys;
  3. links `~/.ssh/agent` to its socket (`%t/gcr/ssh` or `%t/ssh-agent.socket`). `~/.ssh/agent` is already excluded
     from the history (`config/mise/config.toml`);
  4. loads `~/.ssh/id_ed25519_github` when the agent lacks it and a terminal is there (`ssh-add` on `/dev/tty`),
     else prints the `ssh-add` command. With gcr the passphrase prompt offers to unlock it at login.
- `config/mise/conf.d/bootstrap.toml` points every host at it on Linux:
  `[bootstrap.ssh.config."*"]` with `identity_agent = "~/.ssh/agent"` and `os = ["linux"]`.
- Safe to repeat: every action checks its state first.

### 3. `mise doctor project` checks the signing key

New `[doctor.checks.ssh-signing]` (`config/mise/conf.d/tasks.toml`) running a repo task `doctor:ssh-signing`. On a
desktop profile, outside containers, it fails when:

- `git config user.signingkey` names a missing file (the message names the restore command);
- the agent does not hold that key (the message names `ssh-add` or the macOS Keychain step);
- `ssh -G github.com` fails to parse the config (catches the `UseKeychain` case).

### 4. Public `Host` entries move into TOML

- `github` and `bitbucket` move to `[bootstrap.ssh.config.github]` and `[bootstrap.ssh.config.bitbucket]`
  (`hostname`, `identity_file`, `identities_only`). Their host names and key file names are already public.
- `Host *` (it sets `AddKeysToAgent`, `UseKeychain`, `PreferredAuthentications`, `StrictHostKeyChecking`, which the
  TOML cannot express) and `rds-tunnel` (a work bastion address and database endpoint: **must stay encrypted**, the
  repo is public) stay in the encrypted file.
- The encrypted file gains `IgnoreUnknown UseKeychain` as its first directive, so Linux OpenSSH accepts it.
- The live `~/.config/ssh/config` (history) loses the two moved entries and gains the `IgnoreUnknown` line; mise then
  appends its region. ssh uses the first value it finds, so a leftover duplicate would win over the region: the step
  that moves them deletes them from the file.
- Noticed, left to the owner: `rds-tunnel` has `IdentityFile ec2-user`, which reads like a typo for `User ec2-user`.

## Verify before relying on it

- That `gcr-ssh-agent` signs (`ssh-keygen -Y sign` through it) and offers the unlock-at-login checkbox. If it cannot
  sign, use OpenSSH's agent everywhere and record it.
- That `identity_agent` accepts a `~/` path to a symlink and that ssh follows it to the socket.
- That Debian (the desktop container) ships a `ssh-agent.socket` user unit. If not, declare one in
  `[bootstrap.linux.systemd.units]` (service running `ssh-agent -D -a %t/ssh-agent.socket`).
- Whether `mise bootstrap ssh apply` refuses `~/.ssh/config` when `~/.ssh` itself is a symlink (the docs refuse a
  symlinked file, not a symlinked folder).

### Spike results (2026-12-26, Omarchy, mise 2026.12.16)

- **gcr-ssh-agent signs.** With only `gcr-ssh-agent.socket` started, `ssh-add -l` lists the `~/.ssh` keys that have a
  `.pub` next to them (no `ssh-add` needed), and a signed `git commit` asked the passphrase in a GNOME Keyring dialog
  and produced a good signature (commit `3f4b2ffa`). The step's `ssh-add` is only the fallback for OpenSSH's agent.
- **A symlinked socket works**, also as a `~/` path: `ssh -o IdentityAgent=<link>` authenticated to GitHub.
- **mise refuses a symlinked `~/.ssh/config`:** `refusing to edit non-file path: ~/.ssh/config`. The history keeps
  `~/.config/ssh/config` as a link to `keys/config`, so part 2's `identity_agent` entry and part 4 need a decision
  (below).
- **The history copy of the config already has `IgnoreUnknown UseKeychain`** (line 7); only the repo copy
  `config/ssh/keys/config` lacks it. The repo's `config/ssh` is not linked anywhere and has drifted from the history.
- Debian's `ssh-agent.socket`: not checked yet (no desktop image built); Task 6's container build checks it.
- **gcr remembers the passphrase:** its dialog offered "unlock whenever I'm logged in" (ticked), the Linux
  counterpart of Keychain.

**Decision (owner, 2026-12-26): swap the link.** `~/.config/ssh/config` becomes the regular file and `keys/config` a
link to it, recorded by the history (same content, so macOS gets the layout on its next pull). mise then manages its
region in that file on both systems. The swap happens in Task 3, before the first `mise bootstrap ssh apply`.

## Left to the builder

- Wording of messages, test seams, and how the step finds the socket path.

## Out of scope

- Per-machine hardware keys (Secretive, ssh-tpm-agent). This machine has no TPM. Worth its own ADR.
- `authorized_keys`.
