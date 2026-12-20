"use client";

import { useState } from "react";
import { getYouTubeHelpEmbedUrl, getYouTubeHelpWatchUrl } from "@/lib/youtube-help-video";

export function YouTubeHelpPlayer({
  videoId,
  title,
  isShort,
  preview = false,
}: {
  videoId: string;
  title: string;
  isShort: boolean;
  preview?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const embedUrl = getYouTubeHelpEmbedUrl(videoId);
  const watchUrl = getYouTubeHelpWatchUrl(videoId);

  return (
    <div className={`help-video-player${isShort ? " help-video-player--short" : ""}${preview ? " help-video-player--preview" : ""}`}>
      <div className="help-video-player__frame">
        {embedUrl && !failed ? (
          <iframe
            allow="encrypted-media; picture-in-picture; web-share"
            allowFullScreen
            loading="lazy"
            onError={() => setFailed(true)}
            referrerPolicy="strict-origin-when-cross-origin"
            src={embedUrl}
            title={`Vídeo do YouTube: ${title}`}
          />
        ) : (
          <div className="help-video-player__error" role="status">
            <p>{embedUrl ? "Não foi possível carregar este vídeo incorporado." : "O link deste vídeo não é válido."}</p>
            {watchUrl && (
              <a href={watchUrl} rel="noreferrer" target="_blank">Abrir no YouTube</a>
            )}
          </div>
        )}
      </div>
      {embedUrl && !preview && !failed && watchUrl && (
        <p className="help-video-player__fallback">
          Se o vídeo estiver indisponível ou não permitir incorporação, <a href={watchUrl} rel="noreferrer" target="_blank">abra no YouTube</a>.
        </p>
      )}
    </div>
  );
}
