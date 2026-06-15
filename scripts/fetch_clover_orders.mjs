#!/usr/bin/env node
// Pulls paid orders straight from the Clover REST API (no DB) and dumps them
// to a JSON file. Mirrors lib/clover.ts#fetchRecentOrders but stays read-only.
//
// Usage:
//   node scripts/fetch_clover_orders.mjs               # default: since Wed 4/22 4:33 PM PDT
//   node scripts/fetch_clover_orders.mjs <unix_ms>     # custom cutoff
//   node scripts/fetch_clover_orders.mjs <iso_string>  # e.g. 2026-04-22T16:33:00-07:00
//
// Output: scripts/clover_orders_<sinceISO>.json (also prints summary to stdout)

import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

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
const MID   = process.env.CLOVER_MERCHANT_ID;
if (!TOKEN || !MID) {
  console.error("ERROR: CLOVER_API_TOKEN and CLOVER_MERCHANT_ID must be set in .env");
  process.exit(1);
}

// ── cutoff ───────────────────────────────────────────────────────────────────
const DEFAULT_SINCE = Date.parse("2026-04-22T16:33:00-07:00"); // Wed Apr 22 4:33 PM PDT
const arg = process.argv[2];
let sinceMs;
if (!arg) {
  sinceMs = DEFAULT_SINCE;
} else if (/^\d+$/.test(arg)) {
  sinceMs = Number(arg);
} else {
  sinceMs = Date.parse(arg);
  if (Number.isNaN(sinceMs)) {
    console.error(`ERROR: could not parse "${arg}" as a date`);
    process.exit(1);
  }
}
console.log(`Fetching paid orders since ${new Date(sinceMs).toISOString()} (${sinceMs}) …`);

// ── fetch ────────────────────────────────────────────────────────────────────
const PAGE_SIZE = 100;
const all = [];
let offset = 0;

while (true) {
  // Build URL manually — Clover rejects %3E%3D for >=
  const url =
    `https://api.clover.com/v3/merchants/${MID}/orders` +
    `?filter=createdTime>=${sinceMs}` +
    `&expand=lineItems.modifications` +
    `&limit=${PAGE_SIZE}&offset=${offset}`;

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
  all.push(...page);
  process.stdout.write(`  fetched ${all.length} so far…\r`);
  if (page.length < PAGE_SIZE) break;
  offset += PAGE_SIZE;
}
process.stdout.write("\n");

const paid = all.filter((o) => o.state === "locked" || o.state === "paid");
console.log(`Total returned: ${all.length}`);
console.log(`Paid (state = locked|paid): ${paid.length}`);

// ── write ────────────────────────────────────────────────────────────────────
const stamp = new Date(sinceMs).toISOString().replace(/[:.]/g, "-");
const outFile = resolve(__dirname, `clover_orders_since_${stamp}.json`);
writeFileSync(
  outFile,
  JSON.stringify(
    {
      since_ms: sinceMs,
      since_iso: new Date(sinceMs).toISOString(),
      fetched_at: new Date().toISOString(),
      total: all.length,
      paid_count: paid.length,
      orders: paid,
    },
    null,
    2
  )
);
console.log(`Wrote ${outFile}`);
