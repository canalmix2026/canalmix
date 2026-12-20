"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type SyntheticEvent,
} from "react";
import Link from "next/link";
import {
  Cast,
  ExternalLink,
  Flag,
  RotateCw,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { EmbedFrame } from "@/components/embed-frame";
import { DashVideoPlayer } from "@/components/dash-video-player";
import { HlsVideoPlayer } from "@/components/hls-video-player";
import { MpegTsVideoPlayer } from "@/components/mpegts-video-player";
import { YouTubeEmbedFrame } from "@/components/youtube-embed-frame";
import { ReportStreamIssueDialog } from "@/components/report-stream-issue-dialog";
import { AirPlayControls } from "@/components/airplay-controls";
import { GoogleCastControls } from "@/components/google-cast-controls";
import { useVisitorPlaybackPresence } from "@/components/visitor-presence-provider";
import type { EmbedReferrerPolicy } from "@/lib/embed-provider-policy-core";
import { isDirectChannelCastSource, type ChannelEmbedSource } from "@/lib/channel-embed-sources";
import {
  getChannelPlayerMode,
  isMixedContentSource,
} from "@/lib/channel-player-mode";

function isYouTubeEmbed(src: string) {
  try {
    const url = new URL(src);
    const hostname = url.hostname.toLowerCase();
    return (
      [
        "youtube.com",
        "www.youtube.com",
        "youtube-nocookie.com",
        "www.youtube-nocookie.com",
      ].includes(hostname) && url.pathname.startsWith("/embed/")
    );
  } catch {
    return false;
  }
}

function isAutoplayBlockedError(error: unknown) {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    error.name === "NotAllowedError"
  );
}

function getMediaErrorName(error: unknown) {
  return typeof error === "object" &&
    error !== null &&
    "name" in error &&
    typeof error.name === "string"
    ? error.name
    : "UnknownError";
}

export function ChannelPlayer({
  channelId,
  channelName,
  officialUrl,
  embedUrls,
  embedSources,
  embedSourceIds,
  referrerPolicies,
  tvMode = false,
  tvInterface = false,
  returnOnEscape = false,
  initialSelectedOption = 0,
  selectedOptionIndex,
  onSelectedOptionChange,
  onTvModalOpen,
  onTvModalClose,
  onTvPlayerControlsOpen,
}: {
  channelId: string;
  channelName: string;
  officialUrl?: string | null;
  embedUrls: string[];
  embedSources: ChannelEmbedSource[];
  embedSourceIds: string[];
  referrerPolicies: EmbedReferrerPolicy[];
  tvMode?: boolean;
  tvInterface?: boolean;
  returnOnEscape?: boolean;
  initialSelectedOption?: number;
  selectedOptionIndex?: number;
  onSelectedOptionChange?: (index: number) => void;
  onTvModalOpen?(): void;
  onTvModalClose?(): void;
  onTvPlayerControlsOpen?(): void;
}) {
  const router = useRouter();
  const internalOptionIndexes = embedSources.flatMap((source, index) =>
    source.type === "external-page" ? [] : [index],
  );
  const [selectedOptionState, setSelectedOptionState] = useState(() =>
    internalOptionIndexes.includes(initialSelectedOption)
      ? initialSelectedOption
      : internalOptionIndexes[0] ?? 0,
  );
  const selectedOption = selectedOptionIndex !== undefined && internalOptionIndexes.includes(selectedOptionIndex)
    ? selectedOptionIndex
    : selectedOptionState;
  const [openedExternalOption, setOpenedExternalOption] = useState<number | null>(null);
  useVisitorPlaybackPresence(channelId, channelName, selectedOption + 1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isRemoteCasting, setIsRemoteCasting] = useState(false);
  const [autoplayBlockedWithSound, setAutoplayBlockedWithSound] = useState(false);
  const [isHttpsPage, setIsHttpsPage] = useState(false);
  const playerContainerRef = useRef<HTMLElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const attemptedVideoAutoplay = useRef(new WeakSet<HTMLVideoElement>());
  const optionButtons = useRef<Array<HTMLButtonElement | HTMLAnchorElement | null>>([]);
  const refreshButton = useRef<HTMLButtonElement | null>(null);
  const reportButton = useRef<HTMLButtonElement | null>(null);
  const [reportIdempotencyKey, setReportIdempotencyKey] = useState<string | null>(null);
  const embedUrl = embedUrls[selectedOption] ?? embedUrls[0] ?? "";
  const embedSource = embedSources[selectedOption] ?? embedSources[0];
  const externalOptionForFallback = openedExternalOption ??
    (internalOptionIndexes.length === 0 ? 0 : null);
  const externalFallbackUrl = externalOptionForFallback === null
    ? ""
    : embedUrls[externalOptionForFallback] ?? "";
  const hasExternalOptions = embedSources.some((source) => source.type === "external-page");
  const playerKey = channelId + ":" + (embedSource?.id ?? selectedOption) + ":" + refreshKey;
  const playerMode = getChannelPlayerMode(embedSource?.type, embedUrl);
  const showMixedContentNotice =
    isHttpsPage && isMixedContentSource(embedUrl, "https:");
  const isDash = playerMode === "mpeg-dash";
  const isMpegTs = playerMode === "mpeg-ts";
  const isHls = playerMode === "hls";
  const isNativeVideo = playerMode === "native-video";
  const isDirectSource = isHls || isNativeVideo || isDash || isMpegTs;
  const isYouTube = embedSource?.type === "iframe-url" && isYouTubeEmbed(embedUrl);
  const iframeContent =
    embedSource?.type === "iframe-code" && "src" in embedSource.content
      ? embedSource.content
      : null;
  const iframeAllow = iframeContent?.allow;
  const syncMutedState = useCallback((muted: boolean) => {
    setIsMuted(muted);
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setIsHttpsPage(window.location.protocol === "https:");
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  const handleVideoVolumeChange = useCallback(
    (event: SyntheticEvent<HTMLVideoElement>) => {
      syncMutedState(event.currentTarget.muted);
    },
    [syncMutedState],
  );

  const handleVideoPlaying = useCallback(() => {
    setAutoplayBlockedWithSound(false);
  }, []);

  const handleRemotePlaybackChange = useCallback((active: boolean, currentTime?: number) => {
    const video = videoRef.current;
    if (active) {
      video?.pause();
    } else if (
      video &&
      currentTime !== undefined &&
      Number.isFinite(currentTime) &&
      currentTime >= 0 &&
      video.readyState >= HTMLMediaElement.HAVE_METADATA
    ) {
      try {
        video.currentTime = currentTime;
      } catch {
        // The source may have changed while the Cast session was ending.
      }
    }
    setIsRemoteCasting(active);
  }, []);

  const attemptVideoAutoplay = useCallback(
    async (video: HTMLVideoElement) => {
      if (
        video !== videoRef.current ||
        attemptedVideoAutoplay.current.has(video)
      ) {
        return;
      }

      attemptedVideoAutoplay.current.add(video);
      video.removeAttribute("data-autoplay-error");
      video.muted = false;
      video.volume = 1;
      video.dataset.autoplayStatus = "attempting-unmuted";
      setAutoplayBlockedWithSound(false);

      try {
        await video.play();
        if (video === videoRef.current) {
          video.dataset.autoplayStatus = "started-unmuted";
        }
      } catch (error) {
        if (video !== videoRef.current) {
          return;
        }

        video.dataset.autoplayError ??= getMediaErrorName(error);

        if (!isAutoplayBlockedError(error)) {
          video.dataset.autoplayStatus = `rejected:${getMediaErrorName(error)}`;
          return;
        }

        if (!tvMode) {
          video.muted = true;
          syncMutedState(true);
          try {
            await video.play();
            if (video === videoRef.current) {
              video.dataset.autoplayStatus = "started-muted";
              setAutoplayBlockedWithSound(false);
            }
            return;
          } catch {
            if (video !== videoRef.current) return;
          }
        }

        video.dataset.autoplayStatus = "blocked-unmuted";
        setAutoplayBlockedWithSound(true);
      }
    },
    [syncMutedState, tvMode],
  );

  const handleVideoCanPlay = useCallback(
    (event: SyntheticEvent<HTMLVideoElement>) => {
      void attemptVideoAutoplay(event.currentTarget);
    },
    [attemptVideoAutoplay],
  );

  useEffect(() => {
    const video = videoRef.current;
    if (
      (isNativeVideo || isHls || isDash || isMpegTs) &&
      video &&
      video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA
    ) {
      void attemptVideoAutoplay(video);
    }
  }, [attemptVideoAutoplay, isDash, isHls, isMpegTs, isNativeVideo, playerKey]);

  const handleYouTubeApiError = useCallback(() => undefined, []);

  useEffect(() => {
    if (
      !tvMode ||
      embedUrls.length === 0 ||
      !playerContainerRef.current?.contains(document.activeElement)
    ) {
      return;
    }

    (optionButtons.current[selectedOption] ?? refreshButton.current)?.focus({
      preventScroll: true,
    });
  }, [embedUrls.length, selectedOption, tvMode]);

  function changeOption(nextOption: number) {
    if (embedSources[nextOption]?.type === "external-page") {
      return;
    }
    videoRef.current?.pause();
    setOpenedExternalOption(null);
    setIsMuted(false);
    setAutoplayBlockedWithSound(false);
    setSelectedOptionState(nextOption);
    onSelectedOptionChange?.(nextOption);
  }

  function refreshPlayer() {
    videoRef.current?.pause();
    setIsMuted(false);
    setAutoplayBlockedWithSound(false);
    setRefreshKey((currentKey) => currentKey + 1);
  }

  useEffect(() => {
    const currentVideo = videoRef.current;
    return () => currentVideo?.pause();
  }, [playerKey]);

  function handleOptionKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (tvMode && event.key === "ArrowDown") {
      event.preventDefault();
      refreshButton.current?.focus({ preventScroll: true });
      return;
    }

    if (internalOptionIndexes.length < 2 || !["ArrowLeft", "ArrowRight"].includes(event.key)) {
      return;
    }

    event.preventDefault();
    const direction = event.key === "ArrowRight" ? 1 : -1;
    const currentPosition = Math.max(0, internalOptionIndexes.indexOf(selectedOption));
    const nextOption = internalOptionIndexes[
      (currentPosition + direction + internalOptionIndexes.length) % internalOptionIndexes.length
    ];
    changeOption(nextOption);
    optionButtons.current[nextOption]?.focus();
  }

  function handleRefreshKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!tvMode) {
      return;
    }

    if (event.key === "ArrowRight") {
      event.preventDefault();
      const castButton = playerContainerRef.current?.querySelector<HTMLButtonElement>(
        '[data-tv-iptv-key="player:cast"]',
      );
      if (castButton && !castButton.disabled) {
        castButton.focus({ preventScroll: true });
      } else {
        reportButton.current?.focus({ preventScroll: true });
      }
      return;
    }

    if (
      embedUrls.length > 1 &&
      ["ArrowLeft", "ArrowUp"].includes(event.key)
    ) {
      event.preventDefault();
      optionButtons.current[selectedOption]?.focus({ preventScroll: true });
    }
  }

  function handleReportButtonKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (!tvMode) {
      return;
    }

    if (event.key === "ArrowLeft") {
      event.preventDefault();
      const castButton = playerContainerRef.current?.querySelector<HTMLButtonElement>(
        '[data-tv-iptv-key="player:cast"]',
      );
      if (castButton && !castButton.disabled) {
        castButton.focus({ preventScroll: true });
      } else {
        refreshButton.current?.focus({ preventScroll: true });
      }
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      if (embedUrls.length > 1) {
        optionButtons.current[selectedOption]?.focus({ preventScroll: true });
      } else {
        refreshButton.current?.focus({ preventScroll: true });
      }
    }
  }

  function openReportDialog() {
    onTvModalOpen?.();
    setReportIdempotencyKey(window.crypto.randomUUID());
  }

  function handleOptionClick(index: number) {
    setOpenedExternalOption(null);
    changeOption(index);
  }


  function closeReportDialog() {
    setReportIdempotencyKey(null);
    onTvModalClose?.();
    requestAnimationFrame(() => {
      reportButton.current?.focus({ preventScroll: true });
    });
  }

  function handlePlayerKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (!tvMode || !["Escape", "Backspace", "BrowserBack", "GoBack"].includes(event.key)) {
      return;
    }

    if (returnOnEscape) {
      event.preventDefault();
      try {
        if (
          window.opener &&
          !window.opener.closed &&
          window.opener.location.origin === window.location.origin
        ) {
          window.close();
          if (window.closed) {
            return;
          }
        }
      } catch {
        // A cross-origin opener cannot be inspected, so return through app history.
      }
      router.back();
    }
  }

  return (
    <section
      className="channel-player"
      aria-label={"Player de " + channelName}
      onKeyDown={handlePlayerKeyDown}
      ref={playerContainerRef}
    >
      <Link
        className="channel-player__help-link"
        data-tv-iptv-item={tvInterface ? "" : undefined}
        data-tv-iptv-key={tvInterface ? "player:help" : undefined}
        data-tv-player-control={tvInterface ? "" : undefined}
        data-tv-player-order={tvInterface ? "-2" : undefined}
        href="/ajuda"
      >
        ( Nenhuma opção abriu click aqui! )
      </Link>
      {embedUrls.length > 0 && <div className="channel-player__controls">
        {tvInterface && (
          <button
            className="channel-player__controls-entry"
            data-tv-iptv-item
            data-tv-iptv-key="player:options"
            data-tv-nav-content
            data-tv-player-control
            data-tv-player-order="-1"
            onClick={() => {
              onTvPlayerControlsOpen?.();
              requestAnimationFrame(() => refreshButton.current?.focus({ preventScroll: true }));
            }}
            type="button"
          >
            Opções e controles do player
          </button>
        )}
        {!tvInterface && (embedUrls.length > 1 || hasExternalOptions) && (
          <div
            aria-label="Opções de reprodução"
            className="channel-player__options"
            onKeyDown={handleOptionKeyDown}
            role="group"
          >
            {embedUrls.map((url, index) => {
              const isExternal = embedSources[index]?.type === "external-page";
              const label = "Op\u00e7\u00e3o " + (index + 1);

              if (isExternal) {
                return (
                  <button
                    aria-label={label + " - exige abertura externa"}
                    aria-pressed={openedExternalOption === index}
                    className="channel-player__option"
                    data-tv-iptv-item={tvMode ? "" : undefined}
                    data-tv-iptv-key={tvMode ? `player:option:${index}` : undefined}
                    data-external="true"
                    key={index}
                    onClick={() => setOpenedExternalOption(index)}
                    ref={(element) => {
                      optionButtons.current[index] = element;
                    }}
                    title="Esta opção exige abrir uma página externa e não pode ser reproduzida no CanalMix."
                    type="button"
                  >
                    {label}
                  </button>
                );
              }

              return (
                <button
                  aria-pressed={selectedOption === index}
                  className="channel-player__option"
                  data-tv-iptv-item={tvMode ? "" : undefined}
                  data-tv-iptv-key={tvMode ? `player:option:${index}` : undefined}
                  key={index}
                  onClick={() => handleOptionClick(index)}
                  ref={(element) => {
                    optionButtons.current[index] = element;
                  }}
                  type="button"
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
        {externalFallbackUrl && !tvInterface && (
          <div className="channel-player__external-notice" role="status">
            <p>{"Esta op\u00e7\u00e3o depende da abertura de uma p\u00e1gina externa e n\u00e3o pode ser reproduzida dentro do CanalMix. Escolha um player incorporado para continuar no site."}</p>
          </div>
        )}
        <div className="channel-player__controls-actions">
          <AirPlayControls sourceKey={playerKey} videoRef={videoRef} tvMode={tvMode} />
          {(tvMode || tvInterface) && (
            <GoogleCastControls
              channelId={channelId}
              channelName={channelName}
              optionIndex={selectedOption + 1}
              sourceId={embedSource?.id ?? String(selectedOption)}
              sourceType={embedSource?.type ?? "iframe-url"}
              sourceUrl={embedUrl}
              playerMode={playerMode}
              enabled={Boolean(embedSource && isDirectChannelCastSource(embedSource.type))}
              videoRef={videoRef}
              tvMode={tvMode}
              onRemotePlaybackChange={handleRemotePlaybackChange}
            />
          )}
          <button
            className="channel-player__refresh"
            data-tv-iptv-item={tvMode ? "" : undefined}
            data-tv-iptv-key={tvMode ? "player:refresh" : undefined}
            data-tv-player-control={tvInterface ? "" : undefined}
            data-tv-player-order={tvInterface ? "0" : undefined}
            onClick={refreshPlayer}
            onKeyDown={handleRefreshKeyDown}
            ref={refreshButton}
            type="button"
          >
            <RotateCw aria-hidden="true" size={18} />
            Atualizar player
          </button>
          <button
            className="channel-player__report"
            data-tv-iptv-item={tvMode ? "" : undefined}
            data-tv-iptv-key={tvMode ? "player:report" : undefined}
            data-tv-player-control={tvInterface ? "" : undefined}
            data-tv-player-order={tvInterface ? "3" : undefined}
            onClick={openReportDialog}
            onKeyDown={handleReportButtonKeyDown}
            ref={reportButton}
            type="button"
          >
            <Flag aria-hidden="true" size={18} />
            Reportar problema
          </button>
        </div>
      </div>}
      {embedUrls.length === 0 ? (
        <p className="channel-player__unavailable" role="status">
          Nenhuma opção disponível
        </p>
      ) : (
        <div className="channel-player__stage">
          {isRemoteCasting && !isDirectSource ? (
            <div className="channel-player__remote-placeholder" role="status">
              <Cast aria-hidden="true" size={30} />
              <p>Reproduzindo na TV. Use os controles de transmissão acima.</p>
            </div>
          ) : embedSource?.type === "external-page" ? (
            <div className="channel-player__external-placeholder">
              <ExternalLink aria-hidden="true" size={26} />
              <p>{"Esta op\u00e7\u00e3o depende de uma p\u00e1gina externa. A abertura foi bloqueada para manter voc\u00ea no CanalMix."}</p>
            </div>
          ) : isDash ? (
        <DashVideoPlayer
          key={playerKey}
          src={embedUrl}
          title={"Player do canal " + channelName}
          videoRef={videoRef}
          muted={isMuted}
          showControls={!tvInterface}
          onCanPlay={handleVideoCanPlay}
          onPlaying={handleVideoPlaying}
          onVolumeChange={handleVideoVolumeChange}
        />
      ) : isHls ? (
        <HlsVideoPlayer
          key={playerKey}
          src={embedUrl}
          title={"Player do canal " + channelName}
          officialUrl={officialUrl}
          videoRef={videoRef}
          muted={isMuted}
          showControls={!tvInterface}
          onCanPlay={handleVideoCanPlay}
          onPlaying={handleVideoPlaying}
          onVolumeChange={handleVideoVolumeChange}
        />
      ) : isMpegTs ? (
        <MpegTsVideoPlayer
          key={playerKey}
          src={embedUrl}
          title={"Player MPEG-TS do canal " + channelName}
          videoRef={videoRef}
          muted={isMuted}
          showControls={!tvInterface}
          onCanPlay={handleVideoCanPlay}
          onPlaying={handleVideoPlaying}
          onVolumeChange={handleVideoVolumeChange}
        />
      ) : isDirectSource ? (
        <video
          aria-label={"Vídeo do canal " + channelName}
          autoPlay
          className="channel-player__video"
          key={playerKey}
          muted={isMuted}
          onPlaying={handleVideoPlaying}
          onVolumeChange={handleVideoVolumeChange}
          playsInline
          preload="metadata"
          ref={videoRef}
          src={embedUrl}
          onCanPlay={handleVideoCanPlay}
          controls={!tvInterface}
        />
      ) : isYouTube ? (
        <YouTubeEmbedFrame
          key={playerKey}
          src={embedUrl}
          frameRef={iframeRef}
          title={"Player do canal " + channelName}
          referrerPolicy={referrerPolicies[selectedOption]}
          muted={isMuted}
          onMutedChange={syncMutedState}
          onApiError={handleYouTubeApiError}
        />
      ) : (
        <EmbedFrame
          key={playerKey}
          className="channel-player__frame"
          frameRef={iframeRef}
          src={embedUrl}
          title={
            embedSource?.type === "iframe-code" && "src" in embedSource.content
              ? embedSource.content.title || "Player do canal " + channelName
              : "Player do canal " + channelName
          }
          referrerPolicy={referrerPolicies[selectedOption]}
          allow={iframeAllow}
        />
          )}
        </div>
      )}
      {reportIdempotencyKey && (
        <ReportStreamIssueDialog
          channelId={channelId}
          channelName={channelName}
          sourceIds={embedSourceIds}
          selectedOption={selectedOption}
          idempotencyKey={reportIdempotencyKey}
          tvMode={tvMode}
          onClose={closeReportDialog}
        />
      )}
      {autoplayBlockedWithSound && (
        <p className="channel-player__notice" role="status">
          O navegador bloqueou o autoplay com som. Pressione Play para iniciar a transmissão.
        </p>
      )}
      {embedUrls.length > 0 && <p className="channel-player__notice" role="status">
        {embedUrls.length === 0
          ? "Nenhuma opção disponível"
          : embedUrls.length > 1
          ? tvInterface
            ? "Se a transmissão falhar, escolha outra opção deste canal na lista."
            : "Se uma opção não iniciar, teste outra. A reprodução depende das permissões do provedor."
          : "Se o player não iniciar, a transmissão pode estar temporariamente indisponível ou o provedor pode bloquear a incorporação."}
      </p>}
      {showMixedContentNotice && (
        <p className="channel-player__mixed-content-warning" role="status">
          Esta opção usa HTTP. Em uma página HTTPS, o navegador pode bloqueá-la como conteúdo misto; para reproduzi-la, a origem precisa oferecer HTTPS.
        </p>
      )}
    </section>
  );
}
