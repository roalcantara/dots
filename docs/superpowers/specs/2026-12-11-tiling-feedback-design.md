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
| 1 | `yb border` also sets `width=0` when the focused window has `is-native-fullscreen`, and restores `width=5.0` otherwise; the width joins the colour in the cached state so borders is only messaged on change | JankyBorders `blacklist=`: hides an app in every mode. Patching the fork: last resort only (see Non-goals) |
| 2 | A generic no-view kb command `hud` (argument `text`) calling `showHUD`; `yb layout` opens it in the background with `open -g "raycast://extensions/roalcantara/kb/hud?arguments=…"` | `osascript display notification`: corner banner that stays in Notification Center |
| 3 | The Yabai Hotkeys screen (fn + k) shows the focused space and its layout in its navigation title or first section, e.g. `s6 · Tiled` | A separate `layout.screen`: needs its own hotkey to be easy |
| 4 | Reproduce first: open the YouTube Chrome app, read `yb log` and `yabai -m query --windows`, then fix (rule or a yb signal) or document as a known limit | — |

The author chose Raycast HUD (2) and a kb screen (3); the specific shapes above are Claude's calls.

## Design

1. **Fullscreen borders.** `border()` in `config/bin/yb` already runs on `window_focused` and
   `application_front_switched`. Add `space_changed` to its signals (entering fullscreen moves the window to its own
   space). Read `is-native-fullscreen` next to the zoom flags; message borders with `width=0` or `width=5.0` and the
   colour; keep `"<pid> <colour> <width>"` in `~/.local/state/dots/border`. The rule from the existing comment
   holds: message borders only when the state changes (Mission Control).
2. **HUD.** kb: `apps/kb/src/hud.tsx`, `mode: no-view`, one required text argument, `showHUD(text)`; listed in
   `package.json`. dots: `toggle_layout` sends `Tiled` or `Floating` after yabai accepts the change. The HUD is
   best effort: a failed `open` is logged with `log`, never fails the toggle.
3. **Layout at a glance.** kb reads `yabai -m query --spaces --space` (label, type) when the Hotkeys screen opens
   and shows `<label> · Tiled|Floating|Stack`; on failure it shows nothing extra. The title reflects the space
   focused before Raycast opened.
4. **Chrome web apps.** Facts so far (2026-12-11): yabai 7.1.25 lists the YouTube app only as `app_mode_loader`
   #124, the shim at `~/Applications/Chrome Apps.localized/YouTube.app`, with `has-ax-reference: false`,
   `can-resize: false`, invisible; the real window is not listed under Google Chrome either, so yabai never
   tiled it and Rex (#132) filled the space alone. yabai has no web-app setting; a rule only helps a window yabai
   can see. Next: reproduce, check whether the window appears under Chrome's pid after a refocus or space change,
   and whether yabai's issue tracker has a known cause. Outcome is a fix; failing that, a yabai patch (last resort) or a TILING.md troubleshooting row.

## Left to the builder

- Exact HUD wording and whether `stack` gets its own word.
- Whether the Hotkeys screen shows the layout in the navigation title or a top section.
- Tests: yb behaviour in `test/integration` (fake yabai/borders, as existing yb specs do); kb `hud` and the title
  helper in kb's specs. No tests pinning colours or widths.
- TILING.md: document the HUD, the layout in fn + k, and the item 4 result.
