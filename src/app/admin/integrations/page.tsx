import Link from "next/link";
import {
  getProviderRegistry,
  getIntegrationLogs,
  getIntegrationErrors,
  stateLabel,
  type ProviderMethod,
} from "@/modules/integrations/admin";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Alert, EmptyState } from "@/components/ui/empty-state";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";
import { toggleProviderAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Integration Providers — Platform Admin" };

const DETAIL_KEYS = new Set(["hikvision", "genetec", "milestone", "axis"]);

function methodTone(status: ProviderMethod["status"]) {
  return status === "implemented" ? "green" : status === "requires-credentials" ? "amber" : "slate";
}

export default async function IntegrationProvidersPage() {
  const [providers, logs, errors] = await Promise.all([
    getProviderRegistry(),
    getIntegrationLogs(15),
    getIntegrationErrors(10),
  ]);

  return (
    <div>
      <PageHeader
        title="Integration Providers"
        description="Central manufacturer and provider registry. Enable shipped connectors and control which organisations can use them."
        actions={
          <Link href="/admin/integrations/health" className="text-sm font-medium text-brand-600 hover:underline">
            Integration health →
          </Link>
        }
      />

      <div className="mb-6">
        <Alert tone="info" title="Only shipped connectors can be enabled">
          Hikvision is implemented. Genetec, Milestone and Axis are registered as planned and cannot be
          enabled or connected. Planned providers are never represented as completed integrations.
        </Alert>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Registered providers</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR>
                  <TH>Provider</TH>
                  <TH>Status</TH>
                  <TH>Connector</TH>
                  <TH>Integration methods</TH>
                  <TH>Organisations</TH>
                  <TH>Devices</TH>
                  <TH>Health</TH>
                  <TH className="text-right">Actions</TH>
                </TR>
              </THead>
              <TBody>
                {providers.map((provider) => (
                  <TR key={provider.key}>
                    <TD>
                      <p className="font-medium text-slate-900">{provider.name}</p>
                      <p className="text-xs text-slate-400">{provider.category}</p>
                    </TD>
                    <TD>
                      <Badge tone={provider.implemented ? (provider.enabled ? "green" : "red") : "slate"}>
                        {stateLabel(provider)}
                      </Badge>
                    </TD>
                    <TD className="text-sm text-slate-600">{provider.connectorVersion}</TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        {provider.methods.map((method) => (
                          <Badge key={method.method} tone={methodTone(method.status)} className="whitespace-nowrap">
                            {method.method}
                          </Badge>
                        ))}
                      </div>
                    </TD>
                    <TD className="text-sm text-slate-600">
                      {provider.implemented ? (
                        <span>
                          <strong>{provider.connectedOrganisations}</strong>
                          <span className="text-slate-400"> / {provider.configuredOrganisations}</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </TD>
                    <TD className="text-sm text-slate-600">
                      {provider.implemented ? (
                        <span>
                          {provider.devices}
                          <span className="text-slate-400"> ({provider.online} online)</span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </TD>
                    <TD className="text-sm text-slate-600">
                      {provider.healthPercent != null ? `${provider.healthPercent}%` : "—"}
                    </TD>
                    <TD>
                      <div className="flex items-center justify-end gap-2">
                        {provider.implemented ? (
                          provider.enabled ? (
                            <ConfirmButton
                              label="Disable"
                              title={`Disable ${provider.name} platform-wide?`}
                              description="Organisations will not be able to connect new devices through this provider."
                              confirmLabel="Disable"
                              variant="destructive"
                              size="sm"
                              action={toggleProviderAction}
                              fields={{ key: provider.key, enabled: false }}
                            />
                          ) : (
                            <ConfirmButton
                              label="Enable"
                              title={`Enable ${provider.name} platform-wide?`}
                              description="Restores the connector for authorised organisations."
                              confirmLabel="Enable"
                              variant="success"
                              size="sm"
                              action={toggleProviderAction}
                              fields={{ key: provider.key, enabled: true }}
                            />
                          )
                        ) : (
                          <Badge tone="slate">Planned</Badge>
                        )}
                        {DETAIL_KEYS.has(provider.key) ? (
                          <Link
                            href={`/admin/integrations/${provider.key}`}
                            className="text-sm font-medium text-brand-600 hover:underline"
                          >
                            Open
                          </Link>
                        ) : null}
                      </div>
                    </TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent integration activity</CardTitle>
          </CardHeader>
          <CardContent>
            {logs.length === 0 ? (
              <EmptyState title="No integration activity yet" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {logs.map((log) => (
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

        <Card>
          <CardHeader>
            <CardTitle>Recent integration errors</CardTitle>
          </CardHeader>
          <CardContent>
            {errors.length === 0 ? (
              <EmptyState title="No integration errors recorded" />
            ) : (
              <ul className="divide-y divide-slate-100">
                {errors.map((log) => (
                  <li key={log.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="min-w-0 truncate text-red-700">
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
    </div>
  );
}
