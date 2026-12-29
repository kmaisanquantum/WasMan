import Link from "next/link";
import {
  getHikvisionAdminDashboard,
  getOrganisationAccess,
  stateLabel,
  type ProviderMethod,
} from "@/modules/integrations/admin";
import { openApiReadiness, sdkStatus } from "@/modules/integrations/hikvision/openapi";
import { mediaGatewayConfig } from "@/modules/integrations/core/media-gateway";
import { describeNetworkPolicy } from "@/modules/integrations/security/network-policy";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle, StatCard } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Alert, EmptyState } from "@/components/ui/empty-state";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";
import { OrganisationAccessTable } from "../organisation-access";
import { toggleProviderAction } from "../actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hikvision — Platform Admin" };

function methodTone(status: ProviderMethod["status"]) {
  return status === "implemented" ? "green" : status === "requires-credentials" ? "amber" : "slate";
}

function methodLabel(status: ProviderMethod["status"]) {
  return status === "implemented"
    ? "Implemented"
    : status === "requires-credentials"
      ? "Requires credentials"
      : status === "not-integrated"
        ? "Not integrated"
        : "Planned";
}

export default async function HikvisionAdminPage() {
  const data = await getHikvisionAdminDashboard();
  if (!data) {
    return (
      <div>
        <PageHeader title="Hikvision" />
        <Alert tone="error" title="Provider not initialised">
          The Hikvision provider row is missing. Run the database seed.
        </Alert>
      </div>
    );
  }

  const { integration, stats } = data;
  const openApi = openApiReadiness();
  const sdk = sdkStatus();
  const gateway = mediaGatewayConfig();
  const policy = describeNetworkPolicy();
  const access = await getOrganisationAccess(integration.id);

  return (
    <div>
      <PageHeader
        title="Hikvision"
        description="Manufacturer administration, configuration status and integration health."
        actions={
          <div className="flex items-center gap-2">
            <Badge tone={integration.enabled ? "green" : "red"}>{stateLabel(integration)}</Badge>
            {integration.enabled ? (
              <ConfirmButton
                label="Disable platform-wide"
                title="Disable Hikvision platform-wide?"
                description="Organisations will not be able to connect new Hikvision devices. Existing devices are unaffected."
                confirmLabel="Disable"
                variant="destructive"
                size="sm"
                action={toggleProviderAction}
                fields={{ key: "hikvision", enabled: false }}
              />
            ) : (
              <ConfirmButton
                label="Enable platform-wide"
                title="Enable Hikvision platform-wide?"
                description="Restores the connector for authorised organisations."
                confirmLabel="Enable"
                variant="success"
                size="sm"
                action={toggleProviderAction}
                fields={{ key: "hikvision", enabled: true }}
              />
            )}
          </div>
        }
      />

      {!integration.enabled ? (
        <div className="mb-4">
          <Alert tone="warning" title="Provider disabled">
            Hikvision is disabled platform-wide. Company workspaces cannot connect new devices until it
            is re-enabled.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Provider status" value={<span className="text-lg">{stateLabel(integration)}</span>} hint={`Connector v${data.connectorVersion}`} />
        <StatCard label="Connected organisations" value={data.connectedOrganisations} hint={`${data.configuredOrganisations} configured`} />
        <StatCard label="Total devices" value={stats.devices} hint={`${stats.online} online`} />
        <StatCard label="Total cameras" value={stats.cameras} hint="Enabled channels" />
        <StatCard label="Active NVRs" value={data.activeNvrs} hint="Online recorders" />
        <StatCard label="Offline devices" value={data.offline} hint="Failed connections" />
        <StatCard label="Active alarms" value={data.activeAlarms} hint="Unacknowledged high/critical" />
        <StatCard label="Last synchronisation" value={<span className="text-lg">{formatDateTime(stats.lastSyncedAt)}</span>} hint={stats.healthPercent != null ? `${stats.healthPercent}% online` : "Not monitored"} />
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Integration methods</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {data.methods.map((method) => (
              <div key={method.method} className="flex items-center justify-between text-sm">
                <span className="text-slate-700">{method.method}</span>
                <Badge tone={methodTone(method.status)}>{methodLabel(method.status)}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>API configuration status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-slate-700">Hikvision OpenAPI</span>
              <Badge tone={openApi.configured ? "green" : "amber"}>{openApi.configured ? "Configured" : "Credentials required"}</Badge>
            </div>
            <p className="text-xs text-slate-500">{openApi.note}</p>
            <div className="flex items-center justify-between pt-2">
              <span className="text-slate-700">Hikvision SDK</span>
              <Badge tone="slate">{sdk.available ? "Available" : "Not integrated"}</Badge>
            </div>
            <p className="text-xs text-slate-500">{sdk.note}</p>
            <div className="flex items-center justify-between pt-2">
              <span className="text-slate-700">Media gateway (HLS)</span>
              <Badge tone={gateway.configured ? "green" : "amber"}>{gateway.configured ? "Configured" : "Not configured"}</Badge>
            </div>
            {gateway.missing.length > 0 ? (
              <p className="text-xs text-slate-500">Missing: {gateway.missing.join(", ")}</p>
            ) : null}
            <div className="flex items-center justify-between pt-2">
              <span className="text-slate-700">Last configuration check</span>
              <span className="text-xs text-slate-400">
                {access.find((row) => row.lastCheckedAt)?.lastCheckedAt
                  ? formatDateTime(access.find((row) => row.lastCheckedAt)!.lastCheckedAt!)
                  : "—"}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent alarms</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {data.recentEvents.length === 0 ? (
              <EmptyState title="No events recorded" />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Event</TH>
                    <TH>Organisation</TH>
                    <TH>Severity</TH>
                    <TH>When</TH>
                  </TR>
                </THead>
                <TBody>
                  {data.recentEvents.map((event) => (
                    <TR key={event.id}>
                      <TD>
                        <p className="font-medium text-slate-900">{event.title}</p>
                        <p className="text-xs text-slate-400">{event.device?.name ?? "—"}</p>
                      </TD>
                      <TD className="text-sm text-slate-600">{event.company.name}</TD>
                      <TD>
                        <StatusBadge status={event.severity} />
                      </TD>
                      <TD className="text-xs text-slate-400">{formatDateTime(event.occurredAt)}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent integration events</CardTitle>
          </CardHeader>
          <CardContent>
            {data.recentLogs.length === 0 ? (
              <EmptyState title="No integration activity yet" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.recentLogs.map((log) => (
                  <li key={log.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-slate-700">
                      <span className="font-medium">{log.action}</span>
                      {log.companyName ? <span className="text-slate-400"> · {log.companyName}</span> : null}
                    </span>
                    <span className="shrink-0 text-xs text-slate-400">{formatDateTime(log.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="mt-6">
        <CardHeader>
          <CardTitle>Organisation access control</CardTitle>
          <p className="mt-1 text-sm text-slate-500">
            Grant or revoke Hikvision access per organisation. Access is enforced server-side: a company
            without access cannot register or use Hikvision devices.
          </p>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <OrganisationAccessTable providerKey="hikvision" rows={access} />
          </div>
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Device network policy</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            {policy.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p className="pt-2 text-xs text-slate-400">
              Configured with HIKVISION_ALLOW_PRIVATE_NETWORKS, HIKVISION_ALLOW_PUBLIC_NETWORKS and
              HIKVISION_ALLOWED_HOSTS.
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent errors</CardTitle>
          </CardHeader>
          <CardContent>
            {data.recentErrors.length === 0 ? (
              <EmptyState title="No integration errors recorded" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.recentErrors.map((log) => (
                  <li key={log.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-red-700">{log.action}</span>
                    <span className="shrink-0 text-xs text-slate-400">{formatDateTime(log.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
            <p className="pt-2 text-xs text-slate-400">
              Full history is available in the{" "}
              <Link href="/admin/audit" className="text-brand-600 hover:underline">
                audit log
              </Link>
              .
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
