import { requirePortal } from "@/lib/tenant";
import { PageHeader } from "@/components/shell/page-header";
import { Card } from "@/components/ui/card";
import { ComingSoon } from "@/components/ui/empty-state";

export const metadata = { title: "Shared incidents — Customer Portal" };

export default async function PortalIncidentsPage() {
  await requirePortal();

  return (
    <>
      <PageHeader title="Shared incidents" description="Incidents your security provider will share with you." />

      <Card>
        <ComingSoon
          title="Shared incidents are coming soon"
          description="Incident updates from your security provider will appear here in a future release."
        />
      </Card>
    </>
  );
}
