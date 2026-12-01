import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const DEFAULT_SOURCES = [
  {
    name: "Reddit r/studentdiscounts",
    url: "https://www.reddit.com/r/studentdiscounts/new.json?limit=15",
    type: "reddit",
    category: "Community Deals",
  },
];

const STUDENT_KEYWORDS = [
  "student",
  "college",
  "university",
  ".edu",
  "free",
  "discount",
  "offer",
  "storage",
  "pro",
  "pack",
];

function slugify(text) {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);
}

export function isRelevantOffer(title = "", body = "") {
  const combined = `${title} ${body}`.toLowerCase();
  return STUDENT_KEYWORDS.some((keyword) => combined.includes(keyword));
}

export function parseRedditFeed(json, source) {
  const children = json?.data?.children || [];
  const results = [];

  for (const item of children) {
    const post = item?.data;
    if (!post || post.stickied || post.over_18) continue;

    const title = (post.title || "").trim();
    const selftext = (post.selftext || "").trim();
    const targetUrl = post.url_overridden_by_dest || `https://www.reddit.com${post.permalink}`;

    if (!title || !targetUrl.startsWith("https://")) continue;
    if (!isRelevantOffer(title, selftext)) continue;

    results.push({
      id: `live-${slugify(title)}-${post.id || "item"}`,
      title: title.slice(0, 90),
      provider: source.name,
      category: source.category,
      benefit: selftext ? selftext.slice(0, 140) : "Live community-spotted student offer",
      eligibility: "Check offer page for student eligibility",
      expiresAt: null,
      url: targetUrl,
      source: "auto-fetched",
    });
  }

  return results;
}

export async function fetchLiveOffers({
  sources = DEFAULT_SOURCES,
  offersPath = resolve("offers.json"),
} = {}) {
  const existingOffers = existsSync(offersPath)
    ? JSON.parse(readFileSync(offersPath, "utf-8"))
    : [];

  const existingUrls = new Set(existingOffers.map((o) => o.url));
  const existingIds = new Set(existingOffers.map((o) => o.id));

  const newlyAdded = [];
  const errors = [];

  for (const source of sources) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);

      const response = await fetch(source.url, {
        headers: {
          "User-Agent": "StudentPerksRadar/1.0 (educational project)",
          Accept: "application/json",
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!response.ok) {
        errors.push(`${source.name}: HTTP ${response.status}`);
        continue;
      }

      const data = await response.json();
      const parsed = source.type === "reddit" ? parseRedditFeed(data, source) : [];

      for (const offer of parsed) {
        if (existingUrls.has(offer.url) || existingIds.has(offer.id)) continue;
        existingUrls.add(offer.url);
        existingIds.add(offer.id);
        existingOffers.push(offer);
        newlyAdded.push(offer);
      }
    } catch (err) {
      errors.push(`${source.name}: ${err.message}`);
    }
  }

  if (newlyAdded.length > 0) {
    writeFileSync(offersPath, JSON.stringify(existingOffers, null, 2) + "\n", "utf-8");
  }

  return {
    addedCount: newlyAdded.length,
    totalOffers: existingOffers.length,
    newlyAdded,
    errors,
  };
}

// Run directly from CLI: node scripts/fetch-offers.mjs
const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
if (isMain) {
  const result = await fetchLiveOffers();
  console.log(`Live fetch complete: added ${result.addedCount} new offer(s). Total: ${result.totalOffers}.`);
  if (result.errors.length > 0) {
    console.warn("Source warnings:", result.errors.join("; "));
  }
}
