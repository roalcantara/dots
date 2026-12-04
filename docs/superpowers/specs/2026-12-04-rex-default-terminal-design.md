# Rex as the default macOS terminal

## Intent

Rex (`cask "rex-app"`) becomes the terminal every macOS entry point opens, so every agent the owner starts runs
inside Rex and can use its agent features: tabs and splits beside itself, `rex capture`, `rex send`, remote hosts,
sessions that outlive their window. The Claude Code `SessionStart` hook in `config/claude/settings.json` is already
wired to Rex but does nothing in Ghostty.

The scope is deliberately narrow: reproduce today's Ghostty behaviour with Rex, one to one, and nothing more. After
a few days of use the owner decides how to adapt Rex (layouts, floating panes, Rex keybindings) in separate work.

## Goals

- Every macOS entry point that opens Ghostty today opens Rex instead: `yb term`, `yb quick`, `yb nvim`, `yb tui`
  (and so the fn-layer hotkeys and Raycast that call them), dinky hyper-n, VS Code's external terminal, the Dock, and
  the login warm-up agent.
- The behaviour each entry point has today is kept: a new window on the focused screen, a Quick Terminal toggle,
  Neovim in its own window, TUIs in a floating, centred window titled `tui:<name>` that is focused instead of
  reopened and closes when the tool exits.
- Shells started by Rex get its CLI on `PATH` (zsh and bash).

## Non-goals

- Removing Ghostty: the cask, `config/ghostty`, its dotfiles link, `ghostty.nvim` and the shell-integration branches
  for `TERM_PROGRAM=ghostty` all stay. Opening Ghostty by hand keeps working.
- Rex appearance: font and theme live in Rex's app settings, not in a dotfile, and Rex does not read Ghostty's
  config. The owner sets them by hand; syncing them is later work.
- Rex `init.lua` keybindings, Rex floating panes, session layouts, remote hosts.
- Linux and the containers under `distros/`: no Ghostty usage there to replace.
- `toma` (see memory: it targets Ghostty) and `SNACKS_GHOSTTY` image support in Rex.

## Anti-goals

- A hotkey that used to open a terminal now does nothing, opens on the wrong screen, or tiles a TUI.
- Rex sessions piling up: each `yb nvim`/`yb tui` call must not leave a blank or finished session running.

## Approaches

1. **A terminal setting in `yb`, Rex by default on macOS.** Ghostty code stays beside new Rex code; going back is one
   setting. Costs two code paths and twice the yb tests.
2. **Replace Ghostty with Rex in `yb` outright (chosen by the owner).** Less code, one path to test. Ghostty stays
   installed but nothing opens it; going back means reverting the commits.

## What the spike proved (2026-12-04, Rex 1.0.0)

Rex is scriptable through AppleScript (`/Applications/Rex.app/Contents/Resources/Rex.sdef`: `perform`,
`new session [named] [running]`, `show`, `run command`, `current session`) and through its CLI, which ships at
`/Applications/Rex.app/Contents/Helpers/Rex Server.rex/Contents/MacOS/rex` and is on `PATH` only inside Rex
(`$REX_BIN_DIR`). Do not call `/Applications/Rex.app/Contents/MacOS/rex`: on the case-insensitive disk it resolves to
the GUI binary and launches a second app instance.

| Ghostty today | Rex | Observed |
| --- | --- | --- |
| `tell app "Ghostty" to new window` | `tell app "Rex" to perform "client.window.new"` | New window with a fresh, randomly named session; yabai reports `app == "Rex"` |
| Quick Terminal keystroke | `perform "client.quick_terminal.toggle"` | Toggles a floating window. It reopens on the display of its remembered frame (the `QuickTerminal.frames.v1` default, keyed by display UUID), not on the focused one; no `client.setting.*` controls that |
| new window with initial input `nvim` | `perform "client.window.new"`, then `new session named N running "…"` in a second osascript call | `new session` alone swaps the session of the last-used window, it never opens one. In a second call it lands in the window `window.new` just made; `show` in the *same* call as `window.new` silently does nothing, so the sequence drops it. The window's own blank session stays alive and must be killed |
| window titled `tui:<name>` | session named `tui:<name>` | Window title is `Window <8 hex> - tui:<name>` |
| close the terminal whose name is `tui:<name>` | close its macOS window, then `rex kill tui:<name>` | A session survives its program's exit (even with `exec`), and killing it does not close the window: the window switches to another session. Both steps are needed. `perform "client.window.close"` closes the *last-used* window, not necessarily this one, so the close names the window by its yabai title suffix (`yabai -m window <id> --close`) |

### Pinned by the builder (2026-12-04, Rex 1.0.1)

- `rex ls --json` is `{"sessions": [{"session_id": "session:<uuid>", "label": "<name>"}]}`; full IDs are
  `.sessions[].session_id`. `rex kill` takes a label, an ID or an ID suffix.
- `new session … running "<line>"` runs the line in the owner's login shell (Homebrew zsh, their `PATH`) with
  `REX_BIN_DIR` and `REX_SERVER` set; the session outlives the line's exit.
- The CLI outside Rex resolves its server from `$XDG_RUNTIME_DIR` (`/tmp/runtime-$UID` in this repo), the app from
  `~/Library/Application Support/rex/server.sock`: two servers, and sessions made on one are invisible to the other.
  `yb` must unset `XDG_RUNTIME_DIR` for `rex` when `REX_SERVER` is unset (inside Rex the app sets `REX_SERVER`, which
  wins). `TERM_PROGRAM` inside Rex is `rex`.
- `client.setting.interface.launch.show_window` exists, but Rex's Remote Control is off by default (`rex do` refuses
  client settings) and it is not a `com.superlogical.rex` default; hand-writing `interface.launch.show-window` changes
  nothing. Rex opens no new empty window at launch: with no saved workspace it starts windowless, and otherwise it
  restores the last workspace window.
- `open` hands the calling environment to the app it launches. A shell with `XDG_RUNTIME_DIR=/tmp/runtime-…` started
  Rex against the throwaway CLI server, where the owner's sessions were invisible; `yb` unsets it for the app launch
  as well as for the CLI. The launchd agent starts from launchd's environment, which has no `XDG_RUNTIME_DIR`.

## Design

### `config/bin/yb`

- Replace `ghostty_open`, `ghostty_window`, `ghostty_tui_ready`, `ghostty_tui_prepare`, `ghostty_tui_create` and
  `TUI_CLOSE` with Rex equivalents; rename them `rex_*`. Every yabai query and rule that matches
  `app == "Ghostty"` / `app=^Ghostty$` matches `Rex`.
- A `rex` helper resolves the CLI: `$REX_BIN_DIR/rex` when set, else the Helpers path above.
- `term`: launch Rex when it is not running, then `perform "client.window.new"`; `follow_new_window Rex` keeps
  moving it to the focused screen.
- `quick`: `perform "client.quick_terminal.toggle"` (replaces the activate-and-keystroke workaround).
- `nvim`: new window, note its blank session (`current session` after the window appears, or by diffing `rex ls`),
  `new session running "nvim"` (through the user's login shell, so PATH is theirs), `show` it, `rex kill` the blank
  session.
- `tui`: the same open sequence with the session named `tui:<name>`; focusing an existing TUI finds the window whose
  title ends in ` - tui:<name>` (title match becomes a suffix match). The yabai one-shot rule and `tui_place`
  correlation stay, keyed on `Rex`. The TUI's command line ends by closing its own window and then running
  `rex kill tui:<name>` (closing first, so the window never flashes another session). The env PATH that
  `ghostty_tui_create` passes today goes into the command line.
- Help strings and comments say Rex.

### Other entry points

- `config/mise/conf.d/macos.toml`: Dock `Ghostty.app` → `Rex.app`; the `ghostty` launchd agent becomes `rex`,
  starting Rex hidden with no window.
- `config/dinky/dinky.toml`: hyper-n runs `yb nvim`.
- `config/vscode/settings.json`: `terminal.external.osxExec` → `Rex.app`.
- `config/karabiner/src/bindings.ts`: labels and descriptions say the terminal / Rex; regenerate `karabiner.json`
  and `config/dots/hotkeys.json` with the karabiner task. Keys do not change.
- `config/zsh/opt/rc.d/term.zsh` (already uncommitted by the owner) and `config/bash/bashrc`: when in Rex, prepend
  `$REX_BIN_DIR` to `PATH`.
- `config/homebrew/Brewfile`: `cask "rex-app"` (already uncommitted by the owner).

### Tests and docs

- `test/integration/bin/yb.spec.ts`: the osascript stub answers Rex's dictionary; add a `rex` CLI stub that records
  `kill`; the expectations follow. New cases: the blank session of `nvim`/`tui` is killed; the TUI close line kills
  its session.
- `test/integration/bootstrap/macos-defaults.spec.ts`: the Dock-to-cask map gains `Rex: "rex-app"`.
- `docs/TILING.md` (TUIs section, checklists, hotkey table), `docs/MACOS.md` (Dock row, login agent) say Rex. A
  short note records that Ghostty stays installed and how to go back (revert the commits).

## Left to the builder

- How to identify the blank session a new window starts with, robustly (`current session`, `rex ls --json` diff, or
  `rex whoami`); verify against the real app.
- How the TUI closes its own window: by yabai window id when known, else `perform "client.window.close"`; verify it
  never closes a window the owner is using.
- The launchd agent's exact `open` arguments, and whether Rex keeps running with no window (Rex has a
  "show window at launch" setting, `client.setting.interface.launch.show_window`); set it with `defaults` in
  `macos.toml` if it is not on by default.
- Whether the Quick Terminal opens on the focused screen; if Rex has a setting for it, set it, else note it in
  TILING.md as a known difference.
- Quality gate per `AGENTS.md`: `mise run test:specs`, `hk check --all`; the manual TILING.md checklist re-run with
  Rex.
