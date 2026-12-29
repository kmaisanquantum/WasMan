import Link from "next/link";
import { notFound } from "next/navigation";
import { requireTenant } from "@/lib/tenant";
import { hasModule } from "@/lib/subscription";
import { MANUFACTURER_PROVIDERS } from "@/lib/capabilities";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ComingSoon } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

const PLANNED = MANUFACTURER_PROVIDERS.filter((provider) => !provider.implemented);

export default async function PlannedProviderPage({ params }: { params: { provider: string } }) {
  const provider = PLANNED.find((entry) => entry.key === params.provider);
  if (!provider) notFound();
  const actor = await requireTenant();
  if (!actor.permissions.includes("integrations:read") && !actor.permissions.includes("devices:read")) {
    return (
      <Card>
        <CardContent>
          <p className="py-8 text-center text-sm text-slate-500">You do not have permission to view integrations.</p>
        </CardContent>
      </Card>
    );
  }
  if (!(await hasModule(actor.companyId!, "integrations"))) {
    return (
      <Card>
        <CardContent>
          <p className="py-8 text-center text-sm text-slate-500">The integrations module is not included in your plan.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div>
      <PageHeader
        title={provider.name}
        description={provider.description}
        actions={
          <Link href="/app/integrations">
            <Button variant="outline" size="sm">
              All integrations
            </Button>
          </Link>
        }
      />
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle>Integration status</CardTitle>
            <Badge tone="slate">Not implemented</Badge>
          </div>
        </CardHeader>
        <CardContent>
          <ComingSoon
            title={`${provider.name} is planned`}
            description="This manufacturer connector is not implemented in this release. No devices, streams, events or connection tests are available, and nothing is presented as connected. Hikvision is the only implemented manufacturer integration."
          />
        </CardContent>
      </Card>
    </div>
  );
}
