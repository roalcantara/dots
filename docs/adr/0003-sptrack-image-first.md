# 0003. sptrack draws everything fixed in the image, only dynamic text in cells

- Status: accepted
- Date: 2026-12-05

## Context

[ADR 0002](0002-sptrack-rendering.md) put only shapes in a Kitty image and kept every word, label and icon as
terminal text, laid out by OpenTUI. A browser mock of that split, set beside the Stitch concept, was judged low
fidelity: one font at one size for everything, icons from mixed Nerd Font sets, shapes squeezed onto the text grid,
and colours remapped to Tokyo Night.

A prototype run in both terminals on 2026-12-05
([`hifi.ts`](../superpowers/specs/assets/2026-12-05-sptrack-hifi/README.md)) established:

- Stitch's fonts (Inter, Cascadia at its sizes), its Material Symbols icons and its palette render exactly in an
  SVG → resvg → PNG image under the text, in Rex and in Ghostty.
- Terminal text placed on whole rows over that image lines up with it. One Cascadia cell is Stitch's 13 px mono
  advance, so the scale is `cellWidth / (13 × 0.586)`.
- A second small image above the chrome (`z=1`), swapped by id every 90 ms, animates a spinner without resending
  the chrome.
- Rendering the full pane costs 22–233 ms, depending on pane size, so it runs only on change.
- The layout needs pixel flow with row snapping: free placement for image items, whole rows for terminal text.
  OpenTUI's flexbox lays out cells only, and its text boxes would not carry the image's fonts and sizes.

## Decision

`sptrack` draws **one chrome image** (Kitty, `z=-1`) holding:

- every surface, border, hairline, tint, well, track, chip and icon;
- **every word that does not come from the data**: pill labels, headline, next line, count, stepper labels, card
  titles, row state words, summaries.

All of it is in Stitch's palette, fonts and sizes. **Terminal text** carries only dynamic, copyable content:

- the plan name, the branch and the age;
- task names (inline Markdown);
- the now/next lines;
- the agent's question.

It is written at rows and columns computed by the same layout pass, with no background colour. The spinner is a
second, small image.

`sptrack` stays a Bun program. The layout and the terminal output are its own: a layout pass in Stitch's pixels,
scaled from the reported cell size, that emits the SVG and a list of positioned lines. **OpenTUI is dropped**: no
part of it fits the pixel-and-row layout, and the lifecycle (alternate screen, signals, cleanup) already exists in
`sptrack`.

Alternatives that lost:

- **ADR 0002's split** (shapes in the image, all words and icons in cells): low fidelity, see Context.
- **The whole panel as one image:** looks the same as this decision, but task names and the question become pixels,
  and every age tick re-renders the image.
- **Rust with ratatui:** the limit was the terminal's single font and size, not the language. Moving the words into
  the image fixes it in Bun too, without a rewrite.
- **OpenTUI for the text layer:** its layout is cell-only. Using it only for output and input adds a native
  dependency for a list of positioned strings.

## Consequences

- One native dependency for `config/bin`'s Bun scripts, `@resvg/resvg-js` (prebuilt for macOS arm64). OpenTUI is no
  longer needed.
- Inter (SIL OFL) and the Material Symbols paths (Apache 2.0) ship with the script. resvg loads only these fonts and
  the installed CaskaydiaMono Nerd Font, so the image does not depend on the machine's other fonts.
- Fixed words are pixels: they cannot be selected or copied. Dynamic text stays text.
- A layout test enforces the grid rules on the layout pass, not on pixels:
  - no shape crosses a row that holds text;
  - no text runs past its container;
  - terminal text sits on whole rows.
- The chrome is re-rendered only when its inputs change. The age and the spinner never resend it.
- Without Kitty graphics, or with `NO_COLOR`, today's cell renderer is kept as the fallback. Other terminals, tmux
  and light themes stay unsupported.
- ADR 0002 is superseded by this one.
