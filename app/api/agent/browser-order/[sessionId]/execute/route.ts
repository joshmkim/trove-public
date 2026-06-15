import { NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { runOrder } from "@/lib/browserAgent";
import { decryptCredentials } from "@/lib/agentCredentials";
import type { AgentSessionRow, ExecutionLogEntry } from "@/lib/types";

export const maxDuration = 300;

function serviceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

function sse(data: object): Uint8Array {
  return new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  const body = await req.json() as { approved: boolean };

  if (!body.approved) {
    return new Response(JSON.stringify({ error: "Not approved" }), { status: 400 });
  }

  const sb = serviceSupabase();

  // Fetch session
  const { data: session, error: sessErr } = await sb
    .from("agent_sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (sessErr || !session) {
    return new Response(JSON.stringify({ error: "Session not found" }), { status: 404 });
  }

  const sess = session as AgentSessionRow;
  if (sess.status !== "awaiting_approval" && sess.status !== "paused") {
    return new Response(JSON.stringify({ error: `Cannot execute from status: ${sess.status}` }), { status: 400 });
  }

  // Fetch vendor
  const { data: vendor } = await sb
    .from("vendors")
    .select("name, contact_value, website_credentials")
    .eq("id", sess.vendor_id)
    .single();

  // Fetch order items
  const { data: items } = await sb
    .from("order_items")
    .select("item_name, quantity, unit")
    .in("id", sess.order_item_ids);

  let credentials: { username: string; password: string } | undefined;
  if (vendor?.website_credentials) {
    try { credentials = decryptCredentials(vendor.website_credentials); } catch { /* skip */ }
  }

  const ctx = {
    vendorUrl: vendor?.contact_value ?? "",
    vendorName: vendor?.name ?? "Vendor",
    items: (items ?? []).map((i) => ({ name: i.item_name, quantity: i.quantity, unit: i.unit })),
    credentials,
  };

  // Mark executing
  await sb.from("agent_sessions").update({ status: "executing" }).eq("id", sessionId);

  // Pause poller
  let paused = false;
  const pausePoller = setInterval(async () => {
    const { data } = await sb
      .from("agent_sessions")
      .select("status")
      .eq("id", sessionId)
      .single();
    if (data?.status === "paused" || data?.status === "cancelled") paused = true;
  }, 2000);

  const stream = new ReadableStream({
    async start(controller) {
      const fullLog: ExecutionLogEntry[] = [];

      try {
        const result = await runOrder(ctx, {
          onStep: (entry) => {
            if (entry.status === "running") {
              controller.enqueue(sse({
                type: "step_start",
                stepIndex: entry.stepIndex,
                description: entry.description,
                screenshotBase64: entry.screenshotBase64,
              }));
            } else {
              controller.enqueue(sse({ type: "step_complete", ...entry }));
              fullLog.push(entry);
            }
          },
          pauseSignal: () => paused,
        });

        clearInterval(pausePoller);

        // Check if paused mid-run
        const { data: latest } = await sb
          .from("agent_sessions")
          .select("status")
          .eq("id", sessionId)
          .single();

        if (latest?.status === "cancelled") {
          await sb.from("agent_sessions")
            .update({ status: "cancelled", execution_log: fullLog })
            .eq("id", sessionId);
          controller.enqueue(sse({ type: "session_cancelled" }));
        } else if (!result.success && paused) {
          await sb.from("agent_sessions")
            .update({ status: "paused", execution_log: fullLog })
            .eq("id", sessionId);
          controller.enqueue(sse({ type: "paused", stepIndex: fullLog.length }));
        } else if (result.success) {
          await sb.from("order_items")
            .update({ outreach_status: "sent" })
            .in("id", sess.order_item_ids);
          await sb.from("agent_sessions")
            .update({ status: "completed", confirmation_number: result.confirmationNumber ?? null, execution_log: fullLog })
            .eq("id", sessionId);
          controller.enqueue(sse({ type: "session_complete", confirmationNumber: result.confirmationNumber }));
        } else {
          await sb.from("agent_sessions")
            .update({ status: "failed", error_message: result.error ?? "Unknown error", execution_log: fullLog })
            .eq("id", sessionId);
          controller.enqueue(sse({ type: "session_failed", error: result.error }));
        }
      } catch (err) {
        clearInterval(pausePoller);
        await sb.from("agent_sessions")
          .update({ status: "failed", error_message: String(err), execution_log: fullLog })
          .eq("id", sessionId);
        controller.enqueue(sse({ type: "session_failed", error: String(err) }));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
    },
  });
}
