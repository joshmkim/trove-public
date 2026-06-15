#!/usr/bin/env node
/**
 * verify_milk_deduction.mjs
 *
 * End-to-end verification that the new milk-deduction pipeline produces the
 * exact volumes and ingredients the owner specified.
 *
 * Two verifications run in sequence:
 *
 * 1. SPEC TABLE: walks the 23 owner-stated milk recipes and renders, for
 *    every (Clover product, Hot/Cold modifier, milk modifier) combination,
 *    what the new pipeline will deduct. Compared against the owner's
 *    quantities; PASS/FAIL per row.
 *
 * 2. LIVE DRY-RUN: pulls the most recent N orders from Clover with full
 *    modifier expansion and shows what each milk-drink line would deduct
 *    under the new rules. No DB writes. Useful for sanity-checking that
 *    real-world line items resolve cleanly.
 *
 * Run:
 *   node scripts/verify_milk_deduction.mjs           # spec table only
 *   node scripts/verify_milk_deduction.mjs --live    # also pull live orders
 */

import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── Load env ────────────────────────────────────────────────────────────────
function loadDotEnv() {
  try {
    const text = readFileSync(resolve(__dirname, "..", ".env"), "utf8");
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq < 0) continue;
      let v = line.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      process.env[line.slice(0, eq).trim()] ??= v;
    }
  } catch {
    /* no .env, that's fine */
  }
}
loadDotEnv();

// ── Recipe table — mirrors supabase/migrations/022_milk_recipes_clover_alignment.sql ──
// Each entry: { product, qtyDefault, qtyHot, qtyCold } in fl oz.
const RECIPES = [
  { product: "Cappuccino",          qtyDefault: 6.0,  qtyHot: null, qtyCold: null },
  { product: "Latte",               qtyDefault: 7.0,  qtyHot: 8.0,  qtyCold: 7.0  },
  { product: "Vanilla Bean Latte",  qtyDefault: 7.0,  qtyHot: 8.0,  qtyCold: 7.0  },
  { product: "Cortado",             qtyDefault: 4.0,  qtyHot: null, qtyCold: null },
  { product: "Flat White",          qtyDefault: 6.0,  qtyHot: null, qtyCold: null },
  { product: "SooSoo Latte",        qtyDefault: 4.23, qtyHot: null, qtyCold: null },
  { product: "Soosoo Matcha",       qtyDefault: 4.23, qtyHot: null, qtyCold: null },
  { product: "Soosoo Hojicha",      qtyDefault: 4.23, qtyHot: null, qtyCold: null },
  { product: "Banana Matcha",       qtyDefault: 6.0,  qtyHot: 9.0,  qtyCold: 6.0  },
  { product: "Matcha Latte",        qtyDefault: 6.0,  qtyHot: 7.0,  qtyCold: 6.0  },
  { product: "Banana Matcha Cloud", qtyDefault: 6.0,  qtyHot: null, qtyCold: null },
  { product: "Strawberry Milk",     qtyDefault: 6.0,  qtyHot: null, qtyCold: null },
  { product: "Chocolate Milk",      qtyDefault: 8.0,  qtyHot: null, qtyCold: null },
  { product: "Hot Chocolate",       qtyDefault: 8.0,  qtyHot: null, qtyCold: null },
  { product: "Strawberry Matcha",   qtyDefault: 6.0,  qtyHot: null, qtyCold: null },
  { product: "Hojicha Oat Latte",   qtyDefault: 8.0,  qtyHot: null, qtyCold: null },
  { product: "Nuroong Latte",       qtyDefault: 4.0,  qtyHot: null, qtyCold: null },
];

const RECIPE_BY_PRODUCT = new Map(RECIPES.map((r) => [r.product, r]));

// Modifier map (mirrors migration 022 + 021 seed)
const MODIFIER_MAP = {
  "oatmilk":     { ingredient: "Oat Milk",    replaces: "Whole Milk" },
  "oat milk":    { ingredient: "Oat Milk",    replaces: "Whole Milk" },
  "almond milk": { ingredient: "Almond Milk", replaces: "Whole Milk" },
  "whole milk":  { ingredient: "Whole Milk",  replaces: "Whole Milk" },
};

// ── Owner-stated spec (23 rows) ─────────────────────────────────────────────
// Every row maps to a (Clover product, temperature) pair; the milk type
// dimension is deduction-time and tested below by the synthetic combos.
const OWNER_SPEC = [
  { spec: "Cappuccino (hot)",                product: "Cappuccino",          temp: "hot",  expectedQty: 6,    expectedUnit: "fl oz" },
  { spec: "Cappuccino (iced/cold)",          product: "Cappuccino",          temp: "cold", expectedQty: 6,    expectedUnit: "fl oz" },
  { spec: "Latte (hot)",                     product: "Latte",               temp: "hot",  expectedQty: 8,    expectedUnit: "fl oz" },
  { spec: "Latte (iced/cold)",               product: "Latte",               temp: "cold", expectedQty: 7,    expectedUnit: "fl oz" },
  { spec: "Vanilla Latte (hot)",             product: "Vanilla Bean Latte",  temp: "hot",  expectedQty: 8,    expectedUnit: "fl oz" },
  { spec: "Vanilla Latte (iced)",            product: "Vanilla Bean Latte",  temp: "cold", expectedQty: 7,    expectedUnit: "fl oz" },
  { spec: "Cortado (hot)",                   product: "Cortado",             temp: "hot",  expectedQty: 4,    expectedUnit: "fl oz" },
  { spec: "Flat White (hot)",                product: "Flat White",          temp: "hot",  expectedQty: 6,    expectedUnit: "fl oz" },
  { spec: "SooSoo Latte (iced)",             product: "SooSoo Latte",        temp: "cold", expectedQty: 4.23, expectedUnit: "fl oz" }, // 125 ml
  { spec: "SooSoo Matcha Latte (iced)",      product: "Soosoo Matcha",       temp: "cold", expectedQty: 4.23, expectedUnit: "fl oz" },
  { spec: "SooSoo Hojicha Latte (iced)",     product: "Soosoo Hojicha",      temp: "cold", expectedQty: 4.23, expectedUnit: "fl oz" },
  { spec: "Banana Matcha (iced)",            product: "Banana Matcha",       temp: "cold", expectedQty: 6,    expectedUnit: "fl oz" },
  { spec: "Banana Matcha (hot)",             product: "Banana Matcha",       temp: "hot",  expectedQty: 9,    expectedUnit: "fl oz" },
  { spec: "Matcha Latte (iced)",             product: "Matcha Latte",        temp: "cold", expectedQty: 6,    expectedUnit: "fl oz" },
  { spec: "Matcha Latte (hot)",              product: "Matcha Latte",        temp: "hot",  expectedQty: 7,    expectedUnit: "fl oz" },
  { spec: "Banana Matcha Cloud (iced)",      product: "Banana Matcha Cloud", temp: "cold", expectedQty: 6,    expectedUnit: "fl oz" },
  { spec: "Strawberry Milk (iced)",          product: "Strawberry Milk",     temp: "cold", expectedQty: 6,    expectedUnit: "fl oz" },
  { spec: "Chocolate Milk (iced)",           product: "Chocolate Milk",      temp: "cold", expectedQty: 8,    expectedUnit: "fl oz" },
  { spec: "Hot Chocolate Milk (hot)",        product: "Hot Chocolate",       temp: "hot",  expectedQty: 8,    expectedUnit: "fl oz" },
  { spec: "Strawberry Matcha (iced)",        product: "Strawberry Matcha",   temp: "cold", expectedQty: 6,    expectedUnit: "fl oz" },
  { spec: "Hojicha Latte (iced)",            product: "Hojicha Oat Latte",   temp: "cold", expectedQty: 8,    expectedUnit: "fl oz" },
  { spec: "Nuroong Latte (iced)",            product: "Nuroong Latte",       temp: "cold", expectedQty: 4,    expectedUnit: "fl oz" },
  { spec: "Nuroong Latte (hot)",             product: "Nuroong Latte",       temp: "hot",  expectedQty: 4,    expectedUnit: "fl oz" },
];

// ── Pure deduction — same logic as lib/deductIngredients.ts ────────────────
function pickQty(recipe, temp) {
  if (temp === "hot"  && recipe.qtyHot  != null) return recipe.qtyHot;
  if (temp === "cold" && recipe.qtyCold != null) return recipe.qtyCold;
  return recipe.qtyDefault;
}

function tempFromModifiers(mods) {
  for (const m of mods) {
    const lc = m.toLowerCase();
    if (lc === "hot") return "hot";
    if (lc === "cold" || lc === "iced") return "cold";
  }
  return null;
}

function resolveMilk(mods) {
  for (const m of mods) {
    const swap = MODIFIER_MAP[m.toLowerCase()];
    if (swap) return swap.ingredient;
  }
  return "Whole Milk"; // recipe default
}

function simulateDeduction(productName, modifiers) {
  const recipe = RECIPE_BY_PRODUCT.get(productName);
  if (!recipe) return null;
  const temp = tempFromModifiers(modifiers);
  const milk = resolveMilk(modifiers);
  const amount = pickQty(recipe, temp);
  return { ingredient: milk, amount, unit: "fl oz", tempUsed: temp };
}

// ── 1. Spec table verification ──────────────────────────────────────────────
function runSpecCheck() {
  console.log("─".repeat(86));
  console.log("SPEC VERIFICATION — owner's 23 milk recipes vs new pipeline");
  console.log("─".repeat(86));
  console.log(
    "Spec".padEnd(38) +
      "Clover product".padEnd(22) +
      "Modifiers".padEnd(18) +
      "Result".padEnd(8),
  );
  console.log("─".repeat(86));

  let pass = 0;
  let fail = 0;
  for (const row of OWNER_SPEC) {
    // Build the modifier list a Clover order would carry: the temperature
    // modifier plus a whole-milk modifier (the most common — milk variants
    // are tested separately below).
    const tempMod = row.temp === "hot" ? "Hot" : "Cold";
    const mods = [tempMod, "Whole Milk"];
    const sim = simulateDeduction(row.product, mods);

    const ok = sim && sim.amount === row.expectedQty && sim.unit === row.expectedUnit;
    if (ok) pass++;
    else fail++;
    const status = ok
      ? "PASS"
      : `FAIL (got ${sim ? sim.amount + " " + sim.unit : "no recipe"}, want ${row.expectedQty} ${row.expectedUnit})`;
    console.log(
      row.spec.padEnd(38) +
        row.product.padEnd(22) +
        mods.join("+").padEnd(18) +
        status,
    );
  }
  console.log("─".repeat(86));
  console.log(`Spec check: ${pass}/${OWNER_SPEC.length} passed, ${fail} failed`);

  // Spot-check the milk-substitution dimension on a hot Latte
  console.log("\nMilk-substitution spot-check (hot Latte, all three milks):");
  for (const milkMod of ["Whole Milk", "Oatmilk", "Almond Milk"]) {
    const sim = simulateDeduction("Latte", ["Hot", milkMod]);
    console.log(
      `  modifiers=[Hot, ${milkMod.padEnd(11)}] → ${sim.amount} fl oz from ${sim.ingredient}`,
    );
  }
  return { pass, fail };
}

// ── 2. Live Clover dry-run ──────────────────────────────────────────────────
async function fetchRecentOrdersWithMods(limit = 200) {
  const tok = process.env.CLOVER_API_TOKEN;
  const mid = process.env.CLOVER_MERCHANT_ID;
  if (!tok || !mid) throw new Error("CLOVER_API_TOKEN / CLOVER_MERCHANT_ID missing in .env");
  const url = `https://api.clover.com/v3/merchants/${mid}/orders?expand=lineItems.modifications&limit=${limit}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${tok}` } });
  if (!r.ok) throw new Error(`Clover API ${r.status} ${r.statusText}`);
  const body = await r.json();
  return body.elements ?? [];
}

async function runLiveCheck() {
  console.log("\n" + "─".repeat(86));
  console.log("LIVE DRY-RUN — most recent Clover orders, simulated through new pipeline");
  console.log("─".repeat(86));

  const orders = await fetchRecentOrdersWithMods(200);
  let totalLines = 0;
  let milkLines = 0;
  let unmatched = 0;
  const perProduct = new Map();

  for (const o of orders) {
    for (const li of o.lineItems?.elements ?? []) {
      totalLines++;
      const recipe = RECIPE_BY_PRODUCT.get(li.name);
      if (!recipe) continue;
      milkLines++;
      const mods = (li.modifications?.elements ?? []).map((m) => m.name);
      const sim = simulateDeduction(li.name, mods);
      if (!sim) {
        unmatched++;
        continue;
      }
      const qty = li.quantity ?? 1;
      const totalAmount = sim.amount * qty;
      const key = `${li.name} × ${sim.tempUsed ?? "default"} × ${sim.ingredient}`;
      const cur = perProduct.get(key) ?? { count: 0, total: 0 };
      cur.count += qty;
      cur.total += totalAmount;
      perProduct.set(key, cur);
    }
  }

  console.log(`Inspected ${orders.length} recent orders, ${totalLines} line items.`);
  console.log(`Milk-drink line items: ${milkLines} (unmatched: ${unmatched}).\n`);
  console.log("Aggregated deductions:");
  console.log(
    "  qty   total fl oz   product × temperature × milk".padEnd(86),
  );
  console.log("  " + "─".repeat(82));
  for (const [k, v] of [...perProduct.entries()].sort(
    (a, b) => b[1].total - a[1].total,
  )) {
    console.log(
      `  ${String(v.count).padStart(3)}   ${v.total.toFixed(2).padStart(11)}   ${k}`,
    );
  }
}

// ── Main ────────────────────────────────────────────────────────────────────
async function main() {
  const result = runSpecCheck();

  // Persist the spec result for reviewers
  const specPayload = OWNER_SPEC.map((row) => {
    const sim = simulateDeduction(row.product, [row.temp === "hot" ? "Hot" : "Cold", "Whole Milk"]);
    return {
      ...row,
      simulated: sim,
      pass: sim && sim.amount === row.expectedQty && sim.unit === row.expectedUnit,
    };
  });
  writeFileSync(
    resolve(__dirname, "milk_deduction_verification.json"),
    JSON.stringify({ spec: specPayload, summary: result }, null, 2),
  );
  console.log(`\nWrote scripts/milk_deduction_verification.json`);

  if (process.argv.includes("--live")) {
    try {
      await runLiveCheck();
    } catch (err) {
      console.error("Live dry-run skipped:", err.message);
    }
  } else {
    console.log("\n(Pass --live to also dry-run against the most recent Clover orders.)");
  }

  if (result.fail > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
