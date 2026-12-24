import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/subscription";
import Link from "next/link";
import { getIntegrationCatalogue } from "@/modules/integrations";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/empty-state";

export const dynamic = "force-dynamic";

export default async function IntegrationsPage() {
  const actor = await requireTenant();
  if (!actor.permissions.includes("integrations:read")) {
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

  const [catalogue, configs] = await Promise.all([
    getIntegrationCatalogue(),
    prisma.integrationConfiguration.findMany({
      where: { companyId: actor.companyId! },
      select: { integrationId: true },
    }),
  ]);
  const configuredIds = new Set(configs.map((config) => config.integrationId));

  return (
    <div>
      <PageHeader
        title="Integrations & connectivity"
        description="Connect tracking, video, sensors and response systems into one WasMan operational view."
        actions={
          <Link href="/app/capabilities" className="text-sm font-medium text-brand-600 hover:underline">
            View capabilities →
          </Link>
        }
      />

      <div className="mb-6">
        <Alert tone="info" title="Phase 1 connectivity">
          These connectivity options are placeholders in Phase 1. No integration can be configured or shown
          as &ldquo;Connected&rdquo; yet. Support for a specific protocol, device or platform is confirmed
          during solution design.
        </Alert>
      </div>

      {catalogue.length === 0 ? (
        <Card>
          <EmptyState
            title="Integration catalogue not initialized"
            description="The platform administrator needs to seed the integration catalogue before it can be displayed."
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {catalogue.map((integration) => (
            <Card key={integration.key}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle>{integration.name}</CardTitle>
                  <Badge tone="slate" className="whitespace-nowrap">Planned</Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-slate-600">{integration.description}</p>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="uppercase tracking-wide">{integration.category}</span>
                  <Link href={integration.docsUrl ?? `/docs/integrations#${integration.key}`} className="text-brand-600 hover:underline">
                    Documentation
                  </Link>
                </div>
                <div className="space-y-1 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  <p>Configuration: {configuredIds.has(integration.id) ? "record present" : "Not configured"}</p>
                  <p>Connection: Not available in Phase 1</p>
                  <p>Adapter: registered placeholder</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
