import "server-only";
import type {
  GameBroadcastRow,
  GameRow,
  TeamRow,
} from "@/lib/supabase/database.types";
import { GAME_SCHEDULE_RETENTION_MS } from "@/lib/game-schedule";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type GameBroadcastData = {
  id: string;
  countryCode: string;
  countryName: string;
  broadcasterName: string;
  channelId: string | null;
  youtubeVideoUrl: string | null;
  youtubeEmbedUrl: string | null;
  youtubeExternalUrl: string | null;
  sortOrder: number;
  isPrimary: boolean;
};

export type GameScheduleData = {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamId: string | null;
  awayTeamId: string | null;
  homeTeamShieldUrl: string | null;
  awayTeamShieldUrl: string | null;
  competitionName: string;
  competitionCountryCode: string;
  competitionCountryName: string;
  startsAt: string;
  externalProvider: string | null;
  externalId: string | null;
  sourceUrls: string[];
  isPublished: boolean;
  publishedAt: string | null;
  broadcasts: GameBroadcastData[];
};

export type GameScheduleResult = {
  games: GameScheduleData[];
  status: "ready" | "not-configured" | "unavailable";
};

const TEAM_LOOKUP_BATCH_SIZE = 80;

function mapGameRows(
  games: GameRow[],
  broadcasts: GameBroadcastRow[],
  teams: TeamRow[],
) {
  const teamsById = new Map(teams.map((team) => [team.id, team]));
  const getDisplayShieldUrl = (teamId: string | null) => {
    if (!teamId) return null;
    return teamsById.get(teamId)?.shield_url ?? null;
  };
  const broadcastsByGame = new Map<string, GameBroadcastData[]>();
  for (const broadcast of broadcasts) {
    const rows = broadcastsByGame.get(broadcast.game_id) ?? [];
    rows.push({
      id: broadcast.id,
      countryCode: broadcast.country_code,
      countryName: broadcast.country_name,
      broadcasterName: broadcast.broadcaster_name,
      channelId: broadcast.channel_id,
      youtubeVideoUrl: broadcast.youtube_video_url,
      youtubeEmbedUrl: broadcast.youtube_video_url,
      youtubeExternalUrl: broadcast.youtube_external_url,
      sortOrder: broadcast.sort_order,
      isPrimary: broadcast.is_primary,
    });
    broadcastsByGame.set(broadcast.game_id, rows);
  }

  return games.map((game) => ({
    id: game.id,
    homeTeam: game.home_team,
    awayTeam: game.away_team,
    homeTeamId: game.home_team_id,
    awayTeamId: game.away_team_id,
    homeTeamShieldUrl: getDisplayShieldUrl(game.home_team_id),
    awayTeamShieldUrl: getDisplayShieldUrl(game.away_team_id),
    competitionName: game.competition_name,
    competitionCountryCode: game.competition_country_code,
    competitionCountryName: game.competition_country_name,
    startsAt: game.starts_at,
    externalProvider: game.external_provider,
    externalId: game.external_id,
    sourceUrls: game.source_urls,
    isPublished: game.is_published,
    publishedAt: game.published_at,
    broadcasts: (broadcastsByGame.get(game.id) ?? []).sort(
      (a, b) => a.sortOrder - b.sortOrder,
    ),
  }));
}

async function loadGames(
  mode: "public" | "admin",
): Promise<GameScheduleResult> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { games: [], status: "not-configured" };
  }

  try {
    let gameQuery = supabase
      .from("games")
      .select("*")
      .order("starts_at", { ascending: true });
    if (mode === "public") {
      gameQuery = gameQuery
        .eq("is_published", true)
        .gte(
          "starts_at",
          new Date(Date.now() - GAME_SCHEDULE_RETENTION_MS).toISOString(),
        );
    }

    const { data: gameData, error: gameError } = await gameQuery;
    if (gameError) {
      return { games: [], status: "unavailable" };
    }
    const games = (gameData ?? []) as GameRow[];
    if (games.length === 0) {
      return { games: [], status: "ready" };
    }

    const { data: broadcastData, error: broadcastError } = await supabase
      .from("game_broadcasts")
      .select("*")
      .in("game_id", games.map((game) => game.id))
      .order("sort_order", { ascending: true });
    if (broadcastError) {
      return { games: [], status: "unavailable" };
    }

    const teamIds = [...new Set(games.flatMap((game) =>
      [game.home_team_id, game.away_team_id].filter((id): id is string => Boolean(id)),
    ))];
    const teamResults = await Promise.all(
      Array.from(
        { length: Math.ceil(teamIds.length / TEAM_LOOKUP_BATCH_SIZE) },
        (_, index) => teamIds.slice(
          index * TEAM_LOOKUP_BATCH_SIZE,
          (index + 1) * TEAM_LOOKUP_BATCH_SIZE,
        ),
      ).map((teamBatch) =>
        supabase.from("teams").select("*").in("id", teamBatch),
      ),
    );
    if (teamResults.some((result) => result.error)) {
      return { games: [], status: "unavailable" };
    }

    return {
      games: mapGameRows(
        games,
        (broadcastData ?? []) as GameBroadcastRow[],
        teamResults.flatMap((result) => result.data ?? []) as TeamRow[],
      ),
      status: "ready",
    };
  } catch {
    return { games: [], status: "unavailable" };
  }
}

export function getPublishedGameSchedule(): Promise<GameScheduleResult> {
  return loadGames("public");
}

export function getAdminGameSchedule(): Promise<GameScheduleResult> {
  return loadGames("admin");
}
