"use client";

import { useEffect, useRef, useState } from "react";

export function HlsPlayer({ src }: { src: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let destroyed = false;
    let hls: import("hls.js").default | null = null;
    setError(null);
    setLoading(true);

    async function start() {
      if (!video) return;
      if (video.canPlayType("application/vnd.apple.mpegurl")) {
        video.src = src;
        return;
      }
      try {
        const mod = await import("hls.js");
        const Hls = mod.default;
        if (destroyed) return;
        if (!Hls.isSupported()) {
          setError("This browser cannot play HLS video. Use a modern browser or enable a WebRTC gateway.");
          setLoading(false);
          return;
        }
        hls = new Hls({ lowLatencyMode: true, enableWorker: true });
        hls.loadSource(src);
        hls.attachMedia(video);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
            setError("The stream could not be loaded. The session may have expired or the gateway is unavailable.");
          } else {
            setError("The stream failed to play.");
          }
          setLoading(false);
        });
      } catch {
        setError("The HLS player could not be loaded.");
        setLoading(false);
      }
    }

    void start();
    const onPlaying = () => setLoading(false);
    video.addEventListener("playing", onPlaying);
    return () => {
      destroyed = true;
      video.removeEventListener("playing", onPlaying);
      hls?.destroy();
      video.removeAttribute("src");
    };
  }, [src]);

  return (
    <div className="relative h-full w-full bg-black">
      {loading && !error ? (
        <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-300">Loading video…</div>
      ) : null}
      {error ? (
        <div className="absolute inset-0 flex items-center justify-center p-4 text-center text-xs text-red-300">{error}</div>
      ) : null}
      <video ref={videoRef} controls autoPlay muted playsInline className="h-full w-full object-contain" />
    </div>
  );
}
