import { NextResponse } from "next/server";
import { fetchInventorySummary } from "@/lib/inventorySummary";
import { getServerSupabase } from "@/lib/supabaseServer";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getServerSupabase();
    const summary = await fetchInventorySummary(supabase);
    return NextResponse.json(summary);
  } catch (err) {
    console.error("[inventory/summary]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load inventory" },
      { status: 500 },
    );
  }
}
