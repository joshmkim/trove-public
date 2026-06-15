import { NextResponse } from "next/server";
import { buildSuggestedVendorOrders } from "@/lib/suggestedOrders";
import { getServerSupabase } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getServerSupabase();
    const orders = await buildSuggestedVendorOrders(supabase);
    return NextResponse.json({ orders });
  } catch (err) {
    console.error("[ordering/suggested]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load suggested orders" },
      { status: 500 },
    );
  }
}
