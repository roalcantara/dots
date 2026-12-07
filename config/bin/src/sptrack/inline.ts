// Inline Markdown (code, bold, safe http/https/file links) -> styled spans, sanitised first.

import { clean } from "./text";
import type { Tone } from "./theme";

export type Span = { t: string; tone: Tone; bold?: boolean; code?: boolean; href?: string };

// Supplementary Private Use Area-B markers stay clear of BMP Nerd Font icons (\uE000-\uF8FF).
const MARK_BOLD_ON = "\u{10FF00}";
const MARK_BOLD_OFF = "\u{10FF01}";
const MARK_CODE_ON = "\u{10FF02}";
const MARK_CODE_OFF = "\u{10FF03}";
const MARK_LINK_ON = "\u{10FF04}";
const MARK_LINK_SEP = "\u{10FF05}";
const MARK_LINK_OFF = "\u{10FF06}";
const MARK_GUARD = "\u{10FF07}";
const MARK_RE = /[\u{10FF00}-\u{10FF06}]/gu;
const ALL_MARK_RE = /[\u{10FF00}-\u{10FF07}]/gu;

const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "file:"]);

function safeHref(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const cleaned = clean(raw).trim();
  if (cleaned === "") return undefined;
  try {
    return ALLOWED_PROTOCOLS.has(new URL(cleaned).protocol) ? cleaned : undefined;
  } catch {
    return undefined;
  }
}

function makeSpan(t: string, tone: Tone, bold: boolean, code: boolean, href: string | undefined): Span {
  const span: Span = { t, tone };
  if (bold) span.bold = true;
  if (code) span.code = true;
  if (href !== undefined) span.href = href;
  return span;
}

/** Parses inline Markdown (`code`, **bold**, [text](url)) from untrusted text into `Span[]`. */
export function inlineSpans(text: string, tone: Tone, opts?: { bold?: boolean }): Span[] {
  const sanitized = clean(text.replace(/[\r\n]+/g, " ")).replace(ALL_MARK_RE, "");
  if (sanitized === "") return [];

  const links: string[] = [];
  // Prefix a private-use guard so block syntax (#, >, ---, ```, +, 1)) stays inline text.
  const rendered = Bun.markdown.render(
    `${MARK_GUARD} ${sanitized}`,
    {
      paragraph: (children) => `${children}\n`,
      strong: (children) => `${MARK_BOLD_ON}${children}${MARK_BOLD_OFF}`,
      codespan: (children) => `${MARK_CODE_ON}${children.replace(ALL_MARK_RE, "")}${MARK_CODE_OFF}`,
      link: (children, meta) => {
        const href = safeHref(meta?.href);
        const idx = href === undefined ? -1 : links.push(href) - 1;
        return `${MARK_LINK_ON}${idx}${MARK_LINK_SEP}${children}${MARK_LINK_OFF}`;
      },
      image: (children, meta) => (children !== "" ? children : (safeHref(meta?.src) ?? "")),
      text: (value) => value.replace(MARK_RE, ""),
      html: (value) => value.replace(ALL_MARK_RE, ""),
    },
    {
      noIndentedCodeBlocks: true,
      noHtmlBlocks: true,
      noHtmlSpans: true,
      strikethrough: false,
      tables: false,
      tasklists: false,
    },
  );

  let normalized = rendered.replace(/\n+$/, "").replace(/\n+/g, " ");
  if (normalized.startsWith(`${MARK_GUARD} `)) {
    normalized = normalized.slice(MARK_GUARD.length + 1);
  } else if (normalized.startsWith(MARK_GUARD)) {
    normalized = normalized.slice(MARK_GUARD.length);
  }
  normalized = normalized.replaceAll(MARK_GUARD, "");
  if (normalized === "") return [];

  const baseBold = Boolean(opts?.bold);
  const spans: Span[] = [];
  let boldDepth = 0;
  let codeDepth = 0;
  const hrefStack: (string | undefined)[] = [];

  const pushSlice = (raw: string): void => {
    const t = clean(raw);
    if (t === "") return;
    spans.push(makeSpan(t, tone, baseBold || boldDepth > 0, codeDepth > 0, hrefStack[hrefStack.length - 1]));
  };

  let cursor = 0;
  const scan = new RegExp(MARK_RE.source, "gu");
  for (let match = scan.exec(normalized); match !== null; match = scan.exec(normalized)) {
    if (match.index > cursor) pushSlice(normalized.slice(cursor, match.index));
    const marker = match[0];
    cursor = match.index + marker.length;

    if (marker === MARK_BOLD_ON) {
      boldDepth++;
    } else if (marker === MARK_BOLD_OFF) {
      boldDepth = Math.max(0, boldDepth - 1);
    } else if (marker === MARK_CODE_ON) {
      codeDepth++;
    } else if (marker === MARK_CODE_OFF) {
      codeDepth = Math.max(0, codeDepth - 1);
    } else if (marker === MARK_LINK_ON) {
      const sep = normalized.indexOf(MARK_LINK_SEP, cursor);
      if (sep !== -1) {
        const idx = Number.parseInt(normalized.slice(cursor, sep), 10);
        const href = Number.isNaN(idx) || idx < 0 ? undefined : links[idx];
        hrefStack.push(href);
        cursor = sep + MARK_LINK_SEP.length;
        scan.lastIndex = cursor;
      }
    } else if (marker === MARK_LINK_OFF) {
      hrefStack.pop();
    }
  }

  if (cursor < normalized.length) pushSlice(normalized.slice(cursor));
  return spans;
}
