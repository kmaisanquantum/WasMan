import Link from "next/link";
import { notFound } from "next/navigation";
import { requireTenant, scoped } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Alert, EmptyState } from "@/components/ui/empty-state";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/utils";
import { mediaGatewayConfig } from "@/modules/integrations/core/media-gateway";
import { openApiReadiness, sdkStatus } from "@/modules/integrations/hikvision/openapi";
import { deleteDeviceAction } from "../../../actions";
import {
  EventTokenPanel,
  GroupAssignmentForm,
  HealthCheckButton,
  PollEventsButton,
  PollingPolicyForm,
  PtzPad,
  SyncDeviceButton,
} from "../device-buttons";

export const dynamic = "force-dynamic";

export default async function DeviceDetailPage({ params }: { params: { id: string } }) {
  const actor = await requireTenant();
  if (!actor.permissions.includes("devices:read")) {
    return (
      <Card>
        <CardContent>
          <EmptyState title="Access restricted" description="You do not have permission to view this device." />
        </CardContent>
      </Card>
    );
  }
  let device;
  try {
    device = await scoped(actor).device(params.id);
  } catch {
    notFound();
  }

  const companyId = actor.companyId!;
  const canWrite = actor.permissions.includes("devices:write");
  const canVideo = actor.permissions.includes("video:read");
  const [healthRecords, events, groups, memberships] = await Promise.all([
    prisma.deviceHealthRecord.findMany({ where: { companyId, deviceId: device.id }, orderBy: { checkedAt: "desc" }, take: 20 }),
    prisma.securityEvent.findMany({
      where: { companyId, deviceId: device.id },
      include: { channel: true, site: true },
      orderBy: { occurredAt: "desc" },
      take: 8,
    }),
    prisma.deviceGroup.findMany({ where: { companyId }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    prisma.deviceGroupMember.findMany({ where: { deviceId: device.id }, select: { groupId: true } }),
  ]);
  const gateway = mediaGatewayConfig();
  const openApi = openApiReadiness();
  const sdk = sdkStatus();
  const simulated = device.isDemo || device.connectionMethod === "DEMO";
  const pushUrl = `${process.env.APP_URL ?? ""}/api/integrations/hikvision/events/${device.id}`;
  const ptzChannel = device.channels.find((channel) => channel.ptzSupported && channel.enabled);

  return (
    <div>
      <PageHeader
        title={device.name}
        description={`${device.manufacturer} · ${device.category.replace(/_/g, " ")} · ${device.connectionMethod}`}
        actions={
          <>
            <Link href={`/app/integrations/hikvision/devices/${device.id}/edit`}>
              <Button variant="outline" size="sm">
                Edit
              </Button>
            </Link>
            {canWrite ? (
              <>
                <SyncDeviceButton deviceId={device.id} size="md" />
                <HealthCheckButton deviceId={device.id} />
                <PollEventsButton deviceId={device.id} />
                <ConfirmButton
                  label="Remove"
                  title={`Remove ${device.name}?`}
                  description="The device is soft-deleted and its event push token is revoked. Historical events remain."
                  confirmLabel="Remove"
                  variant="destructive"
                  size="sm"
                  action={deleteDeviceAction}
                  fields={{ deviceId: device.id }}
                  successMessage="Device removed."
                />
              </>
            ) : null}
          </>
        }
      />

      {simulated ? (
        <div className="mb-4">
          <Alert tone="warning" title="Simulation / demo device">
            This device does not contact real hardware. Data is clearly labelled as simulated, is excluded from real
            health monitoring and provides no live video.
          </Alert>
        </div>
      ) : null}
      {device.status === "OFFLINE" && device.statusMessage ? (
        <div className="mb-4">
          <Alert tone="error" title="Device offline">
            {device.statusMessage}
          </Alert>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Status</p>
            <div className="mt-2 flex items-center gap-2">
              <StatusBadge status={device.status} />
              {device.status === "ONLINE" ? <span className="text-xs text-slate-400">reachable</span> : null}
            </div>
            <p className="mt-2 text-xs text-slate-500">{device.statusMessage ?? "No status message."}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Site</p>
            <p className="mt-2 text-lg font-semibold text-slate-900">{device.site?.name ?? "Unassigned"}</p>
            <p className="text-xs text-slate-500">{device.site?.city ?? device.site?.province ?? "No location details"}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Channels</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900">{device.channels.length}</p>
            <p className="text-xs text-slate-500">
              {device.channels.filter((channel) => channel.status === "ONLINE").length} online ·{" "}
              {device.channels.filter((channel) => channel.ptzSupported).length} PTZ
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Last communication</p>
            <p className="mt-2 text-sm font-semibold text-slate-900">{formatDateTime(device.lastSeenAt)}</p>
            <p className="text-xs text-slate-500">Checked {formatDateTime(device.lastHealthCheckAt)}</p>
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Device information</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              {[
                ["Model", device.model ?? "Not reported"],
                ["Firmware", device.firmwareVersion ?? "Not reported"],
                ["Serial", device.serialNumber ?? "Not reported"],
                ["Device type", device.hardwareType ?? "Not reported"],
                ["Address", canWrite ? `${device.useTls ? "https" : "http"}://${device.host}:${device.port}` : "Hidden (requires device write permission)"],
                ["TLS verification", device.verifyTls ? "Enabled" : "Disabled (self-signed device)"],
                ["Polling interval", `${device.pollingIntervalSeconds}s`],
                ["Timeout / retries", `${device.timeoutMs} ms / ${device.maxRetries}`],
              ].map(([label, value]) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="text-right font-medium text-slate-800">{value}</dd>
                </div>
              ))}
            </dl>
            {device.description ? <p className="mt-3 text-sm text-slate-600">{device.description}</p> : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Camera channels</CardTitle>
            <CardDescription>Channels discovered from the device. Live view requires a configured media gateway.</CardDescription>
          </CardHeader>
          <CardContent>
            {device.channels.length === 0 ? (
              <EmptyState title="No channels discovered" description="Use Synchronise to read channels from the device." />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Channel</TH>
                    <TH>Resolution</TH>
                    <TH>Status</TH>
                    <TH>PTZ</TH>
                    <TH className="text-right">Actions</TH>
                  </TR>
                </THead>
                <TBody>
                  {device.channels.map((channel) => (
                    <TR key={channel.id}>
                      <TD>
                        <p className="font-medium text-slate-900">{channel.name}</p>
                        <p className="text-xs text-slate-400">
                          #{channel.channelId}
                          {channel.source && canWrite ? ` · source ${channel.source}` : ""}
                        </p>
                      </TD>
                      <TD>{channel.resolution ?? "—"}</TD>
                      <TD>
                        <StatusBadge status={channel.status} />
                      </TD>
                      <TD>{channel.ptzSupported ? <Badge tone="blue">PTZ</Badge> : "—"}</TD>
                      <TD>
                        <div className="flex items-center justify-end gap-3">
                          {device.connectionMethod === "ISAPI" && !simulated ? (
                            <a
                              href={`/api/integrations/hikvision/devices/${device.id}/snapshot?channelId=${channel.channelId}`}
                              target="_blank"
                              rel="noreferrer"
                              className="text-xs font-medium text-brand-600 hover:underline"
                            >
                              Snapshot
                            </a>
                          ) : null}
                          {canVideo ? (
                            <Link
                              href={`/app/integrations/hikvision/video?device=${device.id}&channel=${channel.channelId}`}
                              className="text-xs font-medium text-brand-600 hover:underline"
                            >
                              Live view
                            </Link>
                          ) : null}
                        </div>
                      </TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Polling policy</CardTitle>
            <CardDescription>Applies to scheduled and manual health checks.</CardDescription>
          </CardHeader>
          <CardContent>
            {canWrite ? (
              <PollingPolicyForm
                deviceId={device.id}
                pollingIntervalSeconds={device.pollingIntervalSeconds}
                timeoutMs={device.timeoutMs}
                maxRetries={device.maxRetries}
              />
            ) : (
              <p className="text-sm text-slate-500">Read only.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Camera groups</CardTitle>
          </CardHeader>
          <CardContent>
            {canWrite ? (
              <GroupAssignmentForm deviceId={device.id} groups={groups} selected={memberships.map((member) => member.groupId)} />
            ) : (
              <p className="text-sm text-slate-500">Read only.</p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>PTZ control</CardTitle>
          </CardHeader>
          <CardContent>
            {ptzChannel && canVideo && device.connectionMethod === "ISAPI" && !simulated ? (
              <PtzPad deviceId={device.id} channelId={ptzChannel.channelId} />
            ) : (
              <p className="text-sm text-slate-500">
                {simulated
                  ? "PTZ is not available in simulation mode."
                  : ptzChannel
                    ? "PTZ requires an ISAPI connection and the video permission."
                    : "No PTZ-capable channel was reported by the device."}
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {!simulated ? (
        <Card className="mt-6">
          <CardHeader>
            <CardTitle>Event push</CardTitle>
            <CardDescription>Receive Hikvision alarm events directly from the device or an NVR.</CardDescription>
          </CardHeader>
          <CardContent>
            {canWrite ? (
              <EventTokenPanel deviceId={device.id} pushUrl={pushUrl} />
            ) : (
              <div>
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">Event push URL</p>
                <code className="mt-1 block break-all rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-700">{pushUrl}</code>
                <p className="mt-2 text-sm text-slate-500">Token management requires the device write permission.</p>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Health history</CardTitle>
          </CardHeader>
          <CardContent>
            {healthRecords.length === 0 ? (
              <EmptyState
                title="No health records"
                description={simulated ? "Simulation devices are excluded from real health monitoring." : "Run a health check or wait for the scheduler."}
              />
            ) : (
              <Table>
                <THead>
                  <TR>
                    <TH>Checked</TH>
                    <TH>Status</TH>
                    <TH>Latency</TH>
                    <TH>Message</TH>
                  </TR>
                </THead>
                <TBody>
                  {healthRecords.map((record) => (
                    <TR key={record.id}>
                      <TD className="text-xs text-slate-500">{formatDateTime(record.checkedAt)}</TD>
                      <TD>
                        <StatusBadge status={record.status} />
                      </TD>
                      <TD>{record.latencyMs !== null ? `${record.latencyMs} ms` : "—"}</TD>
                      <TD className="max-w-[240px] truncate text-xs">{record.message ?? "—"}</TD>
                    </TR>
                  ))}
                </TBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Recent events</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {events.length === 0 ? (
              <p className="text-sm text-slate-500">No events received for this device.</p>
            ) : (
              events.map((event) => (
                <div key={event.id} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-slate-900">
                      {event.title}
                      {event.isDemo ? <span className="ml-2 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">Demo</span> : null}
                    </p>
                    <p className="truncate text-xs text-slate-500">
                      {event.channel?.name ?? "device"} · {formatDateTime(event.occurredAt)}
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
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Streaming</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-slate-600">
            {gateway.configured ? (
              <p>Media gateway configured. Live and recorded streams are delivered through authenticated HLS sessions.</p>
            ) : (
              <Alert tone="warning" title="Live video unavailable">
                Configure {gateway.missing.join(", ")} to enable live and recorded playback. RTSP streams are never
                exposed to the browser.
              </Alert>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Method availability</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs text-slate-600">
            <p>ISAPI: implemented (device info, channels, status, alerts, snapshots, PTZ, playback).</p>
            <p>ONVIF: implemented (discovery, profiles, stream URI, device info, health).</p>
            <p>OpenAPI: {openApi.configured ? "credentials present; partner endpoint catalogue still required." : `missing ${openApi.missing.join(", ")}.`}</p>
            <p>SDK: {sdk.available ? "available" : "not integrated (licensing not confirmed)."}</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
