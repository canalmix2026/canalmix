"use client";

import { useEffect, useState, type RefObject } from "react";
import { Radio } from "lucide-react";

type AirPlayVideo = HTMLVideoElement & {
  webkitShowPlaybackTargetPicker?: () => void;
  webkitCurrentPlaybackTargetIsWireless?: boolean;
};

export function AirPlayControls({
  sourceKey,
  videoRef,
  tvMode = false,
}: {
  sourceKey: string;
  videoRef: RefObject<HTMLVideoElement | null>;
  tvMode?: boolean;
}) {
  const [supported, setSupported] = useState(false);
  const [connected, setConnected] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const video = videoRef.current as AirPlayVideo | null;
    const available = typeof video?.webkitShowPlaybackTargetPicker === "function";
    setSupported(available);
    setConnected(Boolean(video?.webkitCurrentPlaybackTargetIsWireless));
    setMessage(null);
    if (!video || !available) return;

    const syncConnection = () => {
      setConnected(Boolean(video.webkitCurrentPlaybackTargetIsWireless));
    };
    video.addEventListener("webkitcurrentplaybacktargetiswirelesschanged", syncConnection);
    return () => {
      video.removeEventListener("webkitcurrentplaybacktargetiswirelesschanged", syncConnection);
    };
  }, [sourceKey, videoRef]);

  function openPicker() {
    const video = videoRef.current as AirPlayVideo | null;
    if (!video?.webkitShowPlaybackTargetPicker) return;
    setMessage(null);
    try {
      video.webkitShowPlaybackTargetPicker();
    } catch {
      setMessage("O Safari não conseguiu abrir o seletor AirPlay para esta fonte.");
    }
  }

  return (
    <>
      {supported && (
        <button
          aria-label="Transmitir via AirPlay"
          className="channel-player__airplay"
          data-tv-iptv-item={tvMode ? "" : undefined}
          data-tv-iptv-key={tvMode ? "player:airplay" : undefined}
          onClick={openPicker}
          type="button"
        >
          <Radio aria-hidden="true" size={18} />
          AirPlay
        </button>
      )}
      {connected && (
        <p className="channel-player__airplay-status" role="status">
          AirPlay conectado. Use os controles do player; para desconectar, abra novamente o seletor AirPlay.
        </p>
      )}
      {message && <p className="channel-player__airplay-status" role="status">{message}</p>}
    </>
  );
}
