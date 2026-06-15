import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { agentSessionRowToSession, type AgentSessionRow } from "@/lib/types";

function serviceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  const { sessionId } = await params;
  const sb = serviceSupabase();

  const { data, error } = await sb
    .from("agent_sessions")
    .select("*")
    .eq("id", sessionId)
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  return NextResponse.json(agentSessionRowToSession(data as AgentSessionRow));
}
