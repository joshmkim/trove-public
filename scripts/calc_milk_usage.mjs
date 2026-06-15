#!/usr/bin/env node
// Manual milk-usage calc for orders since 2026-04-22T16:33 PDT, using the
// post-022 pipeline: real Clover modifiers (Hot/Cold + Whole/Oatmilk/Almond Milk),
// per-temperature recipe quantities, and the Hojicha Oat Latte oat-by-recipe rule.
//
// Outputs scripts/milk_usage_report.json + console summary. No DB writes.
//
// Mirrors the deduction logic in lib/deductIngredients.ts and the recipes seeded
// by supabase/migrations/022_milk_recipes_clover_alignment.sql.

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DUMP = resolve(__dirname, "clover_orders_since_2026-04-22T23-33-00-000Z.json");

// product → { qtyDefault, qtyHot, qtyCold, recipeMilk }
// recipeMilk: which milk the recipe lists by default; modifier swaps override
// it via the modifier_map. Hojicha Oat Latte is oat-by-recipe → no swap (no
// "Whole Milk" modifier appears on that drink anyway, so this is harmless).
const RECIPES = {
  "Cappuccino":          { qtyDefault: 6,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Latte":               { qtyDefault: 7,    qtyHot: 8,    qtyCold: 7,    recipeMilk: "whole" },
  "Vanilla Bean Latte":  { qtyDefault: 7,    qtyHot: 8,    qtyCold: 7,    recipeMilk: "whole" },
  "Cortado":             { qtyDefault: 4,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Flat White":          { qtyDefault: 6,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "SooSoo Latte":        { qtyDefault: 4.23, qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Soosoo Matcha":       { qtyDefault: 4.23, qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Soosoo Hojicha":      { qtyDefault: 4.23, qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Banana Matcha":       { qtyDefault: 6,    qtyHot: 9,    qtyCold: 6,    recipeMilk: "whole" },
  "Matcha Latte":        { qtyDefault: 6,    qtyHot: 7,    qtyCold: 6,    recipeMilk: "whole" },
  "Banana Matcha Cloud": { qtyDefault: 6,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Strawberry Milk":     { qtyDefault: 6,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Chocolate Milk":      { qtyDefault: 8,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Hot Chocolate":       { qtyDefault: 8,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Strawberry Matcha":   { qtyDefault: 6,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  "Hojicha Oat Latte":   { qtyDefault: 8,    qtyHot: null, qtyCold: null, recipeMilk: "oat" },
  "Nuroong Latte":       { qtyDefault: 4,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  // ── Added in migration 023 (educated guesses; mirrors closest analogue) ──
  // Matcha Einspanner: matcha shot + whipped sweet-cream cap. Pour volume is
  // closer to a small SooSoo (4.23) than a Matcha Latte (6); pick 4 oz.
  "Matcha Einspanner":   { qtyDefault: 4,    qtyHot: null, qtyCold: null, recipeMilk: "whole" },
  // Sweet Cream Latte: sweet-cream foam replaces regular foam at ~equal volume,
  // so mirror Latte exactly.
  "Sweet Cream Latte":   { qtyDefault: 7,    qtyHot: 8,    qtyCold: 7,    recipeMilk: "whole" },
};

// modifier (lowercased) → milk type bucket
const MILK_MOD = {
  "whole milk":  "whole",
  "oatmilk":     "oat",
  "oat milk":    "oat",
  "almond milk": "almond",
};

function pickQty(recipe, temp) {
  if (temp === "hot"  && recipe.qtyHot  != null) return recipe.qtyHot;
  if (temp === "cold" && recipe.qtyCold != null) return recipe.qtyCold;
  return recipe.qtyDefault;
}

function tempFromMods(mods) {
  for (const m of mods) {
    const lc = m.toLowerCase();
    if (lc === "hot") return "hot";
    if (lc === "cold" || lc === "iced") return "cold";
  }
  return null;
}

function milkFromMods(mods, recipeMilk) {
  for (const m of mods) {
    const swap = MILK_MOD[m.toLowerCase()];
    if (swap) return swap;
  }
  return recipeMilk; // recipe default
}

const dump = JSON.parse(readFileSync(DUMP, "utf8"));

const usage = { whole: 0, oat: 0, almond: 0 };
const perBucket = {};            // "Product × temp × milk" → {orders, qtyEach, total}
const perMilkType = { whole: 0, oat: 0, almond: 0 };
const skipped = {};
const milkLineNoTempCount = { products: {} }; // for transparency
let lineCount = 0;
let milkLineCount = 0;
let modifierMissingCount = 0;

for (const order of dump.orders) {
  for (const line of order.lineItems?.elements ?? []) {
    lineCount++;
    const recipe = RECIPES[line.name];
    if (!recipe) {
      skipped[line.name] = (skipped[line.name] ?? 0) + 1;
      continue;
    }
    milkLineCount++;
    const mods = (line.modifications?.elements ?? []).map((m) => m.name);
    if (mods.length === 0) modifierMissingCount++;

    const temp = tempFromMods(mods);
    const milk = milkFromMods(mods, recipe.recipeMilk);
    const qty  = pickQty(recipe, temp) * (line.quantity ?? 1);

    usage[milk] += qty;
    const key = `${line.name} × ${temp ?? "default"} × ${milk}`;
    perBucket[key] = perBucket[key] ?? { count: 0, qtyEach: pickQty(recipe, temp), total: 0 };
    perBucket[key].count += (line.quantity ?? 1);
    perBucket[key].total += qty;

    if (temp == null) {
      milkLineNoTempCount.products[line.name] =
        (milkLineNoTempCount.products[line.name] ?? 0) + 1;
    }
  }
}

const round = (n) => Math.round(n * 100) / 100;
for (const k of Object.keys(usage)) usage[k] = round(usage[k]);

const START = {
  whole:  19 * 128, // 19 gallons → 2432 fl oz
  oat:    58 * 32,  // 58 cartons → 1856 fl oz
  almond: 21 * 32,  // 21 cartons → 672 fl oz
};
const remaining = {
  whole:  round(START.whole  - usage.whole),
  oat:    round(START.oat    - usage.oat),
  almond: round(START.almond - usage.almond),
};
const remainingPurchase = {
  whole:  round(remaining.whole  / 128),
  oat:    round(remaining.oat    / 32),
  almond: round(remaining.almond / 32),
};

console.log("=== Milk-usage calculation (modifier-aware) ===");
console.log(`Cutoff: ${dump.since_iso} → fetched_at ${dump.fetched_at}`);
console.log(`Orders: ${dump.orders.length}, line items: ${lineCount}, milk-drink lines: ${milkLineCount}`);
console.log(`Milk-drink lines with NO modifier elements: ${modifierMissingCount} (treated as default temp + recipe milk)\n`);

console.log("Per-bucket deductions (product × temp × milk):");
for (const [k, v] of Object.entries(perBucket).sort((a, b) => b[1].total - a[1].total)) {
  console.log(`  ${String(v.count).padStart(3)} × ${k.padEnd(54)} ${v.qtyEach.toString().padStart(5)}oz/each → ${v.total.toFixed(2).padStart(7)}oz`);
}

console.log("\nMilk lines with no Hot/Cold modifier (used recipe default qty):");
const noTempEntries = Object.entries(milkLineNoTempCount.products);
if (noTempEntries.length === 0) console.log("  (none)");
else noTempEntries.sort((a, b) => b[1] - a[1]).forEach(([n, c]) => console.log(`  ${String(c).padStart(3)} × ${n}`));

console.log("\nNon-milk / unmapped line items skipped:");
Object.entries(skipped)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 12)
  .forEach(([n, c]) => console.log(`  ${String(c).padStart(3)} × ${n}`));
const skipMore = Object.keys(skipped).length;
if (skipMore > 12) console.log(`  …and ${skipMore - 12} more`);

console.log("\n=== Totals (fl oz) ===");
for (const k of ["whole", "oat", "almond"]) {
  console.log(
    `  ${k.padEnd(7)} start=${String(START[k]).padStart(4)}  used=${String(usage[k]).padStart(7)}  remaining=${String(remaining[k]).padStart(7)} (${remainingPurchase[k]} ${k === "whole" ? "gal" : "cartons"})`
  );
}

writeFileSync(
  resolve(__dirname, "milk_usage_report.json"),
  JSON.stringify({
    cutoff: dump.since_iso,
    fetched_at: dump.fetched_at,
    orders: dump.orders.length,
    line_items: lineCount,
    milk_line_items: milkLineCount,
    milk_lines_without_modifiers: modifierMissingCount,
    starting_stock_floz: START,
    used_floz: usage,
    remaining_floz: remaining,
    remaining_purchase_units: remainingPurchase,
    per_bucket: perBucket,
    skipped_line_items: skipped,
  }, null, 2)
);
console.log("\nWrote scripts/milk_usage_report.json (no DB writes).");
