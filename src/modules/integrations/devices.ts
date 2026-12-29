import type { Device, DeviceChannel, DeviceCredential, Integration, Site } from "@prisma/client";
import { AppError, ValidationError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import { assertDeviceHostAllowed } from "./security/network-policy";
import { decryptSecret, encryptSecret } from "./security/credentials";
import { createHikvisionConnector } from "./hikvision/connector";
import { connectorErrorMessage } from "./core/errors";
import type { ConnectionTestResult, ConnectorCredentials, ConnectorTarget, DiscoveredChannel } from "./core/types";

export type DeviceRecord = Device & {
  integration: Integration;
  site: Site | null;
  channels: DeviceChannel[];
  credential: DeviceCredential | null;
};

export type ProbeInput = {
  host: string;
  port: number;
  connectionMethod: Device["connectionMethod"];
  useTls: boolean;
  verifyTls: boolean;
  timeoutMs: number;
  username?: string;
  password?: string;
  isDemo?: boolean;
};

export function toConnectorTarget(device: Pick<Device, "id" | "host" | "port" | "connectionMethod" | "timeoutMs" | "useTls" | "verifyTls" | "isDemo">): ConnectorTarget {
  return {
    deviceId: device.id,
    host: device.host,
    port: device.port,
    connectionMethod: device.connectionMethod,
    timeoutMs: device.timeoutMs,
    useTls: device.useTls,
    verifyTls: device.verifyTls,
    isDemo: device.isDemo || device.connectionMethod === "DEMO",
  };
}

export async function loadDeviceCredentials(deviceId: string, companyId: string): Promise<ConnectorCredentials | null> {
  const credential = await prisma.deviceCredential.findUnique({ where: { deviceId } });
  if (!credential) return null;
  if (credential.companyId !== companyId) throw new AppError("Device not found.", "FORBIDDEN");
  const payload = decryptSecret<{ username: string; password: string }>(credential, deviceId);
  if (!payload.username) return null;
  return { username: payload.username, password: payload.password ?? "" };
}

export function storeDeviceCredentials(deviceId: string, companyId: string, credentials: ConnectorCredentials) {
  const encrypted = encryptSecret(credentials, deviceId);
  return prisma.deviceCredential.upsert({
    where: { deviceId },
    update: { ...encrypted, companyId },
    create: { deviceId, companyId, ...encrypted },
  });
}

export function requireCredentials(
  method: Device["connectionMethod"],
  credentials: ConnectorCredentials | null,
): ConnectorCredentials {
  if (method === "DEMO") return credentials ?? { username: "demo", password: "demo" };
  if (!credentials || !credentials.username) {
    throw new ValidationError("Enter the device username and password. Stored credentials could not be found.");
  }
  return credentials;
}

/** Tests a device before it is saved. No credentials are persisted by this function. */
export async function probeDeviceConnection(input: ProbeInput): Promise<ConnectionTestResult> {
  if (input.connectionMethod !== "DEMO" && !input.isDemo) {
    await assertDeviceHostAllowed(input.host);
  }
  if ((input.connectionMethod === "ISAPI" || input.connectionMethod === "ONVIF")) {
    if (!input.username || input.password === undefined || input.password === "") {
      throw new ValidationError("Enter the device username and password before testing the connection.");
    }
  }
  const target: ConnectorTarget = {
    deviceId: "probe",
    host: input.host,
    port: input.port,
    connectionMethod: input.connectionMethod,
    timeoutMs: input.timeoutMs,
    useTls: input.useTls,
    verifyTls: input.verifyTls,
    isDemo: Boolean(input.isDemo) || input.connectionMethod === "DEMO",
  };
  const connector = createHikvisionConnector(target, {
    username: input.username ?? "",
    password: input.password ?? "",
  });
  return connector.testConnection();
}

export async function buildConnector(device: DeviceRecord, credentials: ConnectorCredentials | null) {
  const target = toConnectorTarget(device);
  if (target.isDemo) return createHikvisionConnector(target, credentials ?? { username: "demo", password: "demo" });
  await assertDeviceHostAllowed(device.host);
  return createHikvisionConnector(target, requireCredentials(device.connectionMethod, credentials));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withRetry<T>(fn: () => Promise<T>, retries: number): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;
      const message = connectorErrorMessage(error);
      const retryable = /refused|timeout|unreachable|did not respond|could not be resolved/i.test(message);
      if (!retryable || attempt === retries) break;
      await sleep(250 * (attempt + 1));
    }
  }
  throw lastError;
}

export type SyncSummary = {
  deviceId: string;
  deviceName: string;
  status: "ONLINE" | "WARNING" | "OFFLINE";
  message: string;
  channelCount: number;
  latencyMs: number;
  simulated: boolean;
};

function channelStatusMap(result: { channelStatus?: { channelId: number; online: boolean }[] }): Map<number, boolean> {
  return new Map((result.channelStatus ?? []).map((status) => [status.channelId, status.online]));
}

async function persistSync(
  device: DeviceRecord,
  input: {
    status: "ONLINE" | "WARNING" | "OFFLINE";
    message?: string;
    latencyMs: number;
    information?: {
      model?: string;
      firmwareVersion?: string;
      serialNumber?: string;
      hardwareType?: string;
      ptzSupported?: boolean;
    };
    channels?: DiscoveredChannel[];
    channelOnline?: Map<number, boolean>;
  },
): Promise<void> {
  const now = new Date();
  const health = input.status === "ONLINE" ? "HEALTHY" : input.status === "WARNING" ? "WARNING" : "OFFLINE";
  await prisma.$transaction(async (tx) => {
    if (input.channels) {
      for (const channel of input.channels) {
        const online = input.channelOnline?.get(channel.channelId) ?? channel.online;
        await tx.deviceChannel.upsert({
          where: { deviceId_channelId: { deviceId: device.id, channelId: channel.channelId } },
          update: {
            name: channel.name,
            streamId: channel.streamId ?? null,
            source: channel.source ?? null,
            resolution: channel.resolution ?? null,
            ptzSupported: channel.ptzSupported,
            status: online === false ? "OFFLINE" : "ONLINE",
            enabled: true,
          },
          create: {
            companyId: device.companyId,
            deviceId: device.id,
            channelId: channel.channelId,
            name: channel.name,
            streamId: channel.streamId ?? null,
            source: channel.source ?? null,
            resolution: channel.resolution ?? null,
            ptzSupported: channel.ptzSupported,
            status: online === false ? "OFFLINE" : "ONLINE",
          },
        });
      }
      const discovered = input.channels.map((channel) => channel.channelId);
      await tx.deviceChannel.updateMany({
        where: { deviceId: device.id, channelId: { notIn: discovered.length > 0 ? discovered : [-1] } },
        data: { status: "OFFLINE" },
      });
    } else if (input.channelOnline) {
      for (const [channelId, online] of input.channelOnline) {
        await tx.deviceChannel.updateMany({
          where: { deviceId: device.id, channelId },
          data: { status: online ? "ONLINE" : "OFFLINE" },
        });
      }
    }

    await tx.device.update({
      where: { id: device.id },
      data: {
        status: input.status,
        statusMessage: input.message ?? null,
        lastHealthCheckAt: now,
        ...(input.status !== "OFFLINE" ? { lastSeenAt: now } : {}),
        ...(input.information
          ? {
              model: input.information.model ?? device.model,
              firmwareVersion: input.information.firmwareVersion ?? device.firmwareVersion,
              serialNumber: input.information.serialNumber ?? device.serialNumber,
              hardwareType: input.information.hardwareType ?? device.hardwareType,
              ptzSupported: input.information.ptzSupported ?? device.ptzSupported,
            }
          : {}),
        ...(input.channels ? { channelCount: input.channels.length, lastSyncedAt: now } : {}),
      },
    });

    // Simulation results must never look like real monitoring history.
    if (!device.isDemo && device.connectionMethod !== "DEMO") {
      await tx.deviceHealthRecord.create({
        data: {
          companyId: device.companyId,
          deviceId: device.id,
          status: health,
          latencyMs: input.latencyMs,
          message: input.message ?? null,
          channelCount: input.channels?.length,
        },
      });
    }
  });
}

async function markOffline(device: DeviceRecord, message: string): Promise<void> {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.device.update({
      where: { id: device.id },
      data: { status: "OFFLINE", statusMessage: message, lastHealthCheckAt: now },
    });
    if (!device.isDemo && device.connectionMethod !== "DEMO") {
      await tx.deviceHealthRecord.create({
        data: { companyId: device.companyId, deviceId: device.id, status: "OFFLINE", message },
      });
    }
  });
}

/** Full synchronisation: device information, channels and status. */
export async function syncDevice(deviceId: string, companyId: string): Promise<SyncSummary> {
  const device = (await prisma.device.findFirst({
    where: { id: deviceId, companyId, deletedAt: null },
    include: { integration: true, site: true, channels: true, credential: true },
  })) as DeviceRecord | null;
  if (!device) throw new AppError("Device not found.", "FORBIDDEN");
  if (device.integration.key !== "hikvision") throw new AppError("This device is not a Hikvision device.", "VALIDATION");

  const credentials = await loadDeviceCredentials(device.id, companyId);
  const connector = await buildConnector(device, credentials);

  try {
    const summary = await withRetry(async () => {
      const information = await connector.getDeviceInformation();
      const channels = await connector.getChannels();
      const status = await connector.getDeviceStatus();
      return { information, channels, status };
    }, device.maxRetries);

    const channelOnline = channelStatusMap(summary.status);
    await persistSync(device, {
      status: summary.status.status,
      message: summary.status.message,
      latencyMs: summary.status.latencyMs,
      information: {
        model: summary.information.model,
        firmwareVersion: summary.information.firmwareVersion,
        serialNumber: summary.information.serialNumber,
        hardwareType: summary.information.hardwareType,
        ptzSupported: summary.information.ptzSupported || summary.channels.some((channel) => channel.ptzSupported),
      },
      channels: summary.channels,
      channelOnline,
    });

    const offline = [...channelOnline.values()].filter((online) => !online).length;
    return {
      deviceId: device.id,
      deviceName: device.name,
      status: summary.status.status,
      message:
        summary.status.message ??
        (summary.channels.length > 0
          ? `${summary.channels.length} channel${summary.channels.length === 1 ? "" : "s"} discovered${offline ? `, ${offline} offline` : ""}.`
          : "Device synchronised."),
      channelCount: summary.channels.length,
      latencyMs: summary.status.latencyMs,
      simulated: device.isDemo || device.connectionMethod === "DEMO",
    };
  } catch (error) {
    const message = connectorErrorMessage(error);
    await markOffline(device, message);
    throw new AppError(message, "DEVICE_SYNC_FAILED");
  }
}

export async function syncCompanyDevices(companyId: string): Promise<{ synced: number; failed: number; results: SyncSummary[] }> {
  const devices = await prisma.device.findMany({
    where: { companyId, deletedAt: null, status: { not: "DISABLED" }, integration: { key: "hikvision" } },
    orderBy: { name: "asc" },
  });
  const results: SyncSummary[] = [];
  let failed = 0;
  for (const device of devices) {
    try {
      results.push(await syncDevice(device.id, companyId));
    } catch {
      failed += 1;
    }
  }
  return { synced: results.length, failed, results };
}

export function deviceIsDemo(device: Pick<Device, "isDemo" | "connectionMethod">): boolean {
  return device.isDemo || device.connectionMethod === "DEMO";
}
