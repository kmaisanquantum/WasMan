import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, THead, TBody, TR, TH, TD } from "@/components/ui/table";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { formatDateTime } from "@/lib/utils";
import { deleteDeviceAction } from "../../actions";
import { SyncDeviceButton } from "./device-buttons";
import { DiscoveryPanel } from "./discovery-panel";

export const dynamic = "force-dynamic";

const STATUSES = ["ONLINE", "WARNING", "OFFLINE", "UNKNOWN", "DISABLED"] as const;
const CATEGORIES = ["IP_CAMERA", "NVR", "DVR", "ACCESS_CONTROL"] as const;

export default async function DevicesPage({
  searchParams,
}: {
  searchParams: { q?: string; status?: string; category?: string };
}) {
  const actor = await requireTenant();
  if (!actor.permissions.includes("devices:read")) {
    return (
      <Card>
        <CardContent>
          <EmptyState title="Access restricted" description="You do not have permission to view devices." />
        </CardContent>
      </Card>
    );
  }
  const companyId = actor.companyId!;
  const canWrite = actor.permissions.includes("devices:write");
  const q = searchParams.q?.trim();
  const status = STATUSES.find((value) => value === searchParams.status);
  const category = CATEGORIES.find((value) => value === searchParams.category);

  const where: Prisma.DeviceWhereInput = { companyId, deletedAt: null, integration: { key: "hikvision" } };
  if (q) {
    const filters: Prisma.DeviceWhereInput[] = [
      { name: { contains: q, mode: "insensitive" } },
      { model: { contains: q, mode: "insensitive" } },
      { serialNumber: { contains: q, mode: "insensitive" } },
    ];
    if (canWrite) filters.push({ host: { contains: q, mode: "insensitive" } });
    where.OR = filters;
  }
  if (status) where.status = status;
  if (category) where.category = category;

  const devices = await prisma.device.findMany({
    where,
    include: {
      site: { select: { id: true, name: true } },
      healthRecords: { orderBy: { checkedAt: "desc" }, take: 1 },
      _count: { select: { channels: true } },
    },
    orderBy: { name: "asc" },
  });

  return (
    <div>
      <PageHeader
        title="Hikvision devices"
        description="Cameras, recorders and access controllers registered to this organisation."
        actions={
          canWrite ? (
            <Link href="/app/integrations/hikvision/devices/new">
              <Button size="sm">Connect device</Button>
            </Link>
          ) : null
        }
      />

      <Card className="mb-6">
        <CardHeader>
          <CardTitle>Discover devices</CardTitle>
        </CardHeader>
        <CardContent>
          {canWrite ? (
            <DiscoveryPanel />
          ) : (
            <p className="text-sm text-slate-500">Device discovery requires the device write permission.</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Registered devices</CardTitle>
        </CardHeader>
        <CardContent>
          <form method="get" className="mb-4 flex flex-wrap items-end gap-3">
            <div className="min-w-[200px] flex-1">
              <Label htmlFor="q">Search</Label>
              <Input id="q" name="q" defaultValue={q ?? ""} placeholder="Name, model, serial, address" />
            </div>
            <div>
              <Label htmlFor="status">Status</Label>
              <Select id="status" name="status" defaultValue={status ?? ""} className="w-36">
                <option value="">All</option>
                {STATUSES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="category">Category</Label>
              <Select id="category" name="category" defaultValue={category ?? ""} className="w-44">
                <option value="">All</option>
                {CATEGORIES.map((value) => (
                  <option key={value} value={value}>
                    {value.replace(/_/g, " ")}
                  </option>
                ))}
              </Select>
            </div>
            <Button type="submit" variant="outline">
              Filter
            </Button>
          </form>

          {devices.length === 0 ? (
            <EmptyState
              title="No devices found"
              description={q || status || category ? "Try adjusting the filters." : "Connect your first Hikvision device to begin monitoring."}
            />
          ) : (
            <Table>
              <THead>
                <TR>
                  <TH>Device</TH>
                  <TH>Category</TH>
                  <TH>Method</TH>
                  <TH>Site</TH>
                  <TH>Cameras</TH>
                  <TH>Status</TH>
                  <TH>Last seen</TH>
                  <TH className="text-right">Actions</TH>
                </TR>
              </THead>
              <TBody>
                {devices.map((device) => (
                  <TR key={device.id}>
                    <TD>
                      <Link href={`/app/integrations/hikvision/devices/${device.id}`} className="font-medium text-slate-900 hover:text-brand-600">
                        {device.name}
                      </Link>
                      <p className="text-xs text-slate-400">
                        {device.model ?? "Model not reported"} · {canWrite ? `${device.host}:${device.port}` : "address hidden"}
                      </p>
                      {device.isDemo || device.connectionMethod === "DEMO" ? <Badge tone="amber">Simulation</Badge> : null}
                    </TD>
                    <TD>{device.category.replace(/_/g, " ")}</TD>
                    <TD>{device.connectionMethod}</TD>
                    <TD>{device.site?.name ?? "—"}</TD>
                    <TD>{device._count.channels}</TD>
                    <TD>
                      <StatusBadge status={device.status} />
                      {device.healthRecords[0]?.message ? (
                        <p className="max-w-[220px] truncate text-xs text-slate-400" title={device.healthRecords[0].message}>
                          {device.healthRecords[0].message}
                        </p>
                      ) : null}
                    </TD>
                    <TD className="text-xs text-slate-500">{formatDateTime(device.lastSeenAt)}</TD>
                    <TD>
                      <div className="flex justify-end gap-2">
                        <Link href={`/app/integrations/hikvision/devices/${device.id}`} className="text-xs font-medium text-brand-600 hover:underline">
                          Open
                        </Link>
                        {canWrite ? (
                          <>
                            <SyncDeviceButton deviceId={device.id} />
                            <ConfirmButton
                              label="Delete"
                              title={`Remove ${device.name}?`}
                              description="The device is soft-deleted and its event push token is revoked. Historical events remain."
                              confirmLabel="Remove"
                              variant="destructive"
                              size="sm"
                              action={deleteDeviceAction}
                              fields={{ deviceId: device.id }}
                            />
                          </>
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
  );
}
