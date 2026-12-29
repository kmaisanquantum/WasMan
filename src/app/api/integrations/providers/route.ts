import { apiError, apiJson, requireApiActor } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { sdkStatus, openApiReadiness } from "@/modules/integrations/hikvision/openapi";
import { publicMediaGatewayConfig } from "@/modules/integrations/core/media-gateway";
import { describeNetworkPolicy } from "@/modules/integrations/security/network-policy";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiActor();
  if ("response" in auth) return auth.response;
  const actor = auth.actor;
  if (!actor.permissions.includes("integrations:read") && !actor.permissions.includes("devices:read")) {
    return apiError("You do not have permission to view integrations.", 403);
  }

  const providers = await prisma.integration.findMany({
    where: { category: "Manufacturer" },
    orderBy: [{ implemented: "desc" }, { name: "asc" }],
  });
  const deviceCounts = await prisma.device.groupBy({
    by: ["integrationId"],
    where: { companyId: actor.companyId!, deletedAt: null },
    _count: { _all: true },
  });
  const counts = new Map(deviceCounts.map((row) => [row.integrationId, row._count._all]));

  return apiJson({
    providers: providers.map((provider) => ({
      key: provider.key,
      name: provider.name,
      description: provider.description,
      docsUrl: provider.docsUrl,
      state: provider.state,
      implemented: provider.implemented,
      devices: counts.get(provider.id) ?? 0,
    })),
    hikvision: {
      openApi: openApiReadiness(),
      sdk: sdkStatus(),
      mediaGateway: publicMediaGatewayConfig(),
      networkPolicy: describeNetworkPolicy(),
    },
  });
}
