import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { HelpVideo, HelpVideosResult } from "@/lib/help-video-types";
import type { Database } from "@/lib/supabase/database.types";

type HelpVideoRow = Database["public"]["Tables"]["help_videos"]["Row"];
type HelpVideosClient = SupabaseClient<Database>;
const PAGE_SIZE = 500;

function toHelpVideo(row: HelpVideoRow): HelpVideo {
  return {
    id: row.id,
    youtubeVideoId: row.youtube_video_id,
    title: row.title,
    caption: row.caption,
    sortOrder: Number(row.sort_order),
    isPublished: row.is_published,
    isShort: row.is_short,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function readHelpVideos(
  supabase: HelpVideosClient,
  publishedOnly: boolean,
): Promise<{ videos: HelpVideo[]; error: string | null }> {
  const videos: HelpVideo[] = [];
  let offset = 0;

  while (true) {
    const baseQuery = supabase.from("help_videos").select("*");
    const query = publishedOnly ? baseQuery.eq("is_published", true) : baseQuery;
    const { data, error } = await query
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);

    if (error) return { videos: [], error: error.message };

    const batch = data ?? [];
    videos.push(...batch.map(toHelpVideo));
    if (batch.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return { videos, error: null };
}

export async function getPublicHelpVideos(): Promise<HelpVideosResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return { status: "not-configured", videos: [] };

  const result = await readHelpVideos(supabase, true);
  if (result.error) {
    console.error("Falha ao carregar os tutoriais públicos da Ajuda.");
    return { status: "error", videos: [] };
  }
  return { status: "ready", videos: result.videos };
}

export async function getAdminHelpVideos(
  supabase: HelpVideosClient,
): Promise<HelpVideosResult> {
  const result = await readHelpVideos(supabase, false);
  return result.error
    ? { status: "error", videos: [] }
    : { status: "ready", videos: result.videos };
}
