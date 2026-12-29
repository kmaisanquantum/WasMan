"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { can, requireTenant, scoped, type Actor } from "@/lib/tenant";
import { recordAudit } from "@/lib/audit";
import { hasModule } from "@/lib/subscription";
import { ForbiddenError, LimitError, ValidationError, errorMessage } from "@/lib/errors";
import { runAction, type ActionResult, type FormState } from "@/lib/action";
import {
  deviceGroupSchema,
  deviceIdSchema,
  deviceSchema,
  deviceTestSchema,
  eventAcknowledgementSchema,
  ptzSchema,
  streamSessionSchema,
} from "@/lib/validation";
import type { PermissionKey } from "@/lib/permissions";
import { encryptSecret, generateSecretToken, hashSecret } from "@/modules/integrations/security/credentials";
import { assertDeviceHostAllowed } from "@/modules/integrations/security/network-policy";
import { getProviderAccess } from "@/modules/integrations/access";
import { connectorErrorMessage } from "@/modules/integrations/core/errors";
import { discoverOnvifDevices, type OnvifDiscoveryResult } from "@/modules/integrations/hikvision/onvif";
import { isIsapiConnector } from "@/modules/integrations/hikvision/connector";
import { ensureGatewayStream, removeGatewayStream } from "@/modules/integrations/core/media-gateway";
import { createStreamToken } from "@/modules/integrations/streaming/session";
import {
  buildConnector,
  loadDeviceCredentials,
  probeDeviceConnection,
  syncCompanyDevices,
  syncDevice,
} from "@/modules/integrations/devices";
import { checkDeviceHealth } from "@/modules/integrations/monitoring";
import { pollDeviceEvents } from "@/modules/integrations/eventing";
import { getHikvisionIntegration } from "@/modules/integrations/providers";
import { deviceSyncLimiter, deviceTestLimiter, ptzLimiter, streamSessionLimiter } from "@/lib/rate-limit";

const HIKVISION_PATHS = [
  "/app/integrations",
  "/app/integrations/hikvision",
  "/app/integrations/hikvision/devices",
  "/app/integrations/hikvision/video",
  "/app/integrations/hikvision/events",
  "/app/integrations/hikvision/health",
];

function revalidateIntegration() {
  for (const path of HIKVISION_PATHS) revalidatePath(path);
}

function zodState(error: z.ZodError): FormState {
  return { ok: false, message: "Please fix the highlighted fields.", errors: error.flatten().fieldErrors as Record<string, string[]> };
}

async function requireDeviceAccess(permission: PermissionKey): Promise<Actor> {
  const actor = await requireTenant();
  if (!can(actor, permission)) throw new ForbiddenError("You do not have permission to perform this action.");
  if (!(await hasModule(actor.companyId!, "integrations"))) {
    throw new ForbiddenError("The integrations module is not included in the current plan.");
  }
  const access = await getProviderAccess(actor.companyId!, "hikvision");
  if (!access.allowed) {
    throw new ForbiddenError(access.reason ?? "Hikvision access is not available for your organisation.");
  }
  return actor;
}

async function hikvisionIntegrationId(): Promise<string> {
  const integration = await getHikvisionIntegration();
  if (!integration) throw new ValidationError("The Hikvision provider is not initialised. Run the database seed.");
  return integration.id;
}

async function ensureSite(actor: Actor, siteId: string | undefined): Promise<string | undefined> {
  if (!siteId) return undefined;
  await scoped(actor).site(siteId);
  return siteId;
}

async function deviceLimit(): Promise<number> {
  const parsed = Number.parseInt(process.env.HIKVISION_MAX_DEVICES_PER_COMPANY ?? "100", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 100;
}

function isDemoDevice(data: { connectionMethod: string }): boolean {
  return data.connectionMethod === "DEMO";
}

export type ConnectionTestState =
  | (FormState & {
      state?: string;
      latencyMs?: number;
      channelCount?: number;
      device?: { manufacturer?: string; model?: string; firmwareVersion?: string; serialNumber?: string };
    })
  | null;

export type DeviceFormState =
  | (FormState & { deviceId?: string; testState?: string; latencyMs?: number; channelCount?: number })
  | null;

function probeInputFrom(data: z.infer<typeof deviceTestSchema>) {
  return {
    host: data.host,
    port: data.port,
    connectionMethod: data.connectionMethod,
    useTls: data.useTls,
    verifyTls: data.verifyTls,
    timeoutMs: data.timeoutMs,
    username: data.username ?? undefined,
    password: data.password && data.password.length > 0 ? data.password : undefined,
  };
}

/* ------------------------------------------------------------------ Connection testing */

export async function testDeviceConnectionAction(_prev: ConnectionTestState, formData: FormData): Promise<ConnectionTestState> {
  let actor: Actor;
  try {
    actor = await requireDeviceAccess("devices:write");
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
  const limit = deviceTestLimiter.check(actor.userId);
  if (!limit.allowed) return { ok: false, message: "Too many connection tests. Wait a minute and try again." };

  const parsed = deviceTestSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return zodState(parsed.error);

  try {
    const result = await probeDeviceConnection(probeInputFrom(parsed.data));
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      action: result.ok ? "integration.device.test.succeeded" : "integration.device.test.failed",
      entityType: "Device",
      metadata: {
        host: parsed.data.host,
        port: parsed.data.port,
        method: parsed.data.connectionMethod,
        state: result.state,
      },
    });
    return {
      ok: result.ok,
      message: result.message,
      state: result.state,
      latencyMs: result.latencyMs,
      channelCount: result.channelCount,
      device: result.device
        ? {
            manufacturer: result.device.manufacturer,
            model: result.device.model,
            firmwareVersion: result.device.firmwareVersion,
            serialNumber: result.device.serialNumber,
          }
        : undefined,
      errors: result.ok ? undefined : { host: [result.message] },
    };
  } catch (error) {
    return { ok: false, message: connectorErrorMessage(error) };
  }
}

/* ------------------------------------------------------------------ Devices */

export async function createDeviceAction(_prev: DeviceFormState, formData: FormData): Promise<DeviceFormState> {
  let actor: Actor;
  try {
    actor = await requireDeviceAccess("devices:write");
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
  const parsed = deviceSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return zodState(parsed.error);
  const data = parsed.data;

  try {
    const integrationId = await hikvisionIntegrationId();
    const siteId = await ensureSite(actor, data.siteId);

    const existing = await prisma.device.count({ where: { companyId: actor.companyId!, deletedAt: null } });
    if (existing >= (await deviceLimit())) {
      throw new LimitError(`This company has reached its device limit (${await deviceLimit()}). Remove a device or contact support.`);
    }

    const credentials =
      data.connectionMethod === "DEMO"
        ? null
        : {
            username: data.username ?? "",
            password: data.password ?? "",
          };

    if (data.connectionMethod !== "DEMO" && (!credentials?.username || !credentials.password)) {
      return {
        ok: false,
        message: "Enter the device username and password.",
        errors: { username: ["Username is required."], password: ["Password is required."] },
      };
    }

    const test = await probeDeviceConnection({ ...probeInputFrom(data), isDemo: isDemoDevice(data) });
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      action: test.ok ? "integration.device.test.succeeded" : "integration.device.test.failed",
      entityType: "Device",
      metadata: { host: data.host, port: data.port, method: data.connectionMethod, state: test.state, phase: "registration" },
    });
    if (!test.ok) {
      return {
        ok: false,
        message: test.message,
        testState: test.state,
        errors: { host: [test.message] },
      };
    }

    const device = await prisma.$transaction(async (tx) => {
      const created = await tx.device.create({
        data: {
          companyId: actor.companyId!,
          integrationId,
          siteId: siteId ?? null,
          name: data.name,
          manufacturer: data.manufacturer,
          model: data.model ?? test.device?.model ?? null,
          host: data.host,
          port: data.port,
          connectionMethod: data.connectionMethod,
          category: data.category,
          description: data.description ?? null,
          status: test.state === "CONNECTED" ? "ONLINE" : "UNKNOWN",
          statusMessage: test.message,
          firmwareVersion: test.device?.firmwareVersion ?? null,
          serialNumber: test.device?.serialNumber ?? null,
          isDemo: isDemoDevice(data),
          pollingIntervalSeconds: data.pollingIntervalSeconds,
          timeoutMs: data.timeoutMs,
          maxRetries: data.maxRetries,
          useTls: data.useTls,
          verifyTls: data.verifyTls,
          lastSeenAt: test.state === "CONNECTED" ? new Date() : null,
          lastHealthCheckAt: test.state === "CONNECTED" ? new Date() : null,
        },
      });
      if (credentials) {
        const encrypted = encryptSecret(credentials, created.id);
        await tx.deviceCredential.create({
          data: { companyId: actor.companyId!, deviceId: created.id, ...encrypted },
        });
      }
      return created;
    });

    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.device.created",
      entityType: "Device",
      entityId: device.id,
      metadata: { name: device.name, method: device.connectionMethod, category: device.category, simulated: device.isDemo },
    });

    // Discovery immediately after a successful test gives the operator channels without a second click.
    try {
      await syncDevice(device.id, actor.companyId!);
    } catch {
      // The device is saved and its connection was proven; a follow-up sync can retry metadata.
    }

    revalidateIntegration();
    return { ok: true, message: `${device.name} added.`, deviceId: device.id };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function updateDeviceAction(_prev: DeviceFormState, formData: FormData): Promise<DeviceFormState> {
  let actor: Actor;
  try {
    actor = await requireDeviceAccess("devices:write");
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
  const deviceId = String(formData.get("deviceId") ?? "");
  if (!z.string().uuid().safeParse(deviceId).success) return { ok: false, message: "Device not specified." };

  const parsed = deviceSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return zodState(parsed.error);
  const data = parsed.data;

  try {
    const scope = scoped(actor);
    const device = await scope.device(deviceId); // tenant ownership assertion
    if (device.integration.key !== "hikvision") throw new ValidationError("This is not a Hikvision device.");
    if (device.isDemo !== isDemoDevice(data)) {
      throw new ValidationError("Simulation and real devices cannot be converted into each other. Register a new device instead.");
    }
    const siteId = await ensureSite(actor, data.siteId);

    const connectivityChanged =
      device.host !== data.host ||
      device.port !== data.port ||
      device.connectionMethod !== data.connectionMethod ||
      device.useTls !== data.useTls ||
      device.verifyTls !== data.verifyTls;

    const providedPassword = data.password && data.password.length > 0 ? data.password : undefined;
    const existingCredentials = await loadDeviceCredentials(device.id, actor.companyId!);

    if (connectivityChanged) {
      const credentials =
        data.connectionMethod === "DEMO"
          ? null
          : {
              username: data.username ?? existingCredentials?.username ?? "",
              password: providedPassword ?? existingCredentials?.password ?? "",
            };
      if (data.connectionMethod !== "DEMO" && (!credentials?.username || !credentials.password)) {
        throw new ValidationError("Enter the device username and password to test the new connection settings.");
      }
      const test = await probeDeviceConnection({
        ...probeInputFrom(data),
        password: credentials?.password,
        username: credentials?.username,
        isDemo: isDemoDevice(data),
      });
      if (!test.ok) return { ok: false, message: test.message, testState: test.state, errors: { host: [test.message] } };
    }

    let encrypted = null;
    if (providedPassword && data.connectionMethod !== "DEMO") {
      if (!data.username) throw new ValidationError("Username is required when changing the password.");
      encrypted = encryptSecret({ username: data.username, password: providedPassword }, device.id);
    } else if (data.username && existingCredentials && data.connectionMethod !== "DEMO" && data.username !== existingCredentials.username) {
      encrypted = encryptSecret({ username: data.username, password: existingCredentials.password }, device.id);
    }

    await prisma.$transaction(async (tx) => {
      await tx.device.update({
        where: { id: device.id },
        data: {
          name: data.name,
          manufacturer: data.manufacturer,
          model: data.model ?? null,
          host: data.host,
          port: data.port,
          connectionMethod: data.connectionMethod,
          category: data.category,
          description: data.description ?? null,
          siteId: siteId ?? null,
          pollingIntervalSeconds: data.pollingIntervalSeconds,
          timeoutMs: data.timeoutMs,
          maxRetries: data.maxRetries,
          useTls: data.useTls,
          verifyTls: data.verifyTls,
          isDemo: isDemoDevice(data),
        },
      });
      if (encrypted) {
        await tx.deviceCredential.upsert({
          where: { deviceId: device.id },
          update: { ...encrypted, companyId: actor.companyId! },
          create: { deviceId: device.id, companyId: actor.companyId!, ...encrypted },
        });
      }
    });

    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.device.updated",
      entityType: "Device",
      entityId: device.id,
      metadata: { name: data.name, method: data.connectionMethod, credentialsRotated: Boolean(encrypted) },
    });
    revalidateIntegration();
    revalidatePath(`/app/integrations/hikvision/devices/${device.id}`);
    return { ok: true, message: "Device updated.", deviceId: device.id };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function deleteDeviceAction(fields: { deviceId: string }): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireDeviceAccess("devices:write");
    const parsed = deviceIdSchema.safeParse(fields);
    if (!parsed.success) throw new ValidationError("Invalid device.");
    const device = await scoped(actor).device(parsed.data.deviceId);
    for (const channel of device.channels) {
      await removeGatewayStream(device.id, channel.channelId, "live");
      await removeGatewayStream(device.id, channel.channelId, "playback");
    }
    await prisma.$transaction([
      prisma.device.update({
        where: { id: device.id },
        data: { deletedAt: new Date(), status: "DISABLED", eventTokenHash: null },
      }),
      // Soft delete keeps event history, but stored device credentials are no longer needed.
      prisma.deviceCredential.deleteMany({ where: { deviceId: device.id, companyId: actor.companyId! } }),
    ]);
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.device.deleted",
      entityType: "Device",
      entityId: device.id,
      metadata: { name: device.name },
    });
    revalidateIntegration();
  }, "Device removed.");
}

export async function syncDeviceAction(fields: { deviceId: string }): Promise<ActionResult & { details?: string }> {
  try {
    const actor = await requireDeviceAccess("devices:write");
    if (!deviceSyncLimiter.check(`${actor.userId}:${fields.deviceId}`).allowed) {
      return { ok: false, message: "Synchronisation is rate limited. Wait a minute and try again." };
    }
    const parsed = deviceIdSchema.safeParse(fields);
    if (!parsed.success) throw new ValidationError("Invalid device.");
    const device = await scoped(actor).device(parsed.data.deviceId);
    const summary = await syncDevice(device.id, actor.companyId!);
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.device.synchronised",
      entityType: "Device",
      entityId: device.id,
      metadata: { status: summary.status, channels: summary.channelCount, simulated: summary.simulated },
    });
    revalidateIntegration();
    revalidatePath(`/app/integrations/hikvision/devices/${device.id}`);
    return { ok: true, message: summary.message, details: summary.status };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function syncAllDevicesAction(): Promise<ActionResult> {
  try {
    const actor = await requireDeviceAccess("devices:write");
    if (!deviceSyncLimiter.check(`${actor.userId}:all`).allowed) {
      return { ok: false, message: "Synchronisation is rate limited. Wait a minute and try again." };
    }
    const summary = await syncCompanyDevices(actor.companyId!);
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      action: "integration.devices.synchronised",
      entityType: "Device",
      metadata: { synced: summary.synced, failed: summary.failed },
    });
    revalidateIntegration();
    return {
      ok: summary.failed === 0,
      message: `Synchronised ${summary.synced} device${summary.synced === 1 ? "" : "s"}${summary.failed ? `, ${summary.failed} failed` : ""}.`,
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function runHealthCheckAction(fields: { deviceId: string }): Promise<ActionResult> {
  try {
    const actor = await requireDeviceAccess("devices:write");
    const parsed = deviceIdSchema.safeParse(fields);
    if (!parsed.success) throw new ValidationError("Invalid device.");
    await scoped(actor).device(parsed.data.deviceId);
    const result = await checkDeviceHealth(parsed.data.deviceId, actor.companyId!, { force: true });
    revalidateIntegration();
    if (result.skipped) return { ok: false, message: result.reason };
    return { ok: result.status !== "OFFLINE", message: result.message };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function runCompanyHealthChecksAction(): Promise<ActionResult> {
  try {
    const actor = await requireDeviceAccess("devices:write");
    const devices = await prisma.device.findMany({
      where: {
        companyId: actor.companyId!,
        deletedAt: null,
        status: { not: "DISABLED" },
        isDemo: false,
        connectionMethod: { not: "DEMO" },
        integration: { key: "hikvision" },
      },
      orderBy: { lastHealthCheckAt: "asc" },
      take: 100,
    });
    let checked = 0;
    let skipped = 0;
    for (const device of devices) {
      const result = await checkDeviceHealth(device.id, actor.companyId!, {});
      if (result.skipped) skipped += 1;
      else checked += 1;
    }
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      action: "integration.health.checked",
      entityType: "Device",
      metadata: { checked, skipped },
    });
    revalidateIntegration();
    return {
      ok: true,
      message: `Checked ${checked} device${checked === 1 ? "" : "s"}${skipped ? `, ${skipped} skipped (checked recently)` : ""}.`,
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function generateEventTokenAction(fields: { deviceId: string }): Promise<ActionResult & { token?: string }> {
  try {
    const actor = await requireDeviceAccess("devices:write");
    const parsed = deviceIdSchema.safeParse(fields);
    if (!parsed.success) throw new ValidationError("Invalid device.");
    const device = await scoped(actor).device(parsed.data.deviceId);
    if (device.isDemo) throw new ValidationError("Simulation devices do not accept event push.");
    const token = generateSecretToken(32);
    await prisma.device.update({ where: { id: device.id }, data: { eventTokenHash: hashSecret(token) } });
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.device.event_token.rotated",
      entityType: "Device",
      entityId: device.id,
    });
    revalidatePath(`/app/integrations/hikvision/devices/${device.id}`);
    return { ok: true, message: "Event push token created. Copy it now — it will not be shown again.", token };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function pollEventsAction(fields: { deviceId: string }): Promise<ActionResult> {
  try {
    const actor = await requireDeviceAccess("events:write");
    const parsed = deviceIdSchema.safeParse(fields);
    if (!parsed.success) throw new ValidationError("Invalid device.");
    const device = await scoped(actor).device(parsed.data.deviceId);
    const result = await pollDeviceEvents(device, 15);
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.events.polled",
      entityType: "Device",
      entityId: device.id,
      metadata: { stored: result.stored, duplicates: result.duplicates },
    });
    revalidatePath("/app/integrations/hikvision/events");
    return {
      ok: true,
      message: `${result.stored} new event${result.stored === 1 ? "" : "s"}${result.duplicates ? `, ${result.duplicates} duplicate${result.duplicates === 1 ? "" : "s"} ignored` : ""}.`,
    };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/* ------------------------------------------------------------------ Video */

export type StreamSessionState =
  | (ActionResult & { token?: string; expiresAt?: string; manifestUrl?: string; channelName?: string })
  | null;

export async function createStreamSessionAction(fields: { deviceId: string; channelId: number }): Promise<StreamSessionState> {
  try {
    const actor = await requireDeviceAccess("video:read");
    const parsed = streamSessionSchema.safeParse(fields);
    if (!parsed.success) throw new ValidationError("Choose a camera channel.");
    if (!streamSessionLimiter.check(`${actor.userId}:${parsed.data.deviceId}`).allowed) {
      return { ok: false, message: "Too many stream requests. Wait a moment and try again." };
    }
    const device = await scoped(actor).device(parsed.data.deviceId);
    if (device.connectionMethod === "DEMO" || device.isDemo) {
      return {
        ok: false,
        message: "Simulation mode has no live video. Register a real Hikvision device or configure demo playback separately.",
      };
    }
    const channel = device.channels.find((entry) => entry.channelId === parsed.data.channelId);
    if (!channel) throw new ValidationError("Camera channel not found.");
    if (!channel.enabled) throw new ValidationError("This camera channel is disabled.");

    const credentials = await loadDeviceCredentials(device.id, actor.companyId!);
    const connector = await buildConnector(device, credentials);
    const stream = await connector.getStreamInformation({ channelId: channel.channelId, streamId: channel.streamId });
    if (!stream.gatewaySourceUrl) throw new ValidationError("The device did not return a usable stream.");

    const gateway = await ensureGatewayStream({
      deviceId: device.id,
      channelId: channel.channelId,
      sourceUrl: stream.gatewaySourceUrl,
    });
    const session = createStreamToken(
      {
        companyId: actor.companyId!,
        deviceId: device.id,
        channelId: channel.channelId,
        userId: actor.userId,
      },
      900,
    );
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.stream.session.created",
      entityType: "DeviceChannel",
      entityId: channel.id,
      metadata: { channelId: channel.channelId, protocol: stream.protocol },
    });
    return {
      ok: true,
      message: "Stream session created.",
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      manifestUrl: `/api/integrations/hikvision/stream/${session.token}/index.m3u8`,
      channelName: channel.name,
    };
  } catch (error) {
    return { ok: false, message: connectorErrorMessage(error) };
  }
}

export async function createPlaybackSessionAction(fields: {
  deviceId: string;
  channelId: number;
  start: string;
  end: string;
}): Promise<StreamSessionState> {
  try {
    const actor = await requireDeviceAccess("video:read");
    const parsed = streamSessionSchema.safeParse(fields);
    if (!parsed.success) throw new ValidationError("Choose a camera channel.");
    const start = new Date(fields.start);
    const end = new Date(fields.end);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start >= end) {
      throw new ValidationError("Choose a valid playback period.");
    }
    if (end.getTime() - start.getTime() > 4 * 60 * 60 * 1000) {
      throw new ValidationError("Playback is limited to 4 hours per request.");
    }
    if (end.getTime() > Date.now() + 5 * 60 * 1000) throw new ValidationError("Playback end time cannot be in the future.");
    if (!streamSessionLimiter.check(`${actor.userId}:${parsed.data.deviceId}`).allowed) {
      return { ok: false, message: "Too many stream requests. Wait a moment and try again." };
    }
    const device = await scoped(actor).device(parsed.data.deviceId);
    if (device.isDemo || device.connectionMethod !== "ISAPI") {
      return { ok: false, message: "Recorded playback is available for real ISAPI devices only." };
    }
    const channel = device.channels.find((entry) => entry.channelId === parsed.data.channelId);
    if (!channel) throw new ValidationError("Camera channel not found.");
    const credentials = await loadDeviceCredentials(device.id, actor.companyId!);
    const connector = await buildConnector(device, credentials);
    if (!isIsapiConnector(connector)) throw new ValidationError("Playback requires an ISAPI connection.");
    const stream = await connector.getPlaybackStreamInformation(
      { channelId: channel.channelId, streamId: channel.streamId },
      { start, end },
    );
    if (!stream.gatewaySourceUrl) throw new ValidationError("The device did not return a playback stream.");
    await ensureGatewayStream({
      deviceId: device.id,
      channelId: channel.channelId,
      sourceUrl: stream.gatewaySourceUrl,
      mode: "playback",
    });
    const session = createStreamToken(
      {
        companyId: actor.companyId!,
        deviceId: device.id,
        channelId: channel.channelId,
        userId: actor.userId,
        mode: "playback",
      },
      600,
    );
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.stream.playback_session.created",
      entityType: "DeviceChannel",
      entityId: channel.id,
      metadata: { channelId: channel.channelId, start: start.toISOString(), end: end.toISOString() },
    });
    return {
      ok: true,
      message: "Playback session created.",
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
      manifestUrl: `/api/integrations/hikvision/stream/${session.token}/index.m3u8`,
      channelName: channel.name,
    };
  } catch (error) {
    return { ok: false, message: connectorErrorMessage(error) };
  }
}

export async function ptzAction(fields: { deviceId: string; channelId: number; action: string; speed?: number }): Promise<ActionResult> {
  try {
    const actor = await requireDeviceAccess("video:read");
    const parsed = ptzSchema.safeParse(fields);
    if (!parsed.success) throw new ValidationError("Invalid PTZ command.");
    if (!ptzLimiter.check(`${actor.userId}:${parsed.data.deviceId}`).allowed) {
      return { ok: false, message: "Too many PTZ commands. Slow down." };
    }
    const device = await scoped(actor).device(parsed.data.deviceId);
    const channel = device.channels.find((entry) => entry.channelId === parsed.data.channelId);
    if (!channel) throw new ValidationError("Camera channel not found.");
    if (!channel.ptzSupported) throw new ValidationError("PTZ is not supported on this channel.");
    if (device.connectionMethod !== "ISAPI") throw new ValidationError("PTZ control requires an ISAPI connection.");
    const credentials = await loadDeviceCredentials(device.id, actor.companyId!);
    const connector = await buildConnector(device, credentials);
    await connector.ptz(channel.channelId, parsed.data.action, parsed.data.speed);
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: device.id,
      action: "integration.ptz.command",
      entityType: "DeviceChannel",
      entityId: channel.id,
      metadata: { action: parsed.data.action, speed: parsed.data.speed },
    });
    return { ok: true, message: "PTZ command sent." };
  } catch (error) {
    return { ok: false, message: connectorErrorMessage(error) };
  }
}

/* ------------------------------------------------------------------ Discovery */

export type DiscoveryState = (OnvifDiscoveryResult & { ok: boolean; error?: string }) | null;

export async function discoverOnvifDevicesAction(_prev: DiscoveryState): Promise<DiscoveryState> {
  try {
    const actor = await requireDeviceAccess("devices:write");
    if (!deviceTestLimiter.check(actor.userId).allowed) {
      return { ok: false, devices: [], message: "Too many discovery scans. Wait a minute and try again.", error: "RATE_LIMITED" };
    }
    const result = await discoverOnvifDevices(3500);
    return { ok: true, ...result };
  } catch (error) {
    return { ok: false, devices: [], message: errorMessage(error), error: errorMessage(error) };
  }
}

/* ------------------------------------------------------------------ Groups */

export async function createDeviceGroupAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const actor = await requireDeviceAccess("devices:write");
    const parsed = deviceGroupSchema.safeParse(Object.fromEntries(formData.entries()));
    if (!parsed.success) return zodState(parsed.error);
    const group = await prisma.deviceGroup.create({
      data: { companyId: actor.companyId!, name: parsed.data.name, description: parsed.data.description ?? null },
    });
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      action: "integration.device_group.created",
      entityType: "DeviceGroup",
      entityId: group.id,
    });
    revalidatePath("/app/integrations/hikvision/video");
    return { ok: true, message: "Camera group created." };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function deleteDeviceGroupAction(fields: { groupId: string }): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireDeviceAccess("devices:write");
    const groupId = z.string().uuid().safeParse(fields.groupId);
    if (!groupId.success) throw new ValidationError("Invalid group.");
    await scoped(actor).deviceGroup(groupId.data);
    await prisma.deviceGroup.delete({ where: { id: groupId.data } });
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      action: "integration.device_group.deleted",
      entityType: "DeviceGroup",
      entityId: groupId.data,
    });
    revalidatePath("/app/integrations/hikvision/video");
  }, "Camera group deleted.");
}

export async function setDeviceGroupsAction(fields: { deviceId: string; groupIds: string[] }): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await requireDeviceAccess("devices:write");
    const deviceId = deviceIdSchema.safeParse({ deviceId: fields.deviceId });
    if (!deviceId.success) throw new ValidationError("Invalid device.");
    await scoped(actor).device(deviceId.data.deviceId);
    const unique = [...new Set(fields.groupIds)];
    for (const groupId of unique) await scoped(actor).deviceGroup(groupId);
    await prisma.$transaction([
      prisma.deviceGroupMember.deleteMany({ where: { deviceId: deviceId.data.deviceId } }),
      ...unique.map((groupId) =>
        prisma.deviceGroupMember.create({ data: { groupId, deviceId: deviceId.data.deviceId } }),
      ),
    ]);
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: deviceId.data.deviceId,
      action: "integration.device.groups.updated",
      entityType: "Device",
      entityId: deviceId.data.deviceId,
      metadata: { groups: unique.length },
    });
    revalidatePath(`/app/integrations/hikvision/devices/${deviceId.data.deviceId}`);
    revalidatePath("/app/integrations/hikvision/video");
  }, "Camera groups updated.");
}

/* ------------------------------------------------------------------ Events */

export async function acknowledgeEventAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const actor = await requireDeviceAccess("events:write");
    const parsed = eventAcknowledgementSchema.safeParse(Object.fromEntries(formData.entries()));
    if (!parsed.success) return zodState(parsed.error);
    const event = await scoped(actor).securityEvent(parsed.data.eventId);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.securityEvent.update({
        where: { id: event.id },
        data: {
          status: parsed.data.status,
          operatorNote: parsed.data.note ?? event.operatorNote,
          acknowledgedAt: parsed.data.status === "ACKNOWLEDGED" ? now : event.acknowledgedAt ?? now,
          acknowledgedById: parsed.data.status === "ACKNOWLEDGED" ? actor.userId : event.acknowledgedById ?? actor.userId,
          resolvedAt: parsed.data.status === "RESOLVED" ? now : null,
        },
      });
      await tx.eventAcknowledgement.create({
        data: {
          companyId: actor.companyId!,
          eventId: event.id,
          userId: actor.userId,
          note: parsed.data.note ?? null,
        },
      });
    });
    await recordAudit({
      userId: actor.userId,
      companyId: actor.companyId,
      deviceId: event.deviceId,
      action: `integration.event.${parsed.data.status.toLowerCase()}`,
      entityType: "SecurityEvent",
      entityId: event.id,
    });
    revalidatePath("/app/integrations/hikvision/events");
    revalidatePath("/app/integrations/hikvision");
    return { ok: true, message: `Event ${parsed.data.status.toLowerCase()}.` };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

/* ------------------------------------------------------------------ Provider configuration */

export async function updateSamplingPolicyAction(_prev: FormState, formData: FormData): Promise<FormState> {
  try {
    const actor = await requireDeviceAccess("devices:write");
    const hasDeviceId = formData.get("deviceId");
    const polling = z.coerce.number().int().min(60).max(86400).safeParse(formData.get("pollingIntervalSeconds"));
    const timeout = z.coerce.number().int().min(1000).max(30000).safeParse(formData.get("timeoutMs"));
    const retries = z.coerce.number().int().min(0).max(3).safeParse(formData.get("maxRetries"));
    if (!polling.success || !timeout.success || !retries.success) {
      return { ok: false, message: "Polling interval must be 60–86400s, timeout 1000–30000ms and retries 0–3." };
    }
    if (typeof hasDeviceId === "string" && hasDeviceId) {
      const device = await scoped(actor).device(hasDeviceId);
      await prisma.device.update({
        where: { id: device.id },
        data: {
          pollingIntervalSeconds: polling.data,
          timeoutMs: timeout.data,
          maxRetries: retries.data,
        },
      });
      await recordAudit({
        userId: actor.userId,
        companyId: actor.companyId,
        deviceId: device.id,
        action: "integration.device.polling_policy.updated",
        entityType: "Device",
        entityId: device.id,
        metadata: { polling: polling.data, timeout: timeout.data, retries: retries.data },
      });
      revalidatePath(`/app/integrations/hikvision/devices/${device.id}`);
    }
    revalidateIntegration();
    return { ok: true, message: "Polling policy saved." };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}

export async function checkAllowedHostAction(host: string): Promise<ActionResult> {
  try {
    await requireDeviceAccess("devices:write");
    await assertDeviceHostAllowed(host);
    return { ok: true, message: "Address is permitted by the device network policy." };
  } catch (error) {
    return { ok: false, message: errorMessage(error) };
  }
}
