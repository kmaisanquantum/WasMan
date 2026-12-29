import Link from "next/link";
import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { getHikvisionOverview } from "@/modules/integrations/overview";
import { openApiReadiness, sdkStatus } from "@/modules/integrations/hikvision/openapi";
import { mediaGatewayConfig } from "@/modules/integrations/core/media-gateway";
import { describeNetworkPolicy } from "@/modules/integrations/security/network-policy";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription, StatCard } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Alert, EmptyState } from "@/components/ui/empty-state";
import { formatDateTime } from "@/lib/utils";
import { ActionButton } from "./action-button";
import { syncAllDevicesAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function HikvisionOverviewPage() {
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
  const [overview, devices, recentEvents, demoCount] = await Promise.all([
    getHikvisionOverview(companyId),
    prisma.device.findMany({
      where: { companyId, deletedAt: null, integration: { key: "hikvision" } },
      include: { site: true, healthRecords: { orderBy: { checkedAt: "desc" }, take: 1 }, _count: { select: { channels: true } } },
      orderBy: { name: "asc" },
      take: 8,
    }),
    prisma.securityEvent.findMany({
      where: { companyId },
      include: { device: { select: { id: true, name: true } }, site: { select: { id: true, name: true } }, channel: true },
      orderBy: { occurredAt: "desc" },
      take: 5,
    }),
    prisma.device.count({ where: { companyId, deletedAt: null, isDemo: true } }),
  ]);

  const openApi = openApiReadiness();
  const sdk = sdkStatus();
  const gateway = mediaGatewayConfig();
  const policy = describeNetworkPolicy();

  const integrationStatus =
    overview.devices === 0 ? "Not configured" : overview.connected > 0 ? "Connected" : overview.offline > 0 ? "Offline" : "Configured";

  return (
    <div>
      {demoCount > 0 ? (
        <div className="mb-4">
          <Alert tone="warning" title="Simulation devices are present">
            {demoCount} device{demoCount === 1 ? " is" : "s are"} registered in simulation mode. Simulation data is clearly
            labelled, is excluded from real health monitoring and cannot provide live video.
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Integration status" value={<span className="text-lg">{integrationStatus}</span>} hint={`${overview.devices} device${overview.devices === 1 ? "" : "s"} registered`} />
        <StatCard label="Connected devices" value={overview.connected} hint={`${overview.warning} warning`} />
        <StatCard label="Offline devices" value={overview.offline} hint={`${overview.unknown} never checked`} />
        <StatCard label="Total cameras" value={overview.cameras} hint={`${overview.onlineCameras} channels online`} />
        <StatCard label="Active NVRs" value={overview.activeNvrs} hint="Online NVRs" />
        <StatCard label="Active alarms" value={overview.activeAlarms} hint="Unacknowledged high/critical" />
        <StatCard label="Last synchronisation" value={<span className="text-lg">{formatDateTime(overview.lastSyncAt)}</span>} hint={`${overview.openEvents} open events`} />
        <StatCard label="Connection health" value={`${overview.healthPercent}%`} hint="Online share of monitored devices" />
      </div>

      <Card className="mt-6">
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <CardTitle>Device estate</CardTitle>
            <CardDescription>Health, site and channel counts for Hikvision devices.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            {actor.permissions.includes("devices:write") ? (
              <>
                <Link href="/app/integrations/hikvision/devices/new" className="text-sm font-medium text-brand-600 hover:underline">
                  Connect device →
                </Link>
                <ActionButton action={syncAllDevicesAction} label="Synchronise all" size="sm" />
              </>
            ) : null}
            <Link href="/app/integrations/hikvision/video" className="text-sm font-medium text-brand-600 hover:underline">
              Video wall →
            </Link>
          </div>
        </CardHeader>
        <CardContent>
          {devices.length === 0 ? (
            <EmptyState
              title="No Hikvision devices yet"
              description="Connect a Hikvision camera, NVR, DVR or access controller. A connection test runs before anything is saved."
              action={
                actor.permissions.includes("devices:write") ? (
                  <Link href="/app/integrations/hikvision/devices/new" className="text-sm font-medium text-brand-600 hover:underline">
                    Connect Hikvision device →
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Device</TH>
                  <TH>Category</TH>
                  <TH>Method</TH>
                  <TH>Site</TH>
                  <TH>Channels</TH>
                  <TH>Status</TH>
                  <TH>Last seen</TH>
                </TR>
              </THead>
              <TBody>
                {devices.map((device) => (
                  <TR key={device.id}>
                    <TD>
                      <Link href={`/app/integrations/hikvision/devices/${device.id}`} className="font-medium text-slate-900 hover:text-brand-600">
                        {device.name}
                      </Link>
                      <p className="text-xs text-slate-400">{device.model ?? "Model not reported"}</p>
                    </TD>
                    <TD>{device.category.replace(/_/g, " ")}</TD>
                    <TD>
                      <span className="inline-flex items-center gap-1">
                        {device.connectionMethod}
                        {device.isDemo || device.connectionMethod === "DEMO" ? <Badge tone="amber">Simulation</Badge> : null}
                      </span>
                    </TD>
                    <TD>{device.site?.name ?? "—"}</TD>
                    <TD>{device._count.channels}</TD>
                    <TD>
                      <StatusBadge status={device.status} />
                    </TD>
                    <TD className="text-xs text-slate-500">{formatDateTime(device.lastSeenAt)}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Recent security events</CardTitle>
            <CardDescription>Normalised events from every manufacturer feed the same timeline.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {recentEvents.length === 0 ? (
              <p className="text-sm text-slate-500">No events received yet.</p>
            ) : (
              recentEvents.map((event) => (
                <div key={event.id} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {event.title}
                      {event.isDemo ? <span className="ml-2 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Demo</span> : null}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {event.device.name} · {event.channel?.name ?? "device"} · {formatDateTime(event.occurredAt)}
                    </p>
                  </div>
                  <StatusBadge status={event.severity} />
                </div>
              ))
            )}
            <Link href="/app/integrations/hikvision/events" className="inline-block text-sm font-medium text-brand-600 hover:underline">
              Open event timeline →
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Connection methods</CardTitle>
            <CardDescription>What this release actually implements.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium text-slate-900">ISAPI</p>
                <p className="text-xs text-slate-500">Device info, capabilities, channels, status, alerts, snapshots, PTZ, playback.</p>
              </div>
              <Badge tone="green">Implemented</Badge>
            </div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium text-slate-900">ONVIF</p>
                <p className="text-xs text-slate-500">WS-Discovery, device information, profiles, media stream URI, health.</p>
              </div>
              <Badge tone="green">Implemented</Badge>
            </div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium text-slate-900">Hikvision OpenAPI</p>
                <p className="text-xs text-slate-500">{openApi.note}</p>
              </div>
              <Badge tone={openApi.configured ? "blue" : "slate"}>{openApi.configured ? "Configured" : "Needs credentials"}</Badge>
            </div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-medium text-slate-900">Hikvision SDK</p>
                <p className="text-xs text-slate-500">{sdk.note}</p>
              </div>
              <Badge tone="slate">Not integrated</Badge>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Live streaming gateway</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-slate-600">
            {gateway.configured ? (
              <p>Media gateway is configured. Streams are proxied through authenticated WasMan sessions.</p>
            ) : (
              <>
                <p className="font-medium text-amber-800">Live video is not available until a media gateway is configured.</p>
                <p>Missing: {gateway.missing.join(", ")}. See DEPLOYMENT_GUIDE.md for MediaMTX setup. RTSP streams are never exposed directly to browsers.</p>
              </>
            )}
            <p className="text-xs text-slate-400">HLS playback requires MediaMTX (or a compatible HLS gateway) on the private network.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Device network policy</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-xs text-slate-600">
            {policy.map((line) => (
              <p key={line}>• {line}</p>
            ))}
            <p className="pt-2 text-[11px] text-slate-400">Configured with HIKVISION_ALLOW_PRIVATE_NETWORKS, HIKVISION_ALLOW_PUBLIC_NETWORKS and HIKVISION_ALLOWED_HOSTS.</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
