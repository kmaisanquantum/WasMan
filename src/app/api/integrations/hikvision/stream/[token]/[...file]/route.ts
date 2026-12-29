import { apiError } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { fetchGatewayAsset, gatewayPathFor, mediaGatewayConfig } from "@/modules/integrations/core/media-gateway";
import { verifyStreamToken, type StreamTokenPayload } from "@/modules/integrations/streaming/session";

export const dynamic = "force-dynamic";

function proxyUrl(token: string, assetPath: string): string {
  return `/api/integrations/hikvision/stream/${token}/${assetPath}`;
}

function rewriteManifest(manifest: string, payload: StreamTokenPayload, token: string): string {
  const prefix = mediaGatewayConfig().pathPrefix;
  const base = `http://gateway.invalid/${gatewayPathFor(payload.deviceId, payload.channelId, payload.mode)}/`;
  const toProxy = (uri: string): string => {
    if (!uri || uri.startsWith("data:") || uri.startsWith("blob:")) return uri;
    let url: URL;
    try {
      url = new URL(uri, base);
    } catch {
      return uri;
    }
    const assetPath = url.pathname.replace(/^\/+/, "");
    if (!assetPath.startsWith(`${prefix}_`)) return uri;
    return proxyUrl(token, assetPath + url.search);
  };

  return manifest
    .split(/\r?\n/)
    .map((line) => {
      if (!line.trim()) return line;
      if (line.startsWith("#")) {
        return line.replace(/URI="([^"]+)"/g, (_match, uri: string) => `URI="${toProxy(uri)}"`);
      }
      return toProxy(line.trim());
    })
    .join("\n");
}

export async function GET(_request: Request, { params }: { params: { token: string; file?: string[] } }) {
  const payload = verifyStreamToken(params.token);
  if (!payload) return apiError("This stream session is invalid or has expired.", 401, "STREAM_SESSION_INVALID");

  const parts = params.file ?? [];
  if (parts.length === 0) return apiError("A stream asset path is required.", 400);
  if (parts.some((part) => part.includes("..") || part.includes("\\"))) {
    return apiError("Invalid stream asset path.", 400);
  }
  const filePath = parts.join("/");
  const isManifest = filePath.endsWith(".m3u8");

  // Re-check device/channel ownership and state on every manifest request (not every segment) so
  // a deleted, disabled or cross-tenant device cannot continue streaming.
  if (isManifest) {
    const device = await prisma.device.findFirst({
      where: { id: payload.deviceId, companyId: payload.companyId, deletedAt: null },
      select: {
        id: true,
        channels: { where: { channelId: payload.channelId }, select: { enabled: true } },
      },
    });
    if (!device || !device.channels[0]?.enabled) {
      return apiError("This camera channel is no longer available.", 403, "STREAM_FORBIDDEN");
    }
  }

  const assetPath = `${gatewayPathFor(payload.deviceId, payload.channelId, payload.mode)}/${filePath}`;
  try {
    const upstream = await fetchGatewayAsset(assetPath);
    if (!upstream.ok) {
      return apiError("The media gateway could not deliver this stream asset.", 502, "STREAM_GATEWAY_ERROR");
    }
    if (isManifest) {
      const manifest = await upstream.text();
      return new Response(rewriteManifest(manifest, payload, params.token), {
        headers: {
          "Content-Type": "application/vnd.apple.mpegurl",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }
    return new Response(upstream.body, {
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return apiError("The media gateway is unavailable.", 502, "STREAM_GATEWAY_UNAVAILABLE");
  }
}
