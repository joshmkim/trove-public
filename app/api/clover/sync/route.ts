import { NextResponse } from "next/server";
import { fetchRecentOrders } from "@/lib/clover";
import { createDeductionCache } from "@/lib/deductionCache";
import { deductIngredients } from "@/lib/deductIngredients";
import type { DeductionResult } from "@/lib/deductIngredients";
import { getServerSupabase } from "@/lib/supabaseServer";

function startOfTodayMs(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

// Re-poll the previous 5 minutes on every sync. Cheap insurance against:
//   - clock skew between Clover and our server,
//   - orders that were OPEN at the previous poll and turned PAID between polls.
// The clover_processed_orders idempotency check makes the overlap free.
const OVERLAP_MS = 5 * 60 * 1000;

export async function POST(req: Request) {
  try {
    const supabase = getServerSupabase();
    const deductionCache = await createDeductionCache(supabase);

    // Determine the lower-bound timestamp for fetching orders.
    //
    // Priority:
    //   1. ?since=<unixMs> query param (manual backfill override)
    //   2. clover_sync_state.last_synced_at − OVERLAP_MS (resumes any gap, even
    //      across days the page wasn't open)
    //   3. startOfTodayMs() (fresh install with no last_synced_at)
    const { searchParams } = new URL(req.url);
    const sinceOverride = searchParams.get("since");

    let sinceMs: number;
    if (sinceOverride) {
      sinceMs = Number(sinceOverride);
    } else {
      const { data: stateRow } = await supabase
        .from("clover_sync_state")
        .select("last_synced_at")
        .eq("id", 1)
        .maybeSingle();

      const lastSyncedMs = stateRow?.last_synced_at
        ? new Date(stateRow.last_synced_at).getTime()
        : 0;

      sinceMs = lastSyncedMs > 0
        ? lastSyncedMs - OVERLAP_MS
        : startOfTodayMs();
    }

    // Fetch all paid orders from Clover since midnight today
    let orders;
    try {
      orders = await fetchRecentOrders(sinceMs);
    } catch (err) {
      console.error("[clover/sync] fetchRecentOrders failed:", err);
      return NextResponse.json({ error: String(err) }, { status: 502 });
    }

    let processed = 0;
    let alreadyProcessed = 0;
    const results: DeductionResult[] = [];

    for (const order of orders) {
      // Idempotency check
      const { data: existing } = await supabase
        .from("clover_processed_orders")
        .select("clover_order_id")
        .eq("clover_order_id", order.id)
        .maybeSingle();

      if (existing) {
        alreadyProcessed++;
        continue;
      }

      const lineItems = order.lineItems?.elements ?? [];

      let result: DeductionResult;
      try {
        result = await deductIngredients(order.id, lineItems, supabase, deductionCache);
      } catch (err) {
        console.error(`[clover/sync] deductIngredients failed for order ${order.id}:`, err);
        continue;
      }

      const { error: insertError } = await supabase.from("clover_processed_orders").insert({
        clover_order_id: order.id,
        merchant_id: process.env.CLOVER_MERCHANT_ID ?? "",
        line_item_count: lineItems.length,
        order_created_at: order.createdTime ? new Date(order.createdTime).toISOString() : new Date().toISOString(),
        line_items: lineItems,
        deducted: result.deducted,
      });

      if (insertError) {
        console.error(`[clover/sync] insert failed for order ${order.id}:`, insertError.message);
        continue;
      }

      results.push(result);
      processed++;
    }

    const now = new Date().toISOString();
    await supabase
      .from("clover_sync_state")
      .update({ last_synced_at: now })
      .eq("id", 1);

    // Re-train forecasts once per day (fire-and-forget, non-blocking).
    // Guards against re-triggering on every 3-minute poll.
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recentForecast } = await supabase
      .from("demand_forecasts")
      .select("id")
      .gte("created_at", oneDayAgo)
      .limit(1)
      .maybeSingle();

    if (!recentForecast) {
      fetch(new URL("/api/forecasts", req.url).toString(), { method: "POST" })
        .catch((e) => console.warn("[clover/sync] forecast training failed:", e));
    }

    return NextResponse.json({
      processed,
      alreadyProcessed,
      sinceMs,
      sinceIso: new Date(sinceMs).toISOString(),
      lastSyncedAt: now,
      results,
    });
  } catch (err) {
    console.error("[clover/sync] unhandled error:", err);
    return NextResponse.json({ error: String(err) }, { status: 500 });
  }
}
