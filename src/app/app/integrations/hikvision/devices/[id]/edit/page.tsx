import { notFound } from "next/navigation";
import { requireTenant, scoped } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { loadDeviceCredentials } from "@/modules/integrations/devices";
import { DeviceForm, type DeviceFormValues } from "../../device-form";

export const dynamic = "force-dynamic";

export default async function EditDevicePage({ params }: { params: { id: string } }) {
  const actor = await requireTenant();
  if (!actor.permissions.includes("devices:write")) {
    return (
      <Card>
        <CardContent>
          <EmptyState title="Access restricted" description="You do not have permission to edit devices." />
        </CardContent>
      </Card>
    );
  }
  let device;
  try {
    device = await scoped(actor).device(params.id);
  } catch {
    notFound();
  }
  if (device.isDemo && device.connectionMethod === "DEMO") {
    // Editing a simulation device is allowed; credentials are not used.
  }
  const [sites, credentials] = await Promise.all([
    prisma.site.findMany({
      where: { companyId: actor.companyId!, deletedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    loadDeviceCredentials(device.id, actor.companyId!).catch(() => null),
  ]);

  const initial: DeviceFormValues = {
    id: device.id,
    name: device.name,
    manufacturer: device.manufacturer,
    model: device.model ?? "",
    host: device.host,
    port: device.port,
    connectionMethod: device.connectionMethod,
    category: device.category,
    siteId: device.siteId ?? "",
    description: device.description ?? "",
    pollingIntervalSeconds: device.pollingIntervalSeconds,
    timeoutMs: device.timeoutMs,
    maxRetries: device.maxRetries,
    useTls: device.useTls,
    verifyTls: device.verifyTls,
    username: credentials?.username ?? "",
    hasStoredPassword: Boolean(credentials),
  };

  return <DeviceForm mode="edit" sites={sites} initial={initial} />;
}
