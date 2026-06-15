#!/usr/bin/env node
// Verifies migrations 022 + 023 actually landed.
// Checks:
//   1. recipe_ingredients has quantity_hot + quantity_cold columns
//   2. modifier_map has 'Oatmilk' (one word) row that swaps Whole → Oat Milk
//   3. All 19 milk recipes exist with the exact (qty, qty_hot, qty_cold) the
//      migration files specify, joined to the right product + ingredient.
//   4. Stale legacy products marked active = false.

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = dirname(fileURLToPath(import.meta.url));
for (const raw of readFileSync(resolve(__dirname, "..", ".env"), "utf8").split("\n")) {
  const l = raw.trim(); if (!l || l.startsWith("#")) continue;
  const i = l.indexOf("="); if (i < 0) continue;
  const k = l.slice(0, i).trim(); let v = l.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (!process.env[k]) process.env[k] = v;
}
const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

// (product, qty, qty_hot, qty_cold) — must match 022 + 023
const EXPECTED = [
  // ── 022 ──
  ["Cappuccino",          6.0,  null, null],
  ["Latte",               7.0,  8.0,  7.0],
  ["Vanilla Bean Latte",  7.0,  8.0,  7.0],
  ["Cortado",             4.0,  null, null],
  ["Flat White",          6.0,  null, null],
  ["SooSoo Latte",        4.23, null, null],
  ["Soosoo Matcha",       4.23, null, null],
  ["Soosoo Hojicha",      4.23, null, null],
  ["Banana Matcha",       6.0,  9.0,  6.0],
  ["Matcha Latte",        6.0,  7.0,  6.0],
  ["Banana Matcha Cloud", 6.0,  null, null],
  ["Strawberry Milk",     6.0,  null, null],
  ["Chocolate Milk",      8.0,  null, null],
  ["Hot Chocolate",       8.0,  null, null],
  ["Strawberry Matcha",   6.0,  null, null],
  ["Hojicha Oat Latte",   8.0,  null, null],
  ["Nuroong Latte",       4.0,  null, null],
  // ── 023 ──
  ["Matcha Einspanner",   4.0,  null, null],
  ["Sweet Cream Latte",   7.0,  8.0,  7.0],
];

const LEGACY_INACTIVE = [
  "Latte Iced","Vanilla Latte","Vanilla Latte Iced","Cappuccino Iced",
  "Banana Matcha Hot","Soosoo Matcha Latte","Soosoo Hojicha Latte",
  "Hot Chocolate Milk","Hojicha Latte","Matcha Latte Iced","Nuroong Latte Hot",
];

let pass = 0, fail = 0;
const problem = (msg) => { console.log(`  FAIL  ${msg}`); fail++; };
const ok      = (msg) => { console.log(`  PASS  ${msg}`); pass++; };

// ── 1. Schema columns ───────────────────────────────────────────────────────
console.log("\n[1/4] recipe_ingredients schema (quantity_hot / quantity_cold)");
const { data: oneRi } = await sb.from("recipe_ingredients").select("*").limit(1);
if (!oneRi?.length) {
  problem("recipe_ingredients table is empty — can't infer columns");
} else {
  const cols = Object.keys(oneRi[0]);
  for (const need of ["quantity", "quantity_hot", "quantity_cold", "unit"]) {
    cols.includes(need) ? ok(`column "${need}" present`) : problem(`column "${need}" MISSING`);
  }
}

// ── 2. modifier_map has Oatmilk row ─────────────────────────────────────────
console.log("\n[2/4] modifier_map has 'Oatmilk' row");
const { data: mods } = await sb
  .from("modifier_map")
  .select("clover_modifier, ingredient:ingredients!modifier_map_ingredient_id_fkey(product_name), replaces:ingredients!modifier_map_replaces_ingredient_id_fkey(product_name)")
  .ilike("clover_modifier", "Oatmilk");
if (!mods?.length) {
  problem("no 'Oatmilk' row found in modifier_map");
} else {
  for (const m of mods) {
    const ing = m.ingredient?.product_name;
    const rep = m.replaces?.product_name;
    if (ing === "Oat Milk" && rep === "Whole Milk") {
      ok(`'Oatmilk' → ${ing} (replaces ${rep})`);
    } else {
      problem(`'Oatmilk' wired to ${ing} replaces ${rep} (expected Oat Milk replaces Whole Milk)`);
    }
  }
}

// ── 3. All 19 recipes match expected quantities ────────────────────────────
console.log("\n[3/4] 19 milk recipes (qty / qty_hot / qty_cold)");
const { data: rows } = await sb
  .from("products")
  .select("name, active, recipe:recipes!products_recipe_id_fkey(id, name, recipe_ingredients(quantity, quantity_hot, quantity_cold, unit, ingredient:ingredients!recipe_ingredients_ingredient_id_fkey(product_name)))")
  .in("name", EXPECTED.map(([n]) => n));

const byName = new Map((rows ?? []).map((r) => [r.name, r]));
const eq = (a, b) => (a === null || a === undefined ? b === null || b === undefined : Number(a) === Number(b));

for (const [name, qty, qtyHot, qtyCold] of EXPECTED) {
  const row = byName.get(name);
  if (!row) { problem(`product "${name}" missing`); continue; }
  if (!row.recipe) { problem(`product "${name}" has no recipe linked`); continue; }
  const lines = row.recipe.recipe_ingredients ?? [];
  const milkLine = lines.find((l) =>
    ["Whole Milk", "Oat Milk", "Almond Milk"].includes(l.ingredient?.product_name)
  );
  if (!milkLine) { problem(`recipe for "${name}" has no milk ingredient line`); continue; }
  const okQty  = eq(milkLine.quantity, qty);
  const okHot  = eq(milkLine.quantity_hot,  qtyHot);
  const okCold = eq(milkLine.quantity_cold, qtyCold);
  if (okQty && okHot && okCold) {
    ok(`${name.padEnd(22)} ${milkLine.ingredient.product_name.padEnd(11)} qty=${milkLine.quantity}, hot=${milkLine.quantity_hot ?? "—"}, cold=${milkLine.quantity_cold ?? "—"}`);
  } else {
    problem(`${name}: got qty=${milkLine.quantity}, hot=${milkLine.quantity_hot}, cold=${milkLine.quantity_cold}; want qty=${qty}, hot=${qtyHot}, cold=${qtyCold}`);
  }
}

// ── 4. Legacy products marked inactive ──────────────────────────────────────
console.log("\n[4/4] Legacy products marked active = false");
const { data: legacy } = await sb.from("products").select("name, active").in("name", LEGACY_INACTIVE);
const legacyByName = new Map((legacy ?? []).map((l) => [l.name, l]));
for (const n of LEGACY_INACTIVE) {
  const r = legacyByName.get(n);
  if (!r) { ok(`"${n}" not present (no-op, fine)`); continue; }
  r.active === false ? ok(`"${n}" active=false`) : problem(`"${n}" still active=true`);
}

console.log(`\n${"=".repeat(60)}\nResult: ${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
