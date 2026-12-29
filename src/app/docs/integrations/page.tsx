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

      <Alert tone="info" title="Current status">
        Hikvision is implemented for organisations on a plan that includes integrations: ISAPI and ONVIF
        device management, health monitoring, security events and gateway-based live streaming. Genetec,
        Milestone, Axis and other manufacturers are planned and cannot be connected yet.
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
                    {integration.implemented ? <Badge tone="green">Available</Badge> : <Badge tone="slate">Planned</Badge>}
                  </div>
                </CardHeader>
                <CardContent>
                  <p className="text-sm text-slate-600">{integration.description}</p>
                  <p className="mt-2 text-xs text-slate-400">
                    {integration.implemented
                      ? "Implemented · Connect from the company workspace under Integrations → Hikvision."
                      : "Not implemented · Availability confirmed during solution design."}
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
