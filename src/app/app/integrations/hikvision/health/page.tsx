import Link from "next/link";
import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { Card, CardContent, CardHeader, CardTitle, StatCard } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Alert } from "@/components/ui/empty-state";
import { formatDateTime } from "@/lib/utils";
import { effectiveIntervalSeconds } from "@/modules/integrations/monitoring";
import { ActionButton } from "../action-button";
import { HealthCheckButton } from "../devices/device-buttons";
import { runCompanyHealthChecksAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function HealthPage() {
  const actor = await requireTenant();
  if (!actor.permissions.includes("devices:read")) {
    return (
      <Card>
        <CardContent>
          <EmptyState title="Access restricted" description="You do not have permission to view device health." />
        </CardContent>
      </Card>
    );
  }
  const companyId = actor.companyId!;
  const canWrite = actor.permissions.includes("devices:write");
  const [devices, failures] = await Promise.all([
    prisma.device.findMany({
      where: { companyId, deletedAt: null, integration: { key: "hikvision" } },
      include: {
        site: { select: { id: true, name: true } },
        healthRecords: { orderBy: { checkedAt: "desc" }, take: 1 },
      },
      orderBy: [{ status: "asc" }, { name: "asc" }],
    }),
    prisma.deviceHealthRecord.findMany({
      where: { companyId, status: "OFFLINE", checkedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      include: { device: { select: { id: true, name: true } } },
      orderBy: { checkedAt: "desc" },
      take: 10,
    }),
  ]);

  const healthy = devices.filter((device) => device.status === "ONLINE").length;
  const warning = devices.filter((device) => device.status === "WARNING").length;
  const offline = devices.filter((device) => device.status === "OFFLINE").length;
  const unknown = devices.filter((device) => device.status === "UNKNOWN").length;
  const simulated = devices.filter((device) => device.isDemo || device.connectionMethod === "DEMO").length;
  const schedulerConfigured = Boolean(process.env.SCHEDULER_SECRET);

  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Healthy" value={healthy} hint="Devices online at the last check" />
        <StatCard label="Warning" value={warning} hint="Reachable with degraded channels" />
        <StatCard label="Offline" value={offline} hint="Failed the last health check" />
        <StatCard label="Never checked / unknown" value={unknown} hint={`${simulated} simulation device(s) excluded`} />
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          Polling honours each device interval and the server-wide minimum ({process.env.HIKVISION_MIN_POLL_SECONDS ?? "60"}s).
        </p>
        {canWrite ? <ActionButton action={runCompanyHealthChecksAction} label="Run health checks" /> : null}
      </div>

      {!schedulerConfigured ? (
        <div className="mt-4">
          <Alert tone="info" title="Scheduler not configured">
            Automatic checks require SCHEDULER_SECRET and a Coolify scheduled task calling
            POST /api/integrations/health. Manual checks work without it.
          </Alert>
        </div>
      ) : null}

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Device health</CardTitle>
        </CardHeader>
        <CardContent>
          {devices.length === 0 ? (
            <EmptyState
              title="No devices to monitor"
              description="Connect a Hikvision device, then run a health check."
              action={
                canWrite ? (
                  <Link href="/app/integrations/hikvision/devices/new" className="text-sm font-medium text-brand-600 hover:underline">
                    Connect device →
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Device</TH>
                  <TH>Site</TH>
                  <TH>Status</TH>
                  <TH>Last successful contact</TH>
                  <TH>Last check</TH>
                  <TH>Latency</TH>
                  <TH>Next poll</TH>
                  <TH>Message</TH>
                  <TH className="text-right">Actions</TH>
                </TR>
              </THead>
              <TBody>
                {devices.map((device) => {
                  const latest = device.healthRecords[0];
                  const nextPoll = device.lastHealthCheckAt
                    ? new Date(device.lastHealthCheckAt.getTime() + effectiveIntervalSeconds(device) * 1000)
                    : null;
                  return (
                    <TR key={device.id}>
                      <TD>
                        <Link href={`/app/integrations/hikvision/devices/${device.id}`} className="font-medium text-slate-900 hover:text-brand-600">
                          {device.name}
                        </Link>
                        <p className="text-xs text-slate-400">{device.connectionMethod}</p>
                      </TD>
                      <TD>{device.site?.name ?? "—"}</TD>
                      <TD><StatusBadge status={device.status} /></TD>
                      <TD className="text-xs text-slate-500">{formatDateTime(device.lastSeenAt)}</TD>
                      <TD className="text-xs text-slate-500">{formatDateTime(device.lastHealthCheckAt)}</TD>
                      <TD>{latest?.latencyMs !== null && latest?.latencyMs !== undefined ? `${latest.latencyMs} ms` : "—"}</TD>
                      <TD className="text-xs text-slate-500">{nextPoll ? formatDateTime(nextPoll) : "—"}</TD>
                      <TD className="max-w-[220px] truncate text-xs text-slate-500">
                        {device.isDemo || device.connectionMethod === "DEMO"
                          ? "Simulation — excluded from monitoring"
                          : latest?.message ?? device.statusMessage ?? "—"}
                      </TD>
                      <TD>
                        {canWrite && !device.isDemo && device.connectionMethod !== "DEMO" ? (
                          <HealthCheckButton deviceId={device.id} />
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Recent connection failures (24 hours)</CardTitle>
        </CardHeader>
        <CardContent>
          {failures.length === 0 ? (
            <p className="text-sm text-slate-500">No failed health checks in the last 24 hours.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {failures.map((failure) => (
                <li key={failure.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                  <span className="text-slate-700">
                    <Link href={`/app/integrations/hikvision/devices/${failure.device.id}`} className="font-medium text-brand-600 hover:underline">
                      {failure.device.name}
                    </Link>{" "}
                    · {failure.message ?? "No response"}
                  </span>
                  <span className="text-xs text-slate-400">{formatDateTime(failure.checkedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
