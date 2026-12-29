import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { DeviceForm } from "../device-form";

export const dynamic = "force-dynamic";

export default async function NewDevicePage({
  searchParams,
}: {
  searchParams: { host?: string; port?: string; method?: string };
}) {
  const actor = await requireTenant();
  if (!actor.permissions.includes("devices:write")) {
    return (
      <Card>
        <CardContent>
          <EmptyState title="Access restricted" description="You do not have permission to add devices." />
        </CardContent>
      </Card>
    );
  }
  const sites = await prisma.site.findMany({
    where: { companyId: actor.companyId!, deletedAt: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  const method = ["ISAPI", "ONVIF", "OPENAPI", "SDK", "DEMO"].includes(searchParams.method ?? "")
    ? (searchParams.method as string)
    : "ISAPI";
  const port = Number.parseInt(searchParams.port ?? "", 10);

  return (
    <DeviceForm
      mode="create"
      sites={sites}
      initial={{
        name: "",
        manufacturer: "Hikvision",
        model: "",
        host: searchParams.host ?? "",
        port: Number.isFinite(port) && port > 0 ? port : 80,
        connectionMethod: method,
        category: "IP_CAMERA",
        siteId: "",
        description: "",
        pollingIntervalSeconds: 300,
        timeoutMs: 8000,
        maxRetries: 1,
        useTls: true,
        verifyTls: true,
        username: "",
        hasStoredPassword: false,
      }}
    />
  );
}
