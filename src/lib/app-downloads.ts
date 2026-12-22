import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSafeHttpsUrl } from "@/lib/channel-schema";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/database.types";

export type AppDownloadPlatform = "android" | "ios" | "android_tv_box";

export type AppDownloadLink = {
  id: string;
  platform: AppDownloadPlatform;
  name: string;
  buttonText: string;
  url: string;
  description: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
};

type AppDownloadLinkRow = Database["public"]["Tables"]["app_download_links"]["Row"];
type AppDownloadLinksClient = SupabaseClient<Database>;
const PAGE_SIZE = 500;

function toAppDownloadLink(row: AppDownloadLinkRow): AppDownloadLink {
  return {
    id: row.id,
    platform: row.platform,
    name: row.name,
    buttonText: row.button_text,
    url: row.url,
    description: row.description,
    sortOrder: Number(row.sort_order),
    isActive: row.is_active,
    createdAt: row.created_at,
  };
}

async function readAppDownloadLinks(
  supabase: AppDownloadLinksClient,
  activeOnly: boolean,
): Promise<{ links: AppDownloadLink[]; error: string | null }> {
  const links: AppDownloadLink[] = [];
  let offset = 0;

  while (true) {
    const baseQuery = supabase.from("app_download_links").select("*");
    const query = activeOnly ? baseQuery.eq("is_active", true) : baseQuery;
    const { data, error } = await query
      .order("platform", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) return { links: [], error: error.message };

    const batch = data ?? [];
    links.push(...batch.map(toAppDownloadLink));
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return { links, error: null };
}

export async function getPublicAppDownloadLinks(): Promise<AppDownloadLink[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];

  const result = await readAppDownloadLinks(supabase, true);
  if (result.error) {
    console.error("Falha ao carregar links públicos de aplicativos.");
    return [];
  }
  return result.links.filter((link) => isSafeHttpsUrl(link.url));
}

export async function getAdminAppDownloadLinks(
  supabase: AppDownloadLinksClient,
): Promise<{ status: "ready" | "error"; links: AppDownloadLink[] }> {
  const result = await readAppDownloadLinks(supabase, false);
  return result.error
    ? { status: "error", links: [] }
    : { status: "ready", links: result.links };
}
