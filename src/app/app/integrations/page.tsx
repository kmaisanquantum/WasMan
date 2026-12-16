import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/subscription";
import Link from "next/link";
import { getAdapter } from "@/modules/integrations";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/empty-state";
import { CONNECTIVITY_OPTIONS } from "@/lib/capabilities";
import { formatDateTime } from "@/lib/utils";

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
    prisma.integration.findMany(),
    prisma.integrationConfiguration.findMany({
      where: { companyId: actor.companyId! },
      include: { integration: { select: { key: true } } },
    }),
  ]);
  const integrationByKey = new Map(catalogue.map((integration) => [integration.key, integration]));
  const configByKey = new Map(configs.map((config) => [config.integration.key, config]));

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

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {CONNECTIVITY_OPTIONS.map((option) => {
          const integration = integrationByKey.get(option.key);
          const config = configByKey.get(option.key);
          const adapter = getAdapter(option.key);
          const name = integration?.name ?? option.name;
          const description = integration?.description ?? `${option.description} Scoped per deployment.`;
          const category = integration?.category ?? option.category;
          const docsHref = integration?.docsUrl ?? `/docs/integrations#${option.key}`;

          return (
            <Card key={option.key}>
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <CardTitle>{name}</CardTitle>
                  <div className="flex flex-col items-end gap-1">
                    <Badge tone="slate" className="whitespace-nowrap">Scoped per deployment</Badge>
                    <StatusBadge status={config?.status ?? "NOT_CONFIGURED"} />
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-slate-600">{description}</p>
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span className="uppercase tracking-wide">{category}</span>
                  <Link href={docsHref} className="text-brand-600 hover:underline">
                    Documentation
                  </Link>
                </div>
                <div className="space-y-1 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-500">
                  <p>Configuration: {config ? config.status.replace(/_/g, " ") : "Not configured"}</p>
                  <p>Last connection check: {config?.lastCheckedAt ? formatDateTime(config.lastCheckedAt) : "Never"}</p>
                  <p>
                    Adapter:{" "}
                    {adapter ? (adapter.implemented ? "available" : "registered placeholder") : "not registered"}
                  </p>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
