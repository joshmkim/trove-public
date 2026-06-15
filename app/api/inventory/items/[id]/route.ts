import { NextResponse } from "next/server";
import { updateIngredientInventory, type InventoryItemUpdatePayload } from "@/lib/inventoryItemUpdate";
import { getServerSupabase } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const supabase = getServerSupabase();
    const { error } = await supabase.from("ingredients").delete().eq("id", id);
    if (error) {
      const msg =
        error.code === "23503"
          ? "This ingredient is used in a recipe and cannot be deleted."
          : error.message;
      return NextResponse.json({ ok: false, error: msg }, { status: 400 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[inventory/items] DELETE", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Delete failed" },
      { status: 500 },
    );
  }
}

export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await context.params;
    const body = (await request.json().catch(() => null)) as InventoryItemUpdatePayload | null;

    if (!body) {
      return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
    }

    const quantityFields = [body.qtyIn, body.qtyOut, body.qtyBalance].filter(
      (v) => v !== undefined,
    );
    if (
      quantityFields.some(
        (value) =>
          typeof value !== "number" || Number.isNaN(value) || !Number.isFinite(value) || value < 0,
      )
    ) {
      return NextResponse.json(
        { ok: false, error: "Quantities must be valid non-negative numbers." },
        { status: 400 },
      );
    }

    if (body.productName !== undefined && body.productName.trim().length === 0) {
      return NextResponse.json(
        { ok: false, error: "Product name cannot be empty." },
        { status: 400 },
      );
    }

    const supabase = getServerSupabase();
    const result = await updateIngredientInventory(supabase, id, body);

    if (!result.ok) {
      return NextResponse.json({ ok: false, error: result.error }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[inventory/items] PUT", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Update failed" },
      { status: 500 },
    );
  }
}
