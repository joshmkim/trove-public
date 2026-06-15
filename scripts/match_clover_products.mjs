#!/usr/bin/env node
// Pulls the merchant's full catalog from the Clover REST API and matches a
// curated list of recipe names (with milk volume annotations) against actual
// product names in Clover.
//
// Output: scripts/clover_product_matches.json + scripts/clover_product_matches.md
//
// Matching strategy (in order, highest-confidence first):
//   1. exact (case-insensitive, normalized whitespace)
//   2. exact ignoring "(hot)" / "(iced)" / "(cold)" / "(iced/cold)" suffix
//   3. token-set Jaccard similarity ≥ 0.65, with a hot/iced sanity check so an
//      iced query never matches a "hot" product (and vice-versa)
//
// Usage: node scripts/match_clover_products.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

// ── env ──────────────────────────────────────────────────────────────────────
function loadEnv() {
  const text = readFileSync(resolve(ROOT, ".env"), "utf8");
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}
loadEnv();

const TOKEN = process.env.CLOVER_API_TOKEN;
const MID = process.env.CLOVER_MERCHANT_ID;
if (!TOKEN || !MID) {
  console.error("ERROR: CLOVER_API_TOKEN and CLOVER_MERCHANT_ID must be set in .env");
  process.exit(1);
}

// ── recipe list to match ─────────────────────────────────────────────────────
// Original strings preserved for the report; normalized name (milk annotation
// stripped) is what we match against.
const RECIPES = [
  "Cappuccino (hot) - 6oz milk",
  "Cappuccino (iced/cold) - 6oz milk",
  "Latte (hot) - 8oz milk",
  "Latte (iced/cold) - 7oz milk",
  "Vanilla Latte (hot) - 8oz milk",
  "Vanilla Latte (iced) - 7oz milk",
  "Cortado (hot) - 4oz milk",
  "Flat White (hot) - 6oz milk",
  "SooSoo Latte (iced) - 125ml milk",
  "SooSoo Matcha Latte (iced) - 125ml milk",
  "SooSoo Hojicha Latte (iced) - 125ml milk",
  "Banana Matcha (iced) - 6oz milk",
  "Banana Matcha (hot) - 9oz milk",
  "Matcha Latte (iced) - 6oz milk",
  "Matcha Latte (hot) - 7oz milk",
  "Banana Matcha Cloud (iced) - 6oz milk",
  "Strawberry Milk (iced) - 6oz milk",
  "Chocolate Milk (iced) - 8oz milk",
  "Hot Chocolate Milk (hot) - 8oz milk",
  "Strawberry Matcha (iced) - 6oz milk",
  "Hojicha Latte (iced) - 8oz milk",
  "Nuroong Latte (iced) - 4oz milk",
  "Nuroong Latte (hot) - 4oz milk",
];

// ── fetch Clover catalog ─────────────────────────────────────────────────────
async function fetchAllItems() {
  const PAGE_SIZE = 200;
  const out = [];
  let offset = 0;
  while (true) {
    const url = `https://api.clover.com/v3/merchants/${MID}/items?limit=${PAGE_SIZE}&offset=${offset}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      console.error(`Clover ${res.status}: ${text}`);
      process.exit(1);
    }
    const body = await res.json();
    const page = body.elements ?? [];
    out.push(...page);
    process.stdout.write(`  fetched ${out.length} items so far…\r`);
    if (page.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }
  process.stdout.write("\n");
  return out;
}

// ── manual aliases ───────────────────────────────────────────────────────────
// Keys are the milk-stripped recipe names (lower-cased). Values are the exact
// Clover product name. Fill these in when the catalog uses different wording.
const ALIASES = {
  "vanilla latte (hot)": "Vanilla Bean Latte",
  "vanilla latte (iced)": "Vanilla Bean Latte",
  "soosoo matcha latte (iced)": "Soosoo Matcha",
  "soosoo hojicha latte (iced)": "Soosoo Hojicha",
  "hojicha latte (iced)": "Hojicha Oat Latte",
  "hot chocolate milk (hot)": "Hot Chocolate",
};

// ── matching helpers ─────────────────────────────────────────────────────────
function normalize(s) {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** Strip the "- Xoz milk" annotation and any trailing/leading whitespace. */
function stripMilkSuffix(s) {
  return s.replace(/\s*-\s*\d+\s*(oz|ml|fl\s*oz)\s*milk.*$/i, "").trim();
}

/** Detect drink temperature from a name. */
function tempOf(name) {
  const n = normalize(name);
  if (/\b(iced|cold)\b/.test(n)) return "cold";
  if (/\bhot\b/.test(n)) return "hot";
  return "unknown";
}

/** Strip "(hot)" / "(iced)" / "(cold)" / "(iced/cold)" parenthetical. */
function stripTempParens(s) {
  return normalize(s).replace(/\((?:hot|iced|cold|iced\s*\/\s*cold)\)/gi, "").replace(/\s+/g, " ").trim();
}

function tokenize(s) {
  return new Set(
    normalize(s)
      .replace(/[()/,]/g, " ")
      .split(/\s+/)
      .filter((t) => t.length > 0 && !["the", "a", "an", "with"].includes(t)),
  );
}

function jaccard(aTokens, bTokens) {
  if (aTokens.size === 0 || bTokens.size === 0) return 0;
  let inter = 0;
  for (const t of aTokens) if (bTokens.has(t)) inter++;
  const union = aTokens.size + bTokens.size - inter;
  return inter / union;
}

function findMatch(query, items) {
  const qBase = stripMilkSuffix(query);
  const qNorm = normalize(qBase);
  const qNoTemp = stripTempParens(qBase);
  const qTemp = tempOf(qBase);
  const qTokens = tokenize(qBase);

  // 0) hand-curated alias table
  const aliasTarget = ALIASES[qNorm];
  if (aliasTarget) {
    const aliasNorm = normalize(aliasTarget);
    const it = items.find((x) => normalize(x.name) === aliasNorm);
    if (it) return { item: it, confidence: "alias", score: 1 };
  }

  // 1) exact normalized
  for (const it of items) {
    if (normalize(it.name) === qNorm) {
      return { item: it, confidence: "exact", score: 1 };
    }
  }
  // 2) exact ignoring (hot)/(iced) parens
  for (const it of items) {
    if (stripTempParens(it.name) === qNoTemp) {
      return { item: it, confidence: "exact-no-temp", score: 0.95 };
    }
  }
  // 3) fuzzy: highest token-set Jaccard, gated by temperature
  let best = null;
  for (const it of items) {
    const itTemp = tempOf(it.name);
    if (qTemp !== "unknown" && itTemp !== "unknown" && qTemp !== itTemp) continue;
    const score = jaccard(qTokens, tokenize(it.name));
    if (score >= 0.65 && (!best || score > best.score)) {
      best = { item: it, confidence: "fuzzy", score };
    }
  }
  return best;
}

// ── main ─────────────────────────────────────────────────────────────────────
console.log(`Fetching Clover catalog for merchant ${MID}…`);
const items = await fetchAllItems();
console.log(`Catalog size: ${items.length} items\n`);

const matches = RECIPES.map((recipe) => {
  const m = findMatch(recipe, items);
  return {
    recipe,
    normalized: stripMilkSuffix(recipe),
    matched: m
      ? { id: m.item.id, name: m.item.name, price_cents: m.item.price ?? null }
      : null,
    confidence: m?.confidence ?? "none",
    score: m ? Number(m.score.toFixed(3)) : 0,
  };
});

const matchedCount = matches.filter((m) => m.matched).length;
const unmatched = matches.filter((m) => !m.matched);

// ── stdout summary ──────────────────────────────────────────────────────────
console.log(`Matched ${matchedCount} / ${RECIPES.length}\n`);
const pad = (s, n) => s + " ".repeat(Math.max(0, n - s.length));
console.log(pad("Recipe", 50) + pad("→ Clover product", 45) + "Confidence");
console.log("─".repeat(110));
for (const m of matches) {
  console.log(
    pad(m.normalized, 50) +
      pad(m.matched ? `→ ${m.matched.name}` : "→ (no match)", 45) +
      `${m.confidence}${m.confidence === "fuzzy" ? ` (${m.score})` : ""}`,
  );
}
if (unmatched.length > 0) {
  console.log(`\n${unmatched.length} unmatched: ${unmatched.map((u) => u.normalized).join(", ")}`);
}

// ── write JSON ───────────────────────────────────────────────────────────────
const jsonOut = resolve(__dirname, "clover_product_matches.json");
writeFileSync(
  jsonOut,
  JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      merchant_id: MID,
      catalog_size: items.length,
      matched_count: matchedCount,
      unmatched_count: unmatched.length,
      matches,
    },
    null,
    2,
  ),
);
console.log(`\nWrote ${jsonOut}`);

// ── write Markdown report ────────────────────────────────────────────────────
const mdOut = resolve(__dirname, "clover_product_matches.md");
const lines = [
  "# Clover product matches",
  "",
  `_Generated ${new Date().toISOString()} · merchant \`${MID}\` · ${items.length} catalog items · ${matchedCount}/${RECIPES.length} matched_`,
  "",
  "| Recipe (milk-stripped) | Clover product | Clover ID | Confidence |",
  "| --- | --- | --- | --- |",
  ...matches.map((m) => {
    const product = m.matched ? m.matched.name : "_(no match)_";
    const id = m.matched ? `\`${m.matched.id}\`` : "—";
    const conf = m.confidence === "fuzzy" ? `${m.confidence} (${m.score})` : m.confidence;
    return `| ${m.normalized} | ${product} | ${id} | ${conf} |`;
  }),
  "",
];
if (unmatched.length > 0) {
  lines.push("## Unmatched", "");
  for (const u of unmatched) lines.push(`- ${u.normalized}`);
  lines.push("");
}
writeFileSync(mdOut, lines.join("\n"));
console.log(`Wrote ${mdOut}`);
