// Cached Resvg rasterization for the Stitch chrome SVG and 12-frame spinner sprites.

import { Resvg, type ResvgRenderOptions } from "@resvg/resvg-js";
import { iconPath } from "./assets";
import { transmit } from "./kitty";
import type { Grid, Screen } from "./layout";
import { STITCH, type Tone } from "./theme";

export type Chrome = {
  frame: (screen: Screen, grid?: Grid) => string | undefined;
  spinnerFrames: (size: number, tone: Tone, s: number) => Uint8Array[];
};

/** Creates a cached SVG-to-Kitty renderer using explicit font files (no system font scanning). */
export function createChrome(fontFiles: string[]): Chrome {
  const resvgOpts: ResvgRenderOptions = {
    font: {
      loadSystemFonts: false,
      fontFiles,
      defaultFontFamily: "Inter",
    },
  };

  let lastHash: number | bigint | undefined;
  const spinnerCache = new Map<string, Uint8Array[]>();

  return {
    frame(screen: Screen, _grid?: Grid): string | undefined {
      if (!screen.svg) return undefined;
      const hash = Bun.hash(screen.svg);
      if (hash === lastHash) return undefined;
      const png = new Resvg(screen.svg, resvgOpts).render().asPng();
      lastHash = hash;
      return transmit(png, 1, { display: true, z: -1 });
    },

    spinnerFrames(size: number, tone: Tone, s: number): Uint8Array[] {
      const key = `${size}|${tone}|${s}`;
      const cached = spinnerCache.get(key);
      if (cached !== undefined) return cached;

      const px = Math.max(1, Math.round(size * s));
      const color = STITCH[tone];
      const pathD = iconPath("progress_activity", 0);
      const frames: Uint8Array[] = [];

      for (let f = 0; f < 12; f++) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 -960 960 960"><g transform="rotate(${f * 30} 480 -480)"><path d="${pathD}" fill="${color}"/></g></svg>`;
        frames.push(new Resvg(svg, resvgOpts).render().asPng());
      }

      spinnerCache.set(key, frames);
      return frames;
    },
  };
}
