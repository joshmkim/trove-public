import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fetchMenuItems } from "@/lib/clover";

// ─── Milk drink classifier ────────────────────────────────────────────────────
// Patterns ordered most-specific → least-specific so "banana matcha cloud"
// matches before "banana matcha" which matches before "matcha".

const MILK_PATTERNS: Array<{ pattern: RegExp; hot: number; iced: number }> = [
  { pattern: /soosoo|soo\s*soo/i,               hot: 4.23, iced: 4.23 },
  { pattern: /nuroong/i,                         hot: 4,    iced: 4    },
  { pattern: /cortado/i,                         hot: 4,    iced: 4    },
  { pattern: /flat\s*white/i,                    hot: 6,    iced: 6    },
  { pattern: /banana\s*matcha\s*cloud/i,         hot: 6,    iced: 6    },
  { pattern: /banana\s*matcha/i,                 hot: 9,    iced: 6    },
  { pattern: /strawberry\s*matcha/i,             hot: 6,    iced: 6    },
  { pattern: /strawberry\s*milk/i,               hot: 6,    iced: 6    },
  { pattern: /hot\s*chocolate|chocolate\s*milk/i, hot: 8,   iced: 8    },
  { pattern: /hojicha/i,                         hot: 8,    iced: 8    },
  { pattern: /matcha/i,                          hot: 7,    iced: 6    },
  { pattern: /vanilla\s*latte/i,                 hot: 8,    iced: 7    },
  { pattern: /cappuccino/i,                      hot: 6,    iced: 6    },
  { pattern: /latte/i,                           hot: 8,    iced: 7    },
];

function classifyMilkDrink(name: string): { amount: number; unit: string } | null {
  const isIced = /\b(iced?|cold)\b/i.test(name);
  for (const { pattern, hot, iced } of MILK_PATTERNS) {
    if (pattern.test(name)) {
      return { amount: isIced ? iced : hot, unit: "fl oz" };
    }
  }
  return null;
}

// ─────────────────────────────────────────────────────────────────────────────

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

export async function POST() {
  const supabase = getSupabase();

  // ── 1. Collect all unique product names from full order history ───────────

  const { data: allOrders, error: ordersError } = await supabase
    .from("clover_processed_orders")
    .select("line_items");

  if (ordersError) {
    return NextResponse.json({ error: ordersError.message }, { status: 500 });
  }

  const historicalNames = new Set<string>();
  for (const order of allOrders ?? []) {
    for (const li of (order.line_items ?? []) as Record<string, unknown>[]) {
      const name = String(li?.name ?? "").trim();
      if (name) historicalNames.add(name);
    }
  }

  // ── 2. Fetch authoritative menu items from Clover API ─────────────────────

  const menuNames = new Set<string>();
  let cloverApiError: string | null = null;

  try {
    const items = await fetchMenuItems();
    for (const item of items) {
      if (item.name?.trim()) menuNames.add(item.name.trim());
    }
  } catch (err) {
    // Non-fatal — we still have historical data
    cloverApiError = String(err);
  }

  // ── 3. Merge into one master name list ────────────────────────────────────

  const allNames = new Set([...historicalNames, ...menuNames]);

  // ── 4. Classify each name as a milk drink ─────────────────────────────────

  const classified: Array<{ product_name: string; amount: number; unit: string }> = [];
  const unclassified: string[] = [];

  for (const name of allNames) {
    const result = classifyMilkDrink(name);
    if (result) {
      classified.push({ product_name: name, ...result });
    } else {
      unclassified.push(name);
    }
  }

  if (classified.length === 0) {
    return NextResponse.json({
      message:      "No milk drinks detected in order history or Clover menu.",
      totalNames:   allNames.size,
      historical:   historicalNames.size,
      fromCloverApi: menuNames.size,
      cloverApiError,
      unclassified: unclassified.sort(),
    });
  }

  // ── 5. Look up Whole Milk ingredient (the recipe-line default) ────────────

  const { data: wholeMilk, error: wholeErr } = await supabase
    .from("ingredients")
    .select("id")
    .eq("product_name", "Whole Milk")
    .maybeSingle();

  if (wholeErr) {
    return NextResponse.json({ error: `ingredients lookup failed: ${wholeErr.message}` }, { status: 500 });
  }
  if (!wholeMilk?.id) {
    return NextResponse.json(
      { error: "Whole Milk ingredient not found — run migration 016 first." },
      { status: 400 },
    );
  }
  const wholeMilkId = wholeMilk.id as string;

  // ── 6. Make sure each milk-drink product exists in `products` ─────────────

  const { error: productsUpsertError } = await supabase
    .from("products")
    .upsert(
      classified.map((c) => ({ name: c.product_name })),
      { onConflict: "name", ignoreDuplicates: true },
    );

  if (productsUpsertError) {
    return NextResponse.json({ error: `products upsert failed: ${productsUpsertError.message}` }, { status: 500 });
  }

  const { data: existingProducts, error: existingErr } = await supabase
    .from("products")
    .select("id, name, recipe_id")
    .in("name", classified.map((c) => c.product_name));

  if (existingErr) {
    return NextResponse.json({ error: `products fetch failed: ${existingErr.message}` }, { status: 500 });
  }

  // ── 7. For products without a recipe, create one and link it ──────────────

  const productsNeedingRecipes = (existingProducts ?? []).filter((p) => !p.recipe_id);
  let recipesCreated = 0;

  for (const product of productsNeedingRecipes) {
    const { data: newRecipe, error: recipeErr } = await supabase
      .from("recipes")
      .insert({ name: product.name as string })
      .select("id")
      .single();

    if (recipeErr || !newRecipe) {
      return NextResponse.json({ error: `recipes insert failed: ${recipeErr?.message}` }, { status: 500 });
    }
    recipesCreated++;

    const { error: linkErr } = await supabase
      .from("products")
      .update({ recipe_id: newRecipe.id })
      .eq("id", product.id);

    if (linkErr) {
      return NextResponse.json({ error: `products link failed: ${linkErr.message}` }, { status: 500 });
    }

    product.recipe_id = newRecipe.id;
  }

  // ── 8. Upsert the Whole Milk recipe line for every classified product ─────

  const productByName = new Map(
    (existingProducts ?? []).map((p) => [p.name as string, p as { id: string; name: string; recipe_id: string }]),
  );

  // Snapshot existing milk lines so we can report new vs updated.
  const recipeIds = [...productByName.values()].map((p) => p.recipe_id);
  const { data: existingLines } = await supabase
    .from("recipe_ingredients")
    .select("recipe_id")
    .in("recipe_id", recipeIds)
    .eq("ingredient_id", wholeMilkId);

  const existingRecipeIdSet = new Set((existingLines ?? []).map((l) => l.recipe_id as string));

  const lineRows = classified
    .map((c) => {
      const product = productByName.get(c.product_name);
      if (!product) return null;
      return {
        recipe_id:     product.recipe_id,
        ingredient_id: wholeMilkId,
        quantity:      c.amount,
        unit:          c.unit,
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  const { error: linesErr } = await supabase
    .from("recipe_ingredients")
    .upsert(lineRows, { onConflict: "recipe_id,ingredient_id" });

  if (linesErr) {
    return NextResponse.json({ error: `recipe_ingredients upsert failed: ${linesErr.message}` }, { status: 500 });
  }

  const created = lineRows.filter((r) => !existingRecipeIdSet.has(r.recipe_id));
  const updated = lineRows.filter((r) =>  existingRecipeIdSet.has(r.recipe_id));

  return NextResponse.json({
    totalNamesScanned: allNames.size,
    fromOrderHistory:  historicalNames.size,
    fromCloverApi:     menuNames.size,
    ...(cloverApiError && { cloverApiError }),
    productsCreated:   classified.length - (existingProducts?.length ?? 0),
    recipesCreated,
    recipesCreatedLines: created.length,
    recipesUpdatedLines: updated.length,
    classified:        classified.sort((a, b) => a.product_name.localeCompare(b.product_name)),
    unclassified:      unclassified.sort(),
  });
}
