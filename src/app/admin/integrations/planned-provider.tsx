import Link from "next/link";
import { getProviderByKey } from "@/modules/integrations/admin";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/empty-state";

/**
 * Planned provider page. Used for Genetec, Milestone and Axis. These pages must never imply a
 * working connector: no connection status, no device counts, no fabricated capabilities.
 */
export async function PlannedProviderPanel({ providerKey }: { providerKey: string }) {
  const provider = await getProviderByKey(providerKey);
  if (!provider || provider.integration.implemented) {
    // Guard against misuse: an implemented provider must use its own dedicated admin page.
    return (
      <div>
        <PageHeader title="Provider" />
        <Alert tone="error" title="Provider not available">
          This provider is not registered as a planned integration.
        </Alert>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title={provider.integration.name}
        description={provider.integration.description}
        actions={<Badge tone="slate">Planned</Badge>}
      />

      <div className="mb-6">
        <Alert tone="warning" title="No connector is implemented">
          {provider.integration.name} is registered as a planned manufacturer. No connector, device
          discovery, video or event integration exists for it yet, and it cannot be connected. It is
          listed so the platform roadmap and vendor assessments are transparent.
        </Alert>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Provider details</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <Row label="Provider key" value={provider.integration.key} />
            <Row label="Category" value={provider.integration.category} />
            <Row label="Integration state" value={<Badge tone="slate">Planned</Badge>} />
            <Row label="Connector version" value="Not applicable" />
            <Row
              label="Documentation"
              value={
                provider.integration.docsUrl ? (
                  <Link href={provider.integration.docsUrl} className="text-brand-600 hover:underline">
                    Integration documentation ↗
                  </Link>
                ) : (
                  "—"
                )
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Supported integration methods</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {provider.methods.map((method) => (
              <div key={method.method} className="flex items-center justify-between text-sm">
                <span className="text-slate-700">{method.method}</span>
                <Badge tone="slate">Not implemented</Badge>
              </div>
            ))}
            <p className="pt-1 text-xs text-slate-400">
              Methods are defined only once an official, documented connector is implemented. Nothing
              is represented as working before it is.
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-slate-400">{label}</span>
      <span className="text-right text-slate-700">{value}</span>
    </div>
  );
}
