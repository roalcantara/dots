# Tiling Feedback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Hide the outline in native fullscreen, show a Raycast HUD on fn + l, show the current layout in the fn + k
screen, and find out why Chrome web apps do not tile.

**Architecture:** dots `config/bin/yb` grows a width in `border()` and a best-effort `hud()` it calls from
`toggle_layout()`; kb gains a no-view `hud.screen` command and a layout label in `hotkeys.screen`, from a pure helper
in `@kb/core/yabai/layout`. Item 4 is a diagnosis whose outcome is a fix or a TILING.md row.

**Tech Stack:** zsh (`yb`), yabai 7.1.25, JankyBorders fork, Bun test (dots); Raycast API, React, Vitest (kb).

**Spec:** [`docs/superpowers/specs/2026-12-11-tiling-feedback-design.md`](../specs/2026-12-11-tiling-feedback-design.md)

## Global Constraints

- Two repos, two worktrees: dots on branch `feat/tiling-feedback` (spec already committed there); kb
  (`~/Work/kb`) on a new branch `feat/layout-hud` from `main`. kb's main checkout has uncommitted work on
  `feat/hotkey-search-run` that is not ours: never touch it.
- dots git: `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`; stage named paths only.
- kb: a command is `apps/kb/src/<name>.screen.tsx` plus a manifest entry named `<name>.screen`, in one change
  (kb `AGENTS.md`, "The `.screen` convention"); no Node API newer than 22.x under `apps/kb`.
- borders is messaged only when its state changes (Mission Control; comment above `border()`).
- The HUD never fails or delays the toggle: a failed `open` is logged with `log`, the exit status stays yabai's.
- Layout words, shared by both repos: `bsp` → `Tiled`, `float` → `Floating`, `stack` → `Stacked`.
- Patching JankyBorders or yabai is the last resort (spec, Non-goals).
- No tests pinning the owner's config values; parity with `config/borders/bordersrc` is read from the file.

## Review Focus

1. A zoomed window that is also native fullscreen: the outline hides (width 0); fullscreen wins over amber.
2. yabai not answering in `yb border`: behaves as not fullscreen, no crash (exit 0), as today.
3. Raycast not running or `open` failing on fn + l: the layout still toggles, exit 0, one line in `yb.log`.
4. yabai rejecting `space --layout`: no HUD claims a layout that did not happen.
5. kb when yabai is missing, prints junk, or the space has no label: the screen opens with its plain title; an
   unlabelled space shows its index.

---

### Task 1: Hide the outline in native fullscreen (dots)

**Files:**

- Modify: `config/bin/yb` (`border()`, the comment above it)
- Modify: `config/yabai/yabairc` (border signals)
- Test: `test/integration/bin/yb.spec.ts` (`describe("yb border")`)
- Modify: `docs/TILING.md` (Look checklist)

**Interfaces:**

- Produces: `yb border` sends `borders active_color=<colour> width=<w>`, with `w` = `0` when the focused window
  has `is-native-fullscreen: true`, else bordersrc's width (`5.0`). State file `~/.local/state/dots/border` holds
  `"<pid> <colour> <width>"`.

- [x] **Step 1: Write the failing tests** in `describe("yb border")`. Existing expectations gain the width:
  `const W = /width=([\d.]+)/.exec(bordersrc)![1]` (read like the colour parity test) and
  `borders ${NORMAL} width=${W}` / `borders ${AMBER} width=${W}`. New tests:

```ts
const FULL = '{"is-native-fullscreen":true,"has-fullscreen-zoom":false,"has-parent-zoom":false}';
it("hides the outline while the focused window is in native fullscreen, and brings it back after", () => {
  rmSync(state(), { force: true });
  expect(drawn(["border"], FULL)).toEqual([`borders ${NORMAL} width=0`]);
  expect(drawn(["border"], FULL)).toEqual([]);
  expect(drawn(["border"], PLAIN)).toEqual([`borders ${NORMAL} width=${W}`]);
});
it("hides it even when the fullscreen window is zoomed", () => {
  rmSync(state(), { force: true });
  expect(drawn(["border"], '{"is-native-fullscreen":true,"has-fullscreen-zoom":true}')[0]).toMatch(/ width=0$/);
});
it("treats a yabai that does not answer as no fullscreen", () => {
  rmSync(state(), { force: true });
  const r = yb(["border"], { DOTS_BORDERS: borders, YB_STUB_FAIL: "query" });
  expect(r.code).toBe(0);
  expect(r.calls.filter((c) => c.startsWith("borders "))).toEqual([`borders ${NORMAL} width=${W}`]);
});
it("re-checks on every space change (entering fullscreen moves the window to its own space)", () => {
  const rc = readFileSync(join(import.meta.dir, "../../../config/yabai/yabairc"), "utf8");
  expect(rc).toMatch(/event=space_changed label=border_space_changed action="\$HOME\/\.local\/bin\/yb border"/);
});
```

- [x] **Step 2: Run to verify they fail**

Run: `bun test test/integration/bin/yb.spec.ts -t "yb border"`
Expected: FAIL (no `width=` in the calls, no `border_space_changed` signal).

- [x] **Step 3: Implement** in `border()`: one `jq` over the focused window yields both `zoomed` and
  `fullscreen` (`."is-native-fullscreen" // false`); `BORDER_WIDTH=5.0` next to the colours, `width=0` when
  fullscreen; send `active_color=… width=…`; state `"<pid> <colour> <width>"`. Update the comment to say why the
  width changes. In `yabairc`, add the `space_changed` signal under the two existing border signals, label
  `border_space_changed`.

- [x] **Step 4: Run to verify they pass**

Run: `bun test test/integration/bin/yb.spec.ts`
Expected: PASS, all of `yb.spec.ts`.

- [x] **Step 5: Docs.** `docs/TILING.md` § Validation checklist → Look: add
  `- [x] A window in macOS fullscreen (green button) has no outline; it comes back on leaving fullscreen.`

- [x] **Step 6: Commit**

```bash
g add config/bin/yb config/yabai/yabairc test/integration/bin/yb.spec.ts docs/TILING.md
g commit -m "feat(yb): Hide the outline while a window is in native fullscreen"
```

### Task 2: A HUD command in kb (kb)

**Files:**

- Create: `apps/kb/src/hud.screen.tsx`, `apps/kb/src/hud.screen.spec.tsx`
- Modify: `apps/kb/package.json` (`commands`)

**Interfaces:**

- Produces: deeplink `raycast://extensions/roalcantara/kb/hud.screen?arguments=<uri-encoded {"text":"…"}>`;
  shows `text` as a Raycast HUD and closes. Empty or missing text: no HUD.

- [x] **Step 1: Write the failing spec** (mock `@raycast/api`'s `showHUD` as `hotkeys.screen.spec.tsx` mocks it):
  `it('shows the text as a HUD')` — `await Command({ arguments: { text: 'Tiled' } })` → `showHUD` called once
  with `'Tiled'`; `it('shows nothing without text')` — `{ text: '  ' }` → not called.

- [x] **Step 2: Run to verify it fails**

Run (in `apps/kb`): `bun run test -- hud.screen`
Expected: FAIL, module `./hud.screen` not found.

- [x] **Step 3: Implement** `export default async function Command(props: LaunchProps<{ arguments: { text: string } }>): Promise<void>`
  in `hud.screen.tsx`: trim, return when empty, else `await showHUD(text)`. Manifest entry:
  `{"name": "hud.screen", "title": "Show HUD", "subtitle": "dots", "description": "Show a short message, for yb (fn + l)", "mode": "no-view", "arguments": [{"name": "text", "type": "text", "placeholder": "Message", "required": true}]}`.

- [x] **Step 4: Run the kb gate**

Run (repo root): `bun run typecheck && bun run test && bun run lint:all`; then `bun run build` in `apps/kb`.
Expected: all PASS (lint:all includes fallow and the manifest-parity check).

- [x] **Step 5: Commit**

```bash
git add apps/kb/src/hud.screen.tsx apps/kb/src/hud.screen.spec.tsx apps/kb/package.json
git commit -m "feat(kb): Add a HUD command for yb"
```

### Task 3: fn + l announces the new layout (dots)

**Files:**

- Modify: `config/bin/yb` (`toggle_layout()`, new `hud()`)
- Test: `test/integration/bin/yb.spec.ts` (`describe("layout")`)
- Modify: `docs/TILING.md` (Layout checklist, QUICK REFERENCE fn + l row)

**Interfaces:**

- Consumes: Task 2's deeplink.
- Produces: `hud <text>` in `yb`: `open -g "raycast://extensions/roalcantara/kb/hud.screen?arguments=$(jq -rn --arg t "$1" '{text:$t}|tojson|@uri')"`,
  failure logged with `log "hud: open exited $rc"`, always returns 0.

- [x] **Step 1: Write the failing tests** in `describe("layout")`, replacing the exact-call expectations:

```ts
const HUD = (t: string) => `open -g raycast://extensions/roalcantara/kb/hud.screen?arguments=${encodeURIComponent(JSON.stringify({ text: t }))}`;
it("fn + l toggles tiled and floating, brings a stacked space back to tiling, and says which", () => {
  expect(yb(["layout"], { YB_STUB_QUERY: '{"type":"bsp"}' }).calls).toEqual(["-m query --spaces --space", "-m space --layout float", HUD("Floating")]);
  expect(yb(["layout"], { YB_STUB_QUERY: '{"type":"float"}' }).calls.slice(-2)).toEqual(["-m space --layout bsp", HUD("Tiled")]);
  expect(yb(["layout"], { YB_STUB_QUERY: '{"type":"stack"}' }).calls.slice(-2)).toEqual(["-m space --layout bsp", HUD("Tiled")]);
});
it("shows no HUD when yabai refuses the layout", () => {
  const r = yb(["layout"], { YB_STUB_QUERY: '{"type":"bsp"}', YB_STUB_FAIL: "space --layout" });
  expect(r.calls.some((c) => c.startsWith("open "))).toBe(false);
});
it("still toggles when the HUD cannot open", () => {
  const r = yb(["layout"], { YB_STUB_QUERY: '{"type":"bsp"}', OPEN_FAIL: "1" });
  expect(r.code).toBe(0);
  expect(readFileSync(join(home, ".local/state/dots/yb.log"), "utf8")).toContain("hud: open exited 1");
});
```

  The `OPEN` stub at the top of the spec gains `[ "${OPEN_FAIL:-0}" = 1 ] && exit 1` after its log line.
  `encodeURIComponent` matches jq's `@uri` for these words.

- [x] **Step 2: Run to verify they fail**

Run: `bun test test/integration/bin/yb.spec.ts -t "layout"`
Expected: FAIL (no `open -g` call).

- [x] **Step 3: Implement** `hud()` per Interfaces and call it from `toggle_layout()` only after
  `Y space --layout` succeeds, with `Floating` when it set `float`, else `Tiled`.

- [x] **Step 4: Run to verify they pass**

Run: `bun test test/integration/bin/yb.spec.ts`
Expected: PASS.

- [x] **Step 5: Docs.** TILING.md § Layout checklist: fn + l line gains "and a Raycast HUD says Tiled or
  Floating"; QUICK REFERENCE fn + l row: `Toggle tiled / floating layout (HUD says which)`. Under § Setup → Once
  per machine: the first fn + l asks Raycast to allow the kb deeplink; tick "Always open".

- [x] **Step 6: Commit**

```bash
g add config/bin/yb test/integration/bin/yb.spec.ts docs/TILING.md
g commit -m "feat(yb): Show a Raycast HUD naming the layout fn + l sets"
```

### Task 4: The current layout in the hotkeys screen (kb)

**Files:**

- Create: `packages/core/src/yabai/layout.ts`, `packages/core/src/yabai/layout.spec.ts`
- Modify: `apps/kb/src/hotkeys.screen.tsx`, `apps/kb/src/hotkeys.screen.spec.tsx`

**Interfaces:**

- Produces: `layoutLabel(stdout: string): string | undefined` in `@kb/core/yabai/layout` — parses one
  `yabai -m query --spaces --space` object to `"<label or index> · <Tiled|Floating|Stacked>"`; `undefined` for
  unparseable JSON or an unknown/missing `type`.
- The screen: `useCommand('yabai', ['-m', 'query', '--spaces', '--space'], { parse: layoutLabel })`
  (`apps/kb/src/shared/exec.ts`); `navigationTitle` = `Yabai Hotkeys · <label>` when it resolves, else unset.

- [x] **Step 1: Write the failing tests.** `layout.spec.ts`:

```ts
expect(layoutLabel('{"index":6,"label":"s6","type":"bsp"}')).toBe('s6 · Tiled')
expect(layoutLabel('{"index":2,"label":"","type":"float"}')).toBe('2 · Floating')
expect(layoutLabel('{"index":3,"type":"stack"}')).toBe('3 · Stacked')
expect(layoutLabel('not json')).toBeUndefined()
expect(layoutLabel('{"index":1}')).toBeUndefined()
```

  `hotkeys.screen.spec.tsx`: the run mock answering the yabai query with `{"index":6,"label":"s6","type":"bsp"}`
  → the `List` gets `navigationTitle: 'Yabai Hotkeys · s6 · Tiled'`; the query failing → no `navigationTitle`,
  rows still render.

- [x] **Step 2: Run to verify they fail**

Run: `bun run test -- layout hotkeys.screen`
Expected: FAIL, `layoutLabel` not found.

- [x] **Step 3: Implement** `layoutLabel` (pure, no I/O, like `hotkeys.ts` beside it) and wire it into the
  screen per Interfaces. Leave the screen's comment saying the title shows the space focused before Raycast opened.

- [x] **Step 4: Run the kb gate**

Run (repo root): `bun run typecheck && bun run test && bun run lint:all`
Expected: PASS.

- [x] **Step 5: Commit**

```bash
git add packages/core/src/yabai/layout.ts packages/core/src/yabai/layout.spec.ts apps/kb/src/hotkeys.screen.tsx apps/kb/src/hotkeys.screen.spec.tsx
git commit -m "feat(kb): Show the focused space's layout on the hotkeys screen"
```

  dots: TILING.md § Layout checklist, add `- [x] fn + k's title names the space and its layout (s6 · Tiled).`
  and commit it with `docs(tiling): …`.

### Task 5: Why Chrome web apps do not tile (dots, diagnosis)

**Files:**

- Modify: `docs/superpowers/specs/2026-12-11-tiling-feedback-design.md` (item 4 facts)
- Modify, per outcome: `config/yabai/yabairc` and `test/integration/bootstrap/tiling-checks.spec.ts`, or
  `docs/TILING.md` § Troubleshooting

- [ ] **Step 1: Reproduce.** `yb log -f` in one pane; open `~/Applications/Chrome Apps.localized/YouTube.app`
  on a space with another tiled window. Record: the `window_created` lines, and
  `yabai -m query --windows | jq '.[] | select(.pid == <Chrome pid> or .app == "app_mode_loader")'`.
- [ ] **Step 2: Vary once each:** refocus Chrome; move the web-app window to another space and back
  (`yb move`); `yabai -m window <id> --toggle float` twice. Note after each whether yabai lists the window.
- [ ] **Step 3: Search** yabai's issue tracker for `app_mode_loader` / "Chrome PWA" (asmvik/yabai and
  koekeishiya/yabai); note any known cause and workaround with its link.
- [ ] **Step 4: Decide and record** in the spec's item 4: the cause, and one of — (a) a yabairc rule or signal
  that makes yabai manage it, with a check in `tiling-checks.spec.ts` that the rule/signal is present; (b) a
  TILING.md Troubleshooting row ("A Chrome web app floats over tiled windows" → cause → what to do, e.g. open it
  as a Chrome tab or window); (c) a yabai patch, only after asking the owner.
- [ ] **Step 5: Verify** the chosen outcome live: the web app tiles beside Rex, or the row matches what happens.
- [ ] **Step 6: Commit** the touched paths by name: `fix(yabai): …` for (a), `docs(tiling): …` for (b).

### Task 6: Live check and gates

- [ ] **Step 1: dots gates.** `mise run test:specs`, `hk check --all`, `mise doctor project`. Expected: green.
- [ ] **Step 2: Reload yabai** (restart its LaunchAgent, `config/mise/conf.d/macos.toml`) and import the kb build
  in Raycast (`bun run dev` in kb `apps/kb`, then stop it).
- [ ] **Step 3: Walk the new TILING.md checklist lines:** green-button fullscreen hides the outline and leaving
  brings it back; fn + l twice shows `Floating`, then `Tiled`; fn + k's title names the space and layout.
- [ ] **Step 4: Tick this plan** and report; no push or PR unless asked.
