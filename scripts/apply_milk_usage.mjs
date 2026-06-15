#!/usr/bin/env node
// Writes the modifier-aware milk usage from milk_usage_report.json to the
// ingredients table. Sets qty_out / qty_balance / quantity_remaining to:
//   qty_out            = used since 4/22 4:33 (per the report)
//   qty_balance        = qty_in - qty_out
//   quantity_remaining = same as qty_balance
//   stock_level        = "low" if remaining < reorder_threshold else "high"
// qty_in is left untouched (it represents starting stock, which the user
// explicitly stated as 58 oat / 21 almond / 19 whole gallon cartons).

import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");

for (const raw of readFileSync(resolve(ROOT, ".env"), "utf8").split("\n")) {
  const line = raw.trim(); if (!line || line.startsWith("#")) continue;
  const i = line.indexOf("="); if (i < 0) continue;
  const k = line.slice(0, i).trim(); let v = line.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  if (!process.env[k]) process.env[k] = v;
}

const sb = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
);

const report = JSON.parse(readFileSync(resolve(__dirname, "milk_usage_report.json"), "utf8"));
const used = report.used_floz; // {whole, oat, almond}
const dryRun = process.argv.includes("--dry-run");

const NAME_TO_BUCKET = { "Whole Milk": "whole", "Oat Milk": "oat", "Almond Milk": "almond" };

const { data: rows, error } = await sb
  .from("ingredients")
  .select("id, product_name, qty_in, qty_out, qty_balance, quantity_remaining, reorder_threshold, stock_level, unit, purchase_unit, purchase_unit_size")
  .in("product_name", Object.keys(NAME_TO_BUCKET));
if (error) { console.error(error); process.exit(1); }

const round = (n) => Math.round(n * 100) / 100;

console.log("=".repeat(96));
console.log("Proposed update (dry-run preview)" + (dryRun ? "" : " — will be applied below"));
console.log("=".repeat(96));

const updates = [];
for (const r of rows) {
  const bucket = NAME_TO_BUCKET[r.product_name];
  const qtyOut = round(used[bucket]);
  const qtyBal = round(r.qty_in - qtyOut);
  const remaining = qtyBal;
  const threshold = r.reorder_threshold ?? 0;
  const stockLevel = remaining < threshold ? "low" : "high";

  console.log(`\n${r.product_name}  (id=${r.id})`);
  console.log(`  qty_in              ${String(r.qty_in).padStart(8)}    (unchanged)`);
  console.log(`  qty_out             ${String(r.qty_out).padStart(8)} → ${String(qtyOut).padStart(8)}`);
  console.log(`  qty_balance         ${String(r.qty_balance).padStart(8)} → ${String(qtyBal).padStart(8)}`);
  console.log(`  quantity_remaining  ${String(r.quantity_remaining).padStart(8)} → ${String(remaining).padStart(8)}  (${round(remaining / r.purchase_unit_size)} ${r.purchase_unit}s)`);
  console.log(`  stock_level         ${r.stock_level.padStart(8)} → ${stockLevel.padStart(8)}  (threshold=${threshold})`);

  updates.push({
    id: r.id,
    name: r.product_name,
    payload: {
      qty_out: qtyOut,
      qty_balance: qtyBal,
      quantity_remaining: remaining,
      stock_level: stockLevel,
      updated_at: new Date().toISOString(),
    },
  });
}

if (dryRun) {
  console.log("\n--dry-run: not applying.");
  process.exit(0);
}

console.log("\n" + "─".repeat(96));
console.log("Applying…");
for (const u of updates) {
  const { error: upErr } = await sb.from("ingredients").update(u.payload).eq("id", u.id);
  if (upErr) { console.error(`  ${u.name}: FAIL — ${upErr.message}`); process.exit(1); }
  console.log(`  ${u.name}: OK`);
}
console.log("Done.");
