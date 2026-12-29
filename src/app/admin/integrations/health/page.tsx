import Link from "next/link";
import {
  getIntegrationHealth,
  listConfiguredOrganisations,
  type ProviderHealth,
} from "@/modules/integrations/admin";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Integration Health — Platform Admin" };

const CONNECTIVITY_TONE: Record<ProviderHealth["apiConnectivity"], "green" | "amber" | "red" | "slate"> = {
  operational: "green",
  degraded: "amber",
  offline: "red",
  "not-monitored": "slate",
};

const CONNECTIVITY_LABEL: Record<ProviderHealth["apiConnectivity"], string> = {
  operational: "Operational",
  degraded: "Degraded",
  offline: "Offline",
  "not-monitored": "Not monitored",
};

export default async function IntegrationHealthPage({
  searchParams,
}: {
  searchParams: { provider?: string; company?: string; status?: string };
}) {
  const provider = typeof searchParams.provider === "string" ? searchParams.provider : undefined;
  const companyId = typeof searchParams.company === "string" ? searchParams.company : undefined;
  const status = typeof searchParams.status === "string" ? searchParams.status : undefined;

  const [health, organisations] = await Promise.all([
    getIntegrationHealth({ provider, companyId, status }),
    listConfiguredOrganisations(),
  ]);

  const totalDevices = health.providers.reduce((sum, entry) => sum + entry.devices, 0);
  const totalOffline = health.providers.reduce((sum, entry) => sum + entry.offline, 0);

  return (
    <div>
      <PageHeader
        title="Integration Health"
        description="Central monitoring of provider availability, connector status, API connectivity and connection failures."
      />

      <Card className="mb-6">
        <CardContent>
          <form method="get" className="flex flex-wrap items-end gap-4">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-slate-700">Manufacturer</span>
              <select
                name="provider"
                defaultValue={provider ?? ""}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">All providers</option>
                <option value="hikvision">Hikvision</option>
                <option value="genetec">Genetec</option>
                <option value="milestone">Milestone</option>
                <option value="axis">Axis</option>
              </select>
            </label>

            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-slate-700">Organisation</span>
              <select
                name="company"
                defaultValue={companyId ?? ""}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">All organisations</option>
                {organisations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium text-slate-700">Status</span>
              <select
                name="status"
                defaultValue={status ?? ""}
                className="rounded-md border border-slate-300 px-3 py-2 text-sm"
              >
                <option value="">Any status</option>
                <option value="operational">Operational</option>
                <option value="degraded">Degraded</option>
                <option value="offline">Offline</option>
                <option value="not-monitored">Not monitored</option>
              </select>
            </label>

            <button type="submit" className="rounded-md bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-500">
              Apply filters
            </button>
            <Link href="/admin/integrations/health" className="text-sm text-slate-500 hover:underline">
              Reset
            </Link>
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Providers shown</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{health.providers.length}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Monitored devices</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{totalDevices}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Connection failures</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{totalOffline}</p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Provider connectivity</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Provider</TH>
                  <TH>Connector</TH>
                  <TH>API connectivity</TH>
                  <TH>Healthy</TH>
                  <TH>Warning</TH>
                  <TH>Offline</TH>
                  <TH>Unknown</TH>
                  <TH>Avg. response</TH>
                  <TH>Last communication</TH>
                </TR>
              </THead>
              <TBody>
                {health.providers.map((entry) => (
                  <TR key={entry.key}>
                    <TD>
                      <span className="font-medium text-slate-900">{entry.name}</span>
                    </TD>
                    <TD>
                      {entry.implemented ? (
                        <Badge tone={entry.enabled ? "green" : "red"}>{entry.enabled ? "Enabled" : "Disabled"}</Badge>
                      ) : (
                        <Badge tone="slate">Planned</Badge>
                      )}
                    </TD>
                    <TD>
                      <Badge tone={CONNECTIVITY_TONE[entry.apiConnectivity]}>{CONNECTIVITY_LABEL[entry.apiConnectivity]}</Badge>
                    </TD>
                    <TD className="text-sm text-slate-600">{entry.healthy}</TD>
                    <TD className="text-sm text-slate-600">{entry.warning}</TD>
                    <TD className="text-sm text-slate-600">{entry.offline}</TD>
                    <TD className="text-sm text-slate-600">{entry.unknown}</TD>
                    <TD className="text-sm text-slate-600">{entry.averageLatencyMs != null ? `${entry.averageLatencyMs} ms` : "—"}</TD>
                    <TD className="text-xs text-slate-400">{entry.lastCommunicationAt ? formatDateTime(entry.lastCommunicationAt) : "—"}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
          {health.providers.length === 0 ? <EmptyState title="No providers match the filters" /> : null}
        </CardContent>
      </Card>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Error history</CardTitle>
        </CardHeader>
        <CardContent>
          {health.recentErrors.length === 0 ? (
            <EmptyState title="No integration errors recorded" />
          ) : (
            <ul className="divide-y divide-slate-100">
              {health.recentErrors.map((error) => (
                <li key={error.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                  <span className="min-w-0 truncate text-red-700">
                    <span className="font-medium">{error.action}</span>
                    {error.companyName ? <span className="text-slate-400"> · {error.companyName}</span> : null}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400">{formatDateTime(error.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="pt-2 text-xs text-slate-400">Measured at {formatDateTime(health.measuredAt)}.</p>
        </CardContent>
      </Card>
    </div>
  );
}
