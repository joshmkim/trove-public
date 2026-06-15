import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { decryptCredentials } from "@/lib/agentCredentials";
import type { AgentSessionRow } from "@/lib/types";

export const maxDuration = 30;

function serviceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

export async function POST(req: NextRequest) {
  const body = await req.json() as {
    orderId: string;
    vendorId: string;
    orderItemIds: string[];
  };

  const { orderId, vendorId, orderItemIds } = body;
  if (!orderId || !vendorId || !orderItemIds?.length) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  const sb = serviceSupabase();

  // Guard: only one active session per order+vendor
  const { data: existing } = await sb
    .from("agent_sessions")
    .select("id, status")
    .eq("order_id", orderId)
    .eq("vendor_id", vendorId)
    .in("status", ["awaiting_approval", "executing", "paused"])
    .maybeSingle();

  if (existing) {
    return NextResponse.json({ sessionId: existing.id, status: existing.status, alreadyExists: true });
  }

  // Fetch vendor (needs website_credentials — service role)
  const { data: vendor, error: vendorErr } = await sb
    .from("vendors")
    .select("id, name, contact_method, contact_value, website_credentials")
    .eq("id", vendorId)
    .single();

  if (vendorErr || !vendor) {
    return NextResponse.json({ error: "Vendor not found" }, { status: 404 });
  }
  if (vendor.contact_method !== "website") {
    return NextResponse.json({ error: "Vendor does not use website ordering" }, { status: 400 });
  }

  // Fetch order items
  const { data: items, error: itemsErr } = await sb
    .from("order_items")
    .select("id, item_name, quantity, unit")
    .in("id", orderItemIds);

  if (itemsErr || !items?.length) {
    return NextResponse.json({ error: "Order items not found" }, { status: 404 });
  }

  // Decrypt credentials if present
  let credentials: { username: string; password: string } | undefined;
  if (vendor.website_credentials) {
    try {
      credentials = decryptCredentials(vendor.website_credentials);
    } catch {
      // proceed without credentials
    }
  }

  // Create session — go straight to awaiting_approval (no planning phase)
  const { data: session, error: sessionErr } = await sb
    .from("agent_sessions")
    .insert({
      order_id: orderId,
      vendor_id: vendorId,
      order_item_ids: orderItemIds,
      status: "awaiting_approval",
      plan: null,
    })
    .select()
    .single();

  if (sessionErr || !session) {
    return NextResponse.json({ error: "Failed to create session" }, { status: 500 });
  }

  const sessionId = (session as AgentSessionRow).id;

  return NextResponse.json({ sessionId });
}
