# Tiling feedback: fullscreen borders, layout HUD, layout at a glance, Chrome web apps

Four small fixes to the fn-layer tiling ([`docs/TILING.md`](../../TILING.md)). Two repos: dots (`config/bin/yb`,
`config/yabai/yabairc`) and kb (`~/Work/kb/apps/kb`, the Raycast extension).

## Why

Tiling state is invisible: fn + l changes the layout silently, there is no way to see the current one, the outline
draws over native fullscreen apps, and a Chrome web app (YouTube) floats over tiled windows instead of tiling.

## Goals

1. No JankyBorders outline while the focused window is in macOS native fullscreen; the outline returns on leaving it.
2. fn + l shows a short Raycast HUD naming the new layout ("Tiled" / "Floating"), like Omarchy's notification.
3. The current space's layout is visible in a Raycast screen in kb.
4. Know why Chrome web apps do not tile, and tile them if yabai can.

## Non-goals

- A notification history (the HUD must not land in Notification Center).
- Layout in the SwiftBar strip; a new hotkey for the layout.

Patching JankyBorders or yabai is the last resort: only when items 1 or 4 cannot be solved from yb, yabairc or
kb, and then as a fork change recorded in this spec first.

## Approaches

| # | Picked | Dropped, and why |
| --- | --- | --- |
| 1 | `yb border` sends a transparent colour (`0x00000000`, bordersrc's unfocused colour) when the focused window has `is-native-fullscreen`; the cached colour keeps borders messaged only on change. (Planned as `width=0`; borders refuses a zero width.) | JankyBorders `blacklist=`: hides an app in every mode. Patching the fork: last resort only (see Non-goals) |
| 2 | A generic no-view kb command `hud` (argument `text`) calling `showHUD`; `yb layout` opens it in the background with `open -g "raycast://extensions/roalcantara/kb/hud?arguments=…"` | `osascript display notification`: corner banner that stays in Notification Center |
| 3 | The Yabai Hotkeys screen (fn + k) shows the focused space and its layout in its navigation title or first section, e.g. `s6 · Tiled` | A separate `layout.screen`: needs its own hotkey to be easy |
| 4 | Reproduce first: open the YouTube Chrome app, read `yb log` and `yabai -m query --windows`, then fix (rule or a yb signal) or document as a known limit | — |

The author chose Raycast HUD (2) and a kb screen (3); the specific shapes above are Claude's calls.

## Design

1. **Fullscreen borders.** `border()` in `config/bin/yb` already runs on `window_focused` and
   `application_front_switched`. Add `space_changed` to its signals (entering fullscreen moves the window to its own
   space). Read `is-native-fullscreen` next to the zoom flags; fullscreen wins over zoom and sends the transparent
   colour; `"<pid> <colour>"` stays in `~/.local/state/dots/border`. The rule from the existing comment
   holds: message borders only when the state changes (Mission Control).
2. **HUD.** kb: `apps/kb/src/hud.tsx`, `mode: no-view`, one required text argument, `showHUD(text)`; listed in
   `package.json`. dots: `toggle_layout` sends `Tiled` or `Floating` after yabai accepts the change. The HUD is
   best effort: a failed `open` is logged with `log`, never fails the toggle.
3. **Layout at a glance.** kb reads `yabai -m query --spaces --space` (label, type) when the Hotkeys screen opens
   and shows `<label> · Tiled|Floating|Stack`; on failure it shows nothing extra. The title reflects the space
   focused before Raycast opened.
4. **Chrome web apps.** Found 2026-12-11 (yabai 7.1.25, Chrome web apps under
   `~/Applications/Chrome Apps.localized`): a web app runs in its own shim process (`app_mode_loader`), which
   hosts the window for Chrome ([Chromium app_shim README](https://github.com/chromium/chromium/blob/main/chrome/app_shim/README.md)).
   When Chrome restores its web apps at login, the shim starts with Chrome; yabai registers the process while it
   is still the bare `app_mode_loader` with no window to reach, keeps that, and never manages the window (listed
   with `has-ax-reference: false`; `yb log` shows `?` for it). The same app opened later registers under its own
   name and tiles (checked with the GitHub web app beside Rex). yabai has no web-app setting, and no command makes
   it look at an app again. Outcome: a TILING.md troubleshooting row (quit the web app and open it again); no
   automatic fix, since the only ones are restarting yabai or killing the app at login. No yabai patch.

## Left to the builder

- Exact HUD wording and whether `stack` gets its own word.
- Whether the Hotkeys screen shows the layout in the navigation title or a top section.
- Tests: yb behaviour in `test/integration` (fake yabai/borders, as existing yb specs do); kb `hud` and the title
  helper in kb's specs. No tests pinning colours or widths.
- TILING.md: document the HUD, the layout in fn + k, and the item 4 result.
