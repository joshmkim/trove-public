import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fetchRecentOrders } from "@/lib/clover";

// April 22 4:33 PM PDT (UTC-7) = April 22 23:33 UTC
const DEFAULT_SINCE_MS = new Date("2026-04-22T23:33:00.000Z").getTime();

// Snapshot quantities (fl oz) at DEFAULT_SINCE_MS — the physical count baseline.
// new_value = max(0, SNAPSHOT - total_sold_since_snapshot)
// Idempotent: re-running always produces the same result.
const MILK_SNAPSHOT: Record<string, number> = {
  "Whole Milk":  2432, // 19 gallons × 128 fl oz
  "Oat Milk":    1856, // 58 cartons × 32 fl oz
  "Almond Milk":  672, // 21 cartons × 32 fl oz
};


interface ProductRow {
  id: string;
  name: string;
  recipe_id: string | null;
}

interface RecipeLineRow {
  recipe_id: string;
  ingredient_id: string;
  quantity: number;
  quantity_hot: number | null;
  quantity_cold: number | null;
}

function tempFromMods(mods: string[]): "hot" | "cold" | null {
  for (const m of mods) {
    if (m === "hot") return "hot";
    if (m === "cold" || m === "iced") return "cold";
  }
  return null;
}

function pickQty(line: { quantity: number; quantity_hot: number | null; quantity_cold: number | null }, temp: "hot" | "cold" | null): number {
  if (temp === "hot"  && line.quantity_hot  != null) return Number(line.quantity_hot);
  if (temp === "cold" && line.quantity_cold != null) return Number(line.quantity_cold);
  return Number(line.quantity);
}

interface ModifierRow {
  clover_modifier: string;
  ingredient_id: string;
  replaces_ingredient_id: string | null;
}

interface IngredientRow {
  id: string;
  product_name: string;
  reorder_threshold: number | null;
}

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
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

export async function POST(req: Request) {
  const { searchParams } = new URL(req.url);
  const sinceMs = searchParams.get("since")
    ? Number(searchParams.get("since"))
    : DEFAULT_SINCE_MS;
  const until = new Date().toISOString();

  const supabase = getSupabase();

  // ── 1. Fetch orders directly from Clover API ──────────────────────────────

  let cloverOrders;
  try {
    cloverOrders = await fetchRecentOrders(sinceMs);
  } catch (err) {
    return NextResponse.json({ error: `Clover API error: ${String(err)}` }, { status: 502 });
  }

  // ── 2. Load milk ingredients (Whole / Oat / Almond) ──────────────────────

  const milkNames = Object.keys(MILK_SNAPSHOT);
  const { data: milkIngredients, error: milkErr } = await supabase
    .from("ingredients")
    .select("id, product_name, reorder_threshold")
    .in("product_name", milkNames);

  if (milkErr) return NextResponse.json({ error: milkErr.message }, { status: 500 });
  if (!milkIngredients?.length) {
    return NextResponse.json(
      { error: "Milk ingredients not found — run migration 016 first." },
      { status: 400 },
    );
  }

  const ingredientById   = new Map<string, IngredientRow>();
  const ingredientByName = new Map<string, IngredientRow>();
  for (const row of milkIngredients as IngredientRow[]) {
    ingredientById.set(row.id, row);
    ingredientByName.set(row.product_name, row);
  }
  const milkIds = new Set(ingredientById.keys());
  const wholeMilkId = ingredientByName.get("Whole Milk")?.id;
  if (!wholeMilkId) {
    return NextResponse.json({ error: "Whole Milk ingredient missing." }, { status: 400 });
  }

  // ── 3. Load products + their recipe lines that consume milk ──────────────

  const { data: productRows, error: productErr } = await supabase
    .from("products")
    .select("id, name, recipe_id");
  if (productErr) return NextResponse.json({ error: productErr.message }, { status: 500 });
  const products = (productRows ?? []) as ProductRow[];
  const productByName = new Map(products.map((p) => [p.name, p]));
  const recipeIds = products.map((p) => p.recipe_id).filter((id): id is string => !!id);

  const { data: lineRows, error: lineErr } = await supabase
    .from("recipe_ingredients")
    .select("recipe_id, ingredient_id, quantity, quantity_hot, quantity_cold")
    .in("recipe_id", recipeIds.length > 0 ? recipeIds : ["00000000-0000-0000-0000-000000000000"]);

  if (lineErr) return NextResponse.json({ error: lineErr.message }, { status: 500 });
  const recipeMilkLines = new Map<string, RecipeLineRow>();
  for (const line of (lineRows ?? []) as RecipeLineRow[]) {
    if (milkIds.has(line.ingredient_id)) {
      recipeMilkLines.set(line.recipe_id, line);
    }
  }

  // ── 4. Modifier map for Whole → Oat / Almond substitution ────────────────

  const { data: modRows, error: modErr } = await supabase
    .from("modifier_map")
    .select("clover_modifier, ingredient_id, replaces_ingredient_id");
  if (modErr) return NextResponse.json({ error: modErr.message }, { status: 500 });

  const modifierLookup = new Map<string, string>();
  for (const row of (modRows ?? []) as ModifierRow[]) {
    const replaces = row.replaces_ingredient_id ?? "*";
    modifierLookup.set(`${row.clover_modifier.toLowerCase()}|${replaces}`, row.ingredient_id);
  }

  // ── 5. Walk every order and accumulate total milk used per ingredient ────

  const totalUsedById: Record<string, number> = {};
  let ordersWithMilk = 0;
  const seenNames = new Set<string>();

  for (const order of cloverOrders) {
    const lineItems = order.lineItems?.elements ?? [];
    let orderHadMilk = false;

    for (const li of lineItems) {
      const name = String(li.name ?? "").trim();
      seenNames.add(name);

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

      const perDrinkQty = pickQty(recipeLine, tempFromMods(modifiers));
      totalUsedById[resolvedId] = (totalUsedById[resolvedId] ?? 0) + perDrinkQty * qty;
      orderHadMilk = true;
    }

    if (orderHadMilk) ordersWithMilk++;
  }

  // ── 6. SET inventory = max(0, snapshot − total_used) ─────────────────────

  const inventoryResult: Record<string, {
    snapshot: number; totalUsed: number; newQty: number; stockLevel: string;
  }> = {};

  for (const [name, snapshot] of Object.entries(MILK_SNAPSHOT)) {
    const ingredient = ingredientByName.get(name);
    if (!ingredient) continue;

    const used          = totalUsedById[ingredient.id] ?? 0;
    const newQty        = Math.max(0, snapshot - used);
    const threshold     = Number(ingredient.reorder_threshold ?? 0);
    const newStockLevel = newQty < threshold ? "low" : "high";

    const { error: updateError } = await supabase
      .from("ingredients")
      .update({
        quantity_remaining: newQty,
        qty_out:            used,
        qty_balance:        newQty,
        stock_level:        newStockLevel,
        updated_at:         new Date().toISOString(),
      })
      .eq("id", ingredient.id);

    if (updateError) {
      return NextResponse.json(
        { error: `Update failed for "${name}": ${updateError.message}` },
        { status: 500 }
      );
    }

    inventoryResult[name] = { snapshot, totalUsed: used, newQty, stockLevel: newStockLevel };
  }

  // ── 7. Diagnostic ─────────────────────────────────────────────────────────

  const matched             = [...seenNames].filter((n) =>  recipeMilkLines.has(productByName.get(n)?.recipe_id ?? "")).sort();
  const cloverNamesNoRecipe = [...seenNames].filter((n) => {
    const product = productByName.get(n);
    if (!product?.recipe_id) return Boolean(n);
    return !recipeMilkLines.has(product.recipe_id);
  }).sort();

  return NextResponse.json({
    since:          new Date(sinceMs).toISOString(),
    until,
    totalOrders:    cloverOrders.length,
    ordersWithMilk,
    inventory:      inventoryResult,
    diagnostic: {
      matchedProductNames:     matched,
      cloverNamesWithNoRecipe: cloverNamesNoRecipe,
    },
  });
}
