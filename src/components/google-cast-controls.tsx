"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Cast, Pause, Play, Radio, Volume2, VolumeX, X } from "lucide-react";
import type {
  ChannelCastContentType,
  ChannelCastStreamType,
  EmbedSourceType,
} from "@/lib/channel-embed-sources";
import type { ChannelPlayerMode } from "@/lib/channel-player-mode";

type RemotePlayer = {
  isMediaLoaded: boolean;
  isPaused: boolean;
  canPause: boolean;
  canSeek: boolean;
  canControlVolume: boolean;
  volumeLevel: number;
  currentTime: number;
  duration: number;
  liveSeekableRange?: { start: number; end: number } | null;
  savedPlayerState?: { currentTime?: number } | null;
};

type CastMetadata = {
  title?: string;
  subtitle?: string;
  images?: Array<{ url: string }>;
};

type CastMediaInfo = {
  streamType?: string;
  metadata?: CastMetadata;
};

type CastLoadRequest = {
  autoplay?: boolean;
  currentTime?: number;
};

type CastSession = {
  getCastDevice(): { friendlyName?: string };
  getMediaSession(): { media?: { contentId?: string } } | null;
  loadMedia(request: CastLoadRequest): Promise<unknown>;
};

type CastContext = {
  setOptions(options: { receiverApplicationId: string; autoJoinPolicy?: string }): void;
  getCurrentSession(): CastSession | null;
  requestSession(): Promise<unknown>;
  endCurrentSession(stopCasting: boolean): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
};

type RemotePlayerController = {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
  playOrPause(): void;
  seek(): void;
  stop(): void;
  setVolumeLevel(): void;
};

type CastFramework = {
  CastContext: { getInstance(): CastContext };
  CastContextEventType: {
    CAST_STATE_CHANGED: string;
    SESSION_STATE_CHANGED: string;
  };
  RemotePlayer: new () => RemotePlayer;
  RemotePlayerController: new (player: RemotePlayer) => RemotePlayerController;
  RemotePlayerEventType: { ANY_CHANGE: string };
};

type ChromeCastNamespace = {
  AutoJoinPolicy?: { ORIGIN_SCOPED?: string };
  media?: {
    DEFAULT_MEDIA_RECEIVER_APP_ID?: string;
    StreamType?: { LIVE?: string; BUFFERED?: string };
    MediaInfo?: new (contentId: string, contentType: string) => CastMediaInfo;
    GenericMediaMetadata?: new () => CastMetadata;
    LoadRequest?: new (mediaInfo: CastMediaInfo) => CastLoadRequest;
    Image?: new (url: string) => { url: string };
  };
};

type CastWindow = Window & {
  __onGCastApiAvailable?: (available: boolean) => void;
  cast?: { framework?: CastFramework };
  chrome?: { cast?: ChromeCastNamespace };
};

type CastMedia = {
  url: string;
  contentType: Exclude<ChannelCastContentType, "auto">;
  streamType: ChannelCastStreamType;
  currentTime?: number;
};

type CastAvailability = "checking" | "ready" | "unavailable";
type ConnectionState = "idle" | "searching" | "connecting" | "connected" | "error";

const CAST_SDK_URL = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
const DEFAULT_RECEIVER_ID = "CC1AD845";

let castSdkPromise: Promise<void> | null = null;
let castSessionWasStartedHere = false;
let lastCastSourceKey: string | null = null;

function loadCastSdk() {
  const castWindow = window as CastWindow;
  if (castWindow.cast?.framework && castWindow.chrome?.cast?.media) {
    return Promise.resolve();
  }
  if (castSdkPromise) return castSdkPromise;

  castSdkPromise = new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (available: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      if (available && castWindow.cast?.framework && castWindow.chrome?.cast?.media) {
        resolve();
      } else {
        reject(new Error("cast_sdk_unavailable"));
      }
    };
    const previousCallback = castWindow.__onGCastApiAvailable;
    castWindow.__onGCastApiAvailable = (available) => {
      previousCallback?.(available);
      finish(available);
    };

    const timeoutId = window.setTimeout(() => finish(false), 12_000);
    const existingScript = document.getElementById("canalmix-google-cast-sdk") as HTMLScriptElement | null;
    const script = existingScript ?? document.createElement("script");
    script.async = true;
    script.src = CAST_SDK_URL;
    script.onerror = () => finish(false);
    if (!existingScript) {
      script.id = "canalmix-google-cast-sdk";
      document.head.appendChild(script);
    }
  });

  return castSdkPromise;
}

function resolveContentType(
  url: string,
  preferred: ChannelCastContentType,
  sourceType: EmbedSourceType,
  playerMode: ChannelPlayerMode,
): Exclude<ChannelCastContentType, "auto"> | null {
  if (preferred !== "auto") return preferred;

  let pathname = "";
  try {
    pathname = new URL(url).pathname.toLowerCase();
  } catch {
    return null;
  }

  if (pathname.endsWith(".m3u8") || playerMode === "hls") {
    return "application/x-mpegURL";
  }
  if (pathname.endsWith(".mpd") || playerMode === "mpeg-dash" || sourceType === "mpeg-dash") {
    return "application/dash+xml";
  }
  if (pathname.endsWith(".mp4") || pathname.endsWith(".m4v")) return "video/mp4";
  if (pathname.endsWith(".webm")) return "video/webm";
  if (pathname.endsWith(".ogv") || pathname.endsWith(".ogg")) return "video/ogg";
  if (pathname.endsWith(".ts") || playerMode === "mpeg-ts" || sourceType === "mpeg-ts") {
    return "video/mp2t";
  }
  return null;
}

function validateCastMedia(
  mediaUrl: string | null,
  enabled: boolean,
  sourceUrl: string,
  sourceType: EmbedSourceType,
  playerMode: ChannelPlayerMode,
  contentType: ChannelCastContentType,
  streamType: ChannelCastStreamType,
  useLocalTime: boolean,
  localTime: number,
): { media: CastMedia | null; error: string | null } {
  if (!enabled) {
    return {
      media: null,
      error: "Esta opção ainda não foi disponibilizada para transmissão pelo administrador.",
    };
  }

  const isDirectPlayer = ["hls", "mpeg-dash", "mpeg-ts", "native-video"].includes(playerMode);
  const targetUrl = mediaUrl || (isDirectPlayer ? sourceUrl : "");
  if (!targetUrl) {
    return {
      media: null,
      error: "Este player não disponibiliza transmissão para TV. Experimente outra opção do canal.",
    };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(targetUrl);
  } catch {
    return { media: null, error: "A URL de mídia cadastrada para a TV é inválida." };
  }
  if (
    parsedUrl.protocol !== "https:" ||
    !parsedUrl.hostname ||
    parsedUrl.username ||
    parsedUrl.password
  ) {
    return {
      media: null,
      error: "A TV precisa acessar uma URL HTTPS pública e válida. Confira a configuração desta opção.",
    };
  }

  const resolvedType = resolveContentType(targetUrl, contentType, sourceType, playerMode);
  if (!resolvedType) {
    return {
      media: null,
      error: "Não foi possível identificar o formato desta mídia. Escolha o formato no painel do administrador.",
    };
  }

  return {
    media: {
      url: parsedUrl.href,
      contentType: resolvedType,
      streamType,
      ...(useLocalTime && streamType === "BUFFERED" && Number.isFinite(localTime) && localTime > 0
        ? { currentTime: localTime }
        : {}),
    },
    error: null,
  };
}

function errorMessage(error: unknown) {
  const code = typeof error === "object" && error !== null && "code" in error
    ? String(error.code).toUpperCase()
    : "";
  if (code.includes("CANCEL")) return "Conexão cancelada. Selecione uma TV para começar.";
  if (code.includes("RECEIVER") || code.includes("NO_DEVICE") || code.includes("NO_RECEIVER")) {
    return "Nenhuma TV compatível foi encontrada. Confirme se ela está ligada e na mesma rede Wi-Fi.";
  }
  if (code.includes("LOAD") || code.includes("MEDIA") || code.includes("NETWORK")) {
    return "A TV não conseguiu abrir esta mídia. Verifique formato, acesso da origem, CORS, autenticação e validade do link.";
  }
  return "Não foi possível conectar. Confira a rede Wi-Fi e se a TV aceita Google Cast.";
}

function formatTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return "0:00";
  const total = Math.floor(value);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export function GoogleCastControls({
  channelId,
  channelName,
  optionIndex,
  sourceId,
  sourceType,
  sourceUrl,
  playerMode,
  enabled,
  mediaUrl,
  contentType,
  streamType,
  videoRef,
  tvMode = false,
  onRemotePlaybackChange,
}: {
  channelId: string;
  channelName: string;
  optionIndex: number;
  sourceId: string;
  sourceType: EmbedSourceType;
  sourceUrl: string;
  playerMode: ChannelPlayerMode;
  enabled: boolean;
  mediaUrl: string | null;
  contentType: ChannelCastContentType;
  streamType: ChannelCastStreamType;
  videoRef: RefObject<HTMLVideoElement | null>;
  tvMode?: boolean;
  onRemotePlaybackChange: (active: boolean, currentTime?: number) => void;
}) {
  const [availability, setAvailability] = useState<CastAvailability>("checking");
  const [connection, setConnection] = useState<ConnectionState>("idle");
  const [sessionConnected, setSessionConnected] = useState(false);
  const [remotePlaybackActive, setRemotePlaybackActive] = useState(false);
  const [connectionDropped, setConnectionDropped] = useState(false);
  const [deviceName, setDeviceName] = useState("");
  const [isMediaLoaded, setIsMediaLoaded] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [canPause, setCanPause] = useState(false);
  const [canSeek, setCanSeek] = useState(false);
  const [canControlVolume, setCanControlVolume] = useState(false);
  const [volumeLevel, setVolumeLevel] = useState(0.5);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [liveSeekEnd, setLiveSeekEnd] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const contextRef = useRef<CastContext | null>(null);
  const remotePlayerRef = useRef<RemotePlayer | null>(null);
  const controllerRef = useRef<RemotePlayerController | null>(null);
  const callbackRef = useRef(onRemotePlaybackChange);
  const remoteActiveRef = useRef(false);
  const requestPendingRef = useRef(false);
  const pendingLoadKeyRef = useRef("");
  const loadedKeyRef = useRef("");
  const loadQueueRef = useRef<Promise<void>>(Promise.resolve());
  const mediaKey = `${channelId}:${sourceId}:${mediaUrl || sourceUrl}:${contentType}:${streamType}`;
  const mediaKeyRef = useRef(mediaKey);

  useEffect(() => {
    mediaKeyRef.current = mediaKey;
    callbackRef.current = onRemotePlaybackChange;
  }, [mediaKey, onRemotePlaybackChange]);

  const publishRemoteState = useCallback((active: boolean, time?: number) => {
    if (remoteActiveRef.current === active) {
      if (active) callbackRef.current(true, time);
      return;
    }
    remoteActiveRef.current = active;
    setRemotePlaybackActive(active);
    callbackRef.current(active, time);
  }, []);

  const getCurrentMedia = useCallback(() => {
    const localVideo = videoRef.current;
    return validateCastMedia(
      mediaUrl,
      enabled,
      sourceUrl,
      sourceType,
      playerMode,
      contentType,
      streamType,
      !mediaUrl,
      localVideo?.currentTime ?? 0,
    );
  }, [contentType, enabled, mediaUrl, playerMode, sourceType, sourceUrl, streamType, videoRef]);

  const syncRemoteState = useCallback(() => {
    const context = contextRef.current;
    const session = context?.getCurrentSession() ?? null;
    const remotePlayer = remotePlayerRef.current;
    if (!session) {
      const time = remotePlayer?.savedPlayerState?.currentTime ?? remotePlayer?.currentTime;
      setDeviceName("");
      setSessionConnected(false);
      setIsMediaLoaded(false);
      setConnection("idle");
      if (remoteActiveRef.current) setConnectionDropped(true);
      setMessage((current) => current || (remoteActiveRef.current
        ? "A conexão com a TV caiu. Você pode reconectar ou continuar no celular."
        : ""));
      publishRemoteState(false, time);
      if (castSessionWasStartedHere) {
        castSessionWasStartedHere = false;
        lastCastSourceKey = null;
      }
      return;
    }

    const device = session.getCastDevice();
    const loaded = Boolean(remotePlayer?.isMediaLoaded || session.getMediaSession());
    setSessionConnected(true);
    setDeviceName(device?.friendlyName || "TV conectada");
    setConnection((current) => current === "error" ? current : "connected");
    setIsMediaLoaded(loaded);
    if (remotePlayer) {
      setIsPaused(remotePlayer.isPaused);
      setCanPause(remotePlayer.canPause);
      setCanSeek(remotePlayer.canSeek);
      setCanControlVolume(remotePlayer.canControlVolume);
      setVolumeLevel(remotePlayer.volumeLevel);
      setCurrentTime(remotePlayer.currentTime);
      setDuration(remotePlayer.duration);
      setLiveSeekEnd(remotePlayer.liveSeekableRange?.end ?? null);
    }
    if (loaded) publishRemoteState(true, remotePlayer?.currentTime);
  }, [publishRemoteState]);

  const queueMediaLoad = useCallback((session: CastSession, key: string) => {
    if (loadedKeyRef.current === key || pendingLoadKeyRef.current === key) {
      requestPendingRef.current = false;
      return;
    }
    pendingLoadKeyRef.current = key;
    setConnection("connecting");
    setMessage("");

    const load = loadQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        if (mediaKeyRef.current !== key) return;
        const resolved = getCurrentMedia();
        if (!resolved.media) {
          setMessage(resolved.error || "Esta mídia não está disponível para a TV.");
          setConnection("error");
          return;
        }

        const castWindow = window as CastWindow;
        const mediaApi = castWindow.chrome?.cast?.media;
        if (!mediaApi?.MediaInfo || !mediaApi.LoadRequest || !mediaApi.GenericMediaMetadata) {
          setMessage("A integração do Google Cast não terminou de carregar. Tente novamente.");
          setConnection("error");
          return;
        }

        const mediaInfo = new mediaApi.MediaInfo(resolved.media.url, resolved.media.contentType);
        mediaInfo.streamType = resolved.media.streamType === "LIVE"
          ? mediaApi.StreamType?.LIVE || "LIVE"
          : mediaApi.StreamType?.BUFFERED || "BUFFERED";
        const metadata = new mediaApi.GenericMediaMetadata();
        metadata.title = `${channelName} · Opção ${optionIndex}`;
        metadata.subtitle = "CanalMix";
        mediaInfo.metadata = metadata;
        const request = new mediaApi.LoadRequest(mediaInfo);
        request.autoplay = true;
        if (resolved.media.currentTime !== undefined) {
          request.currentTime = resolved.media.currentTime;
        }

        await session.loadMedia(request);
        if (mediaKeyRef.current !== key) return;
        loadedKeyRef.current = key;
        castSessionWasStartedHere = true;
        lastCastSourceKey = key;
        setConnection("connected");
        setConnectionDropped(false);
        setIsMediaLoaded(true);
        setIsPaused(false);
        setMessage("");
        publishRemoteState(true, resolved.media.currentTime);
      })
      .catch((error: unknown) => {
        if (mediaKeyRef.current !== key) return;
        setConnection("error");
        setIsMediaLoaded(false);
        setMessage(errorMessage(error));
        publishRemoteState(false);
      })
      .finally(() => {
        if (pendingLoadKeyRef.current === key) pendingLoadKeyRef.current = "";
        requestPendingRef.current = false;
        syncRemoteState();
      });

    loadQueueRef.current = load.then(() => undefined, () => undefined);
  }, [channelName, getCurrentMedia, optionIndex, publishRemoteState, syncRemoteState]);

  useEffect(() => {
    let cancelled = false;
    let removeListeners: (() => void) | null = null;
    if (!window.isSecureContext) {
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        setAvailability("unavailable");
        setMessage("Google Cast exige uma conexão segura. Abra o site por HTTPS ou localhost.");
      }, 0);
      return () => {
        cancelled = true;
        window.clearTimeout(timer);
      };
    }

    void loadCastSdk().then(() => {
      if (cancelled) return;
      const castWindow = window as CastWindow;
      const framework = castWindow.cast?.framework;
      const mediaApi = castWindow.chrome?.cast?.media;
      if (!framework || !mediaApi) {
        setAvailability("unavailable");
        setMessage("Google Cast não está disponível neste navegador. Use Chrome ou um navegador compatível.");
        return;
      }

      const context = framework.CastContext.getInstance();
      context.setOptions({
        receiverApplicationId: process.env.NEXT_PUBLIC_GOOGLE_CAST_RECEIVER_ID ||
          mediaApi.DEFAULT_MEDIA_RECEIVER_APP_ID || DEFAULT_RECEIVER_ID,
        autoJoinPolicy: castWindow.chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED,
      });
      const remotePlayer = new framework.RemotePlayer();
      const controller = new framework.RemotePlayerController(remotePlayer);
      contextRef.current = context;
      remotePlayerRef.current = remotePlayer;
      controllerRef.current = controller;

      const update = () => syncRemoteState();
      context.addEventListener(framework.CastContextEventType.CAST_STATE_CHANGED, update);
      context.addEventListener(framework.CastContextEventType.SESSION_STATE_CHANGED, update);
      controller.addEventListener(framework.RemotePlayerEventType.ANY_CHANGE, update);
      removeListeners = () => {
        context.removeEventListener(framework.CastContextEventType.CAST_STATE_CHANGED, update);
        context.removeEventListener(framework.CastContextEventType.SESSION_STATE_CHANGED, update);
        controller.removeEventListener(framework.RemotePlayerEventType.ANY_CHANGE, update);
      };
      setAvailability("ready");
      syncRemoteState();
    }).catch(() => {
      if (cancelled) return;
      setAvailability("unavailable");
      setMessage("Google Cast não está disponível neste navegador. Use Chrome, HTTPS e uma TV compatível na mesma rede.");
    });

    return () => {
      cancelled = true;
      removeListeners?.();
    };
  }, [syncRemoteState]);

  useEffect(() => {
    const context = contextRef.current;
    if (
      !context ||
      !castSessionWasStartedHere ||
      !context.getCurrentSession() ||
      lastCastSourceKey === mediaKey
    ) {
      return;
    }

    const resolved = getCurrentMedia();
    if (!resolved.media) {
      controllerRef.current?.stop();
      castSessionWasStartedHere = false;
      lastCastSourceKey = null;
      const timer = window.setTimeout(() => {
        if (mediaKeyRef.current !== mediaKey) return;
        setMessage(resolved.error || "Esta opção não pode ser enviada para a TV.");
        setIsMediaLoaded(false);
        publishRemoteState(false, remotePlayerRef.current?.currentTime);
      }, 0);
      return () => window.clearTimeout(timer);
    }

    const session = context.getCurrentSession();
    if (session) queueMediaLoad(session, mediaKey);
  }, [availability, getCurrentMedia, mediaKey, publishRemoteState, queueMediaLoad, sessionConnected]);

  const startCasting = useCallback(async () => {
    if (requestPendingRef.current) return;
    const resolved = getCurrentMedia();
    if (!resolved.media) {
      setMessage(resolved.error || "Esta mídia não pode ser enviada para a TV.");
      setConnection("error");
      return;
    }
    if (availability === "unavailable") {
      setMessage("Google Cast não está disponível neste navegador. Use Chrome ou Android com HTTPS.");
      setConnection("error");
      return;
    }

    requestPendingRef.current = true;
    setMessage("");
    setConnectionDropped(false);
    const existingSession = contextRef.current?.getCurrentSession() ?? null;
    try {
      if (!existingSession) {
        setConnection("searching");
        await contextRef.current?.requestSession();
      }
      const session = contextRef.current?.getCurrentSession() ?? null;
      if (!session) {
        throw new Error("cast_session_unavailable");
      }
      setConnection("connecting");
      queueMediaLoad(session, mediaKey);
    } catch (error) {
      setConnection("error");
      setMessage(errorMessage(error));
      requestPendingRef.current = false;
    }
  }, [availability, getCurrentMedia, mediaKey, queueMediaLoad]);

  function togglePlayback() {
    if (!canPause) return;
    controllerRef.current?.playOrPause();
  }

  function updateVolume(value: number) {
    const remotePlayer = remotePlayerRef.current;
    if (!remotePlayer || !canControlVolume) return;
    remotePlayer.volumeLevel = value;
    controllerRef.current?.setVolumeLevel();
    setVolumeLevel(value);
  }

  function seekTo(value: number) {
    const remotePlayer = remotePlayerRef.current;
    if (!remotePlayer || !canSeek) return;
    remotePlayer.currentTime = value;
    controllerRef.current?.seek();
    setCurrentTime(value);
  }

  function returnToLive() {
    if (liveSeekEnd === null || !canSeek) return;
    seekTo(liveSeekEnd);
  }

  function disconnect(stopCasting = true) {
    const currentTime = remotePlayerRef.current?.currentTime;
    if (stopCasting) controllerRef.current?.stop();
    contextRef.current?.endCurrentSession(stopCasting);
    castSessionWasStartedHere = false;
    lastCastSourceKey = null;
    loadedKeyRef.current = "";
    setConnection("idle");
    setConnectionDropped(false);
    setIsMediaLoaded(false);
    setMessage("");
    publishRemoteState(false, currentTime);
  }

  function returnToLocalPlayback() {
    setConnectionDropped(false);
    setMessage("");
    const video = videoRef.current;
    if (video) {
      void video.play().catch(() => {
        setMessage("A TV desconectou. Toque em reproduzir no player para continuar no celular.");
      });
    }
  }

  const buttonTitle = availability === "unavailable"
    ? "Google Cast requer um navegador compatível e uma conexão HTTPS"
    : "Transmitir somente este vídeo para uma TV compatível";

  return (
    <div className="channel-player__cast-wrap">
      <button
        aria-label={connection === "connected" && deviceName
          ? `Transmitindo para ${deviceName}`
          : "Transmitir para TV"}
        className={"channel-player__cast" + (connection === "connected" ? " is-connected" : "")}
        data-tv-iptv-item={tvMode ? "" : undefined}
        data-tv-iptv-key={tvMode ? "player:cast" : undefined}
        data-tv-player-control={tvMode ? "" : undefined}
        data-tv-player-order="1"
        disabled={availability === "checking" || connection === "searching" || connection === "connecting"}
        onClick={() => void startCasting()}
        title={buttonTitle}
        type="button"
      >
        <Cast aria-hidden="true" size={18} />
        {connection === "searching"
          ? "Procurando TVs..."
          : connection === "connecting"
            ? "Conectando..."
            : connection === "connected" && deviceName
              ? `Transmitindo: ${deviceName}`
              : "Transmitir para TV"}
      </button>

      {connection === "connected" && isMediaLoaded && (
        <div className="channel-player__cast-panel" aria-label="Controle da transmissão para TV">
          <p className="channel-player__cast-status" role="status">
            <Radio aria-hidden="true" size={16} />
            <span>{channelName} · Opção {optionIndex} · {deviceName || "TV conectada"} · {isPaused ? "Pausado" : "Reproduzindo"}</span>
          </p>
          <div className="channel-player__cast-controls">
            <button
              aria-label={isPaused ? "Reproduzir na TV" : "Pausar na TV"}
              className="channel-player__cast-control"
              data-tv-iptv-item={tvMode ? "" : undefined}
              data-tv-iptv-key={tvMode ? "player:cast-play" : undefined}
              disabled={!canPause}
              onClick={togglePlayback}
              type="button"
            >
              {isPaused ? <Play aria-hidden="true" size={17} /> : <Pause aria-hidden="true" size={17} />}
              {isPaused ? "Reproduzir" : "Pausar"}
            </button>
            {streamType === "BUFFERED" && canSeek && duration > 0 && (
              <label className="channel-player__cast-timeline">
                <span>{formatTime(currentTime)}</span>
                <input
                  aria-label="Posição do vídeo na TV"
                  data-tv-iptv-item={tvMode ? "" : undefined}
                  data-tv-iptv-key={tvMode ? "player:cast-seek" : undefined}
                  max={duration}
                  min={0}
                  onChange={(event) => seekTo(Number(event.currentTarget.value))}
                  step={1}
                  type="range"
                  value={Math.min(currentTime, duration)}
                />
                <span>{formatTime(duration)}</span>
              </label>
            )}
            {streamType === "LIVE" && liveSeekEnd !== null && canSeek && (
              <button
                className="channel-player__cast-control"
                data-tv-iptv-item={tvMode ? "" : undefined}
                data-tv-iptv-key={tvMode ? "player:cast-live" : undefined}
                onClick={returnToLive}
                type="button"
              >
                <Radio aria-hidden="true" size={17} />Voltar ao vivo
              </button>
            )}
            <label className="channel-player__cast-volume">
              {volumeLevel === 0
                ? <VolumeX aria-hidden="true" size={17} />
                : <Volume2 aria-hidden="true" size={17} />}
              <input
                aria-label="Volume da TV"
                data-tv-iptv-item={tvMode ? "" : undefined}
                data-tv-iptv-key={tvMode ? "player:cast-volume" : undefined}
                disabled={!canControlVolume}
                max={1}
                min={0}
                onChange={(event) => updateVolume(Number(event.currentTarget.value))}
                step={0.05}
                type="range"
                value={volumeLevel}
              />
            </label>
            <button
              className="channel-player__cast-control"
              data-tv-iptv-item={tvMode ? "" : undefined}
              data-tv-iptv-key={tvMode ? "player:cast-disconnect" : undefined}
              onClick={() => disconnect(true)}
              type="button"
            >
              <X aria-hidden="true" size={17} />Desconectar
            </button>
            <button
              className="channel-player__cast-control"
              data-tv-iptv-item={tvMode ? "" : undefined}
              data-tv-iptv-key={tvMode ? "player:cast-local" : undefined}
              onClick={() => disconnect(true)}
              type="button"
            >
              Voltar ao celular
            </button>
          </div>
        </div>
      )}

      {message && (
        <p className="channel-player__cast-message" role="status">
          {message}
          {connection === "error" && (
            <button className="channel-player__cast-retry" onClick={() => void startCasting()} type="button">
              Tentar novamente
            </button>
          )}
          {connection === "error" && remotePlaybackActive && (
            <button className="channel-player__cast-retry" onClick={() => disconnect(false)} type="button">
              Continuar no celular
            </button>
          )}
          {connectionDropped && (
            <button className="channel-player__cast-retry" onClick={returnToLocalPlayback} type="button">
              Voltar a assistir no celular
            </button>
          )}
        </p>
      )}
      {availability === "unavailable" && !message && (
        <p className="channel-player__cast-message" role="status">
          Google Cast não está disponível neste navegador. Use Chrome ou Android com HTTPS.
        </p>
      )}
    </div>
  );
}
