import Link from "next/link";
import { requireTenant } from "@/lib/tenant";
import { hasModule } from "@/lib/subscription";
import { getProviderAccess } from "@/modules/integrations/access";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { HikvisionTabs } from "./tabs";

export const metadata = { title: "Hikvision — WasMan" };
export const dynamic = "force-dynamic";

export default async function HikvisionLayout({ children }: { children: React.ReactNode }) {
  const actor = await requireTenant();
  const allowed = actor.permissions.includes("devices:read") || actor.permissions.includes("integrations:read");
  if (!allowed) {
    return (
      <div>
        <PageHeader title="Hikvision" />
        <Card>
          <CardContent>
            <EmptyState title="Access restricted" description="You do not have permission to view integration devices." />
          </CardContent>
        </Card>
      </div>
    );
  }
  if (!(await hasModule(actor.companyId!, "integrations"))) {
    return (
      <div>
        <PageHeader title="Hikvision" />
        <Card>
          <CardContent>
            <EmptyState
              title="Integrations are not included in your plan"
              description="Upgrade to Professional or Enterprise to connect Hikvision devices."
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

  const access = await getProviderAccess(actor.companyId!, "hikvision");
  if (!access.allowed) {
    return (
      <div>
        <PageHeader title="Hikvision" />
        <Card>
          <CardContent>
            <EmptyState title="Integration unavailable" description={access.reason} />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Hikvision"
        description="Manage Hikvision cameras, recorders and access control from one workspace."
        actions={
          actor.permissions.includes("devices:write") ? (
            <Link href="/app/integrations/hikvision/devices/new">
              <Button>Connect Hikvision device</Button>
            </Link>
          ) : null
        }
      />
      <HikvisionTabs />
      {children}
    </div>
  );
}
