import * as cheerio from "cheerio";
import { sha256 } from "./hash";
import type { FetchedSource } from "./fetch";
import {
  extractFlightStream,
  findFlightObject,
  parseFlightRows
} from "./rsc-flight";

/**
 * Sitemap + per-resource HTML parsing for https://unity.com/resources.
 *
 * Unity's resources index is a client-rendered Next.js shell, so we can't
 * scrape it directly. Each individual `/resources/<slug>` page IS server-
 * rendered and inlines a Sanity-shaped JSON payload via `__next_f.push`
 * chunks - the structured fields (type, topics, vertical, date, isGated,
 * etc.) live there, escaped as `\"key\":\"value\"`.
 *
 * Migrated resources now live in the content sitemap; the resources
 * sitemap retains a small legacy subset. We read both and the latest
 * index cards, which can appear before their sitemap entries. We use
 * lastmod as the incremental-fetch boundary (skip pages whose lastmod hasn't advanced
 * past what we already have on file).
 */

export const SITEMAP_URL = "https://unity.com/resources/sitemap.xml";
export const CONTENT_SITEMAP_URL = "https://unity.com/content/sitemap.xml";
export const RESOURCES_INDEX_URL = "https://unity.com/resources";

// Forces one replay after the content migration even when lastmod is unchanged.
export const RESOURCE_PARSER_VERSION = "resources-2026-10-01";

export type SitemapEntry = {
  /** Absolute resource URL - `https://unity.com/resources/<slug>`. */
  url: string;
  /** Last-modified timestamp from the sitemap, ISO string. */
  lastmod: string | null;
};

/**
 * Pull every English `/resources/<slug>` URL out of the resources
 * sitemap. We deliberately skip locale-prefixed copies (`/fr/`, `/cn/`,
 * etc.) - they exist as `<xhtml:link>` alternates within each `<url>`
 * block and would only duplicate content if ingested.
 */
export function parseResourcesSitemap(xml: string): SitemapEntry[] {
  const out: SitemapEntry[] = [];
  // Each <url>…</url> block is a single resource. The English canonical
  // is the <loc>; alternates live in <xhtml:link rel="alternate">.
  const URL_BLOCK = /<url>([\s\S]*?)<\/url>/g;
  for (let m = URL_BLOCK.exec(xml); m !== null; m = URL_BLOCK.exec(xml)) {
    const block = m[1];
    const locMatch = /<loc>(https:\/\/unity\.com\/resources\/[^<\s]+)<\/loc>/.exec(block);
    if (!locMatch) continue;
    const url = locMatch[1];
    // Reject any URL that already has a locale segment baked in.
    if (/^https:\/\/unity\.com\/[a-z]{2}\/resources\//.test(url)) continue;
    const lastmodMatch = /<lastmod>([^<]+)<\/lastmod>/.exec(block);
    out.push({ url, lastmod: lastmodMatch ? lastmodMatch[1] : null });
  }
  return out;
}

/** Latest cards cover the interval before Unity updates its sitemap. */
export function parseResourcesIndex(html: string): SitemapEntry[] {
  const $ = cheerio.load(html);
  const entries = new Map<string, SitemapEntry>();
  $("a[href]").each((_, link) => {
    let url: URL;
    try { url = new URL($(link).attr("href")!, RESOURCES_INDEX_URL); }
    catch { return; }
    if (url.origin !== "https://unity.com" || !/^\/resources\/[^/?#]+$/.test(url.pathname)) return;
    url.search = "";
    url.hash = "";
    entries.set(url.href, { url: url.href, lastmod: null });
  });
  return [...entries.values()];
}

/** Retain the newest entry and its snapshot provenance across overlapping sources. */
export function mergeResourceEntries<T extends SitemapEntry>(entries: readonly T[]): T[] {
  const merged = new Map<string, T>();
  for (const entry of entries) {
    const known = merged.get(entry.url);
    if (!known || (Date.parse(entry.lastmod ?? "") || 0) > (Date.parse(known.lastmod ?? "") || 0)) {
      merged.set(entry.url, entry);
    }
  }
  return [...merged.values()];
}

export type ParsedResource = {
  slug: string;
  url: string;
  title: string;
  summary: string;
  ogImage: string | null;
  resourceType: string | null;
  industry: string | null;
  topics: string[];
  isGated: boolean;
  sfdcFormId: string | null;
  resourceDate: string | null;
  readDuration: string | null;
  author: string | null;
  bodyHash: string;
  rawMetadata: Record<string, unknown>;
};

// These verified reports use bespoke HTML layouts, without resource Flight
// documents. Do not turn generic SEO metadata into a resource fallback.
const CUSTOM_REPORT_SLUGS = new Set([
  "2024-impact-report", "mobile-growth-monetization-report-2024",
  "gaming-report-2024", "gaming-report-2025", "2023-esg-report", "gaming-report"
]);

function genuinePage(html: string, url: string) {
  const $ = cheerio.load(html);
  if ($('link[rel="canonical"]').attr("href") !== url) return null;
  const main = $("main").clone();
  main.find("script,style,nav,header,footer").remove();
  const title = normalizeWhitespace(main.find("h1").first().text());
  const documentTitle = $("title").text();
  if (!title || /\b(?:404|not found|access denied|unavailable|error)\b/i.test(`${title} ${documentTitle}`)) return null;
  const paragraphs = main.find("p").map((_, node) => $(node).text().trim()).get()
    .filter(text => text.length >= 80);
  if (paragraphs.length < 2 || paragraphs.join(" ").length < 500) return null;
  return { $, title };
}

// Exact source-to-destination pairs verified against live Unity pages.
const VERIFIED_RESOURCE_RETIREMENTS = new Map([
  ["https://unity.com/resources/bigo-live", "/products/unity-ads"],
  ["https://unity.com/resources/calm", "/products/playworks"],
  ["https://unity.com/resources/eyewind", "/products/unity-ads"],
  ["https://unity.com/resources/jam-city", "/products/levelplay"],
  ["https://unity.com/resources/kwalee", "/products/unity-ads"],
  ["https://unity.com/resources/lucky-day", "/products/levelplay"],
  ["https://unity.com/resources/neowiz", "/products/tapjoy"],
  ["https://unity.com/resources/tapas", "/products/tapjoy"],
  ["https://unity.com/resources/huuuge-casino-slots", "/products/tapjoy"],
  ["https://unity.com/resources/dish-retail-wireless", "/products/aura"],
  ["https://unity.com/resources/dh-games-idle-heroes", "/products/unity-ads"],
  ["https://unity.com/resources/neowiz-cats-soupplay", "/products/levelplay"],
  ["https://unity.com/resources/sybo-subway-surfers", "/products/levelplay"],
  ["https://unity.com/resources/neon-play-idle-army", "/products/unity-ads"],
  ["https://unity.com/resources/amanotes-tiles-hop", "/products/unity-ads"],
  ["https://unity.com/resources/nexon-battlejack", "/products/playworks"],
  ["https://unity.com/resources/addiktive-games", "/products/levelplay"],
  ["https://unity.com/resources/fugo-crossword", "/products/aura"],
  ["https://unity.com/resources/iti-golf-nest", "/products/unity-ads"],
  ["https://unity.com/resources/mwm-color-pop", "/products/unity-ads"],
  ["https://unity.com/resources/pixleberry", "/products/levelplay"],
  ["https://unity.com/resources/origin-mood", "/products/unity-ads"],
  ["https://unity.com/resources/candywriter", "/products/levelplay"],
  ["https://unity.com/resources/tutotoons", "/products/ad-quality"],
  ["https://unity.com/resources/simple-app", "/products/unity-ads"],
  ["https://unity.com/resources/aliexpress", "/products/aura"],
  ["https://unity.com/resources/audiomack", "/products/unity-ads"],
  ["https://unity.com/resources/demo-and-q-and-a-with-the-creators-of-muse-sprite-and-muse-texture", "/features/ai"],
  ["https://unity.com/resources/demo-and-q-and-a-with-the-creators-of-unity-sentis", "/features/ai"],
  ["https://unity.com/resources/improve-user-experience-ad-quality-ironsource", "/products/ad-quality"],
  ["https://unity.com/resources/megajoy", "/products/unity-ads"],
  ["https://unity.com/resources/amanotes", "/products/levelplay"],
  ["https://unity.com/resources/amanotes-magic-tiles-3", "/products/levelplay"],
  ["https://unity.com/resources/falcon-1945-air-force", "/products/levelplay"],
  ["https://unity.com/resources/freeplay-count-masters", "/products/unity-ads"],
  ["https://unity.com/resources/holy-water-my-fantasy", "/products/unity-ads"],
  ["https://unity.com/resources/hyperbeard-adorable-home", "/products/levelplay"],
  ["https://unity.com/resources/jam-city-genies-and-gems", "/products/ad-quality"],
  ["https://unity.com/resources/panda-studio-battle-bingo", "/products/levelplay"],
  ["https://unity.com/resources/playrix-gardenscapes", "/products/tapjoy"],
  ["https://unity.com/resources/pocket-gems-episodes", "/products/unity-ads"],
  ["https://unity.com/resources/ruby-games-streamer-life", "/products/levelplay"],
  ["https://unity.com/resources/socialpoint-dragon-city", "/products/tapjoy"],
  ["https://unity.com/resources/stork-limited-goodville", "/products/unity-ads"],
  ["https://unity.com/resources/tracking-bad-ads-with-ux-patterns", "/products/ad-quality"],
  ["https://unity.com/resources/zeptolab-cut-the-rope", "/products/levelplay"],
  ["https://unity.com/resources/dev-summit-on-demand-muse-prototyping-ai", "/features/ai"],
  ["https://unity.com/resources/lilith-games-rise-of-kingdom", "/products/tapjoy"],
  ["https://unity.com/resources/panteon-100-mystery-buttons", "/products/unity-ads"],
  ["https://unity.com/resources/papaya-gaming-solitaire-cash", "/products/unity-ads"],
  ["https://unity.com/resources/pikpok-rival-stars-horse-racing-ad-quality", "/products/ad-quality"],
  ["https://unity.com/resources/pixel-federation-train-station-2", "/products/levelplay"],
  ["https://unity.com/resources/product-madeness-heart-of-vegas", "/products/levelplay-in-app-bidding"],
  ["https://unity.com/resources/prototyping-with-unity-muse", "/features/ai"],
  ["https://unity.com/resources/rocket-studio-galaxy-attack", "/products/levelplay"],
  ["https://unity.com/resources/socialpoint-monster-legends", "/products/levelplay"],
  ["https://unity.com/resources/square-enix-war-of-the-visions-final-fantasy", "/products/tapjoy"],
  ["https://unity.com/resources/what-the-hell-is-in-app-bidding-anyways", "/glossary/in-app-bidding"],
]);

// Recheck active rows after an allowlist change instead of waiting for the weekly scan.
export const VERIFIED_RESOURCE_RETIREMENT_URLS = [...VERIFIED_RESOURCE_RETIREMENTS.keys()];

// Only consider product pages already verified for other retired resources.
// The caller must also confirm a permanent redirect directly to this page.
const productDestinations = new Set([...VERIFIED_RESOURCE_RETIREMENTS.values()]
  .filter(path => path.startsWith("/products/"))
  .map(path => "https://unity.com" + path));

export function isProductRedirectCandidate(source: FetchedSource): boolean {
  return source.status === 200 && /^https:\/\/unity\.com\/resources\/[a-z0-9-]+\/?$/.test(source.url) &&
    !VERIFIED_RESOURCE_RETIREMENTS.has(source.url.replace(/\/$/, "")) &&
    productDestinations.has(source.finalUrl) && genuinePage(source.text, source.finalUrl) !== null;
}

/** Confirmed redirects to genuine nonresource Unity pages end availability. */
export function isNonResourceRedirect(source: FetchedSource): boolean {
  if (source.status !== 200 || source.finalUrl === source.url) return false;
  let destination: URL;
  try { destination = new URL(source.finalUrl); } catch { return false; }
  if (destination.origin !== "https://unity.com") return false;
  const isSolution = /^\/solutions\/[^/]+\/?$/.test(destination.pathname);
  const isVerifiedRetirement = !destination.search && !destination.hash &&
    VERIFIED_RESOURCE_RETIREMENTS.get(source.url.replace(/\/$/, "")) === destination.pathname.replace(/\/$/, "");
  if (!isSolution && !isVerifiedRetirement) return false;
  return genuinePage(source.text, source.finalUrl) !== null;
}

function parseCustomReport(html: string, url: string, lastmod: string | null): ParsedResource | null {
  const slug = extractSlug(url);
  if (!slug || !CUSTOM_REPORT_SLUGS.has(slug)) return null;
  const page = genuinePage(html, url);
  if (!page) return null;
  // The current annual report has a rolling, yearless URL. Keep its heading
  // specific; other verified reports must still match the year in their URL.
  if (slug === "gaming-report") {
    if (!/^20\d{2} Unity Game Development Report$/.test(page.title)) return null;
  } else if (!/\breport\b/i.test(page.title) || !page.title.includes(slug.match(/20\d{2}/)![0])) return null;
  const { $, title } = page;
  const summary = normalizeWhitespace($("meta[name='description']").attr("content") ?? null);
  if (!summary || summary.length < 40 || $("meta[property='og:url']").attr("content") !== url) return null;
  return {
    slug, url, title, summary,
    ogImage: $("meta[property='og:image']").attr("content") ?? null,
    resourceType: "Report", industry: null, topics: [], isGated: false,
    sfdcFormId: null, resourceDate: null, readDuration: null, author: null,
    bodyHash: sha256(html),
    rawMetadata: { lastmod, parserPath: "custom-report", parserVersion: RESOURCE_PARSER_VERSION,
      sourceFormat: "custom-report", topicsAvailable: false, canonicalUrl: url,
      seoTitle: title, seoDescription: summary }
  };
}

/** Shape of the Sanity resource document inside the Flight payload. */
function isResourceDocument(node: Record<string, unknown>): boolean {
  if (!node.seo || typeof node.seo !== "object") return false;
  // Mirrors the legacy soft-404 guard: a real resource always carries at
  // least one of these; the site's error page renders a bare seo block.
  return "isGated" in node || "type" in node || "date" in node;
}

function labelOf(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const label = (value as Record<string, unknown>).label;
  return typeof label === "string" && label.length > 0 ? label : null;
}

function stringOf(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Safe nested lookup: `pathOf(doc, "seo", "teaserImage", "file")`. */
function pathOf(root: unknown, ...keys: string[]): unknown {
  let node: unknown = root;
  for (const key of keys) {
    if (!node || typeof node !== "object") return undefined;
    node = (node as Record<string, unknown>)[key];
  }
  return node;
}

/**
 * Preferred path: read the resource straight out of the parsed Flight
 * payload. Because the payload is reconstructed and handed to
 * JSON.parse, escaping is handled by the JSON decoder - the whole class
 * of "regex ate the value" bugs (entity-truncated titles, quotes cutting
 * a title short, `$3a` reference tokens) cannot occur here. Reference
 * strings are resolved, so a deduplicated description comes back as its
 * real prose rather than a placeholder.
 */
function parseViaFlight(html: string, url: string, lastmod: string | null): ParsedResource | null {
  const rows = parseFlightRows(extractFlightStream(html));
  if (rows.size === 0) return null;
  const doc = findFlightObject(rows, isResourceDocument);
  if (!doc) return parseContentHeader(rows, html, url, lastmod);

  const slug = extractSlug(url);
  if (!slug) return null;
  const seo = (doc.seo ?? {}) as Record<string, unknown>;
  const rawTopics = Array.isArray(doc.topics) ? doc.topics : [];
  const teaserUrl = stringOf(
    pathOf(doc, "seo", "teaserImage", "file", "asset", "url")
  );

  const title = stringOf(seo.title);
  const summary = stringOf(seo.description);
  return {
    slug,
    url,
    title: normalizeWhitespace(title) ?? slug,
    summary: normalizeWhitespace(summary) ?? "",
    ogImage: teaserUrl ?? firstImageUrl(html),
    resourceType: labelOf(doc.type),
    industry: labelOf(doc.vertical),
    topics: rawTopics.map(labelOf).filter((t): t is string => Boolean(t)),
    isGated: doc.isGated === true,
    sfdcFormId: stringOf(doc.sfcid),
    resourceDate: normalizeIsoDate(stringOf(doc.date)),
    readDuration: labelOf(doc.readDuration),
    author: stringOf(doc.author),
    bodyHash: sha256(html),
    rawMetadata: {
      lastmod,
      parserPath: "flight",
      parserVersion: RESOURCE_PARSER_VERSION,
      seoTitle: title,
      seoDescription: summary
    }
  };
}

/** The new CMS emits component props instead of the original Sanity document. */
function parseContentHeader(
  rows: ReturnType<typeof parseFlightRows>, html: string, url: string, lastmod: string | null
): ParsedResource | null {
  const header = findFlightObject(rows, (node) =>
    typeof node.title === "string" && "heroImage" in node &&
    "readDuration" in node && "authors" in node && "date" in node
  );
  if (!header) return null;
  const slug = extractSlug(url);
  const title = normalizeWhitespace(stringOf(header.title));
  if (!slug || !title) return null;

  const $ = cheerio.load(html);
  // Bind the structured article to this URL: navigation and related cards
  // must never make a soft 404 look like a real resource.
  let article: Record<string, unknown> | null = null;
  $('script[type="application/ld+json"]').each((_, element) => {
    try {
      const value = JSON.parse($(element).text()) as Record<string, unknown>;
      if (value["@type"] === "Article" && value.url === url) article = value;
    } catch { /* An unrelated malformed structured-data block is not the article. */ }
  });
  if (!article) throw new Error(`Resource content header has no matching structured article: ${url}`);
  const metadata = article as Record<string, unknown>;
  const date = normalizeIsoDate(stringOf(metadata.datePublished));
  if (!date) throw new Error(`Resource content header has no publication date: ${url}`);
  const summary = normalizeWhitespace(
    $("meta[name='description']").attr("content") ?? $("meta[property='og:description']").attr("content") ?? null
  );
  const authors = Array.isArray(header.authors) ? header.authors : [];
  const minutes = pathOf(header, "readDuration", "minutes");
  return {
    slug, url, title, summary: summary ?? "",
    ogImage: stringOf(pathOf(header, "heroImage", "src")),
    // Unity no longer supplies type/industry/gating in these props. Keep
    // them unknown; upserts preserve existing classifications and gating.
    resourceType: null, industry: null,
    topics: Array.isArray(header.topics) ? header.topics.map(labelOf).filter((t): t is string => !!t) : [],
    isGated: false, sfdcFormId: null, resourceDate: date,
    readDuration: typeof minutes === "number" && minutes > 0 ? `${minutes} min` : null,
    author: authors.map((author) => stringOf(pathOf(author, "name"))).filter(Boolean).join(", ") || null,
    bodyHash: sha256(html),
    rawMetadata: {
      lastmod, parserPath: "flight", parserVersion: RESOURCE_PARSER_VERSION,
      sourceFormat: "content-header", topicsAvailable: Array.isArray(header.topics),
      seoTitle: title, seoDescription: summary
    }
  };
}

/** Collapse encoded/real whitespace so a card never renders a literal
 *  `\n` (Unity's CMS leaves them in many seo descriptions). */
function normalizeWhitespace(value: string | null): string | null {
  if (value === null) return null;
  const collapsed = value.replace(/\s+/g, " ").trim();
  return collapsed.length > 0 ? collapsed : null;
}

/**
 * Parse one resource page's HTML. Returns null when the page renders the
 * site's soft-404 (the slug exists in the sitemap but Sanity has no
 * matching document, which happens for ~10% of sitemap entries).
 *
 * Two paths. The Flight reader is authoritative; the legacy
 * string-scanner below is a safety net for the day Next.js changes how
 * it inlines the payload. Which path produced a row is recorded in
 * `rawMetadata.parserPath` so `npm run check:invariants` can alarm on
 * legacy-path usage instead of it degrading silently - the exact
 * failure mode that let "Text 1" sit in production for months.
 */
export function parseResourcePage(
  html: string,
  url: string,
  lastmod: string | null = null
): ParsedResource | null {
  const viaFlight = parseViaFlight(html, url, lastmod);
  if (viaFlight) return viaFlight;

  if (CUSTOM_REPORT_SLUGS.has(extractSlug(url) ?? "")) return parseCustomReport(html, url, lastmod);

  const slug = extractSlug(url);
  if (!slug) return null;

  // The single most reliable signal that this page is a real resource
  // (and not a soft 404) is the presence of an isGated or resource-type
  // field. Pages that 404 render Next.js's default error component and
  // never produce these fields.
  const isGatedMatch = /\\"isGated\\":(true|false)/.exec(html);
  const resourceType = firstLabel(html, "type");

  if (!isGatedMatch && !resourceType) return null;

  const topics = collectFirstLabels(html, "topics");
  const industry = firstLabel(html, "vertical");
  const author = firstString(html, "author");
  const readDuration = firstLabel(html, "readDuration");
  const date = firstString(html, "date");
  // Title + description live inside the page-specific `\"seo\":{ ... }`
  // block. The first generic `\"title\"`/`\"description\"` matches in
  // the document belong to the site header nav and would label every
  // resource "Mango Header Navigation" if we pulled them naively. We
  // scan for the seo prefix, then read the next title/description fields
  // - Sanity always emits them in that order.
  const seoIndex = html.indexOf('\\"seo\\":{');
  let seoTitle: string | null = null;
  let seoDescription: string | null = null;
  if (seoIndex >= 0) {
    const window = html.slice(seoIndex, seoIndex + 4000);
    seoTitle = firstString(window, "title");
    seoDescription = firstString(window, "description");
  }
  const ogImage = firstImageUrl(html);
  const sfdcFormId = firstString(html, "sfcid");

  const bodyHash = sha256(html);

  return {
    slug,
    url,
    title: seoTitle ?? slug,
    summary: seoDescription ?? "",
    ogImage,
    resourceType: resourceType ?? null,
    industry: industry ?? null,
    topics,
    isGated: isGatedMatch ? isGatedMatch[1] === "true" : false,
    sfdcFormId: sfdcFormId ?? null,
    resourceDate: normalizeIsoDate(date),
    readDuration: readDuration ?? null,
    author: author ?? null,
    bodyHash,
    rawMetadata: {
      lastmod,
      parserPath: "legacy-scanner",
      seoTitle,
      seoDescription
    }
  };
}

function extractSlug(url: string): string | null {
  const m = /\/resources\/([^/?#]+)/.exec(url);
  return m ? m[1] : null;
}

/**
 * The payload is JSON inside a JS string literal, so it carries TWO
 * layers of escaping. In raw page bytes:
 *
 *   value delimiter        `\"`      (1 backslash + quote)
 *   quote inside a value   `\\\"`    (3 backslashes + quote)
 *   backslash in a value   `\\\\`
 *   `&` and friends        `&`  (JS-layer unicode escape)
 *   JSON newline           `\\n`
 *
 * A regex cannot reliably tell the 1-backslash terminator from the
 * 3-backslash escaped quote (both are an odd run), which is how
 * "Madbox achieves \"mad growth\"…" got truncated to `Madbox achieves \`.
 * Count the backslash run instead: a quote closes the value only when
 * its run length is ≡ 1 (mod 4) — run 1 is the bare delimiter, run 3 is
 * an escaped quote, run 5 is an escaped backslash then the delimiter.
 *
 * Returns the RAW (still-escaped) body plus the index just past the
 * closing delimiter, or null when the string never terminates.
 */
function readEscapedString(
  source: string,
  start: number
): { raw: string; end: number } | null {
  let i = start;
  while (i < source.length) {
    const ch = source[i];
    if (ch !== "\\") {
      // A bare quote can't appear inside a value (every quote is
      // escaped at the JS layer); treat one as a malformed payload.
      if (ch === '"') return null;
      i += 1;
      continue;
    }
    let j = i;
    while (j < source.length && source[j] === "\\") j += 1;
    const run = j - i;
    if (source[j] === '"') {
      if (run % 4 === 1) return { raw: source.slice(start, i), end: j + 1 };
      i = j + 1; // escaped quote - part of the value
      continue;
    }
    i = j; // &, \\n, … - skip the run, keep scanning
  }
  return null;
}

/**
 * Decode a raw body down to display text by peeling the two escaping
 * layers with JSON.parse (the raw body is a valid JS string literal
 * body, and what that yields is a valid JSON string body). Whitespace
 * is collapsed because some Unity descriptions carry encoded newlines
 * that would otherwise render as a literal `\n` on the card.
 * Each pass is independently guarded so a malformed fragment degrades
 * instead of throwing.
 */
function decodeValue(raw: string): string {
  let out = raw;
  for (let pass = 0; pass < 2; pass += 1) {
    try {
      out = JSON.parse(`"${out}"`) as string;
    } catch {
      break;
    }
  }
  return out.replace(/\s+/g, " ").trim();
}

/**
 * Next.js Flight deduplicates long strings: the field holds a reference
 * token (`$3a`) and the text is emitted in a later `__next_f.push`
 * chunk. Resolving one means reconstructing the whole stream across
 * push boundaries, so we simply refuse the token - an absent summary
 * beats rendering a literal `$3a` on the card, which is what
 * /resources/lessons-learned-in-building-a-digital-landfill-twin did.
 * Flight prefixes every special value with `$` (`$undefined`, `$L1`,
 * `$Sreact.suspense`); requiring the WHOLE value to be a short
 * space-free token keeps prose that merely starts with a dollar sign.
 */
const FLIGHT_REF_RE = /^\$[0-9a-zA-Z.$]{0,24}$/;

function isFlightReference(value: string): boolean {
  return FLIGHT_REF_RE.test(value);
}

/** Read `\"<field>\":\"<value>\"` starting the search at `from`. */
function readFieldAt(
  html: string,
  field: string,
  from: number
): { value: string; end: number } | null {
  const marker = `\\"${field}\\":\\"`;
  const at = html.indexOf(marker, from);
  if (at < 0) return null;
  const read = readEscapedString(html, at + marker.length);
  if (!read) return null;
  const value = decodeValue(read.raw);
  if (isFlightReference(value)) return null;
  return { value, end: read.end };
}

/** First match for `\"<field>\":{\"label\":\"...\"}`. Used for type,
 *  vertical, readDuration - single-label container fields. */
function firstLabel(html: string, field: string): string | null {
  const marker = `\\"${field}\\":{`;
  const at = html.indexOf(marker);
  if (at < 0) return null;
  const read = readFieldAt(html, "label", at + marker.length);
  return read ? read.value : null;
}

/** First `\"<field>\":[ {\"label\":\"a\"},{\"label\":\"b\"} ]` array.
 *  Used for topics + tags - short label lists. */
function collectFirstLabels(html: string, field: string): string[] {
  const re = new RegExp(`\\\\\"${escapeRegex(field)}\\\\\":\\[(.*?)\\]`);
  const m = re.exec(html);
  if (!m) return [];
  const labels: string[] = [];
  const inner = m[1];
  let cursor = 0;
  for (;;) {
    const read = readFieldAt(inner, "label", cursor);
    if (!read) break;
    labels.push(read.value);
    cursor = read.end;
  }
  return labels;
}

/** First `\"<field>\":\"<value>\"` string field. */
function firstString(html: string, field: string): string | null {
  const read = readFieldAt(html, field, 0);
  return read ? read.value : null;
}

/** First image URL from a Sanity CDN reference. We prefer the larger
 *  hero image (1200x630 share size when present) - pages often link a
 *  72×72 favicon first, so we scan all matches and pick the widest. */
function firstImageUrl(html: string): string | null {
  const RE = /https:\/\/cdn\.sanity\.io\/images\/[A-Za-z0-9]+\/[A-Za-z0-9]+\/[A-Za-z0-9]+-(\d+)x(\d+)\.[A-Za-z0-9]+/g;
  let best: { url: string; area: number } | null = null;
  for (let m = RE.exec(html); m !== null; m = RE.exec(html)) {
    const area = Number(m[1]) * Number(m[2]);
    if (!best || area > best.area) best = { url: m[0], area };
  }
  return best?.url ?? null;
}

function normalizeIsoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  // Accept either `YYYY-MM-DD` or ISO timestamps; strip to a date.
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(value);
  return m ? m[1] : null;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
