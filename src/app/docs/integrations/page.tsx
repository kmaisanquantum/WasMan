import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shell/page-header";
import { Alert, EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { getIntegrationCatalogue } from "@/modules/integrations";

export const metadata = { title: "Integration documentation — WasMan" };
export const dynamic = "force-dynamic";

export default async function IntegrationDocsPage() {
  const catalogue = await getIntegrationCatalogue();

  return (
    <div className="mx-auto w-full max-w-4xl p-4 sm:p-6">
      <PageHeader
        title="Integration documentation"
        description="How WasMan connects tracking, video, sensors and response systems into one operational view."
      />

      <Alert tone="info" title="Phase 1 status">
        No integration is implemented or connected in Phase 1. These adapters exist so later phases can
        plug in without changing the core company, customer, site or user modules. Support for a specific
        protocol, device or platform is confirmed during solution design.
      </Alert>

      {catalogue.length === 0 ? (
        <Card className="mt-6">
          <EmptyState title="Integration catalogue not initialized" />
        </Card>
      ) : (
        <div className="mt-6 space-y-4">
          {catalogue.map((integration) => (
            <div key={integration.key} id={integration.key}>
              <Card>
                <CardHeader>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CardTitle>
                      {integration.name}{" "}
                      <span className="text-sm font-normal text-slate-400">({integration.category})</span>
                    </CardTitle>
                    <Badge tone="slate">Planned</Badge>
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-slate-600">{integration.description}</p>
                  <p className="mt-2 text-xs text-slate-400">
                    Not configured · Availability confirmed during solution design.
                  </p>
                </CardContent>
              </Card>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
