// ─── Inventory ───────────────────────────────────────────────────────────────

/** Shape used throughout the UI (camelCase). */
export interface InventoryItem {
  id: string;
  productName: string;
  quantityRemaining: number;
  stockLevel: "Low" | "Okay" | "High";
  qtyIn: number;
  qtyOut: number;
  qtyBalance: number;
  skuId: string;
  imageUrl?: string | null;
  unit: string | null;
  purchaseUnit: string | null;
  purchaseUnitSize: number | null;
  /** Derived: qtyBalance / qtyIn * 100, clamped 0–100 */
  stockPercent: number;
}

/** Raw row returned by Supabase for the `ingredients` table. */
export interface IngredientRow {
  id: string;
  product_name: string;
  quantity_remaining: number;
  stock_level: "low" | "high";
  qty_in: number;
  qty_out: number;
  qty_balance: number;
  sku_id: string | null;
  image_url: string | null;
  // ML / ordering columns (added in migration 006)
  unit: string | null;
  purchase_unit: string | null;
  purchase_unit_size: number | null;
  reorder_threshold: number | null;
  created_at: string;
  updated_at: string;
}

/** @deprecated Use `IngredientRow` instead. Kept as an alias for now. */
export type ItemRow = IngredientRow;

export function ingredientRowToInventoryItem(row: IngredientRow): InventoryItem {
  const stockPercent =
    row.qty_in > 0 ? Math.round((row.qty_balance / row.qty_in) * 100) : 0;
  return {
    id: row.id,
    productName: row.product_name,
    quantityRemaining: row.quantity_remaining,
    stockLevel:
      stockPercent < 25 ? "Low" : stockPercent < 75 ? "Okay" : "High",
    qtyIn: row.qty_in,
    qtyOut: row.qty_out,
    qtyBalance: row.qty_balance,
    skuId: row.sku_id ?? "",
    imageUrl: row.image_url,
    unit: row.unit,
    purchaseUnit: row.purchase_unit,
    purchaseUnitSize: row.purchase_unit_size,
    stockPercent: Math.min(100, Math.max(0, stockPercent)),
  };
}

/** @deprecated Use `ingredientRowToInventoryItem` instead. Kept as an alias for now. */
export const itemRowToInventoryItem = ingredientRowToInventoryItem;

// ─── Recipes & Products ──────────────────────────────────────────────────────

/** A Clover line-item / sellable product. Many products can share one recipe. */
export interface ProductRow {
  id: string;
  name: string;
  recipe_id: string | null;
  active: boolean;
  created_at: string;
  updated_at: string;
}

/** Recipe header. The actual ingredient lines live in `recipe_ingredients`. */
export interface RecipeRow {
  id: string;
  name: string;
  notes: string | null;
  yield_quantity: number;
  yield_unit: string;
  created_at: string;
  updated_at: string;
}

/** One BOM line: how much of an ingredient a recipe consumes per yield. */
export interface RecipeIngredientRow {
  recipe_id: string;
  ingredient_id: string;
  quantity: number;
  unit: string;
  created_at: string;
}

/**
 * Maps a Clover modifier name to an ingredient. When `replaces_ingredient_id`
 * is set, the modifier only swaps in on recipe lines that originally use that
 * "default" ingredient (e.g. an "Oat Milk" modifier swaps Whole Milk → Oat Milk
 * but leaves Heavy Cream alone).
 */
export interface ModifierMapRow {
  id: string;
  clover_modifier: string;
  ingredient_id: string;
  replaces_ingredient_id: string | null;
  created_at: string;
}

// ─── Invoice Parsing ─────────────────────────────────────────────────────────

export interface ParsedInvoiceItem {
  productName: string;
  qtyIn: number;
  skuId: string;
  unitPrice?: number;
  lineTotal?: number;
}

export interface EditableInvoiceItem {
  id: number;
  productName: string;
  qtyIn: string;
  skuId: string;
  unitPrice: string;
  lineTotal: string;
}

// ─── Orders ──────────────────────────────────────────────────────────────────

export interface Order {
  id: string;
  customer: string;
  orderSource: string;
  type: string;
  items: string; // badge label — "—" when loaded from DB (requires separate join)
  channel: string;
  location: string;
  orderDate: string; // formatted for display
  deliveryBy: string | null;
  totalVendors: number;
  status: "pending" | "accepted" | "completed" | "cancelled";
}

/** Raw row returned by Supabase for the `orders` table. */
export interface OrderRow {
  id: string;
  customer: string;
  order_source: string;
  type: string;
  channel: string;
  location: string;
  order_date: string;
  delivery_by: string | null;
  total_vendors: number;
  notes: string | null;
  status: "pending" | "accepted" | "completed" | "cancelled";
  payment_status: string | null;
  created_at: string;
}

// ─── Purchase Orders (orders + order_items join) ─────────────────────────────

export interface PurchaseOrderItem {
  id: string;
  itemName: string;
  quantity: number;
  unit: string;
  vendorId: string | null;
  vendorName: string | null;
  vendorPhone: string | null;
  smsSent: boolean;
  smsSentAt: string | null;
  outreachChannel: string | null;
  outreachStatus: string | null;
}

export interface PurchaseOrder {
  id: string;
  status: "pending" | "accepted" | "completed" | "cancelled";
  deliveryBy: string | null;
  totalVendors: number;
  notes: string | null;
  orderDate: string;
  createdAt: string;
  items: PurchaseOrderItem[];
}

/** Raw order_items row as returned by Supabase. */
export interface PurchaseOrderItemRow {
  id: string;
  order_id: string;
  item_name: string;
  quantity: number;
  unit: string;
  vendor_id: string | null;
  vendor_name: string | null;
  vendor_phone: string | null;
  sms_sent: boolean;
  sms_sent_at: string | null;
  outreach_channel: string | null;
  outreach_status: string | null;
  created_at: string;
}

/** Raw orders row with nested order_items (select "*, order_items(*)"). */
export interface PurchaseOrderRow {
  id: string;
  status: "pending" | "accepted" | "completed" | "cancelled";
  delivery_by: string | null;
  total_vendors: number;
  notes: string | null;
  payment_status: string | null;
  order_date: string;
  created_at: string;
  updated_at: string;
  order_items: PurchaseOrderItemRow[];
}

export function orderRowToPurchaseOrder(row: PurchaseOrderRow): PurchaseOrder {
  return {
    id: row.id,
    status: row.status,
    deliveryBy: row.delivery_by,
    totalVendors: row.total_vendors,
    notes: row.notes,
    orderDate: row.order_date,
    createdAt: row.created_at,
    items: (row.order_items ?? []).map((i) => ({
      id: i.id,
      itemName: i.item_name,
      quantity: i.quantity,
      unit: i.unit,
      vendorId: i.vendor_id,
      vendorName: i.vendor_name,
      vendorPhone: i.vendor_phone,
      smsSent: i.sms_sent,
      smsSentAt: i.sms_sent_at,
      outreachChannel: i.outreach_channel ?? null,
      outreachStatus: i.outreach_status ?? null,
    })),
  };
}

// ─── Demand Forecasts ────────────────────────────────────────────────────────

export interface DemandForecast {
  id: string;
  ingredientName: string;
  forecastDate: string;
  predictedDemand: number;
  currentStock: number;
  safetyStock: number;
  recommendedOrder: number;
  unit: string;
  confidenceScore: number | null;
}

export interface DemandForecastRow {
  id: string;
  ingredient_name: string;
  forecast_date: string;
  predicted_demand: number;
  current_stock: number | null;
  safety_stock: number | null;
  recommended_order: number | null;
  unit: string;
  confidence_score: number | null;
  created_at: string;
}

export function forecastRowToForecast(row: DemandForecastRow): DemandForecast {
  return {
    id: row.id,
    ingredientName: row.ingredient_name,
    forecastDate: row.forecast_date,
    predictedDemand: row.predicted_demand,
    currentStock: row.current_stock ?? 0,
    safetyStock: row.safety_stock ?? 0,
    recommendedOrder: row.recommended_order ?? 0,
    unit: row.unit,
    confidenceScore: row.confidence_score,
  };
}

export function formatUnitLabel(unit: string, quantity: number): string {
  const normalized = (unit || "unit").trim().toLowerCase();
  const isSingular = Math.abs(quantity) === 1;

  if (isSingular) return normalized;

  const irregular: Record<string, string> = {
    loaf: "loaves",
    box: "boxes",
  };

  if (irregular[normalized]) return irregular[normalized];
  if (normalized.endsWith("s")) return normalized;
  return `${normalized}s`;
}

export function forecastStatus(
  forecast: DemandForecast
): "critical" | "tight" | "ok" {
  const remaining = forecast.currentStock - forecast.predictedDemand;
  if (remaining < 0) return "critical";
  if (remaining < forecast.safetyStock) return "tight";
  return "ok";
}

// ─── Clover POS ──────────────────────────────────────────────────────────────

export interface CloverLineItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
}

export interface CloverOrder {
  id: string;
  state?: string;
  createdTime?: number;
  modifiedTime?: number;
  lineItems?: { elements: CloverLineItem[] };
}

export interface CloverProcessedOrderRow {
  clover_order_id: string;
  merchant_id: string;
  processed_at: string;
  line_item_count: number;
}

export interface CloverSyncStateRow {
  id: number;
  last_synced_at: string | null;
}

// ─── Ingredient Deduction ────────────────────────────────────────────────────

export interface DeductionResult {
  orderId: string;
  skipped: string[];
  deducted: Array<{ ingredient: string; amount: number; unit: string }>;
  lowStockAlerts: string[];
}

// ─────────────────────────────────────────────────────────────────────────────

// ─── Browser Agent ────────────────────────────────────────────────────────────

export interface AgentStep {
  index: number;
  action: "navigate" | "click" | "fill_field" | "submit_form" | "scroll" | "extract_text" | "screenshot" | "wait";
  description: string;
  params: Record<string, unknown>;
}

export interface ExecutionLogEntry {
  stepIndex: number;
  action: string;
  description: string;
  status: "running" | "success" | "failed" | "skipped";
  screenshotBase64?: string;
  timestamp: string;
  error?: string;
}

export type AgentSessionStatus =
  | "planning"
  | "awaiting_approval"
  | "executing"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled";

export interface AgentSessionRow {
  id: string;
  order_id: string;
  vendor_id: string;
  order_item_ids: string[];
  status: AgentSessionStatus;
  plan: AgentStep[] | null;
  execution_log: ExecutionLogEntry[];
  error_message: string | null;
  confirmation_number: string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentSession {
  id: string;
  orderId: string;
  vendorId: string;
  orderItemIds: string[];
  status: AgentSessionStatus;
  plan: AgentStep[] | null;
  executionLog: ExecutionLogEntry[];
  errorMessage: string | null;
  confirmationNumber: string | null;
  createdAt: string;
}

export function agentSessionRowToSession(row: AgentSessionRow): AgentSession {
  return {
    id: row.id,
    orderId: row.order_id,
    vendorId: row.vendor_id,
    orderItemIds: row.order_item_ids,
    status: row.status,
    plan: row.plan,
    executionLog: row.execution_log,
    errorMessage: row.error_message,
    confirmationNumber: row.confirmation_number,
    createdAt: row.created_at,
  };
}

// ─────────────────────────────────────────────────────────────────────────────

export function orderRowToOrder(row: OrderRow): Order {
  const date = row.order_date
    ? new Date(row.order_date).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "—";
  return {
    id: row.id,
    customer: row.customer,
    orderSource: row.order_source,
    type: row.type,
    items: "—",
    channel: row.channel,
    location: row.location,
    orderDate: date,
    deliveryBy: row.delivery_by,
    totalVendors: row.total_vendors,
    status: row.status,
  };
}
