declare module "fontkit" {
  export interface GlyphRun {
    advanceWidth: number;
  }

  export interface Font {
    unitsPerEm: number;
    layout(text: string): GlyphRun;
  }

  export function openSync(path: string): Font;
}
