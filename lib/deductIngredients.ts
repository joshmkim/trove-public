import { SupabaseClient } from "@supabase/supabase-js";
import type { CloverLineItem } from "@/lib/clover";
import type { DeductionCache } from "@/lib/deductionCache";

export interface DeductionResult {
  orderId: string;
  /** Clover item names that had no matching product/recipe — skipped gracefully */
  skipped: string[];
  /** Ingredients successfully deducted */
  deducted: Array<{ ingredient: string; amount: number; unit: string }>;
  /** Ingredients that dropped below their reorder threshold */
  lowStockAlerts: string[];
}

interface ProductRow {
  id: string;
  name: string;
  recipe_id: string | null;
}

interface RecipeIngredientRow {
  recipe_id: string;
  ingredient_id: string;
  quantity: number;
  /** Override applied when the order has a "Hot" modifier. NULL = use `quantity`. */
  quantity_hot: number | null;
  /** Override applied when the order has a "Cold" modifier. NULL = use `quantity`. */
  quantity_cold: number | null;
  unit: string;
}

interface IngredientSnapshot {
  id: string;
  product_name: string;
  qty_out: number;
  qty_balance: number;
  quantity_remaining: number;
  reorder_threshold: number | null;
  stock_level: string;
}

interface ModifierRow {
  clover_modifier: string;
  ingredient_id: string;
  replaces_ingredient_id: string | null;
}


/** Lowercase modifier names attached to a Clover line item. */
function lineItemModifierNames(lineItem: CloverLineItem): string[] {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const elements = (lineItem as any).modifications?.elements as
    | Array<{ name?: string }>
    | undefined;
  if (!elements) return [];
  return elements
    .map((m) => String(m?.name ?? "").trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Inspect Clover modifiers for a temperature signal. Clover stores the
 * hot/iced choice as a modifier on the line item (e.g. "Hot", "Cold"),
 * not as a separate product. When neither modifier is present we return
 * `null` and `pickQuantity` falls back to `recipe_ingredients.quantity`.
 */
function lineItemTemperature(modifiers: string[]): "hot" | "cold" | null {
  for (const m of modifiers) {
    if (m === "hot") return "hot";
    if (m === "cold" || m === "iced") return "cold";
  }
  return null;
}

/**
 * Pick the right per-temperature quantity for a recipe line. Falls back to
 * the default `quantity` when the matching override column is NULL or when
 * the order carries no temperature modifier.
 */
function pickQuantity(
  line: RecipeIngredientRow,
  temp: "hot" | "cold" | null,
): number {
  if (temp === "hot" && line.quantity_hot != null) return Number(line.quantity_hot);
  if (temp === "cold" && line.quantity_cold != null) return Number(line.quantity_cold);
  return Number(line.quantity);
}

/**
 * Deducts ingredient quantities for a single Clover order using the
 * products → recipes → recipe_ingredients → ingredients chain, with
 * `modifier_map` resolving Clover modifiers (Whole/Oat/Almond Milk, etc.)
 * to the specific ingredient that should actually be debited.
 */
export async function deductIngredients(
  orderId: string,
  lineItems: CloverLineItem[],
  supabase: SupabaseClient,
  cache?: DeductionCache,
): Promise<DeductionResult> {
  const result: DeductionResult = {
    orderId,
    skipped: [],
    deducted: [],
    lowStockAlerts: [],
  };

  if (lineItems.length === 0) return result;

  const lineItemNames = [...new Set(lineItems.map((li) => li.name))];

  if (cache) {
    await cache.ensureProducts(lineItemNames);
    await cache.ensureModifierMap();
  }

  const productByName = new Map<string, ProductRow>();
  const recipeIds = new Set<string>();
  let linesByRecipe: Map<string, RecipeIngredientRow[]>;
  let modifierLookup: Map<string, string>;

  if (cache) {
    for (const name of lineItemNames) {
      const row = cache.productByName.get(name);
      if (row) {
        productByName.set(row.name, row);
        if (row.recipe_id) recipeIds.add(row.recipe_id);
      }
    }
    if (recipeIds.size > 0) {
      await cache.ensureRecipeLines([...recipeIds]);
    }
    linesByRecipe = cache.linesByRecipe;
    modifierLookup = cache.modifierLookup;
  } else {
    const { data: productRows, error: productError } = await supabase
      .from("products")
      .select("id, name, recipe_id")
      .in("name", lineItemNames);

    if (productError) throw new Error(`products fetch failed: ${productError.message}`);

    for (const row of (productRows ?? []) as ProductRow[]) {
      productByName.set(row.name, row);
      if (row.recipe_id) recipeIds.add(row.recipe_id);
    }

    linesByRecipe = new Map<string, RecipeIngredientRow[]>();
    if (recipeIds.size > 0) {
      const { data: lineRows, error: lineError } = await supabase
        .from("recipe_ingredients")
        .select("recipe_id, ingredient_id, quantity, quantity_hot, quantity_cold, unit")
        .in("recipe_id", [...recipeIds]);

      if (lineError) throw new Error(`recipe_ingredients fetch failed: ${lineError.message}`);
      for (const line of (lineRows ?? []) as RecipeIngredientRow[]) {
        const existing = linesByRecipe.get(line.recipe_id) ?? [];
        existing.push(line);
        linesByRecipe.set(line.recipe_id, existing);
      }
    }

    const { data: modRows, error: modError } = await supabase
      .from("modifier_map")
      .select("clover_modifier, ingredient_id, replaces_ingredient_id");

    if (modError) throw new Error(`modifier_map fetch failed: ${modError.message}`);

    modifierLookup = new Map<string, string>();
    for (const row of (modRows ?? []) as ModifierRow[]) {
      const replaces = row.replaces_ingredient_id ?? "*";
      modifierLookup.set(
        `${row.clover_modifier.toLowerCase()}|${replaces}`,
        row.ingredient_id,
      );
    }
  }

  // 4. Aggregate ingredient usage across line items, applying modifier swaps.
  const usageById = new Map<string, { amount: number; unit: string }>();

  for (const lineItem of lineItems) {
    const product = productByName.get(lineItem.name);
    if (!product || !product.recipe_id) {
      result.skipped.push(lineItem.name);
      continue;
    }
    const lines = linesByRecipe.get(product.recipe_id) ?? [];
    if (lines.length === 0) {
      result.skipped.push(lineItem.name);
      continue;
    }

    const qty = lineItem.quantity ?? 1;
    const modifiers = lineItemModifierNames(lineItem);
    const temp = lineItemTemperature(modifiers);

    for (const line of lines) {
      let resolvedIngredientId = line.ingredient_id;
      for (const mod of modifiers) {
        const swap =
          modifierLookup.get(`${mod}|${line.ingredient_id}`) ??
          modifierLookup.get(`${mod}|*`);
        if (swap) {
          resolvedIngredientId = swap;
          break;
        }
      }

      const usage = pickQuantity(line, temp) * qty;
      const existing = usageById.get(resolvedIngredientId);
      if (existing) {
        existing.amount += usage;
      } else {
        usageById.set(resolvedIngredientId, { amount: usage, unit: line.unit });
      }
    }
  }

  if (usageById.size === 0) return result;

  // 5. Fetch current ingredient snapshots for every ingredient we're debiting.
  const ingredientIds = [...usageById.keys()];
  const { data: ingredientRows, error: ingError } = await supabase
    .from("ingredients")
    .select("id, product_name, qty_out, qty_balance, quantity_remaining, reorder_threshold, stock_level")
    .in("id", ingredientIds);

  if (ingError) throw new Error(`ingredients fetch failed: ${ingError.message}`);

  const ingredientById = new Map<string, IngredientSnapshot>();
  for (const row of (ingredientRows ?? []) as IngredientSnapshot[]) {
    ingredientById.set(row.id, row);
  }

  // 6. Apply updates one ingredient at a time.
  for (const [ingredientId, usage] of usageById) {
    const ingredient = ingredientById.get(ingredientId);
    if (!ingredient) {
      console.warn(`[deductIngredients] No ingredient row for id "${ingredientId}" — skipping`);
      result.skipped.push(ingredientId);
      continue;
    }

    const newQtyOut       = (ingredient.qty_out ?? 0) + usage.amount;
    const newQtyBalance   = Math.max(0, (ingredient.qty_balance ?? 0) - usage.amount);
    const newQtyRemaining = Math.max(0, (ingredient.quantity_remaining ?? 0) - usage.amount);
    const threshold     = ingredient.reorder_threshold;
    const newStockLevel =
      threshold != null && threshold > 0 && newQtyRemaining < threshold
        ? "low"
        : "high";

    const { error: updateError } = await supabase
      .from("ingredients")
      .update({
        qty_out:            newQtyOut,
        qty_balance:        newQtyBalance,
        quantity_remaining: newQtyRemaining,
        stock_level:        newStockLevel,
        updated_at:         new Date().toISOString(),
      })
      .eq("id", ingredient.id);

    if (updateError) {
      throw new Error(`ingredients update failed for "${ingredient.product_name}": ${updateError.message}`);
    }

    result.deducted.push({
      ingredient: ingredient.product_name,
      amount:     usage.amount,
      unit:       usage.unit,
    });

    if (newStockLevel === "low" && ingredient.stock_level !== "low") {
      result.lowStockAlerts.push(ingredient.product_name);
    }
  }

  return result;
}
