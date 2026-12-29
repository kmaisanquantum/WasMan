import { z } from "zod";
import { apiError, apiJson, requireApiActor } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/subscription";
import { toSafeDevice } from "@/modules/integrations/dto";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireApiActor("devices:read");
  if ("response" in auth) return auth.response;
  if (!z.string().uuid().safeParse(params.id).success) return apiError("Invalid device id.", 400);
  if (!(await hasModule(auth.actor.companyId!, "integrations"))) {
    return apiError("The integrations module is not included in the current plan.", 403, "MODULE_NOT_INCLUDED");
  }

  const device = await prisma.device.findFirst({
    where: { id: params.id, companyId: auth.actor.companyId!, deletedAt: null, integration: { key: "hikvision" } },
    include: {
      site: true,
      integration: true,
      channels: { orderBy: { channelId: "asc" } },
      healthRecords: { orderBy: { checkedAt: "desc" }, take: 50 },
    },
  });
  if (!device) return apiError("Device not found.", 404);

  return apiJson({
    device: toSafeDevice(device),
    healthHistory: device.healthRecords.map((record) => ({
      status: record.status,
      latencyMs: record.latencyMs,
      message: record.message,
      checkedAt: record.checkedAt,
    })),
  });
}
