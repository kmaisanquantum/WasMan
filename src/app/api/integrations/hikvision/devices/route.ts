import type { Prisma } from "@prisma/client";
import { apiError, apiJson, requireApiActor } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/subscription";
import { toSafeDevice } from "@/modules/integrations/dto";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const auth = await requireApiActor("devices:read");
  if ("response" in auth) return auth.response;
  if (!(await hasModule(auth.actor.companyId!, "integrations"))) {
    return apiError("The integrations module is not included in the current plan.", 403, "MODULE_NOT_INCLUDED");
  }

  const params = new URL(request.url).searchParams;
  const where: Prisma.DeviceWhereInput = {
    companyId: auth.actor.companyId!,
    deletedAt: null,
    integration: { key: "hikvision" },
  };
  const status = params.get("status");
  if (status && ["ONLINE", "WARNING", "OFFLINE", "UNKNOWN", "DISABLED"].includes(status)) {
    where.status = status as Prisma.DeviceWhereInput["status"];
  }
  const category = params.get("category");
  if (category && ["IP_CAMERA", "NVR", "DVR", "ACCESS_CONTROL"].includes(category)) {
    where.category = category as Prisma.DeviceWhereInput["category"];
  }
  const siteId = params.get("siteId");
  if (siteId) where.siteId = siteId;
  const q = params.get("q")?.trim();
  if (q) where.OR = [{ name: { contains: q, mode: "insensitive" } }, { model: { contains: q, mode: "insensitive" } }];

  const limit = Math.min(200, Math.max(1, Number.parseInt(params.get("limit") ?? "50", 10) || 50));
  const devices = await prisma.device.findMany({
    where,
    include: {
      site: true,
      integration: true,
      channels: { orderBy: { channelId: "asc" } },
      healthRecords: { orderBy: { checkedAt: "desc" }, take: 1 },
    },
    orderBy: { name: "asc" },
    take: limit,
  });

  return apiJson({ devices: devices.map(toSafeDevice) });
}
