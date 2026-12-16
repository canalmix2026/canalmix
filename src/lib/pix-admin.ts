import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function getAuthorizedPixAdminClient() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;

  const { data: userResult, error: userError } = await supabase.auth.getUser();
  if (userError || !userResult.user) return null;

  const { data: membership, error: membershipError } = await supabase
    .from("catalog_admins")
    .select("user_id")
    .eq("user_id", userResult.user.id)
    .maybeSingle();
  if (membershipError || !membership) return null;

  return supabase;
}
