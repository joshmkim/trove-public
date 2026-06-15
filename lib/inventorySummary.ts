import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ingredientRowToInventoryItem,
  type IngredientRow,
  type InventoryItem,
} from "@/lib/types";

export type InventorySummary = {
  items: InventoryItem[];
  runningLow: InventoryItem[];
  lastSyncedAt: string | null;
  ingredientCount: number;
};

type SyncStateRow = { last_synced_at: string | null };

function isRunningLow(item: InventoryItem, threshold: number | null): boolean {
  if (threshold != null && threshold > 0 && item.quantityRemaining < threshold) {
    return true;
  }
  return item.stockLevel === "Low" || item.stockPercent < 25;
}

export async function fetchInventorySummary(
  supabase: SupabaseClient,
): Promise<InventorySummary> {
  const [{ data: rows, error }, { data: syncRow }] = await Promise.all([
    supabase.from("ingredients").select("*").order("product_name", { ascending: true }),
    supabase.from("clover_sync_state").select("last_synced_at").eq("id", 1).maybeSingle(),
  ]);

  if (error) {
    throw new Error(error.message);
  }

  const ingredientRows = (rows ?? []) as IngredientRow[];
  const items = ingredientRows.map(ingredientRowToInventoryItem);

  const thresholdById = new Map(
    ingredientRows.map((r) => [r.id, r.reorder_threshold]),
  );

  const runningLow = items.filter((item) =>
    isRunningLow(item, thresholdById.get(item.id) ?? null),
  );

  const lastSyncedAt = (syncRow as SyncStateRow | null)?.last_synced_at ?? null;

  return {
    items,
    runningLow,
    lastSyncedAt,
    ingredientCount: items.length,
  };
}
