import { PlannedProviderPanel } from "../planned-provider";

export const dynamic = "force-dynamic";
export const metadata = { title: "Milestone — Platform Admin" };

export default function MilestonePage() {
  return <PlannedProviderPanel providerKey="milestone" />;
}
