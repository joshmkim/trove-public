import type { SupabaseClient } from "@supabase/supabase-js";

export type InventoryItemUpdatePayload = {
  productName?: string;
  qtyIn?: number;
  qtyOut?: number;
  qtyBalance?: number;
  skuId?: string | null;
};

export function computeStockLevel(
  qtyBalance: number,
  qtyIn: number,
  reorderThreshold: number | null,
): "low" | "high" {
  if (reorderThreshold != null && reorderThreshold > 0 && qtyBalance < reorderThreshold) {
    return "low";
  }
  const stockPercent = qtyIn > 0 ? (qtyBalance / qtyIn) * 100 : 0;
  return stockPercent < 25 ? "low" : "high";
}

export async function updateIngredientInventory(
  supabase: SupabaseClient,
  id: string,
  body: InventoryItemUpdatePayload,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { data: existing, error: fetchError } = await supabase
    .from("ingredients")
    .select("qty_in, qty_out, qty_balance, reorder_threshold, product_name, sku_id")
    .eq("id", id)
    .maybeSingle();

  if (fetchError) {
    return { ok: false, error: fetchError.message };
  }
  if (!existing) {
    return { ok: false, error: "Ingredient not found." };
  }

  const qtyIn = body.qtyIn ?? Number(existing.qty_in);
  const qtyOut = body.qtyOut ?? Number(existing.qty_out);
  const qtyBalance = body.qtyBalance ?? Number(existing.qty_balance);
  const productName = body.productName?.trim() ?? existing.product_name;
  const skuId =
    body.skuId !== undefined ? (body.skuId?.trim() || null) : existing.sku_id;

  const stockLevel = computeStockLevel(
    qtyBalance,
    qtyIn,
    existing.reorder_threshold != null ? Number(existing.reorder_threshold) : null,
  );

  const { error: updateError } = await supabase
    .from("ingredients")
    .update({
      product_name: productName,
      qty_in: qtyIn,
      qty_out: qtyOut,
      qty_balance: qtyBalance,
      quantity_remaining: qtyBalance,
      stock_level: stockLevel,
      sku_id: skuId,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);

  if (updateError) {
    return { ok: false, error: updateError.message };
  }

  return { ok: true };
}
