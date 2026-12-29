"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/field";
import { Alert } from "@/components/ui/empty-state";
import { cn } from "@/lib/utils";
import { createPlaybackSessionAction, createStreamSessionAction, type StreamSessionState } from "../../actions";
import { PtzPad } from "../devices/device-buttons";
import { HlsPlayer } from "./hls-player";

export type WallCamera = {
  deviceId: string;
  deviceName: string;
  channelId: number;
  channelName: string;
  resolution: string | null;
  status: string;
  ptzSupported: boolean;
  simulated: boolean;
  method: string;
};

type PlaybackRange = { start: string; end: string };
type Tile = { camera: WallCamera | null; playback?: PlaybackRange };

const LAYOUTS = [
  { value: 1, label: "1 × 1" },
  { value: 4, label: "2 × 2" },
  { value: 9, label: "3 × 3" },
];

function cameraKey(camera: WallCamera): string {
  return `${camera.deviceId}:${camera.channelId}`;
}

export function VideoWall({
  cameras,
  groups,
  gatewayConfigured,
  initialDevice,
  initialChannel,
}: {
  cameras: WallCamera[];
  groups: { id: string; name: string; deviceIds: string[] }[];
  gatewayConfigured: boolean;
  initialDevice?: string;
  initialChannel?: string;
}) {
  const [groupFilter, setGroupFilter] = useState("");
  const [layout, setLayout] = useState(4);
  const [focused, setFocused] = useState(0);
  const [tiles, setTiles] = useState<Tile[]>(() => {
    const match = cameras.find(
      (camera) => camera.deviceId === initialDevice && String(camera.channelId) === initialChannel,
    );
    const base: Tile[] = Array.from({ length: 4 }, () => ({ camera: null }));
    base[0] = { camera: match ?? cameras[0] ?? null };
    base[1] = { camera: cameras[1] ?? null };
    return base;
  });
  const [playbackStart, setPlaybackStart] = useState(() =>
    new Date(Date.now() - 60 * 60 * 1000).toISOString().slice(0, 16),
  );
  const [playbackEnd, setPlaybackEnd] = useState(() => new Date().toISOString().slice(0, 16));

  const visibleCameras = useMemo(() => {
    if (!groupFilter) return cameras;
    const group = groups.find((entry) => entry.id === groupFilter);
    if (!group) return cameras;
    return cameras.filter((camera) => group.deviceIds.includes(camera.deviceId));
  }, [cameras, groupFilter, groups]);

  function setCamera(index: number, camera: WallCamera | null) {
    setTiles((current) => {
      const next = [...current];
      while (next.length < layout) next.push({ camera: null });
      next[index] = { camera };
      return next.slice(0, layout);
    });
    setFocused(index);
  }

  function changeLayout(nextLayout: number) {
    setLayout(nextLayout);
    setTiles((current) => {
      const next = [...current];
      while (next.length < nextLayout) next.push({ camera: null });
      return next.slice(0, nextLayout);
    });
    setFocused(0);
  }

  const focusedCamera = tiles[focused]?.camera ?? null;

  return (
    <div className="space-y-4">
      {!gatewayConfigured ? (
        <Alert tone="warning" title="Live video requires a media gateway">
          No HLS media gateway is configured, so live streams cannot start. Set HIKVISION_MEDIA_GATEWAY_API_URL and
          HIKVISION_MEDIA_GATEWAY_HLS_URL (see DEPLOYMENT_GUIDE.md). Simulation cameras show a clearly labelled
          placeholder, not live video.
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-4">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>Cameras</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div>
              <Label htmlFor="groupFilter">Camera group</Label>
              <Select id="groupFilter" value={groupFilter} onChange={(event) => setGroupFilter(event.target.value)}>
                <option value="">All cameras</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="max-h-[420px] space-y-1 overflow-y-auto pr-1">
              {visibleCameras.length === 0 ? (
                <p className="text-sm text-slate-500">No channels available in this group.</p>
              ) : (
                visibleCameras.map((camera) => (
                  <button
                    key={cameraKey(camera)}
                    type="button"
                    onClick={() => setCamera(focused, camera)}
                    className="w-full rounded-md border border-slate-200 px-2 py-2 text-left transition-colors hover:border-brand-300 hover:bg-brand-50/40"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-800">{camera.channelName}</span>
                      <StatusBadge status={camera.status} />
                    </div>
                    <p className="truncate text-xs text-slate-400">
                      {camera.deviceName}
                      {camera.simulated ? " · simulation" : ""}
                    </p>
                  </button>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <div className="lg:col-span-3">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1">
              {LAYOUTS.map((option) => (
                <Button
                  key={option.value}
                  type="button"
                  size="sm"
                  variant={layout === option.value ? "default" : "outline"}
                  onClick={() => changeLayout(option.value)}
                >
                  {option.label}
                </Button>
              ))}
            </div>
            <p className="text-xs text-slate-500">
              Select a tile, then a camera. Stream sessions are short-lived (15 minutes) and can be renewed by reselecting
              the camera.
            </p>
          </div>

          <div
            className={cn(
              "grid gap-2",
              layout === 1
                ? "grid-cols-1"
                : layout === 4
                  ? "grid-cols-1 sm:grid-cols-2"
                  : "grid-cols-1 sm:grid-cols-2 xl:grid-cols-3",
            )}
          >
            {Array.from({ length: layout }).map((_, index) => (
              <VideoTile
                key={index}
                index={index}
                tile={tiles[index] ?? { camera: null }}
                cameras={cameras}
                gatewayConfigured={gatewayConfigured}
                focused={focused === index}
                onFocus={() => setFocused(index)}
                onCameraChange={(camera) => setCamera(index, camera)}
                onLive={() =>
                  setTiles((current) => {
                    const next = [...current];
                    next[index] = { camera: next[index]?.camera ?? null };
                    return next;
                  })
                }
              />
            ))}
          </div>

          <Card className="mt-4">
            <CardHeader>
              <CardTitle>Playback and PTZ · focused tile</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {!focusedCamera ? (
                <p className="text-sm text-slate-500">Select a camera to use playback and PTZ controls.</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <Label htmlFor="playbackStart">Playback from</Label>
                      <Input
                        id="playbackStart"
                        type="datetime-local"
                        value={playbackStart}
                        onChange={(event) => setPlaybackStart(event.target.value)}
                      />
                    </div>
                    <div>
                      <Label htmlFor="playbackEnd">Playback to</Label>
                      <Input
                        id="playbackEnd"
                        type="datetime-local"
                        value={playbackEnd}
                        onChange={(event) => setPlaybackEnd(event.target.value)}
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setTiles((current) => {
                          const next = [...current];
                          next[focused] = {
                            ...next[focused]!,
                            playback: {
                              start: new Date(playbackStart).toISOString(),
                              end: new Date(playbackEnd).toISOString(),
                            },
                          };
                          return next;
                        })
                      }
                    >
                      Load playback
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setTiles((current) => {
                          const next = [...current];
                          next[focused] = { camera: next[focused]?.camera ?? null };
                          return next;
                        })
                      }
                    >
                      Back to live
                    </Button>
                  </div>
                  <p className="text-xs text-slate-500">
                    Recorded playback uses the ISAPI RTSP playback track through the gateway. Real ISAPI devices only,
                    with a maximum of 4 hours per request.
                  </p>
                  {focusedCamera.ptzSupported && focusedCamera.method === "ISAPI" && !focusedCamera.simulated ? (
                    <div>
                      <p className="mb-2 text-sm font-medium text-slate-700">PTZ · {focusedCamera.channelName}</p>
                      <PtzPad deviceId={focusedCamera.deviceId} channelId={focusedCamera.channelId} />
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      {focusedCamera.simulated
                        ? "PTZ is not available in simulation mode."
                        : "PTZ is not supported or not available for this camera."}
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

function VideoTile({
  index,
  tile,
  cameras,
  gatewayConfigured,
  focused,
  onFocus,
  onCameraChange,
  onLive,
}: {
  index: number;
  tile: Tile;
  cameras: WallCamera[];
  gatewayConfigured: boolean;
  focused: boolean;
  onFocus: () => void;
  onCameraChange: (camera: WallCamera | null) => void;
  onLive: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [session, setSession] = useState<StreamSessionState>(null);
  const [loading, setLoading] = useState(false);
  const camera = tile.camera;
  const playback = tile.playback;

  useEffect(() => {
    let cancelled = false;
    if (!camera) {
      setSession(null);
      return;
    }
    if (camera.simulated || !gatewayConfigured) {
      setSession(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setSession(null);
    const request = playback
      ? createPlaybackSessionAction({
          deviceId: camera.deviceId,
          channelId: camera.channelId,
          start: playback.start,
          end: playback.end,
        })
      : createStreamSessionAction({ deviceId: camera.deviceId, channelId: camera.channelId });
    request
      .then((result) => {
        if (!cancelled) {
          setSession(result);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSession({ ok: false, message: "The stream session could not be created." });
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [camera, playback, gatewayConfigured]);

  const value = camera ? cameraKey(camera) : "";

  return (
    <div
      ref={containerRef}
      onClick={onFocus}
      className={cn("overflow-hidden rounded-lg border-2 bg-slate-950", focused ? "border-brand-500" : "border-slate-800")}
    >
      <div className="flex items-center justify-between gap-2 bg-slate-900 px-2 py-1.5">
        <div className="min-w-0">
          <p className="truncate text-xs font-medium text-white">{camera?.channelName ?? `Tile ${index + 1}`}</p>
          <p className="truncate text-[10px] text-slate-400">
            {camera ? camera.deviceName : "No camera"} {camera?.simulated ? "· simulation" : ""}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {playback ? <Badge tone="blue">Playback</Badge> : null}
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              void containerRef.current?.requestFullscreen?.();
            }}
            className="rounded p-1 text-[10px] text-slate-300 hover:bg-white/10 hover:text-white"
            aria-label="Full screen"
          >
            ⛶
          </button>
        </div>
      </div>

      <div className="relative aspect-video w-full">
        {!camera ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-500">Select a camera</div>
        ) : camera.simulated ? (
          <img
            src={`/api/integrations/hikvision/devices/${camera.deviceId}/snapshot?channelId=${camera.channelId}`}
            alt={`Simulation placeholder for ${camera.channelName}`}
            className="h-full w-full object-cover"
          />
        ) : !gatewayConfigured ? (
          <div className="flex h-full flex-col items-center justify-center gap-1 p-3 text-center text-xs text-amber-300">
            <p className="font-medium">Media gateway not configured</p>
            <p className="text-slate-400">Live video is unavailable. No placeholder stream is shown.</p>
          </div>
        ) : loading ? (
          <div className="flex h-full items-center justify-center text-xs text-slate-300">Starting secure stream…</div>
        ) : session?.ok && session.manifestUrl ? (
          <HlsPlayer src={session.manifestUrl} />
        ) : (
          <div className="flex h-full items-center justify-center p-3 text-center text-xs text-red-300">
            {session?.message ?? "The stream could not be started."}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 bg-slate-900 px-2 py-1.5" onClick={(event) => event.stopPropagation()}>
        <select
          aria-label={`Camera for tile ${index + 1}`}
          value={value}
          onChange={(event) => {
            const next = cameras.find((entry) => cameraKey(entry) === event.target.value) ?? null;
            onCameraChange(next);
          }}
          className="min-w-0 flex-1 rounded border border-slate-700 bg-slate-800 px-2 py-1 text-[11px] text-white"
        >
          <option value="">No camera</option>
          {cameras.map((entry) => (
            <option key={cameraKey(entry)} value={cameraKey(entry)}>
              {entry.deviceName} · {entry.channelName}
            </option>
          ))}
        </select>
        {playback ? (
          <button type="button" onClick={onLive} className="rounded px-2 py-1 text-[10px] text-brand-300 hover:bg-white/10">
            Live
          </button>
        ) : null}
      </div>
    </div>
  );
}
