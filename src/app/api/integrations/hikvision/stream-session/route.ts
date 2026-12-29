import { apiError, apiJson, requireApiActor } from "@/lib/api";
import { hasModule } from "@/lib/subscription";
import { createStreamSessionAction } from "@/app/app/integrations/actions";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // Authenticate before invoking the action so an unauthenticated call cannot trip a redirect.
  const auth = await requireApiActor("video:read");
  if ("response" in auth) return auth.response;
  if (!(await hasModule(auth.actor.companyId!, "integrations"))) {
    return apiError("The integrations module is not included in the current plan.", 403, "MODULE_NOT_INCLUDED");
  }
  const raw = await request.text();
  if (raw.length > 2_000) return apiError("Request body is too large.", 413);
  let body: { deviceId?: string; channelId?: number };
  try {
    body = JSON.parse(raw) as { deviceId?: string; channelId?: number };
  } catch {
    return apiError("A JSON body with deviceId and channelId is required.", 400);
  }
  const result = await createStreamSessionAction({
    deviceId: String(body.deviceId ?? ""),
    channelId: Number(body.channelId ?? 0),
  });
  if (!result?.ok) return apiError(result?.message ?? "The stream session could not be created.", 400, "STREAM_SESSION_FAILED");
  return apiJson(result);
}
