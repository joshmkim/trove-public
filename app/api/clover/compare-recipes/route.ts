import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { fetchMenuItems } from "@/lib/clover";

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

interface ProductRow {
  id: string;
  name: string;
  recipe_id: string | null;
}

interface RecipeLineWithIngredient {
  recipe_id: string;
  quantity: number;
  unit: string;
  ingredients: { product_name: string } | null;
}

export async function GET() {
  const supabase = getSupabase();

  const [cloverItems, productsResp, linesResp] = await Promise.all([
    fetchMenuItems(),
    supabase.from("products").select("id, name, recipe_id"),
    // Embed the ingredient name via PostgREST FK join.
    supabase
      .from("recipe_ingredients")
      .select("recipe_id, quantity, unit, ingredients ( product_name )"),
  ]);

  if (productsResp.error) {
    return NextResponse.json({ error: productsResp.error.message }, { status: 500 });
  }
  if (linesResp.error) {
    return NextResponse.json({ error: linesResp.error.message }, { status: 500 });
  }

  const products = (productsResp.data ?? []) as ProductRow[];
  const lines    = (linesResp.data ?? []) as unknown as RecipeLineWithIngredient[];

  const cloverNames     = new Set(cloverItems.map((i) => i.name));
  const productByName   = new Map(products.map((p) => [p.name, p]));

  // Group recipe lines by recipe_id for easy lookup.
  const linesByRecipe = new Map<string, Array<{ ingredient: string; qty: number; unit: string }>>();
  for (const line of lines) {
    const ingredientName = line.ingredients?.product_name;
    if (!ingredientName) continue;
    const existing = linesByRecipe.get(line.recipe_id) ?? [];
    existing.push({ ingredient: ingredientName, qty: Number(line.quantity), unit: line.unit });
    linesByRecipe.set(line.recipe_id, existing);
  }

  // Clover items that have a product + at least one recipe line.
  const matched: Array<{ name: string; recipes: Array<{ ingredient: string; qty: number; unit: string }> }> = [];
  for (const item of cloverItems) {
    const product = productByName.get(item.name);
    if (!product?.recipe_id) continue;
    const recipeLines = linesByRecipe.get(product.recipe_id) ?? [];
    if (recipeLines.length === 0) continue;
    matched.push({ name: item.name, recipes: recipeLines });
  }
  matched.sort((a, b) => a.name.localeCompare(b.name));

  // Clover items with no product, or product with no recipe.
  const cloverItemsWithNoRecipe = cloverItems
    .filter((i) => {
      const p = productByName.get(i.name);
      if (!p?.recipe_id) return true;
      return (linesByRecipe.get(p.recipe_id) ?? []).length === 0;
    })
    .map((i) => i.name)
    .sort();

  // Products that exist with a recipe but no Clover item references them.
  const recipeNamesNotInClover = products
    .filter((p) => p.recipe_id && (linesByRecipe.get(p.recipe_id) ?? []).length > 0)
    .filter((p) => !cloverNames.has(p.name))
    .map((p) => p.name)
    .sort();

  return NextResponse.json({
    totalCloverItems:    cloverItems.length,
    totalRecipeProducts: products.filter((p) => p.recipe_id && (linesByRecipe.get(p.recipe_id) ?? []).length > 0).length,
    matched,
    cloverItemsWithNoRecipe,
    recipeNamesNotInClover,
  });
}
