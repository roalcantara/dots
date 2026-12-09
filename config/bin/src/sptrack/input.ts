// Splits terminal stdin into query replies and user keystrokes across arbitrary chunk boundaries.

export type Token =
  | { kind: "cell"; cw: number; ch: number }
  | { kind: "kitty"; ok: boolean }
  | { kind: "da1" }
  | { kind: "reply" }
  | { kind: "key"; key: string };

const MAX_CSI = 256;
const MAX_STRING = 8192;

type DiscardMode = "csi" | "osc" | "string" | null;

type ScanResult =
  | { status: "complete"; end: number; next: number }
  | { status: "abort"; next: number }
  | { status: "overflow"; next: number }
  | { status: "incomplete"; tailEsc: boolean };

function scanCsi(buf: string, start: number, limit: number): ScanResult {
  for (let j = start; j < buf.length; j++) {
    if (j >= limit) return { status: "overflow", next: j };
    const code = buf.charCodeAt(j);
    if (code >= 0x40 && code <= 0x7e) {
      return { status: "complete", end: j, next: j + 1 };
    }
    if (code < 0x20 || code >= 0x7f) {
      return { status: "abort", next: j };
    }
  }
  return { status: "incomplete", tailEsc: false };
}

function scanString(buf: string, start: number, allowBel: boolean, limit: number): ScanResult {
  for (let j = start; j < buf.length; j++) {
    if (j >= limit) return { status: "overflow", next: j };
    const code = buf.charCodeAt(j);
    if (allowBel && code === 0x07) {
      return { status: "complete", end: j, next: j + 1 };
    }
    if (code === 0x03) {
      return { status: "abort", next: j };
    }
    if (code === 0x1b) {
      if (j + 1 >= buf.length) return { status: "incomplete", tailEsc: true };
      if (buf[j + 1] === "\\") return { status: "complete", end: j, next: j + 2 };
      return { status: "abort", next: j };
    }
  }
  return { status: "incomplete", tailEsc: false };
}

function classifyCsi(params: string, final: string): Token {
  if (final === "t") {
    const match = /^6;(\d+);(\d+)$/.exec(params);
    if (match !== null) {
      const ch = Number(match[1]);
      const cw = Number(match[2]);
      if (Number.isFinite(cw) && Number.isFinite(ch) && cw > 0 && ch > 0) {
        return { kind: "cell", cw, ch };
      }
    }
  }
  if (final === "c" && params.startsWith("?")) {
    return { kind: "da1" };
  }
  return { kind: "reply" };
}

function classifyString(prefix: string, body: string): Token {
  if (prefix === "_" && body.startsWith("G")) {
    const semi = body.indexOf(";");
    return { kind: "kitty", ok: semi !== -1 && body.slice(semi + 1) === "OK" };
  }
  return { kind: "reply" };
}

/** Creates a stateful stdin tokenizer that buffers incomplete escape sequences across chunks. */
export function createTokenizer(): (chunk: string) => Token[] {
  let buf = "";
  let discard: DiscardMode = null;

  return (chunk: string): Token[] => {
    if (chunk === "" && buf === "") return [];
    buf += chunk;
    const tokens: Token[] = [];
    let i = 0;

    while (i < buf.length) {
      if (discard !== null) {
        const res =
          discard === "csi"
            ? scanCsi(buf, i, Number.POSITIVE_INFINITY)
            : scanString(buf, i, discard === "osc", Number.POSITIVE_INFINITY);
        if (res.status === "incomplete") {
          buf = res.tailEsc ? "\x1b" : "";
          return tokens;
        }
        discard = null;
        i = res.next;
        continue;
      }

      if (buf[i] !== "\x1b") {
        const cp = buf.codePointAt(i);
        if (cp === undefined) break;
        const ch = String.fromCodePoint(cp);
        tokens.push({ kind: "key", key: ch });
        i += ch.length;
        continue;
      }

      if (i + 1 >= buf.length) {
        buf = buf.slice(i);
        return tokens;
      }

      const intro = buf[i + 1] ?? "";
      const isCsi = intro === "[";
      const isStr = intro === "]" || intro === "_" || intro === "P";

      if (!isCsi && !isStr) {
        const nextCp = buf.codePointAt(i + 1);
        if (nextCp === undefined || nextCp < 0x20) {
          // A lone Esc: leave C0 controls (e.g. Ctrl+C or a new ESC) for the next iteration instead of swallowing them.
          tokens.push({ kind: "reply" });
          i += 1;
        } else {
          // Esc then a printable character (Esc, q or Alt+q): the character is still a key.
          const nextCh = String.fromCodePoint(nextCp);
          tokens.push({ kind: "key", key: nextCh });
          i += 1 + nextCh.length;
        }
        continue;
      }

      const res = isCsi
        ? scanCsi(buf, i + 2, i + MAX_CSI)
        : scanString(buf, i + 2, intro === "]", i + MAX_STRING);

      if (res.status === "incomplete") {
        buf = buf.slice(i);
        return tokens;
      }
      if (res.status === "complete") {
        tokens.push(
          isCsi
            ? classifyCsi(buf.slice(i + 2, res.end), buf[res.end] ?? "")
            : classifyString(intro, buf.slice(i + 2, res.end)),
        );
      } else {
        tokens.push({ kind: "reply" });
        if (res.status === "overflow") {
          discard = isCsi ? "csi" : intro === "]" ? "osc" : "string";
        }
      }
      i = res.next;
    }

    buf = "";
    return tokens;
  };
}
