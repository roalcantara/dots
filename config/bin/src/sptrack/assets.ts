// Bundled SVG symbol paths (Material Symbols, MDI) and Inter/Cascadia font file resolution.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ASSETS_DIR = join(import.meta.dir, "assets");
const SYMBOLS_DIR = join(ASSETS_DIR, "symbols");
const FONTS_DIR = join(ASSETS_DIR, "fonts");

const INTER_FONTS = [
  join(FONTS_DIR, "Inter-Regular.ttf"),
  join(FONTS_DIR, "Inter-SemiBold.ttf"),
  join(FONTS_DIR, "Inter-Bold.ttf"),
];

const CASCADIA_FONTS = [
  "CaskaydiaMonoNerdFont-Regular.ttf",
  "CaskaydiaMonoNerdFont-SemiBold.ttf",
  "CaskaydiaMonoNerdFont-Bold.ttf",
];

const iconCache = new Map<string, string>();

/** Error thrown when a required bundled or installed font file is absent. */
export class MissingFont extends Error {
  readonly file: string;

  constructor(file: string) {
    super(`Missing required font: ${file}`);
    this.name = "MissingFont";
    this.file = file;
  }
}

/**
 * Returns the `d` attribute of the SVG symbol's first `<path>`.
 * `mdi_*` names ignore `fill` (viewBox `0 0 24 24`); Material Symbols use `0 -960 960 960`.
 */
export function iconPath(name: string, fill: 0 | 1): string {
  const file = name.startsWith("mdi_") ? name : `${name}_${fill}`;
  const cached = iconCache.get(file);
  if (cached !== undefined) return cached;

  const svgPath = join(SYMBOLS_DIR, `${file}.svg`);
  const svg = readFileSync(svgPath, "utf8");
  const match = /<path\b[^>]*\bd="([^"]+)"/.exec(svg);
  if (!match?.[1]) {
    throw new Error(`No <path d="..."> found in ${svgPath}`);
  }
  iconCache.set(file, match[1]);
  return match[1];
}

/**
 * Returns the three bundled Inter TTF paths followed by the three CaskaydiaMono Nerd Font TTFs
 * from `<home>/Library/Fonts`. Throws `MissingFont` if any file is missing.
 */
export function fontFiles(home: string): string[] {
  const files = [
    ...INTER_FONTS,
    ...CASCADIA_FONTS.map((name) => join(home, "Library", "Fonts", name)),
  ];
  for (const file of files) {
    if (!existsSync(file)) throw new MissingFont(file);
  }
  return files;
}
