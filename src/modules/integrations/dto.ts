import type { Device, DeviceChannel, DeviceHealthRecord, Integration, Site } from "@prisma/client";

/**
 * API-safe device representation. Internal connection details and credential material are
 * deliberately omitted; only the owning workspace UI (loaded server-side) sees them.
 */
export function toSafeDevice(
  device: Device & {
    site?: Site | null;
    channels?: DeviceChannel[];
    integration?: Integration;
    healthRecords?: DeviceHealthRecord[];
  },
) {
  return {
    id: device.id,
    name: device.name,
    manufacturer: device.manufacturer,
    model: device.model,
    category: device.category,
    connectionMethod: device.connectionMethod,
    tlsEnabled: device.useTls,
    status: device.status,
    statusMessage: device.statusMessage,
    firmwareVersion: device.firmwareVersion,
    serialNumber: device.serialNumber,
    channelCount: device.channelCount,
    ptzSupported: device.ptzSupported,
    simulated: device.isDemo || device.connectionMethod === "DEMO",
    site: device.site ? { id: device.site.id, name: device.site.name } : null,
    lastSeenAt: device.lastSeenAt,
    lastSyncedAt: device.lastSyncedAt,
    lastHealthCheckAt: device.lastHealthCheckAt,
    eventPushEnabled: Boolean(device.eventTokenHash),
    createdAt: device.createdAt,
    channels: device.channels?.map(toSafeChannel),
    coordinator: device.integration ? { key: device.integration.key, name: device.integration.name } : undefined,
    latestHealth: device.healthRecords?.[0]
      ? {
          status: device.healthRecords[0].status,
          message: device.healthRecords[0].message,
          latencyMs: device.healthRecords[0].latencyMs,
          checkedAt: device.healthRecords[0].checkedAt,
        }
      : null,
  };
}

export function toSafeChannel(channel: DeviceChannel) {
  return {
    id: channel.id,
    channelId: channel.channelId,
    name: channel.name,
    status: channel.status,
    resolution: channel.resolution,
    ptzSupported: channel.ptzSupported,
    enabled: channel.enabled,
  };
}

export function toSafeEvent(event: {
  id: string;
  category: string;
  eventType: string;
  severity: string;
  status: string;
  title: string;
  description: string | null;
  occurredAt: Date;
  receivedAt: Date;
  acknowledgedAt: Date | null;
  operatorNote: string | null;
  isDemo: boolean;
  device?: { id: string; name: string } | null;
  site?: { id: string; name: string } | null;
  channel?: { id: string; channelId: number; name: string } | null;
}) {
  return {
    id: event.id,
    category: event.category,
    eventType: event.eventType,
    severity: event.severity,
    status: event.status,
    title: event.title,
    description: event.description,
    occurredAt: event.occurredAt,
    receivedAt: event.receivedAt,
    acknowledgedAt: event.acknowledgedAt,
    operatorNote: event.operatorNote,
    simulated: event.isDemo,
    device: event.device ? { id: event.device.id, name: event.device.name } : null,
    site: event.site ? { id: event.site.id, name: event.site.name } : null,
    channel: event.channel ? { id: event.channel.id, channelId: event.channel.channelId, name: event.channel.name } : null,
  };
}
