import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const offersPath = resolve("offers.json");
const raw = readFileSync(offersPath, "utf-8");
const offers = JSON.parse(raw);

if (!Array.isArray(offers)) {
  throw new Error("offers.json must be a JSON array.");
}

const requiredFields = ["id", "title", "provider", "category", "benefit", "eligibility", "url"];
const seenIds = new Set();
let hasError = false;

for (const [index, offer] of offers.entries()) {
  for (const field of requiredFields) {
    if (typeof offer[field] !== "string" || offer[field].trim() === "") {
      console.error(`Offer #${index + 1} is missing valid '${field}'`);
      hasError = true;
    }
  }

  if (seenIds.has(offer.id)) {
    console.error(`Duplicate offer id found: '${offer.id}'`);
    hasError = true;
  }
  seenIds.add(offer.id);

  if (typeof offer.url === "string" && !offer.url.startsWith("https://")) {
    console.error(`Offer '${offer.id}' url must start with https://`);
    hasError = true;
  }

  if (offer.expiresAt !== null && offer.expiresAt !== undefined) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(offer.expiresAt)) {
      console.error(`Offer '${offer.id}' expiresAt must be YYYY-MM-DD or null`);
      hasError = true;
    } else if (new Date(`${offer.expiresAt}T00:00:00`) < new Date().setHours(0, 0, 0, 0)) {
      console.warn(`Warning: Offer '${offer.id}' expired on ${offer.expiresAt}`);
    }
  }
}

if (hasError) {
  process.exit(1);
}

console.log(`Validated ${offers.length} student offers successfully.`);
