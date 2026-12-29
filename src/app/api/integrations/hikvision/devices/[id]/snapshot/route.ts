import { apiError, apiErrorFrom, requireApiActor } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/subscription";
import { scoped } from "@/lib/tenant";
import { connectorErrorMessage } from "@/modules/integrations/core/errors";
import { buildConnector, loadDeviceCredentials } from "@/modules/integrations/devices";
import { isIsapiConnector } from "@/modules/integrations/hikvision/connector";
import { ptzLimiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function simulationSvg(label: string): string {
  const safe = label.replace(/[<>&"]/g, "").slice(0, 60);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720">
  <rect width="1280" height="720" fill="#0b1730"/>
  <rect x="24" y="24" width="1232" height="672" fill="none" stroke="#1d4ed8" stroke-width="3" stroke-dasharray="12 10"/>
  <text x="640" y="330" text-anchor="middle" fill="#ffffff" font-family="system-ui,Arial" font-size="42" font-weight="700">SIMULATION MODE</text>
  <text x="640" y="390" text-anchor="middle" fill="#93c5fd" font-family="system-ui,Arial" font-size="26">No live video is available for ${safe}</text>
  <text x="640" y="440" text-anchor="middle" fill="#94a3b8" font-family="system-ui,Arial" font-size="20">Register a real Hikvision device to view this channel.</text>
</svg>`;
}

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiActor("video:read");
  if ("response" in auth) return auth.response;
  const actor = auth.actor;
  if (!(await hasModule(actor.companyId!, "integrations"))) {
    return apiError("The integrations module is not included in the current plan.", 403, "MODULE_NOT_INCLUDED");
  }
  if (!ptzLimiter.check(`snapshot:${actor.userId}:${params.id}`).allowed) {
    return apiError("Too many snapshot requests.", 429);
  }
  const channelId = Number.parseInt(new URL(request.url).searchParams.get("channelId") ?? "", 10);
  if (!Number.isFinite(channelId) || channelId < 1) return apiError("channelId is required.", 400);

  try {
    const device = await scoped(actor).device(params.id);
    const channel = device.channels.find((entry) => entry.channelId === channelId);
    if (!channel) return apiError("Camera channel not found.", 404);

    if (device.isDemo || device.connectionMethod === "DEMO") {
      return new Response(simulationSvg(channel.name), {
        headers: {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (device.connectionMethod !== "ISAPI") {
      return apiError("Snapshots are available over ISAPI only.", 501, "NOT_IMPLEMENTED");
    }
    const credentials = await loadDeviceCredentials(device.id, actor.companyId!);
    const connector = await buildConnector(device, credentials);
    if (!isIsapiConnector(connector)) return apiError("Snapshot is not available for this device.", 501);
    const snapshot = await connector.getSnapshot({ channelId: channel.channelId, streamId: channel.streamId });
    if (snapshot.body.length > 3 * 1024 * 1024) return apiError("Snapshot is too large.", 502);
    return new Response(new Uint8Array(snapshot.body), {
      headers: {
        "Content-Type": snapshot.contentType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("not found")) return apiErrorFrom(error);
    return apiError(connectorErrorMessage(error), 502, "SNAPSHOT_FAILED");
  }
}
