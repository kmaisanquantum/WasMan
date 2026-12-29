import { z } from "zod";
import { apiError, apiErrorFrom, apiJson } from "@/lib/api";
import { eventIngestLimiter } from "@/lib/rate-limit";
import { ingestDevicePush } from "@/modules/integrations/eventing";

export const dynamic = "force-dynamic";

/**
 * Hikvision HTTP event push endpoint. Devices authenticate with the per-device push token created
 * in the workspace (stored server-side only as a SHA-256 hash). No session cookie is required or
 * accepted here, and the device can only write events for itself.
 */
export async function POST(request: Request, { params }: { params: { deviceId: string } }) {
  if (!z.string().uuid().safeParse(params.deviceId).success) return apiError("Invalid device id.", 400);
  if (!eventIngestLimiter.check(params.deviceId).allowed) {
    return apiError("Event rate limit exceeded for this device.", 429);
  }
  const raw = await request.text();
  if (raw.length > 256 * 1024) return apiError("Event payload is too large.", 413, "PAYLOAD_TOO_LARGE");
  const url = new URL(request.url);
  const authorization = request.headers.get("authorization");
  const token =
    request.headers.get("x-hikvision-token") ??
    url.searchParams.get("token") ??
    (authorization?.toLowerCase().startsWith("bearer ") ? authorization.slice(7) : null) ??
    undefined;

  try {
    const result = await ingestDevicePush({
      deviceId: params.deviceId,
      token,
      body: raw,
      contentType: request.headers.get("content-type") ?? "",
    });
    return apiJson({ ok: true, ...result }, 202);
  } catch (error) {
    return apiErrorFrom(error);
  }
}
