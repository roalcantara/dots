// Text from files is untrusted: strip controls and escape sequences, measure and cut by terminal cells.

const OSC = /\x1b\][^\x1b\x07]*(?:\x07|\x1b\\)/g;
const STRING = /\x1b[P^_][^\x1b]*(?:\x1b\\|\x07)/g;
const CSI = /\x1b\[[0-?]*[ -/]*[@-~]/g;
const ESC = /\x1b[@-_]/g;
// C0, DEL and C1 controls. A tab becomes one space instead of vanishing.
const CONTROL = /[\x00-\x1f\x7f-\x9f]/g;

const segmenter = new Intl.Segmenter();

/** Strips C0/C1 controls, DEL and ESC sequences (CSI, OSC, DCS); tabs become spaces. */
export function clean(s: string): string {
  return s
    .replace(OSC, "")
    .replace(STRING, "")
    .replace(CSI, "")
    .replace(ESC, "")
    .replace(/\t/g, " ")
    .replace(CONTROL, "");
}

/** Terminal cell width. */
export function width(s: string): number {
  return Bun.stringWidth(s);
}

/** Cuts at grapheme boundaries to at most `cells`, adding `…` when anything was cut. */
export function fit(s: string, cells: number): string {
  if (cells <= 0) return "";
  if (width(s) <= cells) return s;
  if (cells === 1) return "…";
  let out = "";
  for (const part of segmenter.segment(s)) {
    if (width(out + part.segment) > cells - 1) break;
    out += part.segment;
  }
  return out.replace(/\s+$/, "") + "…";
}

/** Wraps on words to at most `maxLines`; the last line ends in `…` when text was cut. */
export function wrap(s: string, cells: number, maxLines: number): string[] {
  const c = Math.max(1, cells);
  if (maxLines <= 0) return [];

  const lines: string[] = [];
  let cur = "";
  let cut = false;

  for (const word of s.split(/\s+/).filter(Boolean)) {
    if (width(word) > c) {
      if (cur) {
        lines.push(cur);
        cur = "";
      }
      lines.push(fit(word, c));
      cut = true;
      continue;
    }
    const candidate = cur ? `${cur} ${word}` : word;
    if (width(candidate) <= c) {
      cur = candidate;
      continue;
    }
    lines.push(cur);
    cur = word;
  }
  if (cur) lines.push(cur);

  if (lines.length > maxLines) cut = true;
  const out = lines.slice(0, maxLines);
  if (cut && out.length > 0) out[out.length - 1] = ellipsize(out[out.length - 1] as string, c);
  return out;
}

function ellipsize(text: string, cells: number): string {
  if (cells <= 1) return "…";
  const body = text.replace(/…$/, "");
  if (width(body) <= cells - 1) return body.replace(/\s+$/, "") + "…";
  let out = "";
  for (const part of segmenter.segment(body)) {
    if (width(out + part.segment) > cells - 1) break;
    out += part.segment;
  }
  return out.replace(/\s+$/, "") + "…";
}
