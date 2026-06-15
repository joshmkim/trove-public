import type { SupabaseClient } from "@supabase/supabase-js";

export type VendorStatus = "my_vendor" | "not_onboarded";
export type VendorContactMethod = "phone" | "email" | "website";
export type OrderCadence = "daily" | "weekly" | "biweekly" | "custom_days";

export interface VendorProductOffer {
  itemId: string;
  productName: string;
  pricePerUnit: number;
  unit: string;
  orderCadence: OrderCadence;
  cadenceDays: number | null;
  nextOrderDate: string | null;
  isPrimary: boolean;
}

export interface VendorRecord {
  id: string;
  name: string;
  status: VendorStatus;
  contactMethod: VendorContactMethod;
  contactValue: string;
  reliabilityScore: number;
  leadTimeDays: number;
  responseTimeHours: number;
  advanceOrderDays: number;
  products: VendorProductOffer[];
}

type VendorRow = {
  id: string;
  name: string;
  vendor_status: VendorStatus;
  contact_method: VendorContactMethod;
  contact_value: string;
  reliability_score: number;
  lead_time_days: number;
  response_time_hours: number;
  advance_order_days: number;
};

type VendorProductRow = {
  vendor_id: string;
  item_id: string;
  price_per_unit: number | null;
  unit: string | null;
  order_cadence: OrderCadence;
  cadence_days: number | null;
  next_order_date: string | null;
  is_primary: boolean;
};

type ItemRow = {
  id: string;
  product_name: string;
};

export function normalizeProductName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

export function cadenceLabel(cadence: OrderCadence, cadenceDays: number | null): string {
  if (cadence === "custom_days") {
    return cadenceDays ? `Every ${cadenceDays} days` : "Custom cadence";
  }
  if (cadence === "daily") return "Daily";
  if (cadence === "weekly") return "Weekly";
  return "Biweekly";
}

/**
 * Day-of-week pill labels in display order (Mon → Sun).
 * Indexes line up with `weekdayHighlights()` so a `true` at position N means
 * the pill at `WEEKDAY_PILLS[N]` is highlighted.
 */
export const WEEKDAY_PILLS = ["M", "T", "W", "Th", "F", "St", "Sn"] as const;

/**
 * Convert a JS `Date.getDay()` (Sun = 0) to a Mon-first 0..6 index used by the
 * order-day pills.
 */
function jsDayToMonFirst(jsDay: number): number {
  return (jsDay + 6) % 7;
}

/**
 * Highlighted weekdays for a vendor's order pills, derived from each product's
 * `nextOrderDate` and cadence. Daily cadence highlights every weekday; weekly /
 * biweekly highlight just the day-of-week of `nextOrderDate`; `custom_days`
 * highlights every Nth day starting at `nextOrderDate` for cadences shorter
 * than a week. Returns a length-7 boolean array aligned with `WEEKDAY_PILLS`.
 */
export function weekdayHighlights(v: VendorRecord): boolean[] {
  const out = [false, false, false, false, false, false, false];
  for (const p of v.products) {
    if (p.orderCadence === "daily") {
      return [true, true, true, true, true, true, true];
    }
    if (!p.nextOrderDate) continue;
    const d = new Date(p.nextOrderDate + "T12:00:00");
    if (Number.isNaN(d.getTime())) continue;
    const start = jsDayToMonFirst(d.getDay());
    if (p.orderCadence === "custom_days" && p.cadenceDays && p.cadenceDays > 0 && p.cadenceDays < 7) {
      for (let i = 0; i < 7; i += p.cadenceDays) {
        out[(start + i) % 7] = true;
      }
    } else {
      out[start] = true;
    }
  }
  return out;
}

/** Earliest `next_order_date` across a vendor's products (ISO `YYYY-MM-DD`); null if none set. */
export function earliestNextOrderDate(v: VendorRecord): string | null {
  let min: string | null = null;
  for (const p of v.products) {
    if (!p.nextOrderDate) continue;
    if (min === null || p.nextOrderDate < min) min = p.nextOrderDate;
  }
  return min;
}

/** Sort soonest order deadline first; vendors with no dates last; tie-break by name. */
export function compareVendorsByUrgency(a: VendorRecord, b: VendorRecord): number {
  const ka = earliestNextOrderDate(a);
  const kb = earliestNextOrderDate(b);
  if (ka === null && kb === null) return a.name.localeCompare(b.name);
  if (ka === null) return 1;
  if (kb === null) return -1;
  const c = ka.localeCompare(kb);
  if (c !== 0) return c;
  return a.name.localeCompare(b.name);
}

/** One line in Suggested Restock (projected purchase units + UI state). */
export interface RestockLineSnapshot {
  itemId: string;
  productName: string;
  projectedQty: number;
  displayUnit: string;
  checkbox: "checked" | "muted";
  pricePerUnit: number;
  invoiceUnit: string;
}

type ItemInventoryRow = {
  id: string;
  product_name: string;
  quantity_remaining: number;
  reorder_threshold: number | null;
  purchase_unit: string | null;
  purchase_unit_size: number | null;
};

/** Plural label for purchase units (e.g. 3 → "bags"). */
export function formatPurchaseUnitLabel(qty: number, purchaseUnit: string | null): string {
  const raw = (purchaseUnit ?? "unit").trim().toLowerCase();
  if (qty === 1) return raw || "unit";
  const plural: Record<string, string> = {
    box: "boxes",
    bag: "bags",
    case: "cases",
    bottle: "bottles",
    carton: "cartons",
    drum: "drums",
    pail: "pails",
    unit: "units",
  };
  if (plural[raw]) return plural[raw];
  if (raw.endsWith("s")) return raw;
  return `${raw}s`;
}

/**
 * Fraction of a purchase unit above which a shortfall rounds up.
 * 0.5 means: 58.03 cartons → 58, 58.50 → 59, 58.80 → 59.
 * Tune this value to control how aggressively we over-order.
 */
export const ORDER_ROUNDING_THRESHOLD = 0.5;

/**
 * Convert a raw-unit shortfall to whole purchase units using a configurable
 * rounding threshold instead of always ceiling.
 */
function shortfallToUnits(shortfall: number, packSize: number, threshold: number): number {
  if (packSize <= 0) return Math.ceil(shortfall);
  const exact = shortfall / packSize;
  const whole = Math.floor(exact);
  return exact - whole >= threshold ? whole + 1 : whole;
}

/**
 * How many purchase units (bags, boxes, cartons, …) to order to bring inventory
 * up toward a par band above reorder threshold.
 * Uses `items.quantity_remaining` in the same raw unit as thresholds.
 * Pass `roundingThreshold` to override ORDER_ROUNDING_THRESHOLD per call.
 */
export function computeProjectedPurchaseUnits(params: {
  quantityRemaining: number;
  reorderThreshold: number | null;
  purchaseUnitSize: number | null;
  isPrimaryOffer: boolean;
  roundingThreshold?: number;
}): number {
  const pack =
    params.purchaseUnitSize != null && params.purchaseUnitSize > 0
      ? Number(params.purchaseUnitSize)
      : 1;
  const threshold = Number(params.reorderThreshold ?? 0);
  const remaining = Number(params.quantityRemaining);
  const rounding = params.roundingThreshold ?? ORDER_ROUNDING_THRESHOLD;
  const target = Math.max(
    threshold > 0 ? threshold * 2.5 : pack * 3,
    pack * (params.isPrimaryOffer ? 4 : 2),
  );
  const shortfall = Math.max(0, target - remaining);
  let units = shortfallToUnits(shortfall, pack, rounding);
  if (units === 0 && params.isPrimaryOffer) units = 1;
  return Math.min(units, 999);
}

export async function fetchRestockPageDataForVendorName(
  supabase: SupabaseClient,
  vendorName: string,
): Promise<{
  focusVendorId: string;
  focusVendorName: string;
  lines: RestockLineSnapshot[];
  allVendors: VendorRecord[];
} | null> {
  const allVendors = await fetchVendorsWithProducts(supabase);
  const focus = allVendors.find((v) => v.name === vendorName);
  if (!focus || focus.products.length === 0) return null;

  const itemIds = focus.products.map((p) => p.itemId);
  const { data: itemRows, error: itemError } = await supabase
    .from("ingredients")
    .select("id, product_name, quantity_remaining, reorder_threshold, purchase_unit, purchase_unit_size")
    .in("id", itemIds);

  if (itemError || !itemRows) {
    throw new Error(itemError?.message ?? "Failed to load ingredient inventory for restock");
  }

  const invById = new Map((itemRows as ItemInventoryRow[]).map((r) => [r.id, r]));

  const sortedOffers = focus.products.slice().sort((a, b) => {
    if (a.isPrimary !== b.isPrimary) return a.isPrimary ? -1 : 1;
    return a.productName.localeCompare(b.productName);
  });

  const lines: RestockLineSnapshot[] = sortedOffers.map((offer) => {
    const inv = invById.get(offer.itemId);
    const productName = inv?.product_name ?? offer.productName;
    const projectedQty = computeProjectedPurchaseUnits({
      quantityRemaining: inv != null ? Number(inv.quantity_remaining) : 0,
      reorderThreshold: inv?.reorder_threshold ?? null,
      purchaseUnitSize: inv?.purchase_unit_size ?? null,
      isPrimaryOffer: offer.isPrimary,
    });
    const displayUnit = formatPurchaseUnitLabel(projectedQty, inv?.purchase_unit ?? offer.unit);
    const checkbox: "checked" | "muted" = projectedQty > 0 ? "checked" : "muted";
    return {
      itemId: offer.itemId,
      productName,
      projectedQty,
      displayUnit,
      checkbox,
      pricePerUnit: offer.pricePerUnit,
      invoiceUnit: offer.unit,
    };
  });

  return {
    focusVendorId: focus.id,
    focusVendorName: focus.name,
    lines,
    allVendors,
  };
}

export async function fetchVendorsWithProducts(supabase: SupabaseClient): Promise<VendorRecord[]> {
  const { data: vendorRows, error: vendorsError } = await supabase
    .from("vendors")
    .select(
      "id, name, vendor_status, contact_method, contact_value, reliability_score, lead_time_days, response_time_hours, advance_order_days",
    )
    .order("name", { ascending: true });

  if (vendorsError || !vendorRows) {
    throw new Error(vendorsError?.message ?? "Failed to load vendors");
  }

  const ids = (vendorRows as VendorRow[]).map((v) => v.id);
  if (ids.length === 0) return [];

  const { data: vpRows, error: vpError } = await supabase
    .from("vendor_products")
    .select(
      "vendor_id, item_id, price_per_unit, unit, order_cadence, cadence_days, next_order_date, is_primary",
    )
    .in("vendor_id", ids);

  if (vpError || !vpRows) {
    throw new Error(vpError?.message ?? "Failed to load vendor products");
  }

  const itemIds = Array.from(new Set((vpRows as VendorProductRow[]).map((r) => r.item_id)));
  const itemNameById = new Map<string, string>();

  if (itemIds.length > 0) {
    const { data: itemRows, error: itemError } = await supabase
      .from("ingredients")
      .select("id, product_name")
      .in("id", itemIds);

    if (itemError || !itemRows) {
      throw new Error(itemError?.message ?? "Failed to load ingredient names");
    }
    (itemRows as ItemRow[]).forEach((item) => itemNameById.set(item.id, item.product_name));
  }

  const offersByVendor = new Map<string, VendorProductOffer[]>();
  (vpRows as VendorProductRow[]).forEach((row) => {
    const next = offersByVendor.get(row.vendor_id) ?? [];
    next.push({
      itemId: row.item_id,
      productName: itemNameById.get(row.item_id) ?? "Unknown item",
      pricePerUnit: row.price_per_unit ?? 0,
      unit: row.unit ?? "unit",
      orderCadence: row.order_cadence,
      cadenceDays: row.cadence_days,
      nextOrderDate: row.next_order_date,
      isPrimary: row.is_primary,
    });
    offersByVendor.set(row.vendor_id, next);
  });

  return (vendorRows as VendorRow[]).map((v) => ({
    id: v.id,
    name: v.name,
    status: v.vendor_status,
    contactMethod: v.contact_method,
    contactValue: v.contact_value,
    reliabilityScore: v.reliability_score,
    leadTimeDays: v.lead_time_days,
    responseTimeHours: v.response_time_hours,
    advanceOrderDays: v.advance_order_days,
    products: offersByVendor.get(v.id) ?? [],
  }));
}
