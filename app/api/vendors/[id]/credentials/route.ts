import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { encryptCredentials } from "@/lib/agentCredentials";

function serviceSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
  );
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const body = await req.json() as { username: string; password: string };

  if (!body.username?.trim() || !body.password?.trim()) {
    return NextResponse.json({ error: "Username and password are required" }, { status: 400 });
  }

  if (!process.env.AGENT_CREDENTIAL_ENCRYPTION_KEY) {
    return NextResponse.json({ error: "Encryption key not configured on server" }, { status: 500 });
  }

  let encrypted: ReturnType<typeof encryptCredentials>;
  try {
    encrypted = encryptCredentials({ username: body.username.trim(), password: body.password.trim() });
  } catch (err) {
    return NextResponse.json({ error: `Encryption failed: ${String(err)}` }, { status: 500 });
  }

  const sb = serviceSupabase();
  const { error } = await sb
    .from("vendors")
    .update({ website_credentials: encrypted })
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const sb = serviceSupabase();
  const { error } = await sb
    .from("vendors")
    .update({ website_credentials: null })
    .eq("id", id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
