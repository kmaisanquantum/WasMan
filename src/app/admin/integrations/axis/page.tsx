import { PlannedProviderPanel } from "../planned-provider";

export const dynamic = "force-dynamic";
export const metadata = { title: "Axis — Platform Admin" };

export default function AxisPage() {
  return <PlannedProviderPanel providerKey="axis" />;
}
