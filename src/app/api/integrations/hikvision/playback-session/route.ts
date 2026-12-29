import { apiError, apiJson, requireApiActor } from "@/lib/api";
import { hasModule } from "@/lib/subscription";
import { createPlaybackSessionAction } from "@/app/app/integrations/actions";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const auth = await requireApiActor("video:read");
  if ("response" in auth) return auth.response;
  if (!(await hasModule(auth.actor.companyId!, "integrations"))) {
    return apiError("The integrations module is not included in the current plan.", 403, "MODULE_NOT_INCLUDED");
  }
  const raw = await request.text();
  if (raw.length > 2_000) return apiError("Request body is too large.", 413);
  let body: { deviceId?: string; channelId?: number; start?: string; end?: string };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    return apiError("A JSON body is required.", 400);
  }
  const result = await createPlaybackSessionAction({
    deviceId: String(body.deviceId ?? ""),
    channelId: Number(body.channelId ?? 0),
    start: String(body.start ?? ""),
    end: String(body.end ?? ""),
  });
  if (!result?.ok) {
    return apiError(result?.message ?? "The playback session could not be created.", 400, "PLAYBACK_SESSION_FAILED");
  }
  return apiJson(result);
}
