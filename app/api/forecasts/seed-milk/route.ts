import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fetchRecentOrders } from "@/lib/clover";

// Look back this many days to compute average daily demand
const LOOKBACK_DAYS = 30;
// Forward forecast window stored in demand_forecasts
const FORECAST_DAYS = 7;
// Safety stock multiplier applied to daily std dev
const SAFETY_FACTOR = 1.5;

const MILK_NAMES = ["Whole Milk", "Oat Milk", "Almond Milk"] as const;

interface ProductRow {
  id: string;
  name: string;
  recipe_id: string | null;
}

interface RecipeLineRow {
  recipe_id: string;
  ingredient_id: string;
  quantity: number;
}

interface ModifierRow {
  clover_modifier: string;
  ingredient_id: string;
  replaces_ingredient_id: string | null;
}

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

function stdDev(values: number[]): number {
  if (values.length < 2) return 0;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((s, v) => s + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function modifierNames(lineItem: Record<string, unknown>): string[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const elements = (lineItem as any).modifications?.elements as
    | Array<{ name?: string }>
    | undefined;
  if (!elements) return [];
  return elements
    .map((m) => String(m?.name ?? "").trim().toLowerCase())
    .filter(Boolean);
}

export async function POST() {
  const supabase = getSupabase();

  // ── 1. Fetch milk ingredients ─────────────────────────────────────────────

  const { data: milkIngredients, error: ingErr } = await supabase
    .from("ingredients")
    .select("id, product_name, quantity_remaining, purchase_unit, purchase_unit_size")
    .in("product_name", [...MILK_NAMES]);

  if (ingErr) return NextResponse.json({ error: ingErr.message }, { status: 500 });
  if (!milkIngredients?.length) {
    return NextResponse.json(
      { error: "Milk ingredients not found — run migration 016 first." },
      { status: 400 }
    );
  }

  const ingredientById   = new Map<string, { name: string; stock: number; purchaseUnit: string | null; size: number }>();
  const ingredientByName = new Map<string, { id: string; name: string; stock: number; purchaseUnit: string | null; size: number }>();
  for (const row of milkIngredients) {
    const entry = {
      id:          row.id as string,
      name:        row.product_name as string,
      stock:       Number(row.quantity_remaining),
      purchaseUnit: (row.purchase_unit as string | null) ?? "carton",
      size:        Number(row.purchase_unit_size) || 1,
    };
    ingredientById.set(entry.id, entry);
    ingredientByName.set(entry.name, entry);
  }
  const milkIds = new Set(ingredientById.keys());

  // ── 2. Fetch products + recipe lines that consume milk ───────────────────

  const { data: productRows, error: productErr } = await supabase
    .from("products")
    .select("id, name, recipe_id");
  if (productErr) return NextResponse.json({ error: productErr.message }, { status: 500 });
  const products = (productRows ?? []) as ProductRow[];
  const productByName = new Map(products.map((p) => [p.name, p]));

  const recipeIds = products.map((p) => p.recipe_id).filter((id): id is string => !!id);
  const { data: lineRows, error: lineErr } = await supabase
    .from("recipe_ingredients")
    .select("recipe_id, ingredient_id, quantity")
    .in("recipe_id", recipeIds.length > 0 ? recipeIds : ["00000000-0000-0000-0000-000000000000"]);
  if (lineErr) return NextResponse.json({ error: lineErr.message }, { status: 500 });

  const recipeMilkLines = new Map<string, { ingredient_id: string; quantity: number }>();
  for (const line of (lineRows ?? []) as RecipeLineRow[]) {
    if (milkIds.has(line.ingredient_id)) {
      recipeMilkLines.set(line.recipe_id, { ingredient_id: line.ingredient_id, quantity: Number(line.quantity) });
    }
  }

  // ── 3. Modifier map ──────────────────────────────────────────────────────

  const { data: modRows, error: modErr } = await supabase
    .from("modifier_map")
    .select("clover_modifier, ingredient_id, replaces_ingredient_id");
  if (modErr) return NextResponse.json({ error: modErr.message }, { status: 500 });

  const modifierLookup = new Map<string, string>();
  for (const row of (modRows ?? []) as ModifierRow[]) {
    const replaces = row.replaces_ingredient_id ?? "*";
    modifierLookup.set(`${row.clover_modifier.toLowerCase()}|${replaces}`, row.ingredient_id);
  }

  // ── 4. Fetch historical orders from Clover API ────────────────────────────

  const sinceMs = Date.now() - LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
  let orders;
  try {
    orders = await fetchRecentOrders(sinceMs);
  } catch (err) {
    return NextResponse.json({ error: `Clover API: ${String(err)}` }, { status: 502 });
  }

  // ── 5. Bucket daily milk usage per ingredient ────────────────────────────
  // Key: "YYYY-MM-DD|<ingredient_id>"

  const dailyUsage = new Map<string, number>();

  for (const order of orders) {
    if (!order.createdTime) continue;
    const day = new Date(order.createdTime).toISOString().slice(0, 10);

    for (const li of order.lineItems?.elements ?? []) {
      const name    = String(li.name ?? "").trim();
      const product = productByName.get(name);
      if (!product?.recipe_id) continue;
      const recipeLine = recipeMilkLines.get(product.recipe_id);
      if (!recipeLine) continue;

      const qty = li.quantity ?? 1;
      let resolvedId = recipeLine.ingredient_id;
      const modifiers = modifierNames(li as unknown as Record<string, unknown>);
      for (const mod of modifiers) {
        const swap =
          modifierLookup.get(`${mod}|${recipeLine.ingredient_id}`) ??
          modifierLookup.get(`${mod}|*`);
        if (swap && milkIds.has(swap)) {
          resolvedId = swap;
          break;
        }
      }

      const key = `${day}|${resolvedId}`;
      dailyUsage.set(key, (dailyUsage.get(key) ?? 0) + recipeLine.quantity * qty);
    }
  }

  // ── 6. Compute per-milk-type stats ────────────────────────────────────────

  const allDays = new Set<string>();
  for (const key of dailyUsage.keys()) {
    allDays.add(key.split("|")[0]);
  }
  const dayCount = Math.max(allDays.size, 1);

  type MilkStats = {
    totalUsed:       number;
    avgDaily:        number;
    stdDevDaily:     number;
    predicted7Day:   number;
    safetyStock:     number;
  };

  const stats = new Map<string, MilkStats>();

  for (const [id] of ingredientById) {
    const dailyValues: number[] = [];
    for (const day of allDays) {
      dailyValues.push(dailyUsage.get(`${day}|${id}`) ?? 0);
    }

    const totalUsed     = dailyValues.reduce((a, b) => a + b, 0);
    const avgDaily      = totalUsed / dayCount;
    const stdDevDaily   = stdDev(dailyValues);
    const predicted7Day = avgDaily * FORECAST_DAYS;
    const safetyStock   = stdDevDaily * SAFETY_FACTOR * Math.sqrt(FORECAST_DAYS);

    stats.set(id, { totalUsed, avgDaily, stdDevDaily, predicted7Day, safetyStock });
  }

  // ── 7. Upsert demand_forecasts ────────────────────────────────────────────

  // Use the same forecast_date as whatever date the ML script last wrote,
  // so milk rows land alongside Matcha Powder / Vanilla Syrup.
  // Falls back to tomorrow if demand_forecasts is empty.
  const { data: latestDateRow } = await supabase
    .from("demand_forecasts")
    .select("forecast_date")
    .order("forecast_date", { ascending: false })
    .limit(1)
    .maybeSingle();

  const forecastDate = latestDateRow?.forecast_date
    ?? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const now = new Date().toISOString();

  const upsertRows = MILK_NAMES.map((milkName) => {
    const ing = ingredientByName.get(milkName);
    if (!ing) return null;
    const s = stats.get(ing.id);
    if (!s) return null;

    const toPU = (flOz: number) => (ing.size > 0 ? flOz / ing.size : flOz);

    const currentStock    = toPU(ing.stock);
    const predictedDemand = toPU(s.predicted7Day);
    const safetyStock     = toPU(s.safetyStock);
    const netNeed         = predictedDemand + safetyStock - currentStock;
    const recommended     = Math.max(0, Math.ceil(netNeed));

    return {
      ingredient_name:  milkName,
      forecast_date:    forecastDate,
      predicted_demand: Math.round(predictedDemand * 100) / 100,
      current_stock:    Math.round(currentStock * 100) / 100,
      safety_stock:     Math.round(safetyStock * 100) / 100,
      recommended_order: recommended,
      unit:              ing.purchaseUnit ?? "carton",
      confidence_score:  dayCount >= 7 ? 0.7 : 0.4,
      created_at:        now,
    };
  }).filter((r): r is NonNullable<typeof r> => r !== null);

  const { error: upsertError } = await supabase
    .from("demand_forecasts")
    .upsert(upsertRows, { onConflict: "ingredient_name,forecast_date" });

  if (upsertError) {
    return NextResponse.json({ error: upsertError.message }, { status: 500 });
  }

  return NextResponse.json({
    forecastDate,
    lookbackDays:    LOOKBACK_DAYS,
    activeDaysFound: dayCount,
    forecasts: upsertRows.map((r) => ({
      ingredient:       r.ingredient_name,
      predicted7Day:    r.predicted_demand,
      currentStock:     r.current_stock,
      safetyStock:      r.safety_stock,
      recommendedOrder: r.recommended_order,
      unit:             r.unit,
    })),
  });
}
