import { prisma } from "@/lib/prisma";

export type HikvisionOverview = {
  devices: number;
  connected: number;
  warning: number;
  offline: number;
  unknown: number;
  cameras: number;
  onlineCameras: number;
  activeNvrs: number;
  activeAlarms: number;
  openEvents: number;
  lastSyncAt: Date | null;
  lastEventAt: Date | null;
  healthPercent: number;
};

export async function getHikvisionOverview(companyId: string): Promise<HikvisionOverview> {
  const deviceWhere = { companyId, deletedAt: null, integration: { key: "hikvision" } } as const;
  const [grouped, cameras, onlineCameras, activeNvrs, activeAlarms, openEvents, lastSync, lastEvent] = await Promise.all([
    prisma.device.groupBy({ by: ["status"], where: deviceWhere, _count: { _all: true } }),
    prisma.deviceChannel.count({ where: { companyId, enabled: true, device: { deletedAt: null, integration: { key: "hikvision" } } } }),
    prisma.deviceChannel.count({
      where: { companyId, enabled: true, status: "ONLINE", device: { deletedAt: null, integration: { key: "hikvision" } } },
    }),
    prisma.device.count({ where: { ...deviceWhere, category: "NVR", status: "ONLINE" } }),
    prisma.securityEvent.count({
      where: { companyId, status: "NEW", severity: { in: ["HIGH", "CRITICAL"] } },
    }),
    prisma.securityEvent.count({ where: { companyId, status: "NEW" } }),
    prisma.device.aggregate({ where: deviceWhere, _max: { lastSyncedAt: true } }),
    prisma.securityEvent.aggregate({ where: { companyId }, _max: { occurredAt: true } }),
  ]);

  const countOf = (status: string) => grouped.find((row) => row.status === status)?._count._all ?? 0;
  const connected = countOf("ONLINE");
  const warning = countOf("WARNING");
  const offline = countOf("OFFLINE");
  const unknown = countOf("UNKNOWN");
  const devices = grouped.reduce((total, row) => total + row._count._all, 0);
  const monitored = connected + warning + offline;

  return {
    devices,
    connected,
    warning,
    offline,
    unknown,
    cameras,
    onlineCameras,
    activeNvrs,
    activeAlarms,
    openEvents,
    lastSyncAt: lastSync._max.lastSyncedAt ?? null,
    lastEventAt: lastEvent._max.occurredAt ?? null,
    healthPercent: monitored > 0 ? Math.round((connected / monitored) * 100) : 0,
  };
}
