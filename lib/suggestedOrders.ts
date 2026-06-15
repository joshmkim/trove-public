import type { SupabaseClient } from "@supabase/supabase-js";
import {
  computeProjectedPurchaseUnits,
  fetchVendorsWithProducts,
  formatPurchaseUnitLabel,
  type VendorRecord,
} from "@/lib/vendorPortal";
import {
  forecastRowToForecast,
  type DemandForecastRow,
} from "@/lib/types";

export type SuggestedLinePayload = {
  itemId: string;
  productName: string;
  qty: number;
  unitLabel: string;
  pricePerUnit: number;
  invoiceUnit: string;
  quantityRemaining: number;
  reorderThreshold: number;
  isRunningLow: boolean;
  forecast?: {
    recommendedOrder: number;
    predictedDemandPu: number;
    currentStockPu: number;
  };
};

export type SuggestedVendorOrderPayload = {
  vendorId: string;
  vendorName: string;
  contactMethod: "phone" | "email" | "website";
  orderByDate: string | null;
  deliveryByDate: string | null;
  lines: SuggestedLinePayload[];
};

type ItemInventoryRow = {
  id: string;
  product_name: string;
  quantity_remaining: number;
  reorder_threshold: number | null;
  purchase_unit: string | null;
  purchase_unit_size: number | null;
};

function addDays(iso: string, days: number): string {
  const d = new Date(iso + "T12:00:00");
  if (Number.isNaN(d.getTime())) return iso;
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function earliestNextOrderDate(vendor: VendorRecord): string | null {
  let min: string | null = null;
  for (const p of vendor.products) {
    if (!p.nextOrderDate) continue;
    if (min === null || p.nextOrderDate < min) min = p.nextOrderDate;
  }
  return min;
}

function isRunningLow(
  remaining: number,
  threshold: number | null,
  projectedQty: number,
): boolean {
  if (threshold != null && threshold > 0 && remaining < threshold) return true;
  return projectedQty > 0;
}

async function loadLatestForecastsByIngredient(
  supabase: SupabaseClient,
): Promise<Map<string, ReturnType<typeof forecastRowToForecast>>> {
  const { data: latest } = await supabase
    .from("demand_forecasts")
    .select("forecast_date")
    .order("forecast_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!latest?.forecast_date) return new Map();

  const { data: rows } = await supabase
    .from("demand_forecasts")
    .select("*")
    .eq("forecast_date", latest.forecast_date);

  const map = new Map<string, ReturnType<typeof forecastRowToForecast>>();
  for (const row of (rows ?? []) as DemandForecastRow[]) {
    const f = forecastRowToForecast(row);
    map.set(f.ingredientName.trim().toLowerCase(), f);
  }
  return map;
}

export async function buildSuggestedVendorOrders(
  supabase: SupabaseClient,
): Promise<SuggestedVendorOrderPayload[]> {
  const vendors = await fetchVendorsWithProducts(supabase);
  if (vendors.length === 0) return [];

  const allItemIds = Array.from(
    new Set(vendors.flatMap((v) => v.products.map((p) => p.itemId))),
  );

  const invById = new Map<string, ItemInventoryRow>();
  if (allItemIds.length > 0) {
    const { data: itemRows, error } = await supabase
      .from("ingredients")
      .select(
        "id, product_name, quantity_remaining, reorder_threshold, purchase_unit, purchase_unit_size",
      )
      .in("id", allItemIds);

    if (error) throw new Error(error.message);
    (itemRows as ItemInventoryRow[]).forEach((r) => invById.set(r.id, r));
  }

  const forecastsByIngredient = await loadLatestForecastsByIngredient(supabase);

  const orders: SuggestedVendorOrderPayload[] = [];

  for (const vendor of vendors) {
    if (vendor.products.length === 0) continue;

    const orderByDate = earliestNextOrderDate(vendor);
    const deliveryByDate = orderByDate
      ? addDays(orderByDate, vendor.leadTimeDays)
      : null;

    const sortedOffers = vendor.products.slice().sort((a, b) => {
      if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
      return a.productName.localeCompare(b.productName);
    });

    const lines: SuggestedLinePayload[] = [];

    for (const offer of sortedOffers) {
      const inv = invById.get(offer.itemId);
      const productName = inv?.product_name ?? offer.productName;
      const remaining = inv != null ? Number(inv.quantity_remaining) : 0;
      const threshold = inv?.reorder_threshold ?? null;
      const packSize = inv?.purchase_unit_size ?? null;

      const projectedQty = computeProjectedPurchaseUnits({
        quantityRemaining: remaining,
        reorderThreshold: threshold,
        purchaseUnitSize: packSize,
        isPrimaryOffer: offer.isPrimary,
      });

      if (projectedQty <= 0) continue;

      const unitLabel = formatPurchaseUnitLabel(
        projectedQty,
        inv?.purchase_unit ?? offer.unit,
      );

      const forecast = forecastsByIngredient.get(productName.trim().toLowerCase());
      const pack =
        packSize != null && packSize > 0 ? Number(packSize) : 1;

      const line: SuggestedLinePayload = {
        itemId: offer.itemId,
        productName,
        qty: projectedQty,
        unitLabel,
        pricePerUnit: offer.pricePerUnit > 0 ? offer.pricePerUnit : 0,
        invoiceUnit: offer.unit,
        quantityRemaining: remaining,
        reorderThreshold: threshold ?? 0,
        isRunningLow: isRunningLow(remaining, threshold, projectedQty),
      };

      if (forecast && forecast.recommendedOrder > 0) {
        line.forecast = {
          recommendedOrder: forecast.recommendedOrder,
          predictedDemandPu: forecast.predictedDemand / pack,
          currentStockPu: forecast.currentStock / pack,
        };
      }

      lines.push(line);
    }

    if (lines.length > 0) {
      orders.push({
        vendorId: vendor.id,
        vendorName: vendor.name,
        contactMethod: vendor.contactMethod,
        orderByDate,
        deliveryByDate,
        lines,
      });
    }
  }

  return orders.sort((a, b) => a.vendorName.localeCompare(b.vendorName));
}
