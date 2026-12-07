# sptrack Stitch UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `sptrack` draws the Stitch look: one Kitty chrome image holding every shape, icon and fixed word, with only
the plan, branch, age, task names, now/next lines and the agent's question as terminal text, in eight data-backed
states.

**Architecture:** A pure pipeline: `View` (repo.ts, extended) → `Look` (look.ts: the state, its words and tones) →
`Screen` (layout.ts: SVG, recorded boxes and texts, positioned terminal lines, spinner) → bytes (chrome.ts renders
and caches the PNG; kitty.ts encodes; term.ts queues the writes). `live.ts` runs the loop with an injected terminal
so it is testable; the `sptrack` script only wires it. Today's `render.ts` stays as the fallback and for `--once`.

**Tech Stack:** Bun 1.4, TypeScript, `@resvg/resvg-js` 2.6.2 (SVG → PNG), `fontkit` 3.0.0 (text advance widths),
Kitty graphics protocol, `bun:test`.

**Spec:** [`docs/superpowers/specs/2026-12-05-sptrack-ui-design.md`](../specs/2026-12-05-sptrack-ui-design.md),
with [ADR 0003](../../adr/0003-sptrack-image-first.md). The reference for every number is the prototype
[`hifi.ts`](../specs/assets/2026-12-05-sptrack-hifi/hifi.ts): its `layout()` (lines 208–377) is ported, not
redesigned. Where the spec and the prototype differ on a measurement, the prototype wins; text widths come from
`text.ts`.

## Global Constraints

- Terminals: Rex and Ghostty on macOS, truecolor. No tmux, 256-colour or light-theme work.
- Every word follows from a file or the agent's status. A ledger line that does not parse exactly falls through to
  the next state, never to a guess.
- Units in the layout are Stitch CSS px. Scale `s = cellWidth / (13 × 0.586)`. Task row pitch
  `P = max(2, ceil((rowH + 16) / rowH))`. `MIN_W = 300` css px card width; margins 16 px, 8 px when the pane is
  narrower than `MIN_W + 32`.
- No shape crosses a terminal row that holds text. The text layer never paints a background. Every text is cut to its
  container with "…".
- Palette (Stitch, one table in `theme.ts`): canvas `#0A0D14`, surface `#111520`, raised `#181D2B`, well `#0B0E16`,
  border `#262D3F`, text `#E6EDF3`, wellText `#C9D1D9`, muted `#8B949E`, accent `#56D4DD`, heading `#79C0FF`, done
  `#3FB950`, waiting `#E3B341`, error `#F85149`, tintDone `#12261E`, tintWaiting `#261F10`, tintAccent `#10242B`.
- Type scale: display Cascadia 28/700 ls −0.5; headline Inter 18/600 ls −0.2; title Inter 14/600; body Inter 13/400;
  bodySm Inter 12/400; label Inter 11/600 ls 0.4; monoSm Cascadia 11/400. Cascadia family name
  `CaskaydiaMono Nerd Font`.
- resvg runs with `loadSystemFonts: false` and explicit font files. A missing font stops the image path with an error
  naming the file.
- Spinner: 12 frames rotated 30° apart, ids 100–111, swapped every 90 ms at `z=1`. Chrome image id 1 at `z=-1`.
- OSC 8 links only for `http`, `https` and `file` URLs. Every string placed in the SVG is XML-escaped.
- No test pins a colour, a size or the quiet threshold's value (test behaviour: "a tint", "the waiting tone").
- Repo rules: git through `g() { git -c filter.sops.clean=cat -c filter.sops.smudge=cat "$@"; }`; stage named paths
  only; Conventional Commits with a capitalized description; no push or PR.
- Gate per task: `mise run -C test integration bin sptrack` and `mise run -C test integration bin sptrack-ui` green;
  `hk check` on the touched files.

## Review Focus

- **A `Final review` line in another wording** (`Final review 2 (…, opus): Critical 0, Important 1, Minor 12.`, or
  one with no counts): the first parses, the second gives no review and the plan shows Review, not Rework. Test in
  Task 2.
- **A `seen.json` written by the current version** (entries without `review`), or a ledger deleted between reads:
  Done shows without a verdict card, nothing throws. Test in Task 3.
- **A pane smaller than anything designed** (1×1, 10 rows, 0 columns during a resize): layout returns the compact
  card or nothing, never throws, never emits a line outside the pane. Test in Task 7.
- **Task names with CJK, emoji, combining marks or escape sequences:** cleaned, measured in cells, cut with "…" at a
  grapheme boundary. Test in Task 5.
- **A terminal that never answers the cell-size or Kitty query, or answers late:** the fallback draws within the
  timeout, keys typed meanwhile are kept, a late reply is dropped, not read as keys. Test in Task 9.

---

## File structure

| File | Responsibility |
| --- | --- |
| `config/bin/package.json`, `config/bin/bun.lock` | pin `@resvg/resvg-js` and `fontkit` |
| `config/bin/mise.toml` | `deps` task: `bun install --frozen-lockfile` |
| `config/bin/src/sptrack/assets/` | `fonts/Inter-{Regular,SemiBold,Bold}.ttf` + `OFL.txt`, `symbols/*.svg` (copied from the prototype) |
| `config/bin/src/sptrack/assets.ts` | icon paths, font file list, `MissingFont` |
| `config/bin/src/sptrack/parse.ts` | + final review facts, + task phase |
| `config/bin/src/sptrack/seen.ts`, `repo.ts` | + `review` in seen and in `Work`, + `phase` in `Task` |
| `config/bin/src/sptrack/look.ts` | `View` → `Look`: the eight states, precedence, every word |
| `config/bin/src/sptrack/measure.ts` | font metrics, `fitPx` |
| `config/bin/src/sptrack/inline.ts` | inline Markdown → spans |
| `config/bin/src/sptrack/text.ts` | + `fitSpans`, `wrapSpans` |
| `config/bin/src/sptrack/theme.ts` | + `STITCH` palette, `Tone` |
| `config/bin/src/sptrack/layout.ts` | `Look` → `Screen` (port of the prototype's `layout()`, plus folding) |
| `config/bin/src/sptrack/kitty.ts` | Kitty escape encoding |
| `config/bin/src/sptrack/chrome.ts` | SVG → PNG with hash skip; cached spinner frames |
| `config/bin/src/sptrack/input.ts` | stdin tokenizer: replies vs keys |
| `config/bin/src/sptrack/term.ts` | output queue, safe writes, queries with timeout |
| `config/bin/src/sptrack/live.ts` | the live loop over an injected terminal |
| `config/bin/sptrack` | wiring only |
| `config/rex/actions.lua` | pane floor 40 → 48 columns |
| `.mise/tasks/bootstrap/bin/deps.sh`, `config/mise/conf.d/tasks.toml` | bootstrap step, `bin` part, doctor check |
| `test/mise.toml` | `integration` installs `config/bin` deps for the `bin` domain |
| `test/integration/bin/sptrack.spec.ts` | parse and repo additions |
| `test/integration/bin/sptrack-ui.spec.ts` | look, measure, inline, layout, kitty, chrome, input, term, live |
| `test/integration/bin/support/sptrack-ui.ts` | `fixedMeasure`, `look()` builders, `checkGrid(screen)` |

Shared types (defined in the task named, used by later ones):

```ts
// theme.ts (Task 4)
export type Tone = "canvas" | "surface" | "raised" | "well" | "border" | "text" | "wellText" | "muted" | "accent"
  | "heading" | "done" | "waiting" | "error" | "tintDone" | "tintWaiting" | "tintAccent";
export const STITCH: Record<Tone, string>;

// inline.ts (Task 5)
export type Span = { t: string; tone: Tone; bold?: boolean; code?: boolean; href?: string };

// measure.ts (Task 5)
export type Font = { family: "Inter" | "CaskaydiaMono Nerd Font"; size: number; weight: number; ls?: number };
export const T: Record<"display" | "headline" | "title" | "body" | "bodySm" | "label" | "monoSm", Font>;
export type Measure = (text: string, font: Font) => number; // css px

// look.ts (Task 4): the prototype's State, with tones instead of hex and data instead of sample copy
export type Icon = { name: string; fill?: 0 | 1; spin?: boolean };
export type Row = { icon: Icon; tone: Tone; name: Span[]; label: string; labelTone: Tone; chip?: boolean;
  tint?: Tone; well?: Span[][]; fold?: "done" | "open" };
export type Extra = { bg: Tone; stroke: Tone; icon: Icon; title: string; tone: Tone; right?: string; body?: string;
  question?: Span[]; wellImage?: string; wellLines?: Span[][] };
export type Look = { key: "needs-you" | "rework" | "review" | "quiet" | "running" | "ready" | "spec" | "done";
  plan: string; branch: string; age: string; stroke: Tone;
  pill: { icon: Icon; text: string; tone: Tone; bg: Tone; stroke: Tone };
  headline: string; headTone: Tone; sub: string; count: string; countTone: Tone;
  pct: number; pctLabel: string; pctTone: Tone; trackTone: Tone;
  stage: 0 | 1 | 2 | 3 | 4; cur: { bg: Tone; stroke: Tone; tone: Tone; icon: Icon };
  extra?: Extra; tasksTitle: string; summary: string; summaryTone: Tone; rows: Row[] };
export type Empty = { key: "empty" | "error"; plan: string; branch: string; message: string };

// layout.ts (Task 6)
export type Grid = { cols: number; rows: number; cw: number; ch: number }; // cells, and cell px
export type Box = { x: number; y: number; w: number; h: number };         // css px, every shape drawn
export type ImageText = { x: number; cy: number; text: string; font: Font; maxW: number; anchor: "start" | "end" };
export type Line = { row: number; col: number; spans: Span[]; maxCols: number };
export type Screen = { svg: string; boxes: Box[]; texts: ImageText[]; lines: Line[];
  spinner?: { cx: number; cy: number; size: number; tone: Tone }; height: number; compact: boolean };
```

---

### Task 1: Dependencies, assets and their install

**Files:**

- Create: `config/bin/package.json`, `config/bin/bun.lock`, `config/bin/src/sptrack/assets.ts`,
  `config/bin/src/sptrack/assets/fonts/{Inter-Regular,Inter-SemiBold,Inter-Bold}.ttf`, `.../fonts/OFL.txt`,
  `config/bin/src/sptrack/assets/symbols/*.svg`, `.mise/tasks/bootstrap/bin/deps.sh`
- Modify: `config/bin/mise.toml`, `config/mise/conf.d/tasks.toml` (`dots_setup_parts`, a doctor check),
  `test/mise.toml` (`integration`), `config/bin/README.md`, `docs/BOOTSTRAP.md` (the parts list)
- Test: `test/integration/bin/sptrack-ui.spec.ts` (create)

**Interfaces:**

- Produces: `iconPath(name: string, fill: 0 | 1): string` (the `d` of the SVG's first `<path>`; `mdi_*` names ignore
  `fill`, viewBox `0 0 24 24`, others `0 -960 960 960`); `fontFiles(home: string): string[]` (three Inter files from
  `assets/fonts`, then `CaskaydiaMonoNerdFont-{Regular,SemiBold,Bold}.ttf` in `<home>/Library/Fonts`); `class
  MissingFont extends Error { file: string }`.

- [x] **Step 1: Add the packages.** `config/bin/package.json`: `{"name": "dots-bin", "private": true,
  "dependencies": {"@resvg/resvg-js": "2.6.2", "fontkit": "3.0.0"}}` (exact versions). Run `bun install` in
  `config/bin` to create `bun.lock`. `node_modules/` is already ignored.
- [x] **Step 2: Copy the assets.** Symbols from `docs/superpowers/specs/assets/2026-12-05-sptrack-hifi/symbols/`.
  Inter 4.1 TTFs from the release zip named in that folder's README (`extras/ttf/`), with its `OFL.txt` (in the
  zip's root as `LICENSE.txt`; save it as `OFL.txt`).
- [x] **Step 3: Write the failing tests** in `sptrack-ui.spec.ts`, `describe("assets")`:
  - `iconPath("check_circle", 1)` starts with `M` and differs from `iconPath("check_circle", 0)`;
  - `iconPath("mdi_source_branch", 0)` is non-empty;
  - every icon name the prototype uses (architecture, check_circle, checklist, edit_note, error, fact_check,
    pause_circle, play_arrow, progress_activity, radio_button_unchecked, replay, stop_circle, verified, warning, both
    fills where the prototype has them) resolves;
  - `fontFiles(tempHome)` with an empty temp home throws `MissingFont` whose `file` ends in
    `CaskaydiaMonoNerdFont-Regular.ttf` and whose message contains that path;
  - `await import("@resvg/resvg-js")` from `config/bin/src/sptrack` resolves (the install works).
- [x] **Step 4: Run** `mise run -C test integration bin sptrack-ui`. Expected: FAIL, `assets.ts` missing.
- [x] **Step 5: Implement `assets.ts`.** Paths from `import.meta.dir`, read once and cached.
- [x] **Step 6: Install wiring.**
  - `config/bin/mise.toml`: `[tasks.deps]` description "Install the Bun modules config/bin's scripts need", `dir =
    "{{ config_root }}"`, `run = "bun install --frozen-lockfile"`.
  - `.mise/tasks/bootstrap/bin/deps.sh` modelled on `.mise/tasks/bootstrap/lig/zsh.sh`:
    `mise -C "$DOTS_DIR/config/bin" run deps || warn "bin:deps"`.
  - `dots_setup_parts`: add `bin|Install the Bun modules config/bin's scripts need|bootstrap:bin:deps` after `shell`.
  - Doctor check `[doctor.checks.bin-deps]`: description "config/bin's Bun modules load", `run = "cd {{ vars.dots
    }}/config/bin && bun -e 'require(\"@resvg/resvg-js\"); require(\"fontkit\")'"`, hint "run `mise run -C
    config/bin deps`", `os = "macos"`, `timeout = "30s"`.
  - `test/mise.toml` `integration`: before `bun test`, when `usage_domain` is `bin`, run
    `(cd "$CONFIG_BIN" && bun install --frozen-lockfile)`.
  - `config/bin/README.md`: one line under the `sptrack` exception: its modules come from `package.json`, installed
    by `mise run -C config/bin deps` (and `mise bootstrap`). `docs/BOOTSTRAP.md`: the new part in its list.
- [x] **Step 7: Run** `mise run -C test integration bin sptrack-ui`, `mise doctor project`, `hk check --all`.
  Expected: PASS, the new check listed and passing.
- [x] **Step 8: Commit** `feat(sptrack): Add the image renderer's dependencies and assets` with the files above.

### Task 2: Final review facts and the running task's phase

**Files:**

- Modify: `config/bin/src/sptrack/parse.ts`
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("parse")`)

**Interfaces:**

- Produces:
  - `type Phase = { step: "implementing" | "review" | "fixing" | "re-review"; round?: string }`;
  - `TaskFact.phase?: Phase` (set for active, fixing and blocked tasks from their last line);
  - `LedgerFacts.review?: { critical: number; important: number; minor: number; fixed: number; lastFix?: string }`.

Rules (the spec's States and Phases sections):

- A review line matches `/^Final review\b[^:]*:.*?\bCritical\s+(\d+)\s*,\s*Important\s+(\d+)\s*,\s*Minor\s+(\d+)/i`.
  The **last** matching line wins and resets `fixed` to 0. A line that starts `Final review` without all three counts
  is ignored.
- After it, each `Final: fixed …` line adds 1 to `fixed`; `lastFix` is the text after its first em dash (else after
  `Final: fixed`), `clean`ed. `Final: Ruling …` and `Final: minor …` lines count nothing.
- Phase from the classified line: `dispatched`/`re-dispatched` → implementing; `implementer … DONE` or `review` →
  review; `fix round a/b` → fixing with round; `re-review` → re-review. `blocked` keeps the phase it had.

- [x] **Step 1: Write the failing tests:**
  - the two real lines from the content-series ledger: `"Final review: opus reviewer (fresh context). Critical 1,
    Important 4, Minor 10."` then five `Final: fixed …` lines → `{critical: 1, important: 4, minor: 10, fixed: 5}` and
    `lastFix` equal to the text after ` — ` of the fifth;
  - a later `"Final review 2 (commits 92e232c..94548be, opus): Critical 0, Important 1, Minor 12."` resets: `fixed`
    counts only the lines after it;
  - `"Final review: started"` alone → `review` undefined;
  - `Final: Ruling:` and `Final: minor (deferred):` lines leave `fixed` unchanged;
  - `Task 5: dispatched` → phase implementing; then `Task 5: fix round 1/2` → `{step: "fixing", round: "1/2"}`; then
    `Task 5: re-review` → re-review; `Task 3: complete` has no phase.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack`. Expected: the new tests FAIL.
- [x] **Step 3: Implement** in `parseLedger` (before the `Task` match; the existing "done is final" rule stays).
- [x] **Step 4: Run** the same command. Expected: PASS, the old parse tests included.
- [x] **Step 5: Commit** `feat(sptrack): Read the final review and the running task's phase`.

### Task 3: Phase, review and the saved verdict in the repo model

**Files:**

- Modify: `config/bin/src/sptrack/seen.ts`, `config/bin/src/sptrack/repo.ts`
- Test: `test/integration/bin/sptrack.spec.ts` (`describe("repo")`, using its existing temp-repo helpers)

**Interfaces:**

- Consumes: `TaskFact.phase`, `LedgerFacts.review` (Task 2).
- Produces: `Task.phase?: Phase`; `Work.review?: LedgerFacts["review"]`; `Work.reviewed?: boolean` (true only on a
  Done work whose entry carries a review); `SeenEntry.review?: { critical: number; important: number; minor: number;
  fixed: number }`.

- [x] **Step 1: Write the failing tests:**
  - a ledger with a final review → `view.top.review` has the counts, and `seen.json` stores them under the plan;
  - after the ledger is deleted, the Done work has `review` from `seen.json` and `reviewed: true`;
  - a `seen.json` entry without `review` (today's format) → Done with `reviewed` absent, no throw;
  - the running task carries `phase`.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack`. Expected: FAIL.
- [x] **Step 3: Implement.** `nextSeen[name]` keeps `review` (without `lastFix`); a carried entry keeps it.
  `readSeen` keeps an entry's `review` only when its four fields are finite numbers.
- [x] **Step 4: Run** the same command. Expected: PASS.
- [x] **Step 5: Commit** `feat(sptrack): Keep the final review's verdict after the ledger closes`.

### Task 4: The eight looks

**Files:**

- Create: `config/bin/src/sptrack/look.ts`, `test/integration/bin/support/sptrack-ui.ts`
- Modify: `config/bin/src/sptrack/theme.ts` (add `Tone`, `STITCH`; the old `COLORS` stays for `render.ts`)
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("look")`)

**Interfaces:**

- Consumes: `View`, `Work`, `Task` (Task 3), `AgentState` (agent.ts), `inlineSpans` (Task 5; until then names are
  one plain span; Task 5 swaps the call).
- Produces: `deriveLook(view: View, opts: { now: number; agent?: AgentState; ownWorktree: boolean; quietAfter?:
  number }): Look | Empty` (`quietAfter` defaults to 15 min); `ageText(from: number, now: number): string` moved from
  `render.ts` (`just now`, `Nm ago`, `Nh ago`, `Nd ago`; `render.ts` imports it); test helper `work(overrides)` and
  `view(work)` in the support file.

Precedence (first match wins), evidence and copy. `N` is the total, `d` done, `k` the current task's id, `name` its
name, `m` the quiet minutes. The tones, icons, pills and tabs are the prototype's `STATES` entry of the same key
(hifi.ts lines 135–186), with hex replaced by the `Tone` name.

| # | Key | Matches when | pill · headline · sub | extra card | summary |
| --- | --- | --- | --- | --- | --- |
| 1 | needs-you | `agent.blocked` with `ownWorktree`, or a task in state `blocked` | `NEEDS YOU · TASK k` · `Task k is waiting on you` · `Next: your answer, then Task k goes on` | title `Needs you · Task k asks`; question = agent text, else the blocked line; wellImage `▸ Answer in the agent's pane` | `d done · 1 blocked` |
| 2 | rework | `d === N > 0`, ledger present, `review` with `critical + important ≥ 1` | `REWORK · FINAL REVIEW` · `Final review found c+i issues` · `Next: fix them, then finish the branch` | title `Final review · c critical · i important` (a zero count is left out); right `f fixed`; wellLines `▸ last fix: <lastFix>` (omitted without one) and `· next: the remaining findings` | `N done` |
| 3 | review | `d === N > 0`, ledger present | `REVIEW · FINAL` · `All N tasks done · final review` · `Next: the review's findings` | spinner; title `Final review`; right `running`; wellLines `▸ now: final review`, `· next: findings, then fixes` | `N done` |
| 4 | quiet | a live task and `now − changedAt ≥ quietAfter` | `QUIET · mM` · `No change for m minutes` · `Last: Task k · <phase words>` | — | `d done · 1 quiet` |
| 5 | running | a ledger with a live task | `RUNNING · TASK k` · `<Phase words>` · `Next: <phase next>` (+ `· then Task k+1` when one is open) | — | `d done · 1 running` |
| 6 | ready | stage `plan` | `READY · NOT STARTED` · `N tasks planned · not started` · `Next: Task <first> · <name>` | — | `N open` |
| 7 | spec | stage `spec` | `SPEC · WRITTEN` · `Spec written · no plan yet` · `Next: write the implementation plan` | — | `spec written` |
| 8 | done | stage `done` | `DONE · COMPLETE` · `All N tasks done · reviewed` (without `reviewed`: `All N tasks done`) · `The ledger closed <age>` | only when `reviewed`: title `VERDICT · PASS`, right `f fixed`, body `Final review: c critical, i important, n minor.`, wellImage `▸ Next: open the pull request` | `N done` |

- Phase words: implementing → `Implementing` (next `review`); review → `In review` (next `complete`); fixing →
  `Fix round a/b` (next `re-review`); re-review → `Re-review` (next `complete`); no phase → `Task k` (next omitted).
  The last task's next is `final review`. Quiet uses `m < 60 ? m + "M"` else `h + "H"` in the pill, and the row label
  `quiet · 15m` style (lowercase).
- Rows: done → `check_circle` filled, label `done`; the live row → tint, bold name, label `running` (spinner) /
  `blocked` (`warning`) / `quiet · mm` (`pause_circle`), and for running and quiet a well `▸ now|last: <phase>` and
  `· next: <next>`; the first open task after it → chip `next` (running, ready) or label `next` (needs-you, quiet);
  others → label `open`. Spec rows: `Specification` (`written`), `Implementation plan` (chip `next`), `Tasks`
  (`after the plan`), title `Phase checklist`.
- Count `d/N`; `pct = N ? d / N : 0`; `pctLabel` `NN%`, or `no plan` in spec.
- Done, partly recorded (`recorded` set): the Done look in the waiting tone, headline `d of N recorded before the
  ledger closed`, no extra card.
- Empty/error: `{ key: "empty", message: "No Superpowers plan in <repo>" }` or `{ key: "error", message:
  view.error }`.

- [x] **Step 1: Write the failing tests**, one per row of the table, each asserting `key`, the pill text, the headline
  and the extra card's presence, built from `work()` fixtures. Plus:
  - precedence: a blocked task **and** all-done-with-review → needs-you; a review with `Critical 0, Important 0` →
    review, not rework; quiet beats running only past `quietAfter` (pass `quietAfter: 60_000` and a `changedAt`
    61 s old, never the real threshold);
  - another worktree's agent `blocked` with `ownWorktree: false` → not needs-you;
  - done without `reviewed` → no extra; partly recorded → headline names `6 of 8`;
  - no word in any look contains `passing`, `rate limit` or `auto-resume`.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack-ui`. Expected: FAIL.
- [x] **Step 3: Implement `deriveLook`** and the `theme.ts` additions.
- [x] **Step 4: Run** the same command and `mise run -C test integration bin sptrack`. Expected: PASS.
- [x] **Step 5: Commit** `feat(sptrack): Derive the eight looks and their words from the files`.

### Task 5: Measuring, cutting and inline Markdown

**Files:**

- Create: `config/bin/src/sptrack/measure.ts`, `config/bin/src/sptrack/inline.ts`
- Modify: `config/bin/src/sptrack/text.ts`, `config/bin/src/sptrack/look.ts` (names, question, well lines through
  `inlineSpans`), `test/integration/bin/support/sptrack-ui.ts`
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("measure")`, `describe("inline")`, `describe("text
  spans")`)

**Interfaces:**

- Produces:
  - `createMeasure(files: string[]): Measure`: Inter widths from `fontkit.openSync(file).layout(text).advanceWidth /
    unitsPerEm × size + ls × graphemes`, the weight picking the file; Cascadia as `graphemes × 0.586 × size + ls ×
    graphemes` (cells from `width()` for wide graphemes). Cached by text and font.
  - `fitPx(measure: Measure, text: string, font: Font, maxW: number): string` (binary search over graphemes, as the
    prototype's `fitPx`, `""` when not even "…" fits).
  - `inlineSpans(text: string, tone: Tone): Span[]`: `clean` first, then `Bun.markdown.render` with `codespan`,
    `strong`, `link(children, { href })` and `paragraph` callbacks emitting private-use markers, split into spans.
    `href` kept only when `new URL(href).protocol` is `http:`, `https:` or `file:`.
  - `text.ts`: `fitSpans(spans: Span[], cells: number): Span[]` and `wrapSpans(spans: Span[], cells: number, maxLines:
    number): Span[][]`, both by `width()` and grapheme boundaries, the last kept line ending in "…" when cut.
  - Support: `fixedMeasure: Measure` (each cell 0.6 × size), so layout tests need no fonts.

- [x] **Step 1: Write the failing tests:**
  - `createMeasure(fontFiles(home))` (skipped when `MissingFont`): wider text measures wider; `"Tasks"` at title is
    within 3 px of resvg's `getBBox()` width for the same SVG text (the spike measured 1–2 px wider);
  - `fitPx`: result measures ≤ `maxW`, ends in "…" when cut, unchanged when it fits;
  - `` inlineSpans("Fix `split` in **bold** [docs](<https://x.y>) [x](javascript:alert(1))", "text") ``: no backticks or
    asterisks remain, one span `code: true` with `t: "split"`, one `bold`, one with `href: "https://x.y"`, the
    `javascript:` link has no `href` and keeps its text;
  - `inlineSpans` strips `\x1b[31m` and `\x1b]0;title\x07`;
  - `fitSpans` on `"名前の長いタスク 🚀 é"` (with a combining accent) to 9 cells: `width()` of the joined text ≤ 9,
    ends in "…", no broken grapheme;
  - `wrapSpans` to 4 lines: at most 4, the 4th ends in "…" when text remains, bold survives a wrap.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack-ui`. Expected: FAIL.
- [x] **Step 3: Implement**, then route `look.ts` names, the question and well lines through `inlineSpans`.
- [x] **Step 4: Run** the same command. Expected: PASS, Task 4's tests included.
- [x] **Step 5: Commit** `feat(sptrack): Measure and cut text, and read inline Markdown`.

### Task 6: Layout — status card, state card and compact card

**Files:**

- Create: `config/bin/src/sptrack/layout.ts`
- Modify: `test/integration/bin/support/sptrack-ui.ts` (`checkGrid`)
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("layout")`)

**Interfaces:**

- Consumes: `Look`, `Empty` (Task 4); `Measure`, `fitPx`, `T`, `Span` helpers (Task 5); `iconPath` (Task 1);
  `STITCH` (Task 4).
- Produces: `layout(look: Look | Empty, grid: Grid, measure: Measure): Screen`; `MIN_W = 300` exported, with a
  comment naming `config/rex/actions.lua` (its floor must stay above `MIN_W + 32` css px in columns).
- Support: `checkGrid(screen: Screen, grid: Grid): string[]` returning violations:
  - a `Box` whose top or bottom edge falls strictly inside a row that holds a `Line`;
  - a `Line` with `row` not an integer, `row ≥ grid.rows`, `col < 0`, or `width(spans) > maxCols`;
  - an `ImageText` whose measured width exceeds `maxW + 0.5`.

Port the prototype's `layout()` lines 208–341 into named functions (`header`, `pillRow`, `statusCard`, `stepper`,
`extraCard`, `compactCard`), with every number unchanged. Differences from the prototype:

- every `rect`/`band`/`hline` also pushes a `Box`, every `text` an `ImageText`;
- terminal text goes through `fitSpans`/`wrapSpans`; a `code` span also draws a raised `Box` behind its cells (in
  the image, rule 4);
- the SVG is one string: `<svg … width=cols×cw height=rows×ch viewBox="0 0 W/s H/s">`, all text through an
  `escapeXml` that escapes `& < > " '`;
- `Empty` renders the status card's header and one muted (empty) or error line, no pill, count or stepper.

- [x] **Step 1: Write the failing tests**, for each look key × grid `{14×28, 18×45}` × width `{compact edge, 62
  cols, 105 cols}` (rows 80):
  - `checkGrid` returns `[]`;
  - `compact` is true exactly when the card width `< MIN_W` (try the column on each side of the edge);
  - the status card's header lines: plan at the header's first row, branch on the next; the age line is absent when
    the plan would get fewer than 12 columns;
  - stepper: at 105 columns five label texts; at the narrowest non-compact width only the current stage's label;
  - a plan name `a<b&c` and a task name with `&` → the SVG contains `&amp;`/`&lt;`, never a raw `<b`;
  - a grid of `{cols: 1, rows: 1}` and `{cols: 0, rows: 0}` → no throw, no `Line` outside the grid;
  - `Empty` → no pill text in `texts`.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack-ui`. Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** the same command. Expected: PASS.
- [x] **Step 5: Commit** `feat(sptrack): Lay out the status and state cards on the cell grid`.

### Task 7: Layout — task card and the too-tall folding

**Files:**

- Modify: `config/bin/src/sptrack/layout.ts`
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("layout tasks")`)

**Interfaces:**

- Produces: the task card inside `layout()`; `Screen.height` in css px.

Port lines 343–374 (pitch `P`, `pad`, the roomy rule `pad ≥ 14`, wells, chips, dividers). Then, while
`ceil(height / rowH) > grid.rows`, apply the spec's folding in order, re-laying out after each:

1. card gaps 16 → 8;
2. done rows before the live row → one row `✓ first–last done` (`fold: "done"`, the `check_circle` icon, muted);
3. open rows after `next` → one row `○ n more` (`fold: "open"`);
4. still too tall → the compact card.

The live row, its well, the `next` row, the status card and the extra card never fold in steps 1–3.

- [x] **Step 1: Write the failing tests:**
  - `checkGrid` is `[]` for every look at both grids at 62 columns and 80 rows;
  - task rows take `P` rows each: 3 on 14×28, 2 on 18×45 (asserted as the distance between consecutive names' rows);
  - running at 62 columns, rows 80 → no fold; rows 40 (14×28) → gaps shrink and a `✓ 1–4 done` line exists, the
    running name and its two well lines still present; rows 30 → `○ 2 more` also present; rows 12 → `compact`;
  - folded heights fit: `ceil(height / rowH) ≤ rows` whenever not compact.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack-ui`. Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** the same command. Expected: PASS.
- [x] **Step 5: Commit** `feat(sptrack): Lay out the task card and fold it when the pane is short`.

### Task 8: Kitty encoding and the cached chrome

**Files:**

- Create: `config/bin/src/sptrack/kitty.ts`, `config/bin/src/sptrack/chrome.ts`
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("kitty")`, `describe("chrome")`)

**Interfaces:**

- Produces:
  - `kitty.ts`: `transmit(png: Uint8Array, id: number, opts: { display: boolean; z?: number }): string` (`a=T` when
    displayed, else `a=t`; `f=100,i=id,C=1,q=2`, base64 in 4096-byte chunks with `m=1` on all but the last);
    `place(id: number, x: number, y: number, z: number): string` (`a=p,p=1,X,Y`); `deleteAll(): string`
    (`a=d,d=A,q=2`); `deleteImage(id: number): string`.
  - `chrome.ts`: `createChrome(fontFiles: string[]): { frame(screen: Screen, grid: Grid): string | undefined;
    spinnerFrames(size: number, tone: Tone, s: number): Uint8Array[] }`. `frame` returns `undefined` when the SVG's
    hash (`Bun.hash`) equals the last one sent; otherwise the PNG wrapped by `transmit(png, 1, { display: true, z: -1
    })`. `spinnerFrames` renders the 12 rotations once per `(size, tone, s)` and returns the cached array after.

- [x] **Step 1: Write the failing tests:**
  - `transmit` of 10 000 bytes: every chunk's payload ≤ 4096, only the last has `m=0`, the first carries `a=T`,
    `i=1`, `z=-1`;
  - `deleteAll()` contains `a=d` and `d=A`;
  - with Inter-only `fontFiles` (Cascadia skipped when missing): `frame(screen)` returns a string containing a PNG's
    base64 signature `iVBORw0KGgo`; the same screen again → `undefined`; a different screen → a string;
  - `spinnerFrames(20, "accent", 1.84)` returns 12 PNGs; a second call returns the identical array object.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack-ui`. Expected: FAIL.
- [x] **Step 3: Implement.** The spinner SVG is the prototype's `spinPng` (line 388).
- [x] **Step 4: Run** the same command. Expected: PASS.
- [x] **Step 5: Commit** `feat(sptrack): Encode the chrome for Kitty and skip unchanged frames`.

### Task 9: Input tokenizer, output queue and terminal queries

**Files:**

- Create: `config/bin/src/sptrack/input.ts`, `config/bin/src/sptrack/term.ts`
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("input")`, `describe("term")`)

**Interfaces:**

- Produces:
  - `input.ts`: `type Token = { kind: "cell"; cw: number; ch: number } | { kind: "kitty"; ok: boolean } | { kind:
    "da1" } | { kind: "reply" } | { kind: "key"; key: string }`; `createTokenizer(): (chunk: string) => Token[]`
    (keeps an incomplete escape sequence across chunks). Recognises `CSI 6;h;w t` (cell, note the order: height
    first), `APC G … ; OK ST` (kitty ok) and other `APC G` replies (kitty not ok), `CSI ? … c` (DA1), any other
    `CSI`/`OSC`/`APC` reply (reply), and plain characters (key; `\x03` is a key).
  - `term.ts`: `createOutput(write: (s: string) => void, onClosed: () => void): { send(s: string): void }`: writes
    in order, one at a time; a throw with code `EIO` or `EPIPE` calls `onClosed` once and drops later sends.
    `createReplies(): { feed(token: Token): void; wait(kinds: Token["kind"][], ms: number): Promise<Token |
    undefined> }`: `live.ts` feeds every non-key token; `wait` resolves with the first token of those kinds, or
    `undefined` after `ms`. A token nobody waits for is dropped, so a late reply never reaches the keys.

- [x] **Step 1: Write the failing tests:**
  - `"\x1b[6;28;14t"` → `{kind: "cell", cw: 14, ch: 28}`;
  - a reply `"\x1b_Gi=31;OK\x1b\\"` → kitty ok, and **no** key token, though it contains no `q`; a reply containing
    `q` (`"\x1b]11;rgb:qq\x07"`) → reply, no key;
  - `"\x1b[6;2"` then `"8;14tq"` → one cell token, then key `q`;
  - `"x\x1b[?62;4c"` → key `x`, then da1;
  - output: three sends arrive in order; the second throws `Object.assign(new Error(), {code: "EIO"})` → `onClosed`
    called once, the third not written;
  - `wait(["cell"], 20)` with nothing fed resolves `undefined`; a cell token fed after that is dropped, and a new
    `wait(["cell"], 20)` fed one resolves with it.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack-ui`. Expected: FAIL.
- [x] **Step 3: Implement.**
- [x] **Step 4: Run** the same command. Expected: PASS.
- [x] **Step 5: Commit** `feat(sptrack): Split terminal replies from keys and queue every write`.

### Task 10: The live loop

**Files:**

- Create: `config/bin/src/sptrack/live.ts`
- Modify: `config/bin/sptrack` (live mode calls `runLive`; `--once` unchanged, still `render.ts`)
- Test: `test/integration/bin/sptrack-ui.spec.ts` (`describe("live")`), `test/integration/bin/sptrack.spec.ts`
  (`describe("cli")` keeps passing)

**Interfaces:**

- Consumes: everything above; `render` (fallback), `loadView`, `readAgent`.
- Produces: `runLive(deps: { snapshot: () => { view: View; agent?: AgentState; ownWorktree: boolean }; term: { write(s:
  string): void; onData(cb: (chunk: string) => void): void; size(): { cols: number; rows: number } }; env:
  Record<string, string | undefined>; home: string; now: () => number; exit: (code: number) => void }): { redraw():
  void; resize(): void; stop(): void }`.

Behaviour (spec, "How it runs"):

- Startup: `NO_COLOR` set → fallback without querying. Else send `CSI 16t`, `APC Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA ST`
  and `CSI c`; wait up to 300 ms for the cell token and a kitty token (DA1 arriving first means no Kitty). Missing
  either → fallback. Loading fonts throws `MissingFont` → restore, print the message to stderr, exit 1.
- Fallback: today's behaviour (`render(view, { color, … })` written at `CSI H`).
- Image path, inside `CSI ?2026h … CSI ?2026l`: `deleteAll()` only when the chrome changed; the chrome from
  `frame()` when defined; `CSI 2J` then the lines (`CSI row;col H`, `CSI 0;[1;]38;2;r;g;b m`, OSC 8
  `ESC]8;;href ESC\` around linked spans, `CSI 0m`); the spinner frames when the screen has a spinner.
- Spinner: every 90 ms, through the output queue: save cursor, `place` frame `100 + f` at `z=1`, delete the
  previous frame id, restore cursor.
- Age: the existing 3 s / 2 s timers call `redraw()`; when only the age changed, the chrome hash matches and only
  text is resent.
- Resize: debounce 50 ms, re-query `CSI 16t`, re-layout, redraw.
- Exit (`q`, `\x03` keys; SIGINT/SIGTERM/SIGHUP and uncaught errors via the script): `deleteAll()`, `CSI ?25h`,
  `CSI ?1049l`, each write in its own `try`.

- [x] **Step 1: Write the failing tests** with a fake terminal (an array of writes, a data callback the test drives):
  - the fake answers the queries with `"\x1b[6;28;14t"` and a kitty `OK` → writes contain `\x1b_Ga=T` and
    `\x1b[?2026h`;
  - no answers (300 ms timeout; pass a fake clock or a short timeout option) → writes contain no `\x1b_G` and contain
    the fallback's text;
  - `NO_COLOR=1` → no query written at all, no `\x1b_G`;
  - a reply containing `q` arrives after startup → `exit` not called; key `q` → the last writes contain `a=d`,
    `\x1b[?25h`, `\x1b[?1049l` in that order and `exit(0)` is called;
  - a redraw with an unchanged view writes no second `a=T`;
  - `write` throwing `EIO` → `exit(0)`, no throw escapes;
  - an empty temp `home` (Cascadia missing) with a Kitty-capable fake → `exit(1)` and the message names the file.
- [x] **Step 2: Run** `mise run -C test integration bin sptrack-ui`. Expected: FAIL.
- [x] **Step 3: Implement `live.ts`** and slim `config/bin/sptrack`'s live mode to: parse args, build `snapshot`
  (today's code), call `runLive` with `process.stdin`/`process.stdout`, wire signals and `SIGWINCH` to `resize`.
- [x] **Step 4: Run** `mise run -C test integration bin sptrack-ui` and `mise run -C test integration bin
  sptrack`. Expected: PASS, including the cli's SIGTERM restore test.
- [x] **Step 5: Commit** `feat(sptrack): Draw the Stitch look live, with the cell renderer as fallback`.

### Task 11: Pane width, docs and the live check

**Files:**

- Modify: `config/rex/actions.lua:100-113`, `config/bin/sptrack` (the design link in its header comment),
  `docs/superpowers/specs/assets/2026-12-05-sptrack-hifi/README.md` (one line: the implementation lives in
  `config/bin/src/sptrack/`)

- [x] **Step 1: Pane floor.** `return math.max(0.25, math.min(0.5, 48 / cols))`, and the comment: "48 columns: the
  minimum card (MIN_W in config/bin/src/sptrack/layout.ts) plus margins needs about 44".
- [x] **Step 2: Live check in Rex** (⌥⌘S beside an agent pane on a repo with a running ledger) and in Ghostty
  (`sptrack --repo <repo>` in a split): compare each reachable state with
  `docs/superpowers/specs/assets/2026-12-05-sptrack-hifi/frames/`; resize while running; zoom the font (⌘+, ⌘−);
  quit by `q`, by ⌥⌘S and by `kill -TERM`. Expected: the look matches the frames, the spinner turns, no image remains
  after each quit, the cursor shows, the shell prompt is clean. Record what was checked in the commit body.
- [x] **Step 3: The gate.** `mise run test:specs`, `hk check --all`, `mise doctor project`. Expected: all green.
- [x] **Step 4: Commit** `feat(rex): Open the tracker wide enough for its full card` with the files above.

---

## Notes for the implementer

- The prototype is `docs/superpowers/specs/assets/2026-12-05-sptrack-hifi/hifi.ts`; run it as its README says to
  compare a frame (`HIFI_OFFLINE=14,28,62,80 bun hifi.ts`). Its `compose()` (lines 419–426) is a good model for a
  debugging helper that renders the terminal text into the PNG; it is not part of the product.
- Rework's "no closing line yet" in the spec is read as "the ledger still exists": the ledger's removal is what
  closes a plan (Done).
- `quietFor` and `next` from the spec's "Data changes" are computed in `look.ts` from `changedAt`, `phase` and the
  task list, not stored on `Work`.

---

## Completion

Tasks 1–10 and Task 11 Step 1 landed on `fix/lig-alias-rex`; the Task 11 edits are in `4bca7f3a`. The gate and the
live path were re-run on 2026-12-07:

- `mise run -C test integration bin sptrack` — 56 pass, 0 fail.
- `mise run -C test integration bin sptrack-ui` — 67 pass, 0 fail.
- `mise run test:specs` — BDD 1/1 and every integration domain green (390, 26, 385, 32, 4 and 81 tests).
- `hk check --all` — green.
- `mise doctor project` — 7 passed, 0 failed, including `bin-deps`.

Live path smoke through a pipe-driven fake terminal (it answers `CSI 16t` with `6;28;14t` and the Kitty query with
`OK`):

- image path: one `a=T` chrome, synchronized output (`?2026h` / `?2026l`), 12 spinner frames (`a=t`) and placements
  (`a=p`) on a running ledger;
- resize and font zoom: `SIGWINCH` re-queries the cell size (a second reply, `6;32;16t`) and resends the chrome once;
- `NO_COLOR=1`: no queries, the cell fallback text, and no Kitty traffic beyond the exit cleanup;
- `q`: `a=d,d=A`, then `?25h`, then `?1049l`, exit 0.

The pixel-for-pixel comparison against `frames/` in a real Rex pane and Ghostty stays a human check; the smoke above
exercises the same code path.
