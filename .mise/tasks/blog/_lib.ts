// Shared code for the blog:* file tasks (docs/blog/PLAYBOOK.md). Not a task: this file is not executable.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";

export type FrontMatter = {
  title?: string;
  published?: boolean;
  description?: string;
  tags: string[];
  cover_image?: string;
  id?: number;
  [k: string]: unknown;
};
export type Finding = { level: "block" | "warn"; rule: string; message: string };

const FENCE = /^---\n([\s\S]*?)\n---\n?/;

const scalar = (raw: string): unknown => {
  const v = raw.trim().replace(/^(["'])(.*)\1$/, "$2");
  if (v === "true" || v === "false") return v === "true";
  if (/^\d+$/.test(v)) return Number(v);
  return v;
};
const list = (raw: string): string[] =>
  raw.replace(/^\[|\]$/g, "").split(",").map((s) => s.trim().replace(/^(["'])(.*)\1$/, "$2")).filter(Boolean);

export function parseFrontMatter(text: string): { fm: FrontMatter; body: string } {
  const m = text.match(FENCE);
  if (!m) return { fm: { tags: [] }, body: text };
  const fm: FrontMatter = { tags: [] };
  let listKey = "";
  for (const line of (m[1] ?? "").split("\n")) {
    const item = line.match(/^\s+-\s+(.*)$/);
    if (item && listKey) {
      (fm[listKey] as string[]).push(String(scalar(item[1] ?? "")));
      continue;
    }
    const kv = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1] ?? "";
    const value = kv[2] ?? "";
    listKey = "";
    if (key === "tags") fm.tags = list(value);
    else if (value === "") {
      fm[key] = [];
      listKey = key;
    } else fm[key] = scalar(value);
  }
  return { fm, body: text.slice(m[0].length) };
}

export function visibleLength(text: string): number {
  return [...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text)].length;
}

// A post is a folder docs/blog/posts/<YYYY-MM-DD>-<slug>, the date being its (planned) publish date.
const POST = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])-[a-z0-9]+(?:-[a-z0-9]+)*$/;
export function assertPost(post: string): string {
  if (!POST.test(post)) throw new Error(`not a post folder (YYYY-MM-DD-slug): "${post}"`);
  return post;
}
export const isPost = (post: string): boolean => POST.test(post);

// The "## Post" section of linkedin.md (up to the next "## " heading).
export const linkedinPost = (text: string): string => (text.split(/^## Post\s*$/m)[1] ?? "").split(/^## /m)[0]!.trim();

// The first paragraph after "## Post" in linkedin.md: what shows before "see more".
export function linkedinHook(text: string): string {
  const after = text.split(/^## Post\s*$/m)[1] ?? "";
  return after.trim().split(/\n\s*\n/)[0]?.trim() ?? "";
}

// The gotchas are the top-level bullets (or `###` headings) inside `## Why not …`.
const gotchaCount = (body: string): number =>
  (sectionBody(body, "## Why not") ?? "").split("\n").filter((l) => /^(### |[-*] )/.test(l)).length;

// The story layout (docs/blog/STYLE.md, "Post layout"): every post's `##` sections, in this order. A heading matches
// when it starts with one of these, so each post finishes it in its own words ("## The fix: two settings").
export const SECTIONS = [
  "## How I ran into it", "## The fix", "## Why not", "## What I (think I) learned",
] as const;
const OPTIONAL = new Set(["## Why not"]);

const AI_LINE = /\bAI\b[^\n]*\b(help|assist|drafted|generated)|\b(help|assist|drafted|generated)[^\n]*\bAI\b/i;

// The fixed closing, after the last section: Corrections → DISCLAIMER → the AI line. True when it is in order.
export function closingInOrder(body: string): boolean {
  const lines = body.split("\n");
  const lastSection = lines.reduce((at, l, i) => (/^## /.test(l) ? i : at), -1);
  const corrections = lines.findIndex((l) => /Corrections and ideas are very welcome/.test(l));
  const disclaimers = lines.flatMap((l, i) => (/\*\*DISCLAIMER\*\*/.test(l) ? [i] : []));
  const ai = lines.findLastIndex((l) => AI_LINE.test(l));
  if (corrections < 0 || !disclaimers.length || ai < 0) return false;
  if (disclaimers.some((i) => i < lastSection)) return false;
  const disclaimer = disclaimers.at(-1)!;
  return lastSection < corrections && corrections < disclaimer && disclaimer < ai;
}
const sectionOf = (line: string): string | undefined => SECTIONS.find((s) => line.trim().startsWith(s));

// The text of one `##` section (up to the next `## `), or undefined when it is missing.
export function sectionBody(body: string, heading: string): string | undefined {
  const lines = body.split("\n");
  const at = lines.findIndex((l) => l.trim().startsWith(heading));
  if (at < 0) return undefined;
  const end = lines.findIndex((l, i) => i > at && /^## /.test(l));
  return lines.slice(at + 1, end < 0 ? undefined : end).join("\n");
}

// A message when a required section is missing or the sections are out of order; undefined when all is well.
export function sectionsOrder(body: string): string | undefined {
  const present = body.split("\n").filter((l) => /^## /.test(l)).map(sectionOf).filter((x): x is (typeof SECTIONS)[number] => Boolean(x));
  const missing = SECTIONS.filter((s) => !OPTIONAL.has(s) && !present.includes(s));
  const expected = SECTIONS.filter((s) => present.includes(s));
  const outOfOrder = present.some((s, i) => s !== expected[i]);
  if (!missing.length && !outOfOrder) return undefined;
  return [missing.length ? `missing ${missing.map((m) => m.slice(3)).join(", ")}` : "", outOfOrder ? "sections out of order" : ""]
    .filter(Boolean).join("; ");
}

export function checkPost(dir: string, hypeWords: string[]): Finding[] {
  const out: Finding[] = [];
  const block = (rule: string, message: string) => out.push({ level: "block", rule, message });
  const warn = (rule: string, message: string) => out.push({ level: "warn", rule, message });

  const postPath = join(dir, "post.md");
  if (!existsSync(postPath)) {
    block("post-missing", `${postPath} does not exist`);
    return out;
  }
  const text = readFileSync(postPath, "utf8");
  const { fm, body } = parseFrontMatter(text);
  if (!fm.title) block("title-missing", "front matter has no title");
  if (!fm.description) block("description-missing", "front matter has no description");
  if (fm.tags.length > 4) block("tags-max-4", `dev.to takes at most 4 tags, found ${fm.tags.length}`);
  if (/\]\(\.?\/?raw\//.test(text)) block("raw-image", "an image points at raw/ (unblurred captures)");
  // A post published before the tooling (front matter `legacy: true`) skips the content rules, never safety.
  if (fm.legacy === true) return out;
  if (sectionBody(body, "## The fix") === undefined) block("fix-missing", "no `## The fix` section (the RECIPE lives there)");
  if (!AI_LINE.test(body)) {
    block("ai-disclosure", 'no AI disclosure line (dev.to requires one): "Drafted with AI help; every claim was checked by me…"');
  } else if (!closingInOrder(body)) {
    block("closing-order", "the closing must be Corrections → DISCLAIMER → AI line, after the last section");
  }
  const order = sectionsOrder(body);
  if (order) warn("sections", order);
  if (!existsSync(join(dir, "linkedin.md"))) block("linkedin-missing", "no linkedin.md next to post.md");
  if (!existsSync(join(dir, "cover.json"))) block("cover-missing", "no cover.json (the cover's text and window)");
  // The wink card (STYLE.md, "Wink card"): every new post has one; posts published before it existed don't.
  if (fm.published !== true && (!existsSync(join(dir, "wink.json")) || !/\]\(\.\/images\/01-wink\.png\)/.test(body))) {
    block("wink-missing", "no wink card: wink.json and ![…](./images/01-wink.png) at the top of ## How I ran into it");
  }
  if (/<!-- hook options/.test(text)) block("hook-options", "unpicked hook options are still in post.md: pick one, then delete the comment");
  const li0 = join(dir, "linkedin.md");
  const texts = [text, existsSync(li0) ? readFileSync(li0, "utf8") : ""];
  const holes = texts.flatMap(placeholders);
  if (holes.length) block("placeholder", `template text left: ${holes.slice(0, 3).join(" ")}${holes.length > 3 ? " …" : ""}`);
  const coverPath = join(dir, "cover.json");
  if (existsSync(coverPath)) {
    const values = JSON.stringify(JSON.parse(readFileSync(coverPath, "utf8")), (_k, v) => v).match(/"(?:[^"\\]|\\.)*"/g) ?? [];
    const coverHoles = values.flatMap((v) => placeholders(JSON.parse(v) as string));
    if (coverHoles.length) block("cover-placeholder", `cover.json still has template text: ${coverHoles.slice(0, 2).join(" ")}`);
  }
  const marks = texts.flatMap(authorMarkers).length;
  if (marks) block("author-marker", `${marks} <author: …> marker(s) for the author to write`);

  const lower = body.toLowerCase();
  for (const word of hypeWords) {
    if (lower.includes(word.toLowerCase())) warn("hype-word", `hype word: "${word}"`);
  }
  const gotchas = gotchaCount(body);
  if (gotchas > 3) warn("gotchas-over-3", `${gotchas} gotchas; keep at most 3`);

  const li = join(dir, "linkedin.md");
  if (existsSync(li)) {
    const hook = linkedinHook(readFileSync(li, "utf8"));
    const n = visibleLength(hook);
    if (n > 210) warn("hook-over-210", `LinkedIn hook is ${n} characters; at most 210 show before "see more"`);
    // The dev.to link goes in the post: LinkedIn turns it into a card with the cover and the title, which carries the
    // insight. It doesn't count toward the length.
    const post = linkedinPost(readFileSync(li, "utf8"));
    if (!post.includes("{devto.url}") && !/https:\/\/dev\.to\//.test(post)) {
      block("linkedin-link", "the LinkedIn post has no dev.to link ({devto.url}): it goes in the post, not in a comment");
    }
    const len = visibleLength(post.replace(/\{devto\.url\}|https:\/\/dev\.to\/\S+/g, "").trim());
    if (len > 250) warn("linkedin-long", `LinkedIn post is ${len} characters; keep it to the moment, a beat and the link (≤ 250)`);
  }
  return out;
}

// ---- push -------------------------------------------------------------------------------------------------------

export const REPO = "roalcantara/dots";
const RAW = (ref: string, post: string) => `https://raw.githubusercontent.com/${REPO}/${ref}/docs/blog/posts/${post}`;
const relative = (url: string) => !/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith("/") && !url.startsWith("#");
const resolve = (url: string, slug: string, ref: string) => `${RAW(ref, slug)}/${url.replace(/^\.\//, "")}`;

// Relative image links work in the repo; dev.to needs absolute ones, served from the pushed ref on GitHub.
export function rewriteImages(markdown: string, slug: string, ref: string): string {
  return markdown.replace(/(!\[[^\]]*\]\()([^)\s]+)(\))/g, (all, open, url, close) =>
    relative(url) ? `${open}${resolve(url, slug, ref)}${close}` : all,
  );
}

export type Article = {
  title: string;
  body_markdown: string;
  published?: boolean;
  tags: string[];
  description?: string;
  main_image?: string;
};

// A short last word on a line of its own ("0.") reads as a stray fragment, and where lines break depends on the
// reader's screen. So, on the way to dev.to, a prose line whose last word is 4 characters or fewer gets a
// non-breaking space before it: the two last words always break together. Code, headings, tables, one-word lines
// and a last word inside inline code stay as they are.
export function bindLastWords(markdown: string): string {
  let fence = false;
  return markdown.split("\n").map((line) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fence = !fence;
      return line;
    }
    if (fence || /^\s*(#{1,6}\s|\||<!--|!\[)/.test(line)) return line;
    const m = line.match(/^(.*\S) (\S{1,4})$/);
    if (!m || /^\s*([-*+>]|\d+[.)])$/.test(m[1]!) || m[2]!.includes("`")) return line;
    return `${m[1]}\u00A0${m[2]}`;
  }).join("\n");
}

// dev.to turns every newline into a line break, unlike GitHub; the repo wraps prose at 120 columns. Before pushing,
// each wrapped paragraph, list item and quote line is joined back into one line. Code fences (indented ones too),
// tables, headings, comments and images stay as they are; so do blank lines, blank quote separators and hard breaks.
export function unwrapProse(markdown: string): string {
  const out: string[] = [];
  let fence = false;
  const isFence = (l: string) => /^\s*(```|~~~)/.test(l);
  const isList = (l: string) => /^\s*([-*+]|\d+[.)])\s/.test(l);
  const standsAlone = (l: string) => /^\s*(#{1,6}\s|\||<!--|-->|!\[|---\s*$|\*\*\*\s*$)/.test(l) || isFence(l);
  for (const line of markdown.split("\n")) {
    if (isFence(line)) {
      out.push(line);
      fence = !fence;
      continue;
    }
    const prev = out[out.length - 1];
    if (fence || prev === undefined || !line.trim() || !prev.trim() || standsAlone(prev) || standsAlone(line) || / {2}$/.test(prev)) {
      out.push(line);
      continue;
    }
    const quote = /^\s*>/.test(line);
    const prevQuote = /^\s*>/.test(prev);
    if (quote !== prevQuote) {
      out.push(line);
      continue;
    }
    const content = quote ? line.replace(/^\s*>\s?/, "") : line;
    if (!content.trim() || (quote && prev.replace(/^\s*>\s?/, "").trim() === "") || isList(content)) {
      out.push(line);
      continue;
    }
    out[out.length - 1] = `${prev.trimEnd()} ${content.trim()}`;
  }
  return out.join("\n");
}

// An invisible marker in every article's markdown ties it to its folder, so a post renamed during its pull request
// (CI records no id) still finds its article instead of creating another draft.
export const marker = (post: string): string => `<!-- dots:${post} -->`;

// A pull request always sends a draft; only the front matter of what reached main can publish. The tooling never
// takes a live article offline: for one that is already published, `published` is sent only to keep it true
// (unpublishing is done by hand on dev.to).
export function articlePayload(
  fm: FrontMatter,
  body: string,
  o: { slug: string; ref: string; draft: boolean; live?: boolean },
): { article: Article } {
  const article: Article = {
    title: fm.title ?? "",
    body_markdown: `${bindLastWords(unwrapProse(rewriteImages(body, o.slug, o.ref))).replace(/\s*$/, "")}\n\n${marker(o.slug)}\n`,
    tags: fm.tags,
  };
  const published = o.draft ? false : fm.published === true;
  if (published || !o.live) article.published = published;
  if (fm.description) article.description = fm.description;
  if (fm.cover_image) {
    article.main_image = relative(fm.cover_image) ? resolve(fm.cover_image, o.slug, o.ref) : fm.cover_image;
  }
  return { article };
}

export type GitState = { branch: string; dirty: boolean; ahead: number; upstream: boolean };

export function pushPreconditions(state: GitState, draft: boolean): Finding[] {
  const out: Finding[] = [];
  const block = (rule: string, message: string) => out.push({ level: "block", rule, message });
  if (state.dirty) block("dirty", "commit or stash your changes first: dev.to reads the images from GitHub");
  if (!state.upstream) block("no-upstream", `push ${state.branch} first: dev.to reads the images from GitHub`);
  else if (state.ahead > 0) block("unpushed", `${state.ahead} commit(s) not pushed yet`);
  if (!draft && state.branch !== "main") block("publish-from-main", "publish only from main (merge the PR)");
  return out;
}

// A pull request never touches a live article: its text would change in public before the merge. The merge's run
// updates it from main.
export function pushAction(o: { draft: boolean; live: boolean }): "skip" | "send" {
  return o.draft && o.live ? "skip" : "send";
}

// The recorded id (a devto.id comment) wins; then the article carrying the post's marker (created by CI, whose id
// isn't recorded yet, even if renamed since); then one with the same title (a post published by hand, before
// markers). A push updates that article instead of creating a duplicate.
export type Mine = { id: number; title: string; body_markdown?: string };
export function resolveArticleId(
  recorded: number | undefined,
  post: string,
  title: string | undefined,
  mine: Mine[],
): number | undefined {
  if (typeof recorded === "number") return recorded;
  return (mine.find((a) => a.body_markdown?.includes(marker(post))) ?? mine.find((a) => a.title === title))?.id;
}

// ---- numbers ----------------------------------------------------------------------------------------------------

export const PLATFORMS = ["devto", "linkedin", "reddit", "github", "series"] as const;
export const METRICS = [
  "views", "reactions", "comments", "impressions", "engagement_rate", "reposts", "saves", "profile_views",
  "followers", "upvote_ratio", "removed", "referrer_linkedin", "referrer_reddit", "repo_views", "repo_uniques",
  "stars", "substantive_comments", "sends", "recipe_reuse", "inbound",
] as const;
export type StatRow = { date: string; slug: string; platform: string; metric: string; value: number; source: "api" | "manual" };

const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function rowsFromArticles(json: unknown, date: string, slugById: Map<number, string>): StatRow[] {
  if (!Array.isArray(json)) return [];
  const rows: StatRow[] = [];
  for (const a of json as Record<string, unknown>[]) {
    const slug = slugById.get(a.id as number);
    if (!slug) continue;
    for (const [metric, field] of [["views", "page_views_count"], ["reactions", "public_reactions_count"], ["comments", "comments_count"]] as const) {
      const value = num(a[field]);
      if (value !== undefined) rows.push({ date, slug, platform: "devto", metric, value, source: "api" });
    }
  }
  return rows;
}

// Visitors to one article from LinkedIn and Reddit; no rows when dev.to returns no referrer list.
export function rowsFromReferrers(json: unknown, date: string, slug: string): StatRow[] {
  const domains = (json as { domains?: unknown } | null)?.domains;
  if (!Array.isArray(domains)) return [];
  const sum = (re: RegExp) =>
    (domains as { domain?: unknown; count?: unknown }[])
      .filter((d) => typeof d.domain === "string" && re.test(d.domain))
      .reduce((n, d) => n + (num(d.count) ?? 0), 0);
  return [
    { date, slug, platform: "devto", metric: "referrer_linkedin", value: sum(/(^|\.)(linkedin\.com|lnkd\.in)$/), source: "api" },
    { date, slug, platform: "devto", metric: "referrer_reddit", value: sum(/(^|\.)reddit\.com$/), source: "api" },
  ];
}

export function rowsFromTraffic(json: unknown, date: string): StatRow[] {
  const t = (json ?? {}) as Record<string, unknown>;
  const rows: StatRow[] = [];
  for (const [metric, field] of [["repo_views", "count"], ["repo_uniques", "uniques"]] as const) {
    const value = num(t[field]);
    if (value !== undefined) rows.push({ date, slug: "-", platform: "github", metric, value, source: "api" });
  }
  return rows;
}

export function parseRecordArgs(argv: string[], date: string): StatRow[] {
  const [slug = "", platform = "", ...pairs] = argv;
  if (!slug) throw new Error("usage: record <slug|-> <platform> metric=value…");
  if (!(PLATFORMS as readonly string[]).includes(platform)) throw new Error(`unknown platform "${platform}" (${PLATFORMS.join(", ")})`);
  if (!pairs.length) throw new Error("give at least one metric=value");
  return pairs.map((pair) => {
    const [metric = "", raw] = pair.split("=");
    if (!(METRICS as readonly string[]).includes(metric)) throw new Error(`unknown metric "${metric}" (${METRICS.join(", ")})`);
    const value = Number(raw);
    if (raw === undefined || raw === "" || !Number.isFinite(value)) throw new Error(`not a number: ${pair}`);
    return { date, slug, platform, metric, value, source: "manual" as const };
  });
}

// ---- metadata in TODO.yaml ---------------------------------------------------------------------------------
// Each post has one task tagged `post` whose `position` is its folder; facts about it are comments on that task,
// one `key: value` each (schema: docs/blog/PLAYBOOK.md, "Metadata in TODO.yaml"). The xc CLI owns the file, so facts
// live in comments it writes rather than in extra fields.

export const KEYS = [
  "devto.id", "devto.url", "linkedin.url", "community.url", "stats", "gate", "vars", "log.keep", "log.change",
  "log.best-comment", "pick", "decision", "note", "hook", "recipe", "sources",
] as const;
export type Comment = { id: string; text: string; task_id: string };
export type TodoTask = {
  id: string; status: string; description: string; due?: string | null; tags?: string[]; position?: string | null;
  comments?: string[];
};
export type Todo = { tasks: TodoTask[]; comments: Comment[] };
export type Post = {
  dir: string; taskId: string; label: string; status: string; due?: string; devtoId?: number;
  meta: Record<string, string[]>; stats: StatRow[]; invalid: string[];
};

export function parseComment(text: string): { key: string; value: string } | undefined {
  const m = text.match(/^([a-z][a-z.-]*):\s+(.+)$/s);
  if (!m || !(KEYS as readonly string[]).includes(m[1] ?? "")) return undefined;
  return { key: m[1] ?? "", value: (m[2] ?? "").trim() };
}

// "<YYYY-MM-DD> <platform> <metric>=<n> [<metric>=<n>…] (<api|manual>)"
export function parseStats(value: string, slug: string): StatRow[] | undefined {
  const m = value.match(/^(\d{4}-\d{2}-\d{2}) ([a-z]+) ((?:[a-z_]+=-?[\d.]+ ?)+)\((api|manual)\)$/);
  if (!m) return undefined;
  const [, date = "", platform = "", pairs = "", source = "api"] = m;
  if (!(PLATFORMS as readonly string[]).includes(platform)) return undefined;
  const rows: StatRow[] = [];
  for (const pair of pairs.trim().split(/\s+/)) {
    const [metric = "", raw = ""] = pair.split("=");
    const value = Number(raw);
    if (!(METRICS as readonly string[]).includes(metric) || !Number.isFinite(value)) return undefined;
    rows.push({ date, slug, platform, metric, value, source: source as "api" | "manual" });
  }
  return rows;
}

export function formatStats(rows: StatRow[]): string[] {
  const groups = new Map<string, string[]>();
  for (const r of rows) {
    const k = `${r.date} ${r.platform}\u0000${r.source}`;
    groups.set(k, [...(groups.get(k) ?? []), `${r.metric}=${r.value}`]);
  }
  return [...groups].map(([k, pairs]) => {
    const [head, source] = k.split("\u0000");
    return `${head} ${pairs.join(" ")} (${source})`;
  });
}

const day = (v: unknown): string | undefined => (v ? String(v instanceof Date ? v.toISOString() : v).slice(0, 10) : undefined);

function metaOf(todo: Todo, task: TodoTask, slug: string) {
  const all = todo.comments ?? [];
  const byId = new Map(all.map((c) => [c.id, c]));
  // The task's own list, plus any comment pointing at the task that the list lost (a merge that kept one side).
  const ids = [...new Set([...(task.comments ?? []), ...all.filter((c) => c.task_id === task.id).map((c) => c.id)])];
  const meta: Record<string, string[]> = {};
  const stats: StatRow[] = [];
  const invalid: string[] = [];
  for (const id of ids) {
    const text = byId.get(id)?.text ?? "";
    const kv = parseComment(text);
    const rows = kv?.key === "stats" ? parseStats(kv.value, slug) : undefined;
    if (!kv || (kv.key === "stats" && !rows)) invalid.push(text);
    else if (rows) stats.push(...rows);
    else (meta[kv.key] ??= []).push(kv.value);
  }
  return { meta, stats, invalid };
}

export function postsFromTodo(todo: Todo): Post[] {
  return todo.tasks
    .filter((t) => t.tags?.includes("post") && t.position)
    .map((t) => {
      const dir = basename(String(t.position));
      const { meta, stats, invalid } = metaOf(todo, t, dir);
      const id = Number(meta["devto.id"]?.at(-1));
      return {
        dir, taskId: t.id, label: t.description, status: t.status, due: day(t.due),
        devtoId: Number.isInteger(id) && id > 0 ? id : undefined, meta, stats, invalid,
      };
    });
}

export function seriesFromTodo(todo: Todo): { taskId?: string; stats: StatRow[]; invalid: string[] } {
  const t = todo.tasks.find((x) => x.tags?.includes("series"));
  return t ? { taskId: t.id, ...metaOf(todo, t, "-") } : { stats: [], invalid: [] };
}

// ---- stages ---------------------------------------------------------------------------------------------------
// Where a post stands and which command comes next (docs/superpowers/specs/2026-11-13-blog-commands-design.md).
// End states first, so a merged post never falls back to an earlier step.

export type Stage =
  | "closed" | "measure" | "unknown" | "share" | "merge" | "publish" | "pr" | "blocked" | "gate" | "drafting" | "planned";
export type Facts = {
  hasFolder: boolean; checkBlocks: boolean; review?: "PASS" | "BLOCKED"; reviewFresh: boolean;
  pr?: "open" | "merged" | "unknown"; published: boolean; markers: number; devtoUrl: boolean; linkedinUrl: boolean;
  taskDone: boolean; logKeep: boolean;
};

export function stageOf(f: Facts): { stage: Stage; next: string } {
  if (f.logKeep) return { stage: "closed", next: "nothing: the post is closed" };
  if (f.taskDone || (f.pr === "merged" && f.linkedinUrl)) {
    return { stage: "measure", next: "mise run blog:stats (48 h), then /blog:retro (7 days)" };
  }
  if (f.pr === "unknown") {
    return { stage: "unknown", next: "gh failed: check gh auth status, then mise run blog:status" };
  }
  if (f.pr === "merged" || (f.published && !f.pr && f.devtoUrl)) {
    return { stage: "share", next: f.devtoUrl ? "/blog:share" : "mise run blog:stats (records the dev.to URL), then /blog:share" };
  }
  if (f.pr === "open" && f.published && f.markers === 0) return { stage: "merge", next: "merge the pull request (yours)" };
  if (f.pr === "open") {
    return { stage: "publish", next: f.markers ? "replace the <author: …> markers, then mise run blog:publish" : "mise run blog:publish" };
  }
  if (f.review === "PASS" && f.reviewFresh) return { stage: "pr", next: "/blog:pr" };
  if (f.review === "BLOCKED" && f.reviewFresh) return { stage: "blocked", next: "fix review.md's Must fix, then /blog:gate" };
  if (f.hasFolder && !f.checkBlocks) return { stage: "gate", next: "/blog:gate" };
  if (f.hasFolder) return { stage: "drafting", next: "/blog:draft, then mise run blog:check" };
  return { stage: "planned", next: "/blog:pick, then mise run blog:new <slug>" };
}

export const isTopicTask = (t: TodoTask): boolean => {
  const tags = t.tags ?? [];
  return tags.filter((x) => /^topic-\d+$/.test(x)).length === 1 && !tags.includes("in-between") && !tags.includes("community");
};
export const topicNumber = (t: TodoTask): number => Number((t.tags ?? []).find((x) => /^topic-\d+$/.test(x))?.slice(6) ?? 0);

const TAGS = /^\/?(a|abbr|b|br|code|details|div|em|hr|i|img|kbd|li|ol|p|pre|span|strong|sub|summary|sup|table|tbody|td|th|thead|tr|u|ul)\b/i;
const outsideCode = (text: string) => text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
// A <…> span: no space right inside the brackets (so "x < y … a > b" in prose isn't one) and no blank line in it
// (a marker may wrap onto the next line).
const angles = (text: string) =>
  [...outsideCode(text).matchAll(/<(?!\s)((?:[^<>\n]|\n(?![ \t]*\n))+?)(?<!\s)>/g)].map((m) => m[0]);

// Template text still waiting to be written: any <…> outside code that isn't an author marker, a comment, a known
// HTML tag or an autolink.
export function placeholders(text: string): string[] {
  return angles(text).filter((t) => {
    const inner = t.slice(1, -1).trim();
    return !inner.startsWith("author:") && !inner.startsWith("!--") && !TAGS.test(inner) && !/^[a-z]+:\/\//i.test(inner);
  });
}
export const authorMarkers = (text: string): string[] => angles(text).filter((t) => t.slice(1).trim().startsWith("author:"));

// A review is fresh when no commit touching post.md came after the one that last touched review.md (timestamps lie
// across rebases and checkouts). While either file has uncommitted changes, its mtime is the only evidence.
// The files a review covers. The gate stamps review.md with their fingerprint (`blog:stamp`); the review is fresh
// while the fingerprint still matches. The post's `published:` line is left out, so publishing keeps a PASS valid;
// any other change (text, cover.json, an image's bytes, a file added or deleted) makes it stale, whatever the merge
// strategy (squash included) and whatever git history says.
export const REVIEWED = ["post.md", "linkedin.md", "community.md", "cover.json"];

const filesUnder = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).sort().flatMap((f) => (statSync(join(dir, f)).isDirectory() ? filesUnder(join(dir, f)).map((x) => `${f}/${x}`) : [f]))
    : [];

export function contentHash(dir: string): string {
  const h = createHash("sha256");
  for (const f of REVIEWED) {
    const path = join(dir, f);
    let body = existsSync(path) ? readFileSync(path, "utf8") : "<absent>";
    if (f === "post.md") body = body.replace(/^published:.*\n/m, "");
    h.update(`${f}\0${body}\0`);
  }
  for (const f of filesUnder(join(dir, "images"))) h.update(`images/${f}\0`).update(readFileSync(join(dir, "images", f))).update("\0");
  return h.digest("hex").slice(0, 16);
}

export const reviewStamp = (text: string): string | undefined => text.match(/<!-- reviewed: ([0-9a-f]+) -->/)?.[1];

export function reviewIsFresh(dir: string): boolean {
  const review = join(dir, "review.md");
  if (!existsSync(review) || !existsSync(join(dir, "post.md"))) return false;
  return reviewStamp(readFileSync(review, "utf8")) === contentHash(dir);
}

export const scaffoldFiles = (topic: number): string[] =>
  topic >= 2 ? ["post.md", "linkedin.md", "community.md"] : ["post.md", "linkedin.md"];

// Publishing (CI on main included) needs a fresh PASS from the gate, except for posts published before the tooling.
export function publishGate(f: { legacy: boolean; review?: string; fresh: boolean }): Finding[] {
  if (f.legacy) return [];
  if (f.review !== "PASS") return [{ level: "block", rule: "review-not-pass", message: `the gate's verdict is ${f.review ?? "missing"}` }];
  if (!f.fresh) return [{ level: "block", rule: "review-stale", message: "the post changed after its review" }];
  return [];
}

export function publishBlockers(f: { review?: string; reviewFresh: boolean; markers: number; dirty: boolean }): Finding[] {
  const out: Finding[] = [];
  const block = (rule: string, message: string) => out.push({ level: "block", rule, message });
  if (f.review !== "PASS") block("review-not-pass", `the gate's verdict is ${f.review ?? "missing"}: run /blog:gate`);
  else if (!f.reviewFresh) block("review-stale", "post.md changed after review.md: run /blog:gate again");
  if (f.markers) block("author-markers", `${f.markers} <author: …> marker(s) left in post.md or linkedin.md`);
  if (f.dirty) block("dirty", "commit or stash your changes first");
  return out;
}

// Which post a command means: the argument; else the post of a feat/post-<slug> branch; else the latest post with
// a folder that isn't closed (the steps after the merge run on main).
export function resolvePost(o: {
  arg?: string; branch?: string; posts: { dir: string }[]; stages: Map<string, string>;
}): string | undefined {
  // A note or a URL is not a post folder: treat it as no argument, so a command never crashes on it.
  if (o.arg && isPost(o.arg)) return o.arg;
  const slug = o.branch?.match(/^feat\/post-(.+)$/)?.[1];
  if (slug) return o.posts.find((p) => p.dir.slice(11) === slug)?.dir;
  return [...o.posts]
    .sort((a, b) => b.dir.localeCompare(a.dir))
    .find((p) => !["closed", "planned"].includes(o.stages.get(p.dir) ?? ""))?.dir;
}

export function setPublished(text: string): string {
  const m = text.match(FENCE);
  if (!m) throw new Error("no front matter");
  const lines = (m[1] ?? "").split("\n").filter((l) => !/^published:/.test(l));
  const title = lines.findIndex((l) => /^title:/.test(l));
  lines.splice(title + 1, 0, "published: true");
  return `---\n${lines.join("\n")}\n---\n${text.slice(m[0].length)}`;
}

export const postBranch = (post: string): string => `feat/post-${post.slice(11)}`;

// The next topic to start: an open topic task with no folder yet, earliest due date first.
export function nextTopicTask(todo: Todo): TodoTask | undefined {
  return todo.tasks
    .filter((t) => isTopicTask(t) && t.status !== "Done" && !t.position)
    .sort((a, b) => String(day(a.due) ?? "9").localeCompare(String(day(b.due) ?? "9")))[0];
}

// ---- cover --------------------------------------------------------------------------------------------------
// The post's cover.json filled into docs/blog/tools/cover.html (STYLE.md, "Visual identity"). Every string is
// escaped first; then a small markup adds colour: {p} prompt, {y:…} yellow, {r:…} red, {g:…} green, {c:…} comment,
// {k:…} mauve, {wink} the emoji; a line that is only {bar:N} or {bar:N:hl} becomes a skeleton bar of N% width.

export type CoverSpec = {
  series?: number; title: [string, string] | string[]; highlight: string; subtitle: string; wink?: string;
  window: { kind: "terminal" | "app"; name?: string; focused?: boolean; lines: string[] };
};

export const escapeHtml = (text: string): string =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function markup(text: string, wink = ""): string {
  return escapeHtml(text)
    .replace(/\{p\}/g, '<span class="pr">❯</span>')
    .replace(/\{wink\}/g, escapeHtml(wink))
    .replace(/\{([yrgckbo]):([^{}]*)\}/g, (_, cls: string, inner: string) => `<span class="${cls}">${inner}</span>`);
}

// The wink card (docs/blog/STYLE.md, "Wink card"): the post's pop-culture reference framing a real command and its
// real output. Lines use the cover's markup plus {b:} keys and {o:} values; a whole line {del:…} or {add:…} is a
// diff line. `caption` marks a card that isn't real output.
export type WinkSpec = {
  title: string[]; highlight: string; subtitle: string; label: string; caption?: string; height?: number;
  window: { name?: string; lines: string[] };
};

export function winkHtml(template: string, spec: WinkSpec, o: { series: number; footer: string }): string {
  const lines = spec.window.lines.map((line) => {
    const diff = line.match(/^\{(del|add):(.*)\}$/);
    if (diff) return `<div class="${diff[1]}">${escapeHtml(diff[2]!)}</div>`;
    const indent = line.match(/^ */)![0].length;
    return `<div>${"&nbsp;".repeat(indent)}${markup(line.slice(indent))}</div>`;
  }).join("");
  const win = `<div class="win"><div class="bar"><i class="tr"></i><i class="ty"></i><i class="tg"></i>` +
    `<span class="name">${escapeHtml(spec.window.name ?? "Ghostty")}</span><span class="lbl">${escapeHtml(spec.label)}</span>` +
    `</div><div class="term">${lines}</div></div>`;
  const head = spec.title.slice(0, -1).map(escapeHtml).join("<br>");
  const last = escapeHtml(spec.title.at(-1) ?? "");
  const fill: Record<string, string> = {
    title: `${head ? `${head}<br>` : ""}${last} <span class="hl">${escapeHtml(spec.highlight)}</span>`,
    subtitle: escapeHtml(spec.subtitle), window: win, footer: escapeHtml(o.footer), series: escapeHtml(String(o.series)),
    caption: spec.caption ? `<div class="cap">${escapeHtml(spec.caption)}</div>` : "",
  };
  return template.replace(/\{\{(\w+)\}\}/g, (all, key: string) => fill[key] ?? all);
}

// LinkedIn (like most link cards) shows the cover at 1.91 : 1, cropped from the center: the width it keeps.
export const linkedinCropWidth = (height: number): number => Math.round(height * 1.91);

export function coverHtml(template: string, spec: CoverSpec, o: { series: number; tags: string[] }): string {
  const [first = "", second = ""] = spec.title;
  const subtitle = markup(spec.subtitle, spec.wink) + (spec.wink && !spec.subtitle.includes("{wink}") ? ` ${escapeHtml(spec.wink)}` : "");
  const tags = o.tags.map((t, i) => `<span class="h h${(i % 4) + 1}">#${escapeHtml(t)}</span>`).join("");
  const w = spec.window;
  const body = w.lines
    .map((line) => {
      const bar = line.trim().match(/^\{bar:(\d{1,3})(:hl)?\}$/);
      if (bar) return `<div class="sk${bar[2] ? " hlbar" : ""}" style="width:${Math.min(Number(bar[1]), 100)}%"></div>`;
      // A whole diff line, as on the wink card: the cover may echo the card's before/after (STYLE.md, "Cover").
      const diff = line.match(/^\{(del|add):(.*)\}$/);
      if (diff) return `<div class="${diff[1]}">${escapeHtml(diff[2]!)}</div>`;
      const indent = line.match(/^ */)![0].length; // HTML collapses leading spaces; keep the indent
      return `<div>${"&nbsp;".repeat(indent)}${markup(line.slice(indent), spec.wink)}</div>`;
    })
    .join("");
  const name = escapeHtml(w.name ?? (w.kind === "terminal" ? "Ghostty" : "Notes"));
  const win = `<div class="win${w.focused ? " focus" : ""}"><div class="bar"><i class="tr"></i><i class="ty"></i><i class="tg"></i>` +
    `<span class="name">${name}</span></div><div class="${w.kind === "terminal" ? "term" : "app"}">${body}</div></div>`;
  const fill: Record<string, string> = {
    series: escapeHtml(String(spec.series ?? o.series)),
    title: `${escapeHtml(first)}<br>${escapeHtml(second)} <span class="hl">${escapeHtml(spec.highlight)}</span>`,
    subtitle, tags, window: win,
  };
  return template.replace(/\{\{(\w+)\}\}/g, (all, key: string) => fill[key] ?? all);
}

// ---- shell side (used by the task files; not unit-tested) -----------------------------------------------------

export const ROOT = join(import.meta.dir, "../../..");
export const SERIES = join(ROOT, "docs/blog");
export const POSTS = join(SERIES, "posts");

export const run = (cmd: string[]): { ok: boolean; out: string } => {
  const p = Bun.spawnSync(cmd, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  return { ok: p.exitCode === 0, out: p.stdout.toString().trim() };
};
const SOPS_BYPASS = ["-c", "filter.sops.clean=cat", "-c", "filter.sops.smudge=cat"];
export const git = (...args: string[]) => run(["git", ...SOPS_BYPASS, ...args]);

export function gitState(): GitState {
  const upstream = git("rev-parse", "--abbrev-ref", "@{u}").ok;
  return {
    branch: git("branch", "--show-current").out,
    dirty: git("status", "--porcelain").out !== "",
    upstream,
    ahead: upstream ? Number(git("rev-list", "--count", "@{u}..HEAD").out || 0) : 0,
  };
}

// DEVTO_TOKEN from the environment (CI: the repo secret), else fnox (fnox.toml: gopass tokens/dev.to), resolved once
// per run. Never printed.
let cached: string | undefined;
export function token(): string {
  if (cached) return cached;
  const env = process.env.DEVTO_TOKEN?.trim();
  if (env) return (cached = env);
  if (!Bun.which("fnox")) throw new Error("DEVTO_TOKEN is not set and fnox is not installed (brew bundle)");
  const fx = run(["fnox", "get", "DEVTO_TOKEN"]);
  if (fx.ok && fx.out) return (cached = fx.out);
  throw new Error("DEVTO_TOKEN is not set and `fnox get DEVTO_TOKEN` resolved nothing (see fnox.toml)");
}

// argv of blog:push (mise passes the arguments its #USAGE spec validated; CI runs the same command line).
export function postOptions(argv: string[]): { post: string; ref: string | undefined; draft: boolean } {
  const { values, positionals } = parseArgs({
    args: argv,
    options: { ref: { type: "string" }, draft: { type: "boolean", default: false } },
    allowPositionals: true,
    strict: true,
  });
  const post = positionals[0];
  if (!post || positionals.length > 1) throw new Error("usage: push <post> [--ref <ref>] [--draft]");
  return { post, ref: values.ref, draft: values.draft ?? false };
}

export async function devto(path: string, init: { method?: string; body?: unknown } = {}): Promise<unknown> {
  const res = await fetch(`https://dev.to/api${path}`, {
    method: init.method ?? "GET",
    headers: { "api-key": token(), accept: "application/vnd.forem.api-v1+json", "content-type": "application/json" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  if (!res.ok) throw new Error(`dev.to ${init.method ?? "GET"} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

export const myArticles = async (): Promise<Record<string, unknown>[]> =>
  (await devto("/articles/me/all?per_page=1000")) as Record<string, unknown>[];

export const today = (): string => new Date().toLocaleDateString("sv-SE");

export const TODO = join(ROOT, "docs/blog/TODO.yaml");
export const readTodo = (): Todo => Bun.YAML.parse(readFileSync(TODO, "utf8")) as Todo;

// TODO.yaml is written only through the xc CLI (its owner), never edited directly.
export function todo(...args: string[]): string {
  const p = Bun.spawnSync(["mise", "run", "-q", "blog:todo", "--", ...args], { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) throw new Error(`todo ${args[0]} failed: ${p.stderr.toString().trim()}`);
  return p.stdout.toString().trim();
}
export const addComment = (taskId: string, text: string): void => void todo("add", "--comment", text, "--task-id", taskId);

export const hypeWords = (): string[] =>
  readFileSync(join(SERIES, "hype-words.txt"), "utf8").split("\n").map((l) => l.trim()).filter(Boolean);

// A post's pull request counts as merged only once it reached main (merging into main publishes). One merged into
// another branch (a PR that carries several changes) is still on its way, so it counts as open.
export function prStateOf(state: string, base: string): "open" | "merged" | undefined {
  if (state === "OPEN") return "open";
  if (state === "MERGED") return base === "main" ? "merged" : "open";
  return undefined;
}

export function prState(branch: string): "open" | "merged" | "unknown" | undefined {
  const p = run(["gh", "pr", "list", "--head", branch, "--state", "all", "--json", "state,baseRefName", "-q",
    '.[0] | "\\(.state) \\(.baseRefName)"']);
  if (!p.ok) return "unknown";
  const [state = "", base = ""] = p.out.split(" ");
  // Merged into another branch: the post reaches main with that branch's own pull request, so follow it.
  if (state === "MERGED" && base && base !== "main") {
    const up = prState(base);
    return up === "merged" || up === "unknown" ? up : "open";
  }
  return prStateOf(state, base);
}

// The filled-in verdict; the template's "PASS | BLOCKED" line is not a verdict.
export const reviewVerdict = (text: string): "PASS" | "BLOCKED" | undefined =>
  (text.match(/\*\*Verdict:\*\*[ \t]*(PASS|BLOCKED)[ \t]*(?=\n|\(|$)/m)?.[1] as "PASS" | "BLOCKED" | undefined);

export function factsFor(p: Post): Facts {
  const dir = join(POSTS, p.dir);
  const postPath = join(dir, "post.md");
  const hasFolder = existsSync(postPath);
  const read = (f: string) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), "utf8") : "");
  const text = read("post.md");
  return {
    hasFolder,
    checkBlocks: hasFolder && checkPost(dir, hypeWords()).some((f) => f.level === "block"),
    review: reviewVerdict(read("review.md")),
    reviewFresh: reviewIsFresh(dir),
    pr: prState(postBranch(p.dir)),
    published: parseFrontMatter(text).fm.published === true,
    markers: authorMarkers(text + read("linkedin.md")).length,
    devtoUrl: Boolean(p.meta["devto.url"]?.length),
    linkedinUrl: Boolean(p.meta["linkedin.url"]?.length),
    taskDone: p.status === "Done",
    logKeep: Boolean(p.meta["log.keep"]?.length),
  };
}

// Commit named paths on the current branch and stop: the author pushes (writes after the merge land on main).
export function commitLocal(paths: string[], message: string): boolean {
  git("add", "--", ...paths);
  if (!git("diff", "--cached", "--name-only", "--", ...paths).out) return false;
  // These messages quote post titles and folders of any length, so skip the commit-msg rules; pre-commit still runs.
  const c = run(["env", "HK_SKIP_HOOK=commit-msg", "git", ...SOPS_BYPASS, "commit", "-q", "-m", message, "--", ...paths]);
  if (!c.ok) throw new Error(`git commit failed for: ${message}`);
  console.log(`committed: ${message} (push when ready)`);
  return true;
}

// A post is published by merging its pull request, so it may sit on any branch (its own feat/post-<slug>, or one
// that carries several changes) but never main, and never a detached HEAD. A message when the branch won't do.
export function branchBlocker(branch: string): string | undefined {
  if (!branch) return "detached HEAD: switch to the branch of the post's pull request";
  if (branch === "main") return "on main: work on the branch of the post's pull request (merging it publishes)";
  return undefined;
}

// Push the current branch, never main.
export function pushBranch(): string {
  const branch = git("branch", "--show-current").out;
  const blocked = branchBlocker(branch);
  if (blocked) throw new Error(blocked);
  const p = git("push", "-u", "origin", branch);
  if (!p.ok) throw new Error(`git push failed for ${branch}`);
  return branch;
}

// The post a command means (argument, branch, or the latest open one), with every post's stage.
export function pick(arg?: string): { post?: Post; posts: Post[]; stages: Map<string, Stage> } {
  const posts = postsFromTodo(readTodo());
  const stages = new Map(posts.map((p) => [p.dir, stageOf(factsFor(p)).stage] as const));
  const dir = resolvePost({ arg, branch: git("branch", "--show-current").out, posts, stages });
  return { post: posts.find((p) => p.dir === dir), posts, stages };
}
