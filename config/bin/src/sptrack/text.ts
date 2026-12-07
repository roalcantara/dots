// Text from files is untrusted: strip controls and escape sequences, measure and cut by terminal cells.

import type { Span } from "./inline";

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

function withText(span: Span, t: string): Span {
  const out: Span = { t, tone: span.tone };
  if (span.bold) out.bold = true;
  if (span.code) out.code = true;
  if (span.href !== undefined) out.href = span.href;
  return out;
}

function sameStyle(a: Span, b: Span): boolean {
  return (
    a.tone === b.tone &&
    Boolean(a.bold) === Boolean(b.bold) &&
    Boolean(a.code) === Boolean(b.code) &&
    a.href === b.href
  );
}

function coalesceSpans(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const s of spans) {
    if (s.t === "") continue;
    const prev = out[out.length - 1];
    if (prev !== undefined && sameStyle(prev, s)) {
      prev.t += s.t;
    } else {
      out.push(withText(s, s.t));
    }
  }
  return out;
}

function spanText(spans: Span[]): string {
  return spans.map((s) => s.t).join("");
}

function trimSpansEnd(spans: Span[]): void {
  while (spans.length > 0) {
    const last = spans[spans.length - 1] as Span;
    const trimmed = last.t.replace(/\s+$/, "");
    if (trimmed !== "") {
      last.t = trimmed;
      return;
    }
    spans.pop();
  }
}

function takeWithin(spans: Span[], cells: number): Span[] {
  let acc = "";
  const out: Span[] = [];
  for (const span of spans) {
    let kept = "";
    for (const part of segmenter.segment(span.t)) {
      if (width(acc + part.segment + "…") > cells) {
        if (kept !== "") out.push(withText(span, kept));
        trimSpansEnd(out);
        if (out.length === 0) return [withText(spans[0] as Span, "…")];
        (out[out.length - 1] as Span).t += "…";
        return out;
      }
      acc += part.segment;
      kept += part.segment;
    }
    if (kept !== "") out.push(withText(span, kept));
  }
  return out;
}

function ellipsizeSpans(spans: Span[], cells: number): Span[] {
  if (cells <= 0 || spans.length === 0) return [];
  if (cells === 1) return [withText(spans[0] as Span, "…")];

  const body = spans.map((s) => withText(s, s.t));
  const last = body[body.length - 1] as Span;
  if (last.t.endsWith("…")) {
    last.t = last.t.slice(0, -1);
    if (last.t === "" && body.length > 1) body.pop();
  }
  if (width(spanText(body) + "…") <= cells) {
    trimSpansEnd(body);
    if (body.length === 0) return [withText(spans[0] as Span, "…")];
    (body[body.length - 1] as Span).t += "…";
    return body;
  }
  return takeWithin(body, cells);
}

/** Cuts styled spans at grapheme boundaries to at most `cells` terminal cells, adding `…` when cut. */
export function fitSpans(spans: Span[], cells: number): Span[] {
  if (cells <= 0) return [];
  const nonEmpty = spans.filter((s) => s.t !== "");
  if (nonEmpty.length === 0) return [];
  if (width(spanText(nonEmpty)) <= cells) return nonEmpty;
  if (cells === 1) return [withText(nonEmpty[0] as Span, "…")];
  return takeWithin(nonEmpty, cells);
}

/** Wraps styled spans on word boundaries to at most `maxLines`; the last kept line ends in `…` when text was cut. */
export function wrapSpans(spans: Span[], cells: number, maxLines: number): Span[][] {
  if (cells <= 0 || maxLines <= 0) return [];

  const words: Span[][] = [];
  const seps: (Span | undefined)[] = [];
  let curWord: Span[] = [];
  let pendingSep: Span | undefined;

  for (const span of spans) {
    for (const match of span.t.matchAll(/\s+|\S+/g)) {
      const chunk = match[0];
      if (/^\s+$/.test(chunk)) {
        if (curWord.length > 0) {
          words.push(curWord);
          seps.push(words.length === 1 ? undefined : pendingSep);
          curWord = [];
          pendingSep = undefined;
        }
        if (words.length > 0 && pendingSep === undefined) {
          pendingSep = withText(span, " ");
        }
      } else {
        curWord.push(withText(span, chunk));
      }
    }
  }
  if (curWord.length > 0) {
    words.push(curWord);
    seps.push(words.length === 1 ? undefined : pendingSep);
  }
  if (words.length === 0) return [];

  const lines: Span[][] = [];
  let cur: Span[] = [];

  for (let i = 0; i < words.length; i++) {
    const word = words[i] as Span[];
    if (width(spanText(word)) > cells) {
      if (cur.length > 0) {
        lines.push(coalesceSpans(cur));
        cur = [];
      }
      lines.push(coalesceSpans(fitSpans(word, cells)));
      continue;
    }
    if (cur.length === 0) {
      cur = [...word];
      continue;
    }
    const sep = seps[i] ?? withText(cur[cur.length - 1] as Span, " ");
    const candidate = [...cur, sep, ...word];
    if (width(spanText(candidate)) <= cells) {
      cur = candidate;
    } else {
      lines.push(coalesceSpans(cur));
      cur = [...word];
    }
  }
  if (cur.length > 0) lines.push(coalesceSpans(cur));

  if (lines.length <= maxLines) return lines;
  const out = lines.slice(0, maxLines);
  out[out.length - 1] = coalesceSpans(ellipsizeSpans(out[out.length - 1] as Span[], cells));
  return out;
}
