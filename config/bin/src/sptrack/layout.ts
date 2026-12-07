// Cell-grid layout: converts a Look or Empty into the Stitch chrome SVG, tracked boxes/texts, and terminal Lines.

import { iconPath } from "./assets";
import type { Empty, Extra, Look, Row, Span } from "./look";
import { fitPx, T, type Font, type Measure } from "./measure";
import { fitSpans, width, wrapSpans } from "./text";
import { STITCH, type Tone } from "./theme";

// Minimum card width (css px) for the full layout; below it, compactCard replaces the cards.
// Keep config/rex/actions.lua's pane floor above MIN_W + 32 css px in columns (~44 cols).
export const MIN_W = 300;

export type Grid = { cols: number; rows: number; cw: number; ch: number }; // cells, and cell px
export type Box = { x: number; y: number; w: number; h: number }; // css px, every shape drawn
export type ImageText = { x: number; cy: number; text: string; font: Font; maxW: number; anchor: "start" | "end" };
export type Line = { row: number; col: number; spans: Span[]; maxCols: number };
export type Screen = {
  svg: string;
  boxes: Box[];
  texts: ImageText[];
  lines: Line[];
  spinner?: { cx: number; cy: number; size: number; tone: Tone };
  height: number;
  compact: boolean;
};

const STAGE_NAMES = ["spec", "plan", "tasks", "review", "done"] as const;

type Ctx = {
  grid: Grid;
  measure: Measure;
  rowH: number;
  colW: number;
  x0: number;
  x1: number;
  inner: number;
  boxes: Box[];
  texts: ImageText[];
  lines: Line[];
  rowOf: (y: number) => number;
  rowTop: (r: number) => number;
  colOf: (x: number) => number;
  colX: (c: number) => number;
  padRow: (y: number, minPad: number) => { row: number; pad: number };
  text: (x: number, cy: number, raw: string, font: Font, tone: Tone, anchor: "start" | "end", maxW: number) => void;
  icon: (name: string, fill: 0 | 1 | undefined, x: number, cy: number, size: number, tone: Tone) => void;
  rect: (x: number, y: number, w: number, h: number, r: number, fill: Tone | "none", stroke?: Tone) => void;
  fillRect: (x: number, y: number, w: number, h: number, r: number, fill: Tone) => void;
  band: (y: number, h: number, fill: Tone) => void;
  hline: (y: number) => void;
  termLine: (
    row: number,
    x: number,
    spans0: Span[],
    maxRight?: number,
    right?: boolean,
  ) => { col: number; cy: number; bottom: number };
  card: (top: number, body: () => number, fill: Tone, stroke: Tone) => number;
  setSpinner: (sp: Screen["spinner"]) => void;
  buildSvg: (wd: number, hd: number, s: number) => string;
  getSpinner: () => Screen["spinner"];
};

// Characters XML 1.0 forbids (C0 controls but tab/newline/CR, U+FFFE/U+FFFF, lone surrogates): resvg rejects the
// whole SVG when one reaches it from a file.
const XML_FORBIDDEN =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

function escapeXml(text: string): string {
  return text
    .replace(XML_FORBIDDEN, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function fontAttrs(font: Font): string {
  const family = escapeXml(font.family);
  const ls = font.ls ? ` letter-spacing="${font.ls}"` : "";
  return `font-family="${family}" font-size="${font.size}" font-weight="${font.weight}"${ls}`;
}

function isEmptyLook(look: Look | Empty): look is Empty {
  return look.key === "empty" || look.key === "error";
}

function paneBounds(paneW: number): { x0: number; x1: number } {
  const margin = paneW < MIN_W + 32 ? 8 : 16;
  return { x0: margin, x1: paneW - margin };
}

function createContext(grid: Grid, measure: Measure, rowH: number, colW: number): Ctx {
  const paneW = grid.cols * colW;
  const { x0, x1 } = paneBounds(paneW);
  const inner = x1 - 16 - (x0 + 16);

  const svgParts: string[] = [];
  const boxes: Box[] = [];
  const texts: ImageText[] = [];
  const lines: Line[] = [];
  let spinner: Screen["spinner"];

  const add = (fragment: string) => {
    svgParts.push(fragment);
  };

  const rowOf = (y: number) => Math.ceil(y / rowH - 1e-6);
  const rowTop = (r: number) => r * rowH;
  const colOf = (x: number) => Math.round(x / colW);
  const colX = (c: number) => c * colW;

  const padRow = (y: number, minPad: number) => {
    const row = rowOf(y + minPad);
    return { row, pad: rowTop(row) - y };
  };

  const text: Ctx["text"] = (x, cy, raw, font, tone, anchor, maxW) => {
    const fitted = fitPx(measure, raw, font, maxW);
    texts.push({ x, cy, text: fitted, font, maxW, anchor });
    add(
      `<text x="${x}" y="${cy + font.size * 0.36}" ${fontAttrs(font)} fill="${escapeXml(STITCH[tone])}" text-anchor="${anchor}">${escapeXml(fitted)}</text>`,
    );
  };

  const icon: Ctx["icon"] = (name, fill, x, cy, size, tone) => {
    const d = escapeXml(iconPath(name, fill ?? 0));
    const color = escapeXml(STITCH[tone]);
    if (name.startsWith("mdi_")) {
      add(`<g transform="translate(${x} ${cy - size / 2}) scale(${size / 24})"><path d="${d}" fill="${color}"/></g>`);
    } else {
      add(`<g transform="translate(${x} ${cy + size / 2}) scale(${size / 960})"><path d="${d}" fill="${color}"/></g>`);
    }
  };

  const rect: Ctx["rect"] = (x, y, w, h, r, fill, stroke) => {
    if (w <= 0 || h <= 0) return;
    boxes.push({ x, y, w, h });
    const rw = Math.max(0, w - 1);
    const rh = Math.max(0, h - 1);
    const fillHex = fill === "none" ? "none" : escapeXml(STITCH[fill]);
    const strokeAttr = stroke ? ` stroke="${escapeXml(STITCH[stroke])}" stroke-width="1"` : "";
    add(`<rect x="${x + 0.5}" y="${y + 0.5}" width="${rw}" height="${rh}" rx="${r}" fill="${fillHex}"${strokeAttr}/>`);
  };

  const fillRect: Ctx["fillRect"] = (x, y, w, h, r, fill) => {
    if (w <= 0 || h <= 0) return;
    boxes.push({ x, y, w, h });
    add(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${escapeXml(STITCH[fill])}"/>`);
  };

  const band: Ctx["band"] = (y, h, fill) => {
    const w = x1 - x0;
    if (w <= 0 || h <= 0) return;
    boxes.push({ x: x0, y, w, h });
    add(`<rect x="${x0}" y="${y}" width="${w}" height="${h}" fill="${escapeXml(STITCH[fill])}"/>`);
  };

  const hline: Ctx["hline"] = (y) => {
    const w = x1 - x0;
    if (w <= 0) return;
    boxes.push({ x: x0, y: y - 0.5, w, h: 1 });
    add(`<rect x="${x0}" y="${y - 0.5}" width="${w}" height="1" fill="${escapeXml(STITCH.border)}"/>`);
  };

  const drawCodeSpans = (row: number, startCol: number, spans: Span[]) => {
    let c = startCol;
    let codeStart: number | undefined;
    let codeLen = 0;
    const flush = () => {
      if (codeStart !== undefined && codeLen > 0) {
        fillRect(colX(codeStart), rowTop(row), codeLen * colW, rowH, 3, "raised");
      }
      codeStart = undefined;
      codeLen = 0;
    };
    for (const sp of spans) {
      const w = width(sp.t);
      if (sp.code && w > 0) {
        if (codeStart === undefined) {
          codeStart = c;
          codeLen = w;
        } else {
          codeLen += w;
        }
      } else {
        flush();
      }
      c += w;
    }
    flush();
  };

  const termLine: Ctx["termLine"] = (row, x, spans0, maxRight = x1 - 16, right = false) => {
    const col0 = colOf(x);
    const rightLimitCol = Math.min(grid.cols, Math.floor(maxRight / colW + 1e-9));
    let spans: Span[];
    let col: number;
    let maxCols: number;

    if (right) {
      spans = spans0.filter((sp) => sp.t !== "");
      const len = width(spans.map((sp) => sp.t).join(""));
      col = col0 - len;
      maxCols = rightLimitCol - col;
    } else {
      maxCols = rightLimitCol - col0;
      spans = maxCols > 0 ? fitSpans(spans0, maxCols) : [];
      col = col0;
    }

    const spanW = width(spans.map((sp) => sp.t).join(""));
    if (
      spans.length > 0 &&
      spanW > 0 &&
      Number.isInteger(row) &&
      row >= 0 &&
      row < grid.rows &&
      col >= 0 &&
      maxCols > 0 &&
      spanW <= maxCols &&
      col + spanW <= grid.cols
    ) {
      lines.push({ row, col, spans, maxCols });
      drawCodeSpans(row, col, spans);
    }

    return { col, cy: rowTop(row) + rowH / 2, bottom: rowTop(row) + rowH };
  };

  const card: Ctx["card"] = (top, body, fill, stroke) => {
    const svgMark = svgParts.length;
    const textMark = texts.length;
    const lineMark = lines.length;
    const boxMark = boxes.length;
    const bottom = body();
    const drawn = svgParts.splice(svgMark);
    const w = x1 - x0;
    const h = bottom - top;
    if (w <= 0 || h <= 0) {
      texts.splice(textMark);
      lines.splice(lineMark);
      boxes.splice(boxMark);
      return bottom;
    }
    const id = `c${svgParts.length}`;
    add(`<clipPath id="${escapeXml(id)}"><rect x="${x0}" y="${top}" width="${w}" height="${h}" rx="12"/></clipPath>`);
    add(`<g clip-path="url(#${escapeXml(id)})">`);
    band(top, h, fill);
    svgParts.push(...drawn);
    add(`</g>`);
    rect(x0, top, w, h, 12, "none", stroke);
    return bottom;
  };

  add(`<rect width="100%" height="100%" fill="${escapeXml(STITCH.canvas)}"/>`);

  return {
    grid,
    measure,
    rowH,
    colW,
    x0,
    x1,
    inner,
    boxes,
    texts,
    lines,
    rowOf,
    rowTop,
    colOf,
    colX,
    padRow,
    text,
    icon,
    rect,
    fillRect,
    band,
    hline,
    termLine,
    card,
    setSpinner: (sp) => {
      spinner = sp;
    },
    getSpinner: () => spinner,
    buildSvg: (wd, hd, s) =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="${wd}" height="${hd}" viewBox="0 0 ${wd / s} ${hd / s}">${svgParts.join("")}</svg>`,
  };
}

function header(ctx: Ctx, top: number, planText: string, branchText: string, ageText: string): number {
  const hp = ctx.padRow(top, 10);
  const nameX = ctx.x0 + 16 + 16 + 8;
  const ageCols = width(ageText);
  const room = Math.floor((ctx.x1 - 16) / ctx.colW + 1e-9) - ctx.colOf(nameX);
  const showAge = ageText !== "" && room - ageCols - 2 >= 12;
  const age = showAge ? ctx.termLine(hp.row, ctx.x1 - 16, [{ t: ageText, tone: "muted" }], ctx.x1, true) : undefined;
  const plan = ctx.termLine(
    hp.row,
    nameX,
    [{ t: planText, tone: "heading" }],
    age ? ctx.colX(age.col) - 2 * ctx.colW : ctx.x1 - 16,
  );
  const br = branchText !== "" ? ctx.termLine(hp.row + 1, nameX, [{ t: branchText, tone: "muted" }]) : undefined;
  const hb = (br ? br.bottom : plan.bottom) + hp.pad;
  ctx.band(top, hb - top, "raised");
  ctx.icon("checklist", 0, ctx.x0 + 16, plan.cy, 16, "heading");
  if (br) ctx.icon("mdi_source_branch", 0, ctx.x0 + 16, br.cy, 16, "muted");
  ctx.hline(hb);
  return hb;
}

function pillRow(ctx: Ctx, y: number, look: Look): number {
  const countMaxW = Math.max(0, ctx.inner);
  const countText = fitPx(ctx.measure, look.count, T.display, countMaxW);
  const countW = ctx.measure(countText, T.display);
  const p = look.pill;
  const pillMaxW = Math.max(0, ctx.inner - countW - 16 - 8 - 12 - 4 - 8);
  const pt = fitPx(ctx.measure, p.text, T.label, pillMaxW);
  const pw = 8 + 12 + 4 + ctx.measure(pt, T.label) + 8;
  const ph = 24;
  ctx.rect(ctx.x0 + 16, y, Math.min(pw, Math.max(0, ctx.inner)), ph, ph / 2, p.bg, p.stroke);
  ctx.icon(p.icon.name, p.icon.fill, ctx.x0 + 16 + 8, y + ph / 2, 12, p.tone);
  ctx.text(ctx.x0 + 16 + 8 + 12 + 4, y + ph / 2, pt, T.label, p.tone, "start", pillMaxW);
  ctx.text(ctx.x1 - 16, y + 18, look.count, T.display, look.countTone, "end", countMaxW);
  return y + ph;
}

function stepper(ctx: Ctx, top: number, look: Look): number {
  const sx = ctx.x0 + 12;
  const sw = (ctx.x1 - 12 - sx - 16) / 5;
  const sy = top + 8;
  const sh = 24;
  const allLabels = sw >= 12 + 4 + Math.max(...STAGE_NAMES.map((n) => ctx.measure(n, T.monoSm))) + 12;
  const curName = STAGE_NAMES[look.stage];
  const curW = 12 + 4 + ctx.measure(curName, T.monoSm) + 16;
  const otherW = allLabels ? sw : (ctx.x1 - 12 - sx - 16 - Math.max(sw, curW)) / 4;
  const widthOf = (k: number) => (allLabels ? sw : k === look.stage ? Math.max(sw, curW) : otherW);

  ctx.band(top, 8 + sh + 8, "well");
  ctx.hline(top);

  STAGE_NAMES.forEach((name, i) => {
    const isCur = i === look.stage;
    const isDone = i < look.stage;
    const tone: Tone = isCur ? look.cur.tone : isDone ? "done" : "muted";
    const showLabel = allLabels || isCur;
    let cx = sx;
    for (let k = 0; k < i; k++) cx += widthOf(k) + 4;
    const w = widthOf(i);
    if (isCur) ctx.rect(cx, sy, w, sh, 8, look.cur.bg, look.cur.stroke);
    const gw = showLabel ? 12 + 4 + ctx.measure(name, T.monoSm) : 12;
    const gx = cx + (w - gw) / 2;
    ctx.icon(
      isCur ? look.cur.icon.name : isDone ? "check_circle" : "radio_button_unchecked",
      isCur ? look.cur.icon.fill : isDone ? 1 : 0,
      gx,
      sy + sh / 2,
      12,
      tone,
    );
    if (showLabel) {
      ctx.text(gx + 16, sy + sh / 2, name, T.monoSm, tone, "start", Math.max(0, cx + w - (gx + 16)));
    }
  });

  return top + 8 + sh + 8;
}

function statusCard(ctx: Ctx, look: Look): number {
  return ctx.card(
    16,
    () => {
      let y = header(ctx, 16, look.plan, look.branch, look.age) + 16;
      y = pillRow(ctx, y, look) + 16;
      ctx.text(ctx.x0 + 16, y + 12, look.headline, T.headline, look.headTone, "start", Math.max(0, ctx.inner));
      y += 24 + 4;
      ctx.text(ctx.x0 + 16, y + 8, look.sub, T.bodySm, "muted", "start", Math.max(0, ctx.inner));
      y += 16 + 16;
      const pctMaxW = Math.max(0, ctx.inner);
      const pctText = fitPx(ctx.measure, look.pctLabel, T.monoSm, pctMaxW);
      const lw = ctx.measure(pctText, T.monoSm);
      const tw = ctx.inner - 12 - lw;
      ctx.rect(ctx.x0 + 16, y + 4, tw, 8, 4, "well", "border");
      if (look.pct > 0 && tw > 0) {
        ctx.fillRect(ctx.x0 + 16, y + 4, Math.min(tw, Math.max(8, tw * look.pct)), 8, 4, look.trackTone);
      }
      ctx.text(ctx.x1 - 16, y + 8, look.pctLabel, T.monoSm, look.pctTone, "end", pctMaxW);
      y += 16 + 16;
      return stepper(ctx, y, look);
    },
    "surface",
    look.stroke,
  );
}

function extraCard(ctx: Ctx, y: number, ex: Extra): number {
  return ctx.card(
    y,
    () => {
      let yy = y + 16;
      const cy = yy + 12;
      if (ex.icon.spin) {
        ctx.setSpinner({ cx: ctx.x0 + 16 + 10, cy, size: 20, tone: ex.tone });
      } else {
        ctx.icon(ex.icon.name, ex.icon.fill, ctx.x0 + 16, cy, 20, ex.tone);
      }
      const rightMaxW = Math.max(0, ctx.inner - 28);
      const rightText = ex.right ? fitPx(ctx.measure, ex.right, T.monoSm, rightMaxW) : "";
      const rw = rightText !== "" ? ctx.measure(rightText, T.monoSm) + 12 : 0;
      ctx.text(
        ctx.x0 + 16 + 28,
        cy,
        ex.title,
        { ...T.title, weight: 700 },
        ex.tone,
        "start",
        Math.max(0, ctx.inner - 28 - rw),
      );
      if (ex.right) {
        ctx.text(ctx.x1 - 16, cy, ex.right, T.monoSm, ex.tone, "end", rightMaxW);
      }
      yy += 24 + 8;
      if (ex.body) {
        ctx.text(ctx.x0 + 16, yy + 10, ex.body, T.body, "text", "start", Math.max(0, ctx.inner));
        yy += 20 + 8;
      }
      if (ex.question && ex.question.length > 0) {
        const r0 = ctx.rowOf(yy);
        const qcols = Math.floor((ctx.x1 - 16) / ctx.colW + 1e-9) - ctx.colOf(ctx.x0 + 16);
        const ql = qcols > 0 ? wrapSpans(ex.question, qcols, 4) : [];
        ql.forEach((l, k) => ctx.termLine(r0 + k, ctx.x0 + 16, l));
        yy = ctx.rowTop(r0 + ql.length) + 8;
      }
      if (ex.wellImage) {
        ctx.rect(ctx.x0 + 16, yy, ctx.inner, 32, 8, "well", "border");
        ctx.text(
          ctx.x0 + 16 + 12,
          yy + 16,
          ex.wellImage,
          T.monoSm,
          ex.tone,
          "start",
          Math.max(0, ctx.inner - 24),
        );
        yy += 32;
      }
      if (ex.wellLines && ex.wellLines.length > 0) {
        const wp = ctx.padRow(yy, 6);
        const n = ex.wellLines.length;
        const bottom = ctx.rowTop(wp.row + n) + wp.pad;
        ctx.rect(ctx.x0 + 16, yy, ctx.inner, bottom - yy, 8, "well", "border");
        ex.wellLines.forEach((l, k) => ctx.termLine(wp.row + k, ctx.x0 + 16 + 12, l, ctx.x1 - 16 - 12));
        yy = bottom;
      }
      return yy + 16;
    },
    ex.bg,
    ex.stroke,
  );
}

function compactCard(ctx: Ctx, look: Look): number {
  return ctx.card(
    16,
    () => {
      let y = header(ctx, 16, look.plan, look.branch, look.age) + 12;
      y = pillRow(ctx, y, look) + 16;
      ctx.text(ctx.x0 + 16, y + 12, look.headline, T.headline, look.headTone, "start", Math.max(0, ctx.inner));
      y += 24 + 4;
      ctx.text(
        ctx.x0 + 16,
        y + 8,
        "Widen the pane to see the tasks",
        T.bodySm,
        "muted",
        "start",
        Math.max(0, ctx.inner),
      );
      return y + 16 + 16;
    },
    "surface",
    look.stroke,
  );
}

function emptyCard(ctx: Ctx, look: Empty): number {
  return ctx.card(
    16,
    () => {
      const y = header(ctx, 16, look.plan, look.branch, "") + 16;
      const tone: Tone = look.key === "error" ? "error" : "muted";
      ctx.text(ctx.x0 + 16, y + 8, look.message, T.bodySm, tone, "start", Math.max(0, ctx.inner));
      return y + 16 + 16;
    },
    "surface",
    look.key === "error" ? "error" : "border",
  );
}

function tasksCard(ctx: Ctx, tTop: number, look: Look, rows: Row[]): number {
  const P = Math.max(2, Math.ceil((ctx.rowH + 16) / ctx.rowH));
  const pad = ((P - 1) * ctx.rowH) / 2;
  const roomy = pad >= 14;
  return ctx.card(
    tTop,
    () => {
      let r = ctx.rowOf(tTop + 36 + pad);
      const hb = ctx.rowTop(r) - pad;
      const hcy = (tTop + hb) / 2;
      ctx.band(tTop, hb - tTop, "raised");
      const titleMaxW = Math.max(0, ctx.inner / 2);
      const tw = Math.min(ctx.measure(look.tasksTitle, T.title), titleMaxW);
      ctx.text(ctx.x0 + 16, hcy, look.tasksTitle, T.title, "text", "start", Math.max(0, tw + 1));
      ctx.text(
        ctx.x1 - 16,
        hcy,
        look.summary,
        T.monoSm,
        look.summaryTone,
        "end",
        Math.max(0, ctx.inner - tw - 12),
      );
      ctx.hline(hb);
      if (rows.length === 0) return hb;

      let yy = hb;
      const nameX = ctx.x0 + 16 + 18 + 8;
      const chipH = Math.max(22, ctx.rowH);
      rows.forEach((row, i) => {
        const n = row.well?.length ?? 0;
        const last = n > 0 ? (roomy ? r + 1 + n : r + 2 + n) : r;
        const end = ctx.rowTop(last + 1) + pad;
        if (row.tint) ctx.band(yy, end - yy, row.tint);

        const labelMaxW = Math.max(0, ctx.inner - (row.chip ? 16 : 0));
        const labelText = row.label === "" ? "" : fitPx(ctx.measure, row.label, T.monoSm, labelMaxW);
        const labelW = labelText === "" ? 0 : ctx.measure(labelText, T.monoSm);
        const lw = row.chip ? labelW + 16 : labelW;
        const maxNameRight = lw > 0 ? ctx.x1 - 16 - lw - 12 : ctx.x1 - 16;

        const t = ctx.termLine(r, nameX, row.name, maxNameRight);
        if (row.icon.spin) {
          if (ctx.getSpinner() === undefined) {
            ctx.setSpinner({ cx: ctx.x0 + 16 + 9, cy: t.cy, size: 18, tone: row.tone });
          }
        } else {
          ctx.icon(row.icon.name, row.icon.fill, ctx.x0 + 16, t.cy, 18, row.tone);
        }

        if (row.chip) {
          ctx.rect(ctx.x1 - 16 - lw, t.cy - chipH / 2, lw, chipH, 8, "raised", "border");
          if (labelText !== "") {
            ctx.text(ctx.x1 - 16 - 8, t.cy, labelText, T.monoSm, row.labelTone, "end", labelMaxW);
          }
        } else if (labelText !== "") {
          ctx.text(ctx.x1 - 16, t.cy, labelText, T.monoSm, row.labelTone, "end", labelMaxW);
        }

        if (n > 0) {
          const wt = ctx.rowTop(r + 1) + ctx.rowH / 2;
          const wb = roomy ? ctx.rowTop(r + 2 + n) + pad / 2 : ctx.rowTop(r + 2 + n) + ctx.rowH / 2;
          ctx.rect(ctx.x0 + 16, wt, ctx.inner, wb - wt, 8, "well", "border");
          row.well!.forEach((l, k) => ctx.termLine(r + 2 + k, ctx.x0 + 16 + 12, l, ctx.x1 - 16 - 12));
        }

        yy = end;
        r = last + P;
        if (i < rows.length - 1) ctx.hline(yy);
      });
      return yy;
    },
    "surface",
    "border",
  );
}

function isLiveRow(row: Row): boolean {
  return row.tint !== undefined || row.icon.spin === true;
}

function isNextRow(row: Row): boolean {
  return row.label === "next" || row.chip === true;
}

function rowTaskId(row: Row): string | undefined {
  const text = row.name.map((sp) => sp.t).join("");
  return text.match(/^([^\s.]+)\.\s/)?.[1];
}

function makeDoneFoldRow(slice: Row[]): Row {
  const firstId = rowTaskId(slice[0]!);
  const lastId = rowTaskId(slice[slice.length - 1]!);
  const text = firstId !== undefined && lastId !== undefined ? `${firstId}–${lastId} done` : `${slice.length} done`;
  return {
    icon: { name: "check_circle", fill: 1 },
    tone: "muted",
    name: [{ t: text, tone: "muted" }],
    label: "",
    labelTone: "muted",
    fold: "done",
  };
}

function makeOpenFoldRow(count: number): Row {
  return {
    icon: { name: "radio_button_unchecked", fill: 0 },
    tone: "muted",
    name: [{ t: `${count} more`, tone: "muted" }],
    label: "",
    labelTone: "muted",
    fold: "open",
  };
}

function collapseRuns(
  rows: Row[],
  start: number,
  end: number,
  match: (row: Row) => boolean,
  build: (run: Row[]) => Row,
): Row[] {
  const out: Row[] = rows.slice(0, start);
  let changed = false;
  let i = start;
  while (i < end) {
    if (!match(rows[i]!)) {
      out.push(rows[i]!);
      i++;
      continue;
    }
    let j = i + 1;
    while (j < end && match(rows[j]!)) j++;
    const run = rows.slice(i, j);
    if (run.length >= 2) {
      out.push(build(run));
      changed = true;
    } else {
      out.push(rows[i]!);
    }
    i = j;
  }
  if (!changed) return rows;
  out.push(...rows.slice(end));
  return out;
}

function foldDoneRows(rows: Row[]): Row[] {
  const liveIdx = rows.findIndex(isLiveRow);
  const end = liveIdx >= 0 ? liveIdx : rows.length;
  return collapseRuns(
    rows,
    0,
    end,
    (row) => row.label === "done" && !isLiveRow(row) && !isNextRow(row) && row.fold === undefined,
    makeDoneFoldRow,
  );
}

function foldOpenRows(rows: Row[]): Row[] {
  const nextIdx = rows.findIndex(isNextRow);
  if (nextIdx < 0) return rows;
  return collapseRuns(
    rows,
    nextIdx + 1,
    rows.length,
    (row) => row.label === "open" && !isLiveRow(row) && !isNextRow(row) && row.fold === undefined,
    (run) => makeOpenFoldRow(run.length),
  );
}

/** Lays out a Look or Empty screen onto the terminal cell grid, returning SVG chrome, boxes, texts, and lines. */
export function layout(look: Look | Empty, grid: Grid, measure: Measure): Screen {
  if (grid.cols <= 0 || grid.rows <= 0 || grid.cw <= 0 || grid.ch <= 0) {
    return { svg: "", boxes: [], texts: [], lines: [], height: 0, compact: true };
  }

  const s = grid.cw / (13 * 0.586);
  const rowH = grid.ch / s;
  const colW = grid.cw / s;
  const wd = grid.cols * grid.cw;
  const hd = grid.rows * grid.ch;

  const finish = (ctx: Ctx, height: number, compact: boolean): Screen => {
    const spinner = ctx.getSpinner();
    return {
      svg: ctx.buildSvg(wd, hd, s),
      boxes: ctx.boxes,
      texts: ctx.texts,
      lines: ctx.lines,
      ...(spinner === undefined ? {} : { spinner }),
      height,
      compact,
    };
  };

  const { x0, x1 } = paneBounds(grid.cols * colW);
  const narrow = x1 - x0 < MIN_W;

  if (isEmptyLook(look)) {
    const ctx = createContext(grid, measure, rowH, colW);
    return finish(ctx, emptyCard(ctx, look) + 16, narrow);
  }

  const renderCompact = (): Screen => {
    const ctx = createContext(grid, measure, rowH, colW);
    return finish(ctx, compactCard(ctx, look) + 16, true);
  };

  if (narrow) {
    return renderCompact();
  }

  const renderFull = (rows: Row[], gap: number): Screen => {
    const ctx = createContext(grid, measure, rowH, colW);
    let y = statusCard(ctx, look) + gap;
    if (look.extra) {
      y = extraCard(ctx, y, look.extra) + gap;
    }
    const bottom = tasksCard(ctx, y, look, rows);
    return finish(ctx, bottom + 16, false);
  };

  const fits = (screen: Screen) => Math.ceil(screen.height / rowH) <= grid.rows;

  let rows = look.rows;
  let screen = renderFull(rows, 16);
  if (fits(screen)) return screen;

  // Step 1: shrink 16 px gaps between cards to 8 px.
  screen = renderFull(rows, 8);
  if (fits(screen)) return screen;

  // Step 2: fold done rows before the live row (or all done rows when none is live).
  const doneFolded = foldDoneRows(rows);
  if (doneFolded !== rows) {
    rows = doneFolded;
    screen = renderFull(rows, 8);
    if (fits(screen)) return screen;
  }

  // Step 3: fold open rows after next.
  const openFolded = foldOpenRows(rows);
  if (openFolded !== rows) {
    rows = openFolded;
    screen = renderFull(rows, 8);
    if (fits(screen)) return screen;
  }

  // Step 4: still too tall -> compact card replaces everything.
  return renderCompact();
}
