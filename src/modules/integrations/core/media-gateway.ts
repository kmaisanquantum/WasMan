import { ConnectorError } from "../core/errors";

/**
 * Media gateway integration (MediaMTX is the reference gateway).
 *
 * Browsers cannot play RTSP. The recommended deployment runs MediaMTX next to WasMan, pulls the
 * camera stream over RTSP on the private network, and publishes HLS. WasMan never gives a browser
 * the RTSP URL or credentials: it asks the gateway to create a path, hands the browser a signed
 * session token, and proxies the HLS manifest/segments through an authenticated route.
 */
export type MediaGatewayConfig = {
  configured: boolean;
  apiUrl: string | null;
  hlsUrl: string | null;
  pathPrefix: string;
  missing: string[];
};

export function mediaGatewayConfig(): MediaGatewayConfig {
  const apiUrl = (process.env.HIKVISION_MEDIA_GATEWAY_API_URL ?? "").trim().replace(/\/+$/, "") || null;
  const hlsUrl = (process.env.HIKVISION_MEDIA_GATEWAY_HLS_URL ?? "").trim().replace(/\/+$/, "") || null;
  const missing: string[] = [];
  if (!apiUrl) missing.push("HIKVISION_MEDIA_GATEWAY_API_URL");
  if (!hlsUrl) missing.push("HIKVISION_MEDIA_GATEWAY_HLS_URL");
  return {
    configured: missing.length === 0,
    apiUrl,
    hlsUrl,
    pathPrefix: (process.env.HIKVISION_MEDIA_GATEWAY_PATH_PREFIX ?? "wasman").replace(/[^a-zA-Z0-9_-]/g, "") || "wasman",
    missing,
  };
}

export function publicMediaGatewayConfig(): Pick<MediaGatewayConfig, "configured" | "pathPrefix" | "missing"> {
  const { configured, pathPrefix, missing } = mediaGatewayConfig();
  return { configured, pathPrefix, missing };
}

export function gatewayAuthHeader(): Record<string, string> {
  const username = process.env.HIKVISION_MEDIA_GATEWAY_USERNAME;
  const password = process.env.HIKVISION_MEDIA_GATEWAY_PASSWORD;
  if (!username) return {};
  return { Authorization: `Basic ${Buffer.from(`${username}:${password ?? ""}`).toString("base64")}` };
}

export function gatewayPathFor(deviceId: string, channelId: number, mode: "live" | "playback" = "live"): string {
  const config = mediaGatewayConfig();
  const suffix = mode === "playback" ? "_pb" : "";
  return `${config.pathPrefix}_${deviceId.replace(/[^a-zA-Z0-9]/g, "").slice(0, 12)}_${channelId}${suffix}`;
}

function assertConfigured(): MediaGatewayConfig {
  const config = mediaGatewayConfig();
  if (!config.configured) {
    throw new ConnectorError(
      `Live streaming requires a media gateway. Missing configuration: ${config.missing.join(", ")}.`,
      "CONFIGURATION",
    );
  }
  return config;
}

async function gatewayRequest(path: string, init: RequestInit): Promise<Response> {
  const config = assertConfigured();
  const url = `${config.apiUrl}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...gatewayAuthHeader(), ...(init.headers ?? {}) },
      signal: AbortSignal.timeout(10_000),
      redirect: "error",
    });
  } catch {
    throw new ConnectorError("The media gateway could not be reached.", "UNREACHABLE");
  }
  return response;
}

/**
 * Creates or updates the gateway path for a channel. `sourceUrl` contains device credentials and
 * must never leave the server-to-gateway hop.
 */
export async function ensureGatewayStream(input: {
  deviceId: string;
  channelId: number;
  sourceUrl: string;
  mode?: "live" | "playback";
}): Promise<{ path: string; expiresHint: number }> {
  const path = gatewayPathFor(input.deviceId, input.channelId, input.mode ?? "live");
  const body = JSON.stringify({
    source: input.sourceUrl,
    sourceOnDemand: true,
    sourceOnDemandCloseAfter: "30s",
    rtspTransport: "tcp",
  });
  const added = await gatewayRequest(`/v3/config/paths/add/${encodeURIComponent(path)}`, { method: "POST", body });
  if (!added.ok) {
    const patched = await gatewayRequest(`/v3/config/paths/patch/${encodeURIComponent(path)}`, { method: "PATCH", body });
    if (!patched.ok) {
      throw new ConnectorError(`The media gateway rejected the stream configuration (HTTP ${patched.status}).`, "PROTOCOL");
    }
  }
  return { path, expiresHint: 300 };
}

export async function removeGatewayStream(deviceId: string, channelId: number, mode: "live" | "playback" = "live"): Promise<void> {
  const path = gatewayPathFor(deviceId, channelId, mode);
  try {
    await gatewayRequest(`/v3/config/paths/delete/${encodeURIComponent(path)}`, { method: "DELETE" });
  } catch {
    // Best-effort cleanup; never fail a user request because the gateway is down.
  }
}

/** Fetches an HLS manifest or segment from the configured gateway after strict path validation. */
export async function fetchGatewayAsset(relativePath: string): Promise<Response> {
  const config = assertConfigured();
  const clean = relativePath.replace(/^\/+/, "");
  if (!clean || clean.includes("..") || /[^\w./-]/.test(clean)) {
    throw new ConnectorError("The requested stream asset path is invalid.", "PROTOCOL");
  }
  if (!clean.startsWith(`${config.pathPrefix}_`)) {
    throw new ConnectorError("The requested stream asset is outside the WasMan stream namespace.", "PROTOCOL");
  }
  let response: globalThis.Response;
  try {
    response = await fetch(`${config.hlsUrl}/${clean}`, {
      headers: gatewayAuthHeader(),
      signal: AbortSignal.timeout(15_000),
      redirect: "error",
    });
  } catch {
    throw new ConnectorError("The media gateway could not be reached.", "UNREACHABLE");
  }
  return response;
}

export function hlsPlaylistEntries(manifest: string): string[] {
  return manifest
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));
}
