import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Resolve the server-side Supabase key (service role preferred). */
export function getSupabaseServiceKey(): string | undefined {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

export function getServerSupabase(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = getSupabaseServiceKey();
  if (!url || !key) {
    throw new Error(
      "Supabase URL and key must be configured (SUPABASE_SERVICE_ROLE_KEY or NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY)",
    );
  }
  return createClient(url, key);
}
