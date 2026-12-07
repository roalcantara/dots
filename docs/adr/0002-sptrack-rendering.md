# 0002. sptrack draws its cards as a Kitty image under OpenTUI text

- Status: superseded by 0003
- Date: 2026-12-05

## Context

The `sptrack` redesign ([spec](../superpowers/specs/2026-12-05-sptrack-ui-design.md)) aims to look as close as a
terminal allows to a Stitch concept: rounded cards with 1-pixel borders, tinted surfaces, pill-shaped labels, a thin
progress track and a large `4/8` count. Cells alone cannot draw those: a border costs a whole row or column, corners
are characters, there is one text size. The panel runs only in Rex and Ghostty on macOS.

Two throwaway spikes on 2026-12-05, run in both terminals, established:

- Both answer the Kitty graphics query and show an image **under** text (`z=-1`); both render Nerd Font glyphs.
- Neither supports large text (OSC 66). Cell sizes differ (Rex 14 × 28 px, Ghostty 18 × 45 px), and both report them.
- Rex reports `TERM=xterm-256color`, so support must be detected by query, not by `TERM`.
- OpenTUI 0.9.13 (Bun, Zig core) lays out and redraws text over a Kitty image placed by us without erasing it, and its
  text cells keep the default background, so the image shows through. Its own image component, under its text,
  leaves a dark box behind every text run.
- At `z=-1` an image covers cell **background** colours but not text, so a text pill's background disappears.
- `@resvg/resvg-js` rasterises SVG in-process in milliseconds; `Bun.markdown.render` exposes inline Markdown nodes to
  callbacks.

## Decision

`sptrack` stays a Bun program. **OpenTUI** owns the text layer: layout (flexbox, giving every box its cell
rectangle), redraw diffing, input, resize and terminal cleanup. A **chrome image**, authored as SVG from the same
layout, rasterised with `resvg` and placed as one Kitty image at `z=-1` after OpenTUI's frames, draws every shape and
every fill: card surfaces, borders, hairlines, tints, pills, wells, the stepper tab, the progress track and the large
count. **The text layer never paints a background.** Inline Markdown in task names and questions is rendered through
`Bun.markdown.render` callbacks into themed text.

Alternatives that lost:

- **Cells only** (box drawing, Nerd Font pill caps): simpler, but moves away from the concept; it stays as the
  fallback when images are unavailable.
- **The whole card as one image:** words become pixels and every change re-renders the card.
- **OpenTUI's own image component** under its text: dark boxes behind every text run.
- **Rust with ratatui:** a single binary and native `resvg`, but a rewrite of the parser, model and specs plus a new
  toolchain in the dotfiles' bootstrap; `ratatui-image` uses Kitty placeholders, so text cannot sit on its images
  either.
- **Our own hand-written renderer:** proven by the spike, but layout, diffing and lifecycle would stay ours to keep.
- **Mermaid** (via `mmdc` or `beautiful-mermaid`) and **Markdown as the whole screen** (`glow`): their layout ignores
  the rulers; nothing on this screen needs a diagram.

## Consequences

- Two native dependencies for `config/bin`'s Bun scripts (`@opentui/core` and `@resvg/resvg-js`, prebuilt for macOS
  arm64); how they are pinned and installed is part of the implementation plan.
- Every shape follows the cell grid: coordinates come from the reported cell size, lines sit on cell edges or in empty
  rows, fills cover whole cells. A layout test enforces that no shape crosses a row of text.
- The image is re-rendered only when its inputs change (size, state, layout, progress, count) and deleted on every
  exit path.
- Other terminals, tmux and light themes are not supported; without Kitty graphics the text layer is drawn alone.
- OpenTUI also detects OSC 7501 program status, which proposal B (plan progress on Rex tab headers) can use later.
