# sptrack UI redesign — the Stitch card, drawn in a terminal

Branch `fix/lig-alias-rex`. Redesigns how `sptrack` (the Superpowers tracker beside an agent's Rex pane) **looks**.
What it reads and how it picks a plan stay as in
[`2026-12-05-rex-superpowers-tracker-design.md`](2026-12-05-rex-superpowers-tracker-design.md). **Where the two
differ on the look, this document wins**; that one keeps the data, selection and lifecycle rules.

The target is the Stitch concept in [`docs/design/sptrack/stitch_01/`](../../design/sptrack/stitch_01/) (nine
states and a design-system note; this design keeps eight). The reference for every number below is the
high-fidelity prototype in
[`assets/2026-12-05-sptrack-hifi/`](assets/2026-12-05-sptrack-hifi/README.md). It runs in Rex and Ghostty, and the
frames in this document are generated from it. **Where this text and the prototype differ on a measurement, the
prototype wins**, with one exception: text widths come from `text.ts` (graphemes and cell width), not from the
prototype's character counts.

## Why

The first version works but reads poorly: everything is one flat list, the plan is never named, the run's state is
not stated, "next" is implied, and state and freshness hide on the bottom row. The owner wants a panel that answers
at a glance, in this order: **does the agent need me? what is it doing now? how far along is it? what comes next?**
Stitch produced a concept the owner calls stunning; the panel looks **as close to it as possible**. The prototype
reached that, and the owner approved it.

## Goals

- Look like Stitch: its palette, its fonts (Inter and Cascadia Code at its sizes), its icons (Material Symbols), its
  12 px cards, 1 px hairlines, tints, pills, wells and progress track.
- A status card, the state's own card (needs you, review, verdict) when there is one, and a task card with the
  running task expanded.
- Every text stays inside its container, cut with "…".
- The cards fill the pane at any width. Below a minimum, a compact card replaces them.

## Non-goals

- Terminals other than **Rex and Ghostty** on macOS, truecolor. No tmux, 256-colour or light-theme variants.
- Showing other plans ("other work"), ruling/minor/fix counts, commits or test counts per task, a shortcut footer, a
  "SUPERPOWERS" title (the pane's tab already says it).
- Mermaid in the panel. A Markdown or Mermaid snapshot for pull requests is a follow-up.
- New inputs. The data stays the files and the agent's Rex status; only new *derived* fields are added.

## Anti-goals

- **Claiming what the files don't say.** Stitch's copy includes things the tracker cannot observe: "rate limit ·
  auto-resume", "defining scope", "Reply to resume automatically", "passing". The layout, colours and icons follow
  Stitch. **Every word follows from a file or the agent's status** (see States).
- **Lines through text:** a shape inside a terminal row that holds text.
- **Text past its container**, at any width.
- **Leaving the terminal dirty** (images left on screen, cursor hidden) after quitting.

## Facts this design rests on

Checked in both terminals on 2026-12-05 (spikes, the prototype, the owner's screenshots):

| | Rex | Ghostty |
| --- | --- | --- |
| Kitty graphics, an image **under** live text (`z=-1`) | yes | yes |
| A second image **over** the first (`z=1`), swapped by id (the spinner) | yes | yes |
| Cell size in pixels from `CSI 16t` | 14 × 28 | 18 × 45 |
| Big text, OSC 66 | **no** | **no** |
| `TERM` | `xterm-256color` | `xterm-ghostty` |
| Full-pane SVG → PNG with `@resvg/resvg-js` | — | 22 ms (41 × 12) to 233 ms (328 × 69) |

Rex renders with libghostty, which is why both behave alike. Support is detected by asking the terminal, never by
`TERM`. At `z=-1` the image also covers cell **background** colours, so every fill must be in the image.

## Approaches

- **A · Text in cells, chrome in the image (the previous version of this design, [ADR
  0002](../../adr/0002-sptrack-rendering.md)).** Only shapes were drawn; every word, label and icon was terminal
  text in one font and size. The owner judged it low fidelity: one font at one size, icons from mixed Nerd Font
  sets, cramped shapes.
- **B · Everything fixed in the image, only dynamic text in cells (chosen, [ADR
  0003](../../adr/0003-sptrack-image-first.md)).** The image draws every surface, border, icon and **every word that
  does not come from the data**, in Stitch's fonts and sizes. Terminal text carries only the plan, the branch, the
  age, task names, the now/next lines and the agent's question. It matches Stitch, and the dynamic text stays text.
- **C · The whole panel as one image.** Identical to B on screen. But task names and the question would become
  pixels, and every age tick would re-render the panel. Not needed: B already matches.
- **Considered and set aside:** cells only (box drawing); Markdown as the whole screen (`glow`); Mermaid; OSC 66;
  Rust with ratatui (the limit was the terminal, not the language); OpenTUI's layout (see ADR 0003).

## The screen

![States: spec, ready, running, needs you](assets/2026-12-05-sptrack-hifi/frames/states-1-4.png)

![States: quiet, review, rework, done](assets/2026-12-05-sptrack-hifi/frames/states-5-8.png)

(Rex cells, a 62-column pane. Regenerate with the commands in the prototype's README.)

From top to bottom:

1. **Status card.**
   - **Header**, on the raised surface:
     - the plan's name with a checklist icon, in the heading colour;
     - "updated 2m ago" at the right, hidden when it would leave the plan name fewer than 12 columns;
     - under them, the **branch** with a git branch icon, muted.
   - **Pill and count:** the state pill (icon and uppercase label) and, at the right, the big count (`4/8`, Cascadia
     28 bold).
   - **Breathing row:** 16 px of space between the pill and the headline (the owner asked for it).
   - **Headline** (Inter 18 semibold) and the **next line** (Inter 12, muted).
   - **Progress track** (8 px, rounded, on the well colour) and its label at the right (`50%`, `no plan`).
   - **Stepper**, on the well colour: spec, plan, tasks, review, done. Finished stages show a filled check in the
     done colour. The current stage sits on a tab with its own icon, colours and border (per state). Later stages
     show an empty circle, muted.
2. **The state's own card**, only in these states:
   - **Needs you** (waiting tint and border): the question, wrapped to at most four rows, and a well with a fixed
     line.
   - **Review** (accent tint, plain border): a spinner, a title, and a well with now/next lines.
   - **Rework** (waiting tint and border): the final review's counts, the fixes recorded, and a well with the last
     fix.
   - **Done** (done tint and border): VERDICT · PASS, the saved counts, and a well with the next step.
3. **Task card.**
   - Header: "Tasks" (or "Phase checklist" in the Spec state) and a summary at the right.
   - One row per task: an icon, the name (terminal text), and a word or chip at the right.
   - The row that is running, blocked or quiet sits on a tint. The running and quiet rows show a well with two
     terminal lines (now or last, and next).

### What is image and what is text

| Image (one Kitty image under the text, Stitch's fonts) | Terminal text (cells, Cascadia, the terminal's size) |
| --- | --- |
| Canvas, cards, borders, hairlines, tints, wells, track, stepper tab, chips | Plan name, branch, "updated 2m ago" |
| Every icon (Material Symbols; the branch icon from Material Design Icons) | Task names (inline Markdown) |
| The pill's label, the headline, the next line, the count, the track's label | The well's now/next lines in task rows and the review card |
| Stepper labels, "Tasks", the summary, the row words (`done`, `running`, `next`…) | The agent's question |
| The state card's title, right label, sentence and fixed well line | — |
| The spinner: a second, small image, 12 frames rotated 30° apart, swapped every 90 ms | — |

### Layout rules

These are the prototype's numbers. Units are Stitch's CSS pixels; the rest of this list says how they become
device pixels and terminal rows.

1. **Scale.** `s = cellWidth / (13 × 0.586)`: one terminal cell is one Cascadia advance at Stitch's 13 px mono
   size, so terminal text matches Stitch's mono text. Rex gives `s ≈ 1.84`, Ghostty `s ≈ 2.36`. Every coordinate
   comes from the cell size the terminal reports, re-read on every resize.
2. **Terminal text lands on rows.** The layout flows in pixels. When it reaches a terminal text line, it moves down
   to the next whole row. Image text is free to sit anywhere.
3. **No shape crosses a row that holds text.** Box edges and hairlines sit in padding or in the middle of an empty
   row.
4. **The text layer never paints a background.** Every fill is in the image (it would cover a cell background at
   `z=-1` anyway), including inline code's background.
5. **Task row pitch.** Each task row takes `P = max(2, ceil((rowHeight + 16) / rowHeight))` whole rows, the
   formula as prototyped: 3 rows on Rex, 2 on Ghostty. The name sits on the middle row, with equal padding
   above and below, and the dividers run through the middle of the empty rows. A row with a well adds one row
   above the well. When the padding is roomy (14 px or more), the well's bottom edge sits in the padding; otherwise
   it takes one more row.
6. **Width.**
   - The cards fill the pane, with no maximum.
   - Margins are 16 px, or 8 px when the pane is narrow.
   - Card padding is 16 px.
   - **Minimum card width: 300 px** (about 40 Rex columns). Below it, the compact card replaces everything: header,
     pill and count, headline, and "Widen the pane to see the tasks".
7. **Stepper at narrow widths.** The five slots are equal. When the longest label does not fit a slot, only the
   current stage keeps its label: its tab widens to hold it, and the other four show icons only.
8. **Every text is cut to its container**, with "…":
   - image text, by measured width;
   - terminal text, by columns (graphemes and cell width, with the existing `text.ts` helpers, which win over the
     prototype's);
   - the pill stops before the count;
   - the plan name stops before the age;
   - each task name stops before its word or chip;
   - the well lines stop inside the well;
   - the question wraps to at most four rows, the last one cut.

![Widths: compact at 30 columns, compact at 38, long names at 44, a 105-column pane](assets/2026-12-05-sptrack-hifi/frames/widths.png)

(Ghostty cells. From left: 30 and 38 columns give the compact card; 44 columns, the stress case with long names;
105 columns, a wide pane.)

## States

There are eight looks. Their colours, borders, tints, icons and cards come from Stitch, as the frames show. **Every
word follows from a file or the agent's status.** Stitch's Plan and Stopped become one Ready state, and its rework
moves from one task to the whole plan, since a completed task is final (the original spec's rule).

**Precedence:** the first match wins, top to bottom. A state that needs evidence the files lack does not match. A
line that does not parse exactly falls through to the next state, never to a guess.

| # | State | Evidence | Border · pill · current stage | State card | Task rows |
| --- | --- | --- | --- | --- | --- |
| 1 | Needs you | the agent's status is `blocked` (the pane's own worktree only), or a ledger `BLOCKED` line | **waiting** · `warning`, "NEEDS YOU · TASK 5" · waiting tab | **needs you**: waiting tint and border, `error` icon, the question, "▸ Answer in the agent's pane" | the blocked row on the waiting tint, `warning`, no well (the question is said once) |
| 2 | Rework | every task done, the ledger has a `Final review:` line that parses to Critical and Important counts, more of them than the `Final: fixed` lines after it, and no closing line yet | **waiting** · `replay`, "REWORK · FINAL REVIEW" · waiting tab on review | **rework**: waiting tint and border, the counts, "N fixed" (the `Final: fixed` lines), a well with the last fix and "next: the remaining findings" | all done |
| 3 | Review | every task done, the ledger still there | plain · `fact_check`, "REVIEW · FINAL" · accent tab on review | **review**: accent tint, spinner, "now: final review", "next: findings, then fixes" | all done |
| 4 | Quiet | running, and the ledger unchanged for 15 min or more | **waiting** · `pause_circle`, "QUIET · 15M" · waiting tab | — | the stalled row on the waiting tint, "quiet · 15m", a well with the last phase and its next |
| 5 | Running | a ledger; a task is active | plain · spinner, "RUNNING · TASK 5" · accent tab | — | done rows, the running row (accent tint, spinner, well with the phase and its next), the `next` chip, open rows |
| 6 | Ready | a plan, no ledger | plain · `stop_circle` on raised, "READY · NOT STARTED" · plain tab | — | the first task with the `next` chip, the rest open |
| 7 | Spec | a spec, no plan points to it | plain · `edit_note`, "SPEC · WRITTEN" · accent tab on spec | — | the phase checklist: spec written, plan `next`, tasks after the plan |
| 8 | Done | the ledger seen and now gone, every task recorded | **done** · check, "DONE · COMPLETE" · done tab | **verdict**, only when a final review was recorded while the ledger existed: done tint and border, `verified`, the saved counts, "▸ Next: open the pull request" | all done |

Plus the two states the first spec already has:

- **Done, partly recorded:** the Done look in the waiting colour, with "6 of 8 recorded before the ledger closed" and
  no verdict card.
- **Empty / error:** the status card alone, with a header that says what is missing ("No Superpowers plan in this
  repo" or "Not a git repository"), no pill, count or stepper, and one muted or error line.

**The verdict** comes from the last `Final review:` line and the count of `Final: fixed` lines. `sptrack` saves them
in `seen.json` (`SeenEntry` gains `review?: { critical, important, minor, fixed }`) while the ledger exists. "PASS"
means a final review was recorded, its `Final: fixed` lines cover every critical and important finding, and the
ledger then closed. Otherwise there is no verdict card.

**Phases of the running task**, from ledger words the parser already reads:

- `dispatched` → "Implementing" (next: review);
- `implementer … DONE` or `review` → "In review" (next: complete, or a fix round);
- `fix round a/b` → "Fix round a/b" (next: re-review);
- `re-review` → "Re-review" (next: complete).

The last task's "next" is "final review".

**Words:**

- Summaries count what the ledger records: "4 done · 1 running", never "passing".
- A now line appears only when the ledger names the step.
- The state card's fixed lines are the ones in the table above.

## Too tall

When the cards need more rows than the pane has, collapse in this order until they fit:

1. the 16 px gaps between cards shrink to 8;
2. the finished tasks before the running one fold into one row (`✓ 1–6 done`);
3. the open tasks after `next` fold into one row (`○ 3 more`);
4. if it still does not fit, the compact card replaces everything, as below the minimum width.

The running task, its well, `next`, the status card and the state card never fold in steps 1–3. The prototype does
not fold; the running state needs about 48 Rex rows or 38 Ghostty rows. The folding is built in the implementation,
against layout specs, not prototyped first.

## Inline Markdown

Task names, the agent's question and the step text are Markdown. In that text only:

- `` `code` `` renders as code: its own colour, on a raised fill drawn in the image (rule 4), backticks removed;
- `**bold**` renders bold;
- `[text](url)` renders as an OSC 8 hyperlink showing only the text.

Sanitise first (the existing `clean`), then render through `Bun.markdown.render` callbacks, then measure and cut by
cell width. Links become OSC 8 hyperlinks only for `http`, `https` and `file` URLs; any other link shows as its
text. Every string placed in the SVG is XML-escaped (`&`, `<`, `>`, quotes), including the data-backed numbers and
names in fixed words.

## Colours

Stitch's palette, unchanged (it replaces the earlier mapping onto Tokyo Night). The image paints the canvas over the
whole pane.

| Role | Value | Contrast |
| --- | --- | --- |
| canvas | `#0A0D14` | — |
| surface (cards) | `#111520` | — |
| surface-raised (headers, stepper tab, chips) | `#181D2B` | — |
| surface-well (wells, stepper, track) | `#0B0E16` | — |
| border-subtle (borders, hairlines) | `#262D3F` | — |
| on-surface (text) | `#E6EDF3` | 15.4:1 on surface |
| on-surface-well (well text) | `#C9D1D9` | — |
| muted | `#8B949E` | 5.9:1 on surface, 5.5 on raised, 5.3 on the waiting tint |
| accent (running, current stage) | `#56D4DD` | 9.1:1 on its tint |
| heading (plan name) | `#79C0FF` | 8.6:1 on raised |
| done | `#3FB950` | 6.3:1 on its tint |
| waiting (needs you, rework, quiet) | `#E3B341` | 8.4:1 on its tint |
| error | `#F85149` | — |
| tints: done, waiting, accent | `#12261E`, `#261F10`, `#10242B` | — |

Colours live in one table (`theme.ts`). Every state also has an icon and a word. Since the fixed words live in the
image, `NO_COLOR` uses the fallback (How it runs): today's cell renderer, drawn without colour, bold kept.

## Motion

Motion is calm, never blocks input, and never hides the final state:

- **The spinner** on the running row or the review card: a small image of its own, 12 frames, swapped every 90 ms
  above the chrome (`z=1`). The chrome is not resent.
- **The age** ticks as terminal text; the image is not resent.
- **A task lands:** the row's icon becomes the check, its tint goes, and the track moves to the new value. This is
  one redraw. A short eased fill (a few redraws over about 400 ms) is optional if the render time allows it.
- The chrome image is resent only when what it draws changes (Render cost, in How it runs).

## How it runs

- **Startup:** query the cell size (`CSI 16t`) and Kitty support (`a=q` plus DA1), with a timeout. Without either,
  or with `NO_COLOR` set, draw the fallback.
- **Input:** one reader owns stdin and runs a small tokenizer that splits it into terminal replies (`CSI … t`, the
  Kitty `APC … ST` answers, DA1) and keys. Only keys reach the key handler, so a reply that contains `q` never quits.
  A reply that arrives late, after its timeout, is dropped.
- **Layout:** one pass computes the SVG (in Stitch's px, scaled by `s`), the list of terminal lines (row, column,
  styled spans) and the spinner's position. Text and shapes come from the same pass, so they cannot drift.
- **Draw:** inside synchronized output (`CSI ? 2026`):
  1. delete the previous images;
  2. send the chrome (PNG, `f=100`, `z=-1`, `C=1`) at the pane's top-left;
  3. write the terminal lines with truecolor foregrounds and no background;
  4. transmit the spinner frames.
- **Resize** (`SIGWINCH`): debounce for about 50 ms, then re-read the size, query the cell size again (font zoom
  changes it), and lay out and draw again.
- **Output:** every write goes through one queue, so a spinner frame never lands in the middle of a redraw. A write
  that fails because the terminal closed (`EIO`, `EPIPE`) ends the program quietly instead of throwing.
- **Exit** (`q`, Ctrl+C, SIGTERM from the Rex toggle, SIGHUP, an exception): the existing `restore()` also deletes
  every image (`a=d,d=A`), then shows the cursor and leaves the alternate screen. Each step ignores write errors, so
  a closed terminal still reaches the end.
- **Render cost:**
  - keep a hash of the SVG and skip the render and the resend when it is unchanged;
  - render the 12 spinner frames once per cell size and keep them;
  - measure image text from the font's own advance widths (loaded once from the font files), not by rendering each
    string as the prototype does;
  - the render function receives the measurer, so layout specs can pass a fixed one.
- **Assets:**
  - Inter (SIL OFL, about 1.2 MB for the three weights) is committed beside the script, with its licence; the
    Material Symbols paths (Apache 2.0) too;
  - Cascadia comes from the installed CaskaydiaMono Nerd Font;
  - resvg loads only these fonts (`loadSystemFonts: false`), so the result does not depend on the machine;
  - a missing font stops `sptrack` with an error naming the file. It never lays out with guessed widths.
- **Fallback:** without Kitty graphics or a cell size, or with `NO_COLOR`, `sptrack` draws with today's cell
  renderer (`render.ts`), kept as it is. It is a safety net, not a designed variant: the Stitch look needs the image.
- **Dependency:** `@resvg/resvg-js` (native, prebuilt for macOS arm64) for `config/bin`'s Bun scripts:
  - `config/bin/package.json` pins it and `config/bin/bun.lock` locks it;
  - a mise task runs `bun install --frozen-lockfile` in `config/bin`, and `mise bootstrap` calls it;
  - a `mise doctor project` check fails when the module cannot be loaded.

  **OpenTUI is not needed**: the layout is ours (pixels plus row snapping), and the text layer is a list of
  positioned lines (ADR 0003).
- **Pane width:** the Rex action opens the pane at `max(0.25, min(0.5, 40 / cols))` of the window. Its 40-column
  floor is below the minimum card width (300 px plus margins is about 44 columns in both terminals), so a narrow
  window gets the compact card. Raise the floor to 48 columns, written next to the minimum width so the two stay
  in step. The 25 % share on wide windows stays.

## Data changes (derived only)

- `Task` gains `phase` for the running task (`implementing | review | fixing | re-review`, plus the round).
- `Work` gains `next` (the next phase, the next task, or the next stage), `quietFor` (time since the ledger changed,
  while running), the branch (already read per worktree), and the verdict when the ledger records it.
- The renderer stops showing `rulings`, `minors`, `fixes`, `unknown` and `other`. The model keeps computing them
  (proposal B, the Rex tab-header status, may use them).

## Verification

- **Bun specs on the layout pass**, not on pixels, for every state at the minimum width, a middle width and a wide
  pane, with both cell sizes:
  - no shape crosses a row that holds text;
  - no text runs past its container;
  - terminal text sits on whole rows;
  - the compact card appears below the minimum;
  - the stepper keeps only the current label when the others do not fit;
  - folding follows the Too tall order and ends on the compact card.
- **Specs on the input tokenizer:** replies split from keys, a reply with `q` in it, a reply cut across two reads.
- **Specs on the data:** phase, `next` and quiet derived from fixture ledgers; inline Markdown (markers removed, width
  measured after).
- No test pins colours, sizes or the threshold's value.
- **Live, in Rex and in Ghostty:** every state against the frames; resize while running; font zoom (the cell size
  changes); quit by key, by the toggle and by an error, then check no image is left and the shell is clean.
- The repository gate: `mise run test:specs`, `hk check --all`, `mise doctor project`.

## Left to the builder

- How the layout code is split (the prototype's single `layout()` is one long function).
- Where the fonts and icon paths live in `config/bin`.
- Whether the chrome is rendered at device pixels or at a lower scale for very wide panes, if render time demands it.

## Next steps

1. Implementation plan. (The independent audit has run; its fixes are in this document.)

## Follow-ups

- `sptrack --markdown`: a status snapshot for pull requests and handoffs, with a Mermaid stage diagram.
- Proposal B from the first spec (plan progress on Rex tab headers) is unchanged.
