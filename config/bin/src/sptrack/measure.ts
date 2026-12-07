/// <reference path="./fontkit.d.ts" />
// Font metrics for SVG text layout (Inter from fontkit advance widths; Cascadia from cell width) and binary-search cutting.

import { basename } from "node:path";
import * as fontkit from "fontkit";
import { width } from "./text";

export type Font = { family: "Inter" | "CaskaydiaMono Nerd Font"; size: number; weight: number; ls?: number };

export const T: Record<"display" | "headline" | "title" | "body" | "bodySm" | "label" | "monoSm", Font> = {
  display: { family: "CaskaydiaMono Nerd Font", size: 28, weight: 700, ls: -0.5 },
  headline: { family: "Inter", size: 18, weight: 600, ls: -0.2 },
  title: { family: "Inter", size: 14, weight: 600 },
  body: { family: "Inter", size: 13, weight: 400 },
  bodySm: { family: "Inter", size: 12, weight: 400 },
  label: { family: "Inter", size: 11, weight: 600, ls: 0.4 },
  monoSm: { family: "CaskaydiaMono Nerd Font", size: 11, weight: 400 },
};

export type Measure = (text: string, font: Font) => number; // css px

const segmenter = new Intl.Segmenter();

function graphemeCount(text: string): number {
  let count = 0;
  for (const _ of segmenter.segment(text)) count++;
  return count;
}

function graphemes(text: string): string[] {
  const parts: string[] = [];
  for (const part of segmenter.segment(text)) parts.push(part.segment);
  return parts;
}

function weightFromFile(file: string): number {
  const base = basename(file);
  if (/semibold/i.test(base)) return 600;
  if (/bold/i.test(base)) return 700;
  return 400;
}

/**
 * Builds a cached text-width measurer in CSS pixels.
 * Inter uses `fontkit` advance widths; Cascadia uses cell widths × 0.586 × size.
 */
export function createMeasure(files: string[]): Measure {
  const interFiles = new Map<number, string>();
  for (const file of files) {
    const base = basename(file);
    if (/caskaydia|cascadia/i.test(base)) continue;
    const w = weightFromFile(file);
    if (!interFiles.has(w)) interFiles.set(w, file);
  }

  const opened = new Map<number, fontkit.Font>();
  const cache = new Map<string, number>();

  const interFont = (targetWeight: number): fontkit.Font => {
    let bestWeight: number | undefined;
    let bestDist = Infinity;
    for (const w of interFiles.keys()) {
      const dist = Math.abs(w - targetWeight);
      if (dist < bestDist || (dist === bestDist && (bestWeight === undefined || w < bestWeight))) {
        bestWeight = w;
        bestDist = dist;
      }
    }
    if (bestWeight === undefined) {
      throw new Error("Missing Inter font file for createMeasure");
    }
    let fk = opened.get(bestWeight);
    if (fk === undefined) {
      fk = fontkit.openSync(interFiles.get(bestWeight) as string);
      opened.set(bestWeight, fk);
    }
    return fk;
  };

  return (text: string, font: Font): number => {
    if (text === "") return 0;
    const ls = font.ls ?? 0;
    const key = `${font.family}|${font.size}|${font.weight}|${ls}|${text}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;

    const count = graphemeCount(text);
    let px: number;
    if (font.family === "CaskaydiaMono Nerd Font") {
      px = width(text) * 0.586 * font.size + ls * count;
    } else {
      const fk = interFont(font.weight);
      px = (fk.layout(text).advanceWidth / fk.unitsPerEm) * font.size + ls * count;
    }
    const result = Math.max(0, px);
    cache.set(key, result);
    return result;
  };
}

/** Cuts `text` at grapheme boundaries via binary search so it measures at most `maxW` px, adding `…` when cut. */
export function fitPx(measure: Measure, text: string, font: Font, maxW: number): string {
  if (maxW < 0) return "";
  if (measure(text, font) <= maxW) return text;
  if (maxW === 0 || measure("…", font) > maxW) return "";

  const parts = graphemes(text);
  let lo = 0;
  let hi = parts.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    const candidate = parts.slice(0, mid).join("").replace(/\s+$/, "") + "…";
    if (measure(candidate, font) <= maxW) lo = mid;
    else hi = mid - 1;
  }
  return parts.slice(0, lo).join("").replace(/\s+$/, "") + "…";
}
