import { PlannedProviderPanel } from "../planned-provider";

export const dynamic = "force-dynamic";
export const metadata = { title: "Genetec — Platform Admin" };

export default function GenetecPage() {
  return <PlannedProviderPanel providerKey="genetec" />;
}
