const VIDEO_ID_PATTERN = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
  "youtu.be",
  "www.youtu.be",
]);

export type YouTubeHelpVideoInfo = {
  videoId: string;
  isShort: boolean;
};

export function parseYouTubeHelpVideoUrl(value: string): YouTubeHelpVideoInfo | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    !YOUTUBE_HOSTS.has(host) ||
    url.username ||
    url.password ||
    url.port
  ) {
    return null;
  }

  const parts = url.pathname.split("/").filter(Boolean);
  let videoId: string | null = null;
  let isShort = false;

  if (host === "youtu.be" || host === "www.youtu.be") {
    videoId = parts.length === 1 ? parts[0] : null;
  } else if (url.pathname === "/watch") {
    videoId = url.searchParams.get("v");
  } else if (["shorts", "embed"].includes(parts[0] ?? "") && parts.length === 2) {
    videoId = parts[1];
    isShort = parts[0] === "shorts";
  }

  return videoId && VIDEO_ID_PATTERN.test(videoId) ? { videoId, isShort } : null;
}

export function getYouTubeHelpEmbedUrl(videoId: string): string | null {
  if (!VIDEO_ID_PATTERN.test(videoId)) return null;
  const url = new URL(`https://www.youtube-nocookie.com/embed/${videoId}`);
  url.searchParams.set("controls", "1");
  url.searchParams.set("playsinline", "1");
  url.searchParams.set("rel", "0");
  return url.toString();
}

export function getYouTubeHelpWatchUrl(videoId: string): string | null {
  if (!VIDEO_ID_PATTERN.test(videoId)) return null;
  const url = new URL("https://www.youtube.com/watch");
  url.searchParams.set("v", videoId);
  return url.toString();
}
