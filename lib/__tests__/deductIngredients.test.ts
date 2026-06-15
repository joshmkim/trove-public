import { describe, it, expect } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deductIngredients } from "../deductIngredients";
import type { CloverLineItem } from "../clover";

// ─── Test doubles ────────────────────────────────────────────────────────────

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

interface IngredientRow {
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

interface CapturedUpdate {
  ingredientId: string;
  data: Record<string, unknown>;
}

interface MockTables {
  products: ProductRow[];
  recipe_ingredients: RecipeIngredientRow[];
  ingredients: IngredientRow[];
  modifier_map: ModifierRow[];
}

function createMockSupabase(tables: MockTables) {
  const updates: CapturedUpdate[] = [];

  const filterRows = <T extends Record<string, unknown>>(
    rows: T[],
    column: string,
    values: unknown[],
  ): T[] => rows.filter((r) => values.includes(r[column]));

  const client = {
    from: (table: keyof MockTables | string) => ({
      select: (_cols: string) => ({
        in: (col: string, values: unknown[]) =>
          Promise.resolve({
            data: filterRows(
              tables[table as keyof MockTables] as Record<string, unknown>[],
              col,
              values,
            ),
            error: null,
          }),
        // .select(...).then(...) style — used for modifier_map (no .in())
        then: (resolve: (v: { data: unknown[]; error: null }) => void) =>
          resolve({
            data: tables[table as keyof MockTables] as unknown[],
            error: null,
          }),
      }),
      update: (data: Record<string, unknown>) => ({
        eq: (_col: string, value: string) => {
          updates.push({ ingredientId: value, data });
          return Promise.resolve({ error: null });
        },
      }),
    }),
  } as unknown as SupabaseClient;

  return { client, updates };
}

// ─── Shared fixtures ─────────────────────────────────────────────────────────

const RECIPE_LATTE         = "recipe-latte";
const RECIPE_BANANA_MATCHA = "recipe-banana-matcha";
const RECIPE_CORTADO       = "recipe-cortado";
const RECIPE_SOOSOO        = "recipe-soosoo";

const ID_WHOLE  = "ing-whole";
const ID_OAT    = "ing-oat";
const ID_ALMOND = "ing-almond";

// Mirrors migration 022: one product per Clover name. "Latte" is the only
// product for both hot and iced lattes; the temperature modifier on the
// order disambiguates which quantity to use.
const PRODUCTS: ProductRow[] = [
  { id: "prod-latte",         name: "Latte",         recipe_id: RECIPE_LATTE         },
  { id: "prod-banana-matcha", name: "Banana Matcha", recipe_id: RECIPE_BANANA_MATCHA },
  { id: "prod-cortado",       name: "Cortado",       recipe_id: RECIPE_CORTADO       },
  { id: "prod-soosoo",        name: "SooSoo Latte",  recipe_id: RECIPE_SOOSOO        },
];

// Per-temperature quantities from migration 022. NULL columns fall back to `quantity`.
const RECIPE_LINES: RecipeIngredientRow[] = [
  { recipe_id: RECIPE_LATTE,         ingredient_id: ID_WHOLE, quantity: 7,    quantity_hot: 8, quantity_cold: 7, unit: "fl oz" },
  { recipe_id: RECIPE_BANANA_MATCHA, ingredient_id: ID_WHOLE, quantity: 6,    quantity_hot: 9, quantity_cold: 6, unit: "fl oz" },
  { recipe_id: RECIPE_CORTADO,       ingredient_id: ID_WHOLE, quantity: 4,    quantity_hot: null, quantity_cold: null, unit: "fl oz" },
  { recipe_id: RECIPE_SOOSOO,        ingredient_id: ID_WHOLE, quantity: 4.23, quantity_hot: null, quantity_cold: null, unit: "fl oz" },
];

const INGREDIENTS: IngredientRow[] = [
  { id: ID_WHOLE,  product_name: "Whole Milk",  qty_out: 0, qty_balance: 2432, quantity_remaining: 2432, reorder_threshold: 500, stock_level: "high" },
  { id: ID_OAT,    product_name: "Oat Milk",    qty_out: 0, qty_balance: 1856, quantity_remaining: 1856, reorder_threshold: 400, stock_level: "high" },
  { id: ID_ALMOND, product_name: "Almond Milk", qty_out: 0, qty_balance:  672, quantity_remaining:  672, reorder_threshold: 200, stock_level: "high" },
];

const MODIFIER_MAP: ModifierRow[] = [
  // Clover actually sends "Oatmilk" (one word). "Oat Milk" is left as a
  // legacy alias for any older orders or manual entries.
  { clover_modifier: "Oatmilk",     ingredient_id: ID_OAT,    replaces_ingredient_id: ID_WHOLE },
  { clover_modifier: "Oat Milk",    ingredient_id: ID_OAT,    replaces_ingredient_id: ID_WHOLE },
  { clover_modifier: "Almond Milk", ingredient_id: ID_ALMOND, replaces_ingredient_id: ID_WHOLE },
  { clover_modifier: "Whole Milk",  ingredient_id: ID_WHOLE,  replaces_ingredient_id: ID_WHOLE },
];

function lineItem(
  name: string,
  modifierNames: string[] = [],
  quantity = 1,
): CloverLineItem {
  const item: CloverLineItem & { modifications?: { elements: { id: string; name: string }[] } } = {
    id: "li-1",
    name,
    price: 500,
    quantity,
  };
  if (modifierNames.length) {
    item.modifications = {
      elements: modifierNames.map((n, i) => ({ id: `mod-${i}`, name: n })),
    };
  }
  return item;
}

function buildTables(): MockTables {
  return {
    products: PRODUCTS,
    recipe_ingredients: RECIPE_LINES,
    ingredients: INGREDIENTS,
    modifier_map: MODIFIER_MAP,
  };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("deductIngredients – milk substitution", () => {
  it("hot Latte with Whole Milk → 8 fl oz from Whole Milk", async () => {
    const { client, updates } = createMockSupabase(buildTables());
    const result = await deductIngredients(
      "order-1",
      [lineItem("Latte", ["Hot", "Whole Milk"])],
      client,
    );

    expect(result.deducted).toHaveLength(1);
    expect(result.deducted[0]).toMatchObject({ ingredient: "Whole Milk", amount: 8, unit: "fl oz" });
    expect(updates[0].ingredientId).toBe(ID_WHOLE);
    expect(updates[0].data.qty_out).toBe(8);
  });

  it("iced Latte with Oatmilk (Clover spelling) → 7 fl oz from Oat Milk", async () => {
    const { client, updates } = createMockSupabase(buildTables());
    const result = await deductIngredients(
      "order-2",
      [lineItem("Latte", ["Cold", "Oatmilk"])],
      client,
    );

    expect(result.deducted[0]).toMatchObject({ ingredient: "Oat Milk", amount: 7, unit: "fl oz" });
    expect(updates[0].ingredientId).toBe(ID_OAT);
  });

  it("hot Banana Matcha → 9 fl oz; iced Banana Matcha → 6 fl oz", async () => {
    const hot = createMockSupabase(buildTables());
    const hotResult = await deductIngredients(
      "order-bm-hot",
      [lineItem("Banana Matcha", ["Hot", "Whole Milk"])],
      hot.client,
    );
    expect(hotResult.deducted[0]).toMatchObject({ ingredient: "Whole Milk", amount: 9 });

    const cold = createMockSupabase(buildTables());
    const coldResult = await deductIngredients(
      "order-bm-cold",
      [lineItem("Banana Matcha", ["Cold", "Almond Milk"])],
      cold.client,
    );
    expect(coldResult.deducted[0]).toMatchObject({ ingredient: "Almond Milk", amount: 6 });
  });

  it("Latte with no temperature modifier falls back to default qty (cold = 7 fl oz)", async () => {
    const { client, updates } = createMockSupabase(buildTables());
    const result = await deductIngredients("order-4", [lineItem("Latte")], client);

    expect(result.deducted[0]).toMatchObject({ ingredient: "Whole Milk", amount: 7 });
    expect(updates[0].ingredientId).toBe(ID_WHOLE);
  });

  it("Cortado has no per-temp override → always 4 fl oz regardless of Hot modifier", async () => {
    const { client } = createMockSupabase(buildTables());
    const result = await deductIngredients(
      "order-cortado",
      [lineItem("Cortado", ["Hot", "Whole Milk"])],
      client,
    );
    expect(result.deducted[0]).toMatchObject({ ingredient: "Whole Milk", amount: 4 });
  });

  it("SooSoo Latte iced + Oatmilk → 4.23 fl oz from Oat Milk", async () => {
    const { client, updates } = createMockSupabase(buildTables());
    const result = await deductIngredients(
      "order-3",
      [lineItem("SooSoo Latte", ["Cold", "Oatmilk"])],
      client,
    );
    expect(result.deducted[0]).toMatchObject({ ingredient: "Oat Milk", amount: 4.23 });
    expect(updates[0].ingredientId).toBe(ID_OAT);
  });

  it("multiplies deduction correctly for quantity 3 (hot Latte × 3 = 24 fl oz Oat)", async () => {
    const { client, updates } = createMockSupabase(buildTables());
    const result = await deductIngredients(
      "order-5",
      [lineItem("Latte", ["Hot", "Oatmilk"], 3)],
      client,
    );

    expect(result.deducted[0]).toMatchObject({ ingredient: "Oat Milk", amount: 24 });
    expect(updates[0].data.qty_out).toBe(24);
  });

  it("Almond Milk swap does not touch Oat or Whole", async () => {
    const { client, updates } = createMockSupabase(buildTables());
    await deductIngredients("order-6", [lineItem("Latte", ["Cold", "Almond Milk"])], client);

    expect(updates).toHaveLength(1);
    expect(updates[0].ingredientId).toBe(ID_ALMOND);
    expect(updates[0].data.qty_out).toBe(7); // iced Latte = 7 fl oz
  });

  it("legacy 'Oat Milk' modifier (two words) still works as alias", async () => {
    const { client, updates } = createMockSupabase(buildTables());
    await deductIngredients("order-legacy", [lineItem("Latte", ["Cold", "Oat Milk"])], client);
    expect(updates[0].ingredientId).toBe(ID_OAT);
  });

  it("skips line items whose product has no recipe", async () => {
    const tables = buildTables();
    tables.products.push({ id: "prod-mystery", name: "Mystery Drink", recipe_id: null });
    const { client, updates } = createMockSupabase(tables);
    const result = await deductIngredients("order-7", [lineItem("Mystery Drink")], client);

    expect(result.skipped).toContain("Mystery Drink");
    expect(updates).toHaveLength(0);
  });

  it("skips line items with no matching product row", async () => {
    const { client, updates } = createMockSupabase(buildTables());
    const result = await deductIngredients("order-8", [lineItem("Unknown Item")], client);

    expect(result.skipped).toContain("Unknown Item");
    expect(updates).toHaveLength(0);
  });
});
