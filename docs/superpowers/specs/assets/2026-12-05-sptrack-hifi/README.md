# sptrack high-fidelity prototype

A throwaway prototype of the [sptrack UI design](../../2026-12-05-sptrack-ui-design.md). It draws the Stitch concept in
a real Rex or Ghostty pane, in all eight states and at any pane width. The design document's frames in `frames/` are
generated from it. Do not redraw them by hand.

It is the reference for the layout numbers, not production code: no tests, no data, and the copy comes from Stitch.
The production implementation lives in `config/bin/src/sptrack/`.

## Run

`@resvg/resvg-js` must be resolvable (for example `NODE_PATH` pointing at a `node_modules` that has it), and Inter
must be in `fonts/` (not committed):

```sh
mkdir -p fonts && curl -sSL -o /tmp/inter.zip https://github.com/rsms/inter/releases/download/v4.1/Inter-4.1.zip
unzip -j -o /tmp/inter.zip 'extras/ttf/Inter-Regular.ttf' 'extras/ttf/Inter-SemiBold.ttf' 'extras/ttf/Inter-Bold.ttf' -d fonts
bun hifi.ts            # in a Rex pane or Ghostty: 1–8 states · 0 long names · q quit
```

Cascadia comes from the CaskaydiaMono Nerd Font in `~/Library/Fonts`.

## Frames

```sh
HIFI_OFFLINE=14,28,62,80 bun hifi.ts                       # every state, Rex cells, 62 columns -> frames/s*.png
HIFI_STATES=4 HIFI_OFFLINE=18,45,30,60 bun hifi.ts         # one state at a width (Ghostty cells, 30 columns)
HIFI_STATES=0 HIFI_LONG=1 HIFI_OFFLINE=18,45,44,60 bun hifi.ts   # the long-names stress case
cd frames && bun ../sheet.ts states-1-4.png s1-*.png s2-*.png s3-*.png s4-*.png
```

`HIFI_OFFLINE=cw,ch,cols,rows` gives the cell size in pixels and the pane size in cells. It composes the image and the
terminal text the way the terminal will.

## Assets

- `symbols/`: [Material Symbols](https://fonts.google.com/icons) (Apache 2.0), the set Stitch uses, as SVG paths;
  `mdi_source_branch.svg` from [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache 2.0), since
  Material Symbols has no git branch icon.
- `fonts/`: [Inter](https://rsms.me/inter/) (SIL OFL 1.1), downloaded.
