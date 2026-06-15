import type { SupabaseClient } from "@supabase/supabase-js";

interface ProductRow {
  id: string;
  name: string;
  recipe_id: string | null;
}

interface RecipeIngredientRow {
  recipe_id: string;
  ingredient_id: string;
  quantity: number;
  quantity_hot: number | null;
  quantity_cold: number | null;
  unit: string;
}

interface ModifierRow {
  clover_modifier: string;
  ingredient_id: string;
  replaces_ingredient_id: string | null;
}

/**
 * Per-sync cache so Clover batch processing does not re-fetch modifier_map
 * (and can batch product / recipe lookups) for every order.
 */
export class DeductionCache {
  readonly modifierLookup = new Map<string, string>();
  readonly productByName = new Map<string, ProductRow>();
  readonly linesByRecipe = new Map<string, RecipeIngredientRow[]>();
  private modifierMapLoaded = false;

  constructor(private readonly supabase: SupabaseClient) {}

  async ensureModifierMap(): Promise<void> {
    if (this.modifierMapLoaded) return;

    const { data: modRows, error: modError } = await this.supabase
      .from("modifier_map")
      .select("clover_modifier, ingredient_id, replaces_ingredient_id");

    if (modError) {
      throw new Error(`modifier_map fetch failed: ${modError.message}`);
    }

    for (const row of (modRows ?? []) as ModifierRow[]) {
      const replaces = row.replaces_ingredient_id ?? "*";
      this.modifierLookup.set(
        `${row.clover_modifier.toLowerCase()}|${replaces}`,
        row.ingredient_id,
      );
    }
    this.modifierMapLoaded = true;
  }

  async ensureProducts(names: string[]): Promise<void> {
    const missing = names.filter((n) => !this.productByName.has(n));
    if (missing.length === 0) return;

    const { data: productRows, error: productError } = await this.supabase
      .from("products")
      .select("id, name, recipe_id")
      .in("name", missing);

    if (productError) {
      throw new Error(`products fetch failed: ${productError.message}`);
    }

    for (const row of (productRows ?? []) as ProductRow[]) {
      this.productByName.set(row.name, row);
    }
  }

  async ensureRecipeLines(recipeIds: string[]): Promise<void> {
    const missing = recipeIds.filter((id) => !this.linesByRecipe.has(id));
    if (missing.length === 0) return;

    const { data: lineRows, error: lineError } = await this.supabase
      .from("recipe_ingredients")
      .select("recipe_id, ingredient_id, quantity, quantity_hot, quantity_cold, unit")
      .in("recipe_id", missing);

    if (lineError) {
      throw new Error(`recipe_ingredients fetch failed: ${lineError.message}`);
    }

    for (const line of (lineRows ?? []) as RecipeIngredientRow[]) {
      const existing = this.linesByRecipe.get(line.recipe_id) ?? [];
      existing.push(line);
      this.linesByRecipe.set(line.recipe_id, existing);
    }

    for (const id of missing) {
      if (!this.linesByRecipe.has(id)) {
        this.linesByRecipe.set(id, []);
      }
    }
  }
}

export async function createDeductionCache(
  supabase: SupabaseClient,
): Promise<DeductionCache> {
  const cache = new DeductionCache(supabase);
  await cache.ensureModifierMap();
  return cache;
}
