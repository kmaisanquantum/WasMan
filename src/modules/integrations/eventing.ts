import { Prisma } from "@prisma/client";
import { AppError, ForbiddenError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { notify } from "@/lib/notifications";
import type { NormalisedEvent } from "./core/normalise";
import { parseHikvisionPushPayload } from "./hikvision/events";
import { hashSecret, safeEqual } from "./security/credentials";
import type { DeviceRecord } from "./devices";

export type IngestResult = {
  stored: number;
  duplicates: number;
  events: { id: string; title: string; severity: string; occurredAt: string }[];
};

function jsonSafe(value: unknown): Prisma.InputJsonValue | undefined {
  if (value === undefined || value === null) return undefined;
  try {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  } catch {
    return undefined;
  }
}

/**
 * Event engine intake. Any provider connector can call this with normalised events; the same
 * dedupe, channel resolution, notification and audit behaviour then applies.
 */
export async function ingestNormalisedEvents(
  device: DeviceRecord,
  events: NormalisedEvent[],
  source: "PUSH" | "POLL" | "DEMO",
): Promise<IngestResult> {
  const channels = await prisma.deviceChannel.findMany({ where: { deviceId: device.id, companyId: device.companyId } });
  const channelByNumber = new Map(channels.map((channel) => [channel.channelId, channel]));
  const result: IngestResult = { stored: 0, duplicates: 0, events: [] };
  const simulated = source === "DEMO" || device.isDemo || device.connectionMethod === "DEMO";

  for (const event of events) {
    if (event.active === false) continue;
    const channel = event.channelNumber !== undefined ? channelByNumber.get(event.channelNumber) : undefined;
    try {
      const created = await prisma.securityEvent.create({
        data: {
          companyId: device.companyId,
          deviceId: device.id,
          channelId: channel?.id ?? null,
          siteId: device.siteId,
          category: event.category,
          eventType: event.eventType.slice(0, 120),
          severity: event.severity,
          status: "NEW",
          title: event.title.slice(0, 160),
          description: event.description?.slice(0, 1000),
          occurredAt: event.occurredAt,
          externalEventId: event.externalEventId?.slice(0, 200),
          raw: jsonSafe(event.raw),
          isDemo: simulated,
        },
      });
      result.stored += 1;
      result.events.push({
        id: created.id,
        title: created.title,
        severity: created.severity,
        occurredAt: created.occurredAt.toISOString(),
      });

      if (!simulated && (event.severity === "CRITICAL" || event.severity === "HIGH")) {
        await notify({
          companyId: device.companyId,
          type: "integration.event.received",
          title: `${event.severity === "CRITICAL" ? "Critical" : "High"} security event: ${event.title}`,
          body: `${device.name}${channel ? ` · ${channel.name}` : ""} · ${event.occurredAt.toISOString()}`,
        });
      }
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        result.duplicates += 1;
        continue;
      }
      throw error;
    }
  }

  if (result.stored > 0) {
    await prisma.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
  }
  return result;
}

export async function verifyDeviceEventToken(device: { eventTokenHash: string | null }, token: string | undefined): Promise<void> {
  if (!device.eventTokenHash) throw new ForbiddenError("Event push is not enabled for this device.");
  if (!token) throw new ForbiddenError("An event push token is required.");
  if (!safeEqual(hashSecret(token), device.eventTokenHash)) {
    throw new ForbiddenError("The event push token is invalid.");
  }
}

export async function ingestDevicePush(input: {
  deviceId: string;
  token: string | undefined;
  body: string;
  contentType: string;
}): Promise<IngestResult> {
  const device = (await prisma.device.findFirst({
    where: { id: input.deviceId, deletedAt: null },
    include: { integration: true, site: true, channels: true, credential: true },
  })) as DeviceRecord | null;
  if (!device) throw new AppError("Device not found.", "NOT_FOUND");
  if (device.integration.key !== "hikvision") throw new AppError("Device is not a Hikvision device.", "VALIDATION");
  await verifyDeviceEventToken(device, input.token);
  const events = parseHikvisionPushPayload(input.body, input.contentType);
  if (events.length === 0) {
    throw new AppError("No supported event was found in the request body.", "VALIDATION");
  }
  return ingestNormalisedEvents(device, events, device.connectionMethod === "DEMO" ? "DEMO" : "PUSH");
}

export async function pollDeviceEvents(device: DeviceRecord, sinceMinutes = 15): Promise<IngestResult> {
  const { buildConnector, loadDeviceCredentials } = await import("./devices");
  const credentials = await loadDeviceCredentials(device.id, device.companyId);
  const connector = await buildConnector(device, credentials);
  const since = new Date(Date.now() - Math.max(1, Math.min(1440, sinceMinutes)) * 60_000);
  const events = await connector.retrieveEvents(since);
  return ingestNormalisedEvents(device, events, device.connectionMethod === "DEMO" ? "DEMO" : "POLL");
}
