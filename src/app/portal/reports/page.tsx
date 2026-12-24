import { requirePortal } from "@/lib/tenant";
import { PageHeader } from "@/components/shell/page-header";
import { Card } from "@/components/ui/card";
import { ComingSoon } from "@/components/ui/empty-state";

export const metadata = { title: "Reports — Customer Portal" };

export default async function PortalReportsPage() {
  await requirePortal();

  return (
    <>
      <PageHeader title="Reports" description="Reports your security provider will share with you." />

      <Card>
        <ComingSoon
          title="Customer reports are coming soon"
          description="Your security provider will be able to publish reports here in a future release."
        />
      </Card>
    </>
  );
}
