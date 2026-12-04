# Rex leftovers: login agents and the new terminal's screen

## Intent

The aborted `feat/rex-default-terminal` branch left two visible problems on `main`:

1. At login a Ghostty window and a Rex window open. Expected: Ghostty runs in the background with no window, and
   Rex does not start.
2. `fn+return` on space 6 (external display) shows a small Ghostty window on the built-in display, then moves and
   tiles it on space 6. Expected: the window appears on space 6 directly.

## Findings

- The branch's bootstrap installed `~/Library/LaunchAgents/dev.mise.rex.plist`. `main` no longer declares it, but
  `mise bootstrap macos launchd-agents` only installs and loads agents; it never removes ones dropped from the
  config, so Rex still starts at every login.
- `dev.mise.ghostty` is correct (`open -g -a Ghostty --args --initial-window=false`) and the running Ghostty has the
  flag. The extra Ghostty window's cause is unconfirmed: likely macOS "reopen windows" or Ghostty's window-save-state.
- The yabai agent runs the fork chosen by `yb use` on 2026-11-11 (`~/.local/state/dots/yabai-bin`), before the Rex
  branch existed. It is not the cause of issue 2. `yb term` opens the window where Ghostty last was, then moves it
  (`follow_new_window`, `config/bin/yb`); `yb tui` already avoids that with a one-shot yabai rule.

## Goals

- A leftover `dev.mise.*` LaunchAgent is reported by `mise doctor project` and removed by one task.
- `yb term` (fn+return) creates the Ghostty window on the focused display.
- After login: Ghostty running with no window, no Rex.

## Non-goals / anti-goals

- Bootstrap never deletes agents on its own (the owner decides).
- No change to which yabai binary runs.
- No changes to `yb tui` or the browser window path.

## Approaches

Leftovers, the expected set:

- **A (chosen):** the agents `mise bootstrap macos launchd-agents status` lists; a leftover is any
  `~/Library/LaunchAgents/dev.mise.*.plist` not in it.
- B: parse `config/mise/conf.d/macos.toml`. Rejected: duplicates mise and misses agents declared in other config files.

New terminal on the focused display:

- **A (chosen):** add a one-shot yabai rule `app=^Ghostty$ display=<focused>` right before asking Ghostty for the
  window, as `yb tui` does; keep `follow_new_window` as the fallback.
- B: move the window on yabai's `window_created` signal. Rejected: the window still flashes on the wrong display.
- Placing the window from Ghostty itself is impossible: its AppleScript cannot choose a screen.

## Design

1. **Doctor check** `[doctor.checks.launchd-leftovers]` (macOS only) in `config/mise/conf.d/tasks.toml`, running a
   repo file task `.mise/tasks/doctor/launchd-leftovers.sh`: prints each leftover label and fails, hint
   `mise run launchd:prune`.
2. **Cleanup task** `launchd:prune` (`.mise/tasks/launchd/prune.sh`): for each leftover, `launchctl bootout
   gui/$UID/<label>` (ignore "not loaded"), then move the plist to the Trash with `gomi`. `--dry-run` lists only.
   Shares the leftover lookup with the check (my call: a helper in a shared lib so both agree).
3. **`yb term`**: in `ghostty_window`, when the focused display is known, add
   `yabai -m rule --add --one-shot app=^Ghostty$ display=<index>` before `ghostty_open`.
4. **Login Ghostty window**: after `launchd:prune` removes Rex, the owner logs out and in. If a Ghostty window
   still appears, confirm the cause before changing anything; the likely fix is `window-save-state = never` in
   `config/ghostty/config.ghostty`.
5. Delete the local `feat/rex-default-terminal` branch; the remote only if the owner says so.

## Tests

- Bun integration specs with stubbed `mise`, `launchctl`, `gomi` and a temp `HOME`: leftover detection (none, one,
  ignores non-`dev.mise.*`), the doctor check failing and passing, prune booting out and trashing, `--dry-run`
  changing nothing.
- `test/integration/bin/yb.spec.ts`: `yb term` adds the one-shot display rule before opening the window.
- Manual: logout and login; `fn+return` on space 6.

## Left to the builder

Helper location and names, output wording, and where the specs live (`test/integration/bootstrap/` fits the doctor
checks).
