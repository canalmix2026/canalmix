import type { Metadata } from "next";
import { CircleHelp } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { YouTubeHelpPlayer } from "@/components/youtube-help-player";
import { getPublicHelpVideos } from "@/lib/help-videos";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Ajuda | CanalMix",
  description: "Tutoriais em vídeo para configurar e usar o CanalMix.",
};

export default async function HelpPage() {
  const result = await getPublicHelpVideos();

  return (
    <>
      <SiteHeader />
      <main className="help-page">
        <header className="help-page__heading">
          <p className="eyebrow">CanalMix</p>
          <h1>Ajuda</h1>
          <p>Encontre tutoriais rápidos para configurar e aproveitar o CanalMix.</p>
        </header>

        {result.status === "ready" && result.videos.length > 0 ? (
          <section aria-label="Tutoriais em vídeo" className="help-video-grid">
            {result.videos.map((video) => (
              <article className="help-video-card" key={video.id}>
                <YouTubeHelpPlayer
                  isShort={video.isShort}
                  title={video.title}
                  videoId={video.youtubeVideoId}
                />
                <div className="help-video-card__copy">
                  <h2>{video.title}</h2>
                  {video.caption && <p>{video.caption}</p>}
                </div>
              </article>
            ))}
          </section>
        ) : result.status === "ready" ? (
          <section aria-labelledby="help-empty-title" className="help-page__empty">
            <span className="help-page__empty-icon"><CircleHelp aria-hidden="true" size={27} /></span>
            <h2 id="help-empty-title">Tutoriais em preparação</h2>
            <p>Os vídeos de Android e iPhone (iOS) aparecerão aqui assim que forem cadastrados.</p>
          </section>
        ) : (
          <p className="help-page__message" role="status">
            {result.status === "not-configured"
              ? "Os tutoriais de ajuda ainda não estão disponíveis neste ambiente."
              : "Não foi possível carregar os tutoriais agora. Tente novamente em alguns instantes."}
          </p>
        )}
      </main>
    </>
  );
}
