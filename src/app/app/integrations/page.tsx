import Link from "next/link";
import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/subscription";
import { getIntegrationCatalogue } from "@/modules/integrations";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/empty-state";
import { getHikvisionOverview } from "@/modules/integrations/overview";

export const dynamic = "force-dynamic";

export default async function IntegrationsPage() {
  const actor = await requireTenant();
  const canView = actor.permissions.includes("integrations:read") || actor.permissions.includes("devices:read");
  if (!canView) {
    return (
      <div>
        <PageHeader title="Integrations" />
        <Card>
          <CardContent>
            <EmptyState title="Access restricted" description="You do not have permission to view integrations." />
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!(await hasModule(actor.companyId!, "integrations"))) {
    return (
      <div>
        <PageHeader title="Integrations" />
        <Card>
          <CardContent>
            <EmptyState
              title="Integrations are not included in your plan"
              description="Upgrade your subscription to access the integration directory."
            />
            <p className="mt-3 text-center text-sm">
              <Link href="/app/subscription" className="text-brand-600 hover:underline">
                View plans and subscription →
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const [providers, catalogue, overview] = await Promise.all([
    prisma.integration.findMany({ where: { category: "Manufacturer" }, orderBy: [{ implemented: "desc" }, { name: "asc" }] }),
    getIntegrationCatalogue(),
    actor.permissions.includes("devices:read") ? getHikvisionOverview(actor.companyId!) : Promise.resolve(null),
  ]);
  const connectivity = catalogue.filter((item) => item.category !== "Manufacturer");

  return (
    <div>
      <PageHeader
        title="Integrations"
        description="Connect manufacturers and security systems into one WasMan operational view."
        actions={
          <Link href="/app/capabilities" className="text-sm font-medium text-brand-600 hover:underline">
            View capabilities →
          </Link>
        }
      />

      <div className="mb-6">
        <Alert tone="info" title="Manufacturer integrations">
          Hikvision is implemented: ISAPI and ONVIF device management, health monitoring, security events and
          gateway-based live streaming. Genetec, Milestone, Axis and other manufacturers are planned and cannot be
          connected yet. The remaining connectivity options are Phase 1 placeholders.
        </Alert>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {providers.map((provider) => {
          const available = provider.implemented;
          return (
            <Card key={provider.key}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle>{provider.name}</CardTitle>
                  <Badge tone={available ? "green" : "slate"} className="whitespace-nowrap">
                    {available ? "Available" : "Planned"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-slate-600">{provider.description}</p>
                {provider.key === "hikvision" && overview ? (
                  <div className="grid grid-cols-2 gap-2 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <span>Devices: <strong>{overview.devices}</strong></span>
                    <span>Online: <strong>{overview.connected}</strong></span>
                    <span>Cameras: <strong>{overview.cameras}</strong></span>
                    <span>Open alarms: <strong>{overview.openEvents}</strong></span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="uppercase tracking-wide">Manufacturer</span>
                  {available ? (
                    <Link href="/app/integrations/hikvision" className="font-medium text-brand-600 hover:underline">
                      Manage Hikvision →
                    </Link>
                  ) : (
                    <Link href={`/app/integrations/${provider.key}`} className="text-brand-600 hover:underline">
                      Status →
                    </Link>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="mt-8">
        <h2 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-500">Connectivity options</h2>
        {connectivity.length === 0 ? (
          <Card>
            <EmptyState title="Connectivity catalogue not initialized" description="Run the database seed." />
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {connectivity.map((integration) => (
              <Card key={integration.key}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle>{integration.name}</CardTitle>
                    <Badge tone="slate" className="whitespace-nowrap">
                      Planned
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <p className="text-sm text-slate-600">{integration.description}</p>
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="uppercase tracking-wide">{integration.category}</span>
                    <Link href={integration.docsUrl ?? `/docs/integrations#${integration.key}`} className="text-brand-600 hover:underline">
                      Documentation
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
