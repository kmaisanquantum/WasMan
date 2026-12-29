import type { Device, DeviceCredential, DeviceHealthRecord, HealthStatus, Integration } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { notify } from "@/lib/notifications";
import { connectorErrorMessage } from "./core/errors";
import { buildConnector, deviceIsDemo, loadDeviceCredentials, withRetry, type DeviceRecord } from "./devices";

export type HealthCheckResult =
  | { skipped: true; reason: string; nextCheckAt: string | null }
  | {
      skipped: false;
      deviceId: string;
      status: HealthStatus;
      message: string;
      latencyMs: number;
      checkedAt: string;
    };

function minimumPollSeconds(): number {
  const configured = Number.parseInt(process.env.HIKVISION_MIN_POLL_SECONDS ?? "60", 10);
  return Number.isFinite(configured) && configured > 0 ? configured : 60;
}

export function effectiveIntervalSeconds(device: Pick<Device, "pollingIntervalSeconds">): number {
  return Math.max(device.pollingIntervalSeconds, minimumPollSeconds());
}

async function loadHealthDevice(deviceId: string, companyId: string): Promise<DeviceRecord | null> {
  return (await prisma.device.findFirst({
    where: { id: deviceId, companyId, deletedAt: null },
    include: { integration: true, site: true, channels: true, credential: true },
  })) as DeviceRecord | null;
}

async function persistHealth(input: {
  device: DeviceRecord;
  status: "ONLINE" | "WARNING" | "OFFLINE";
  message?: string;
  latencyMs: number;
  channelOnline?: Map<number, boolean>;
}): Promise<HealthStatus> {
  const health: HealthStatus = input.status === "ONLINE" ? "HEALTHY" : input.status === "WARNING" ? "WARNING" : "OFFLINE";
  const now = new Date();
  const previousStatus = input.device.status;

  await prisma.$transaction(async (tx) => {
    await tx.device.update({
      where: { id: input.device.id },
      data: {
        status: input.status,
        statusMessage: input.message ?? null,
        lastHealthCheckAt: now,
        ...(input.status !== "OFFLINE" ? { lastSeenAt: now } : {}),
      },
    });
    if (input.channelOnline) {
      for (const [channelId, online] of input.channelOnline) {
        await tx.deviceChannel.updateMany({
          where: { deviceId: input.device.id, channelId },
          data: { status: online ? "ONLINE" : "OFFLINE" },
        });
      }
    }
    await tx.deviceHealthRecord.create({
      data: {
        companyId: input.device.companyId,
        deviceId: input.device.id,
        status: health,
        latencyMs: input.latencyMs,
        message: input.message ?? null,
      },
    });
  });

  if (previousStatus !== input.status) {
    await recordAudit({
      companyId: input.device.companyId,
      deviceId: input.device.id,
      action: "integration.device.status.changed",
      entityType: "Device",
      entityId: input.device.id,
      metadata: { from: previousStatus, to: input.status, source: "health-check" },
    });
    if (input.status === "OFFLINE" && previousStatus !== "UNKNOWN") {
      await notify({
        companyId: input.device.companyId,
        type: "integration.device.offline",
        title: `Device offline: ${input.device.name}`,
        body: input.message ?? "The device did not respond to a health check.",
      });
    } else if (input.status === "ONLINE" && previousStatus === "OFFLINE") {
      await notify({
        companyId: input.device.companyId,
        type: "integration.device.online",
        title: `Device back online: ${input.device.name}`,
        body: "The device responded to a health check.",
      });
    }
  }

  return health;
}

/**
 * Checks one device. A minimum interval between checks is enforced unless `force` is set, so an
 * operator cannot hammer a camera and the scheduler cannot exceed the configured poll rate.
 */
export async function checkDeviceHealth(
  deviceId: string,
  companyId: string,
  options: { force?: boolean; onlyIfDue?: boolean } = {},
): Promise<HealthCheckResult> {
  const device = await loadHealthDevice(deviceId, companyId);
  if (!device) return { skipped: true, reason: "Device not found.", nextCheckAt: null };
  if (device.status === "DISABLED") return { skipped: true, reason: "Device is disabled.", nextCheckAt: null };
  if (deviceIsDemo(device)) {
    return { skipped: true, reason: "Simulation devices are excluded from real health monitoring.", nextCheckAt: null };
  }
  if (device.integration.key !== "hikvision") {
    return { skipped: true, reason: "Device is not a Hikvision device.", nextCheckAt: null };
  }

  const interval = effectiveIntervalSeconds(device) * 1000;
  const nextCheck = device.lastHealthCheckAt ? new Date(device.lastHealthCheckAt.getTime() + interval) : null;
  if (!options.force && nextCheck && nextCheck.getTime() > Date.now()) {
    return { skipped: true, reason: "Device was checked recently.", nextCheckAt: nextCheck.toISOString() };
  }

  try {
    const credentials = await loadDeviceCredentials(device.id, companyId);
    const connector = await buildConnector(device, credentials);
    const started = Date.now();
    const status = await withRetry(() => connector.getDeviceStatus(), device.maxRetries);
    const channelOnline = new Map((status.channelStatus ?? []).map((entry) => [entry.channelId, entry.online]));
    const health = await persistHealth({
      device,
      status: status.status,
      message: status.message,
      latencyMs: status.latencyMs || Date.now() - started,
      channelOnline: channelOnline.size > 0 ? channelOnline : undefined,
    });
    return {
      skipped: false,
      deviceId: device.id,
      status: health,
      message: status.message ?? "Device responded.",
      latencyMs: status.latencyMs,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    const message = connectorErrorMessage(error);
    const health = await persistHealth({
      device,
      status: "OFFLINE",
      message,
      latencyMs: 0,
    });
    return {
      skipped: false,
      deviceId: device.id,
      status: health,
      message,
      latencyMs: 0,
      checkedAt: new Date().toISOString(),
    };
  }
}

export type ScheduledHealthSummary = {
  checked: number;
  healthy: number;
  warning: number;
  offline: number;
  skipped: number;
  failed: number;
};

/**
 * Scheduler entry point. Intended to be called every minute by Coolify/cron through
 * /api/integrations/health with the scheduler secret. Each device's own interval and the global
 * minimum interval are respected, and work is done in small batches.
 */
export async function runScheduledHealthChecks(limit = 200): Promise<ScheduledHealthSummary> {
  const candidates = await prisma.device.findMany({
    where: {
      deletedAt: null,
      status: { not: "DISABLED" },
      isDemo: false,
      connectionMethod: { not: "DEMO" },
      integration: { key: "hikvision" },
    },
    orderBy: { lastHealthCheckAt: "asc" },
    take: limit,
  });

  const summary: ScheduledHealthSummary = { checked: 0, healthy: 0, warning: 0, offline: 0, skipped: 0, failed: 0 };
  const now = Date.now();

  for (const device of candidates) {
    const interval = effectiveIntervalSeconds(device) * 1000;
    if (device.lastHealthCheckAt && now - device.lastHealthCheckAt.getTime() < interval) {
      summary.skipped += 1;
      continue;
    }
    try {
      const result = await checkDeviceHealth(device.id, device.companyId, { onlyIfDue: true });
      if (result.skipped) {
        summary.skipped += 1;
      } else {
        summary.checked += 1;
        if (result.status === "HEALTHY") summary.healthy += 1;
        else if (result.status === "WARNING") summary.warning += 1;
        else summary.offline += 1;
      }
    } catch {
      summary.failed += 1;
    }
  }

  return summary;
}

export type DeviceHealthView = {
  device: Device & { integration: Integration };
  latest: DeviceHealthRecord | null;
  credential?: DeviceCredential | null;
};

export async function latestHealthRecords(companyId: string, deviceIds: string[]): Promise<Map<string, DeviceHealthRecord>> {
  if (deviceIds.length === 0) return new Map();
  const records = await prisma.deviceHealthRecord.findMany({
    where: { companyId, deviceId: { in: deviceIds } },
    orderBy: [{ deviceId: "asc" }, { checkedAt: "desc" }],
    distinct: ["deviceId"],
  });
  const map = new Map<string, DeviceHealthRecord>();
  for (const record of records) if (!map.has(record.deviceId)) map.set(record.deviceId, record);
  return map;
}
