import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, auth: vi.fn() };
});

import {
  acknowledgeEventAction,
  createDeviceAction,
  createStreamSessionAction,
  deleteDeviceAction,
  generateEventTokenAction,
  runCompanyHealthChecksAction,
  setDeviceGroupsAction,
  syncDeviceAction,
  testDeviceConnectionAction,
} from "@/app/app/integrations/actions";
import { getHikvisionOverview } from "@/modules/integrations/overview";
import { checkDeviceHealth, runScheduledHealthChecks } from "@/modules/integrations/monitoring";
import { ingestDevicePush } from "@/modules/integrations/eventing";
import { storeDeviceCredentials } from "@/modules/integrations/devices";
import { toSafeDevice } from "@/modules/integrations/dto";
import { generateSecretToken, hashSecret } from "@/modules/integrations/security/credentials";
import { createCompany, createMember, giveSubscription, prisma, resetDb } from "./db";
import { actAs } from "./session";
import { toFormData } from "./forms";

let companyA: { id: string };
let companyB: { id: string };
let adminA: { id: string };
let adminB: { id: string };
let officerA: { id: string };
let supervisorA: { id: string };

const demoFields = {
  name: "Demo camera",
  manufacturer: "Hikvision",
  host: "demo.local",
  port: "80",
  connectionMethod: "DEMO",
  category: "IP_CAMERA",
  useTls: "false",
  verifyTls: "false",
  pollingIntervalSeconds: "300",
  timeoutMs: "8000",
  maxRetries: "1",
};

beforeEach(async () => {
  await resetDb();
  process.env.DEVICE_CREDENTIALS_KEY = crypto.randomBytes(32).toString("base64");
  process.env.HIKVISION_ALLOW_PRIVATE_NETWORKS = "true";
  process.env.HIKVISION_MIN_POLL_SECONDS = "60";
  process.env.HIKVISION_MAX_DEVICES_PER_COMPANY = "100";

  companyA = await createCompany({ name: "Hikvision Company A" });
  companyB = await createCompany({ name: "Hikvision Company B" });
  await giveSubscription(companyA.id, "PROFESSIONAL");
  await giveSubscription(companyB.id, "PROFESSIONAL");
  adminA = await createMember(companyA.id, "COMPANY_ADMIN", { email: "hik-a-admin@user.test" });
  adminB = await createMember(companyB.id, "COMPANY_ADMIN", { email: "hik-b-admin@user.test" });
  officerA = await createMember(companyA.id, "SECURITY_OFFICER", { email: "hik-officer@user.test" });
  supervisorA = await createMember(companyA.id, "SUPERVISOR", { email: "hik-supervisor@user.test" });
});

async function integrationId(): Promise<string> {
  return (await prisma.integration.findUniqueOrThrow({ where: { key: "hikvision" } })).id;
}

async function createRealDevice(
  companyId: string,
  overrides: { host?: string; port?: number; eventTokenHash?: string | null; name?: string } = {},
) {
  return prisma.device.create({
    data: {
      companyId,
      integrationId: await integrationId(),
      name: overrides.name ?? "Real camera",
      host: overrides.host ?? "192.168.1.64",
      port: overrides.port ?? 80,
      connectionMethod: "ISAPI",
      category: "IP_CAMERA",
      useTls: false,
      verifyTls: false,
      timeoutMs: 800,
      pollingIntervalSeconds: 60,
      maxRetries: 0,
      status: "UNKNOWN",
      isDemo: false,
      eventTokenHash: overrides.eventTokenHash ?? null,
    },
  });
}

async function addChannel(deviceId: string, companyId: string, channelId = 1) {
  return prisma.deviceChannel.create({
    data: {
      companyId,
      deviceId,
      channelId,
      name: `Camera ${channelId}`,
      streamId: `${channelId}01`,
      status: "ONLINE",
      enabled: true,
    },
  });
}

describe("device registration", () => {
  it("registers a simulation device, discovers channels and marks it clearly", async () => {
    actAs(adminA.id);
    const state = await createDeviceAction(null, toFormData(demoFields));
    expect(state?.ok).toBe(true);
    const device = await prisma.device.findFirstOrThrow({ where: { companyId: companyA.id } });
    expect(device.isDemo).toBe(true);
    expect(device.connectionMethod).toBe("DEMO");
    expect(device.status).toBe("WARNING");
    expect(device.channelCount).toBe(4);
    const channels = await prisma.deviceChannel.findMany({ where: { deviceId: device.id } });
    expect(channels).toHaveLength(4);
    expect(channels.filter((channel) => channel.status === "ONLINE").length).toBeGreaterThanOrEqual(3);
    expect(await prisma.deviceHealthRecord.count({ where: { deviceId: device.id } })).toBe(0);
  });

  it("tests a simulation connection without contacting hardware", async () => {
    actAs(adminA.id);
    const result = await testDeviceConnectionAction(null, toFormData(demoFields));
    expect(result?.ok).toBe(true);
    expect(result?.state).toBe("CONNECTED");
    expect(result?.message).toMatch(/simulation/i);
    expect(result?.channelCount).toBe(4);
  });

  it("refuses OpenAPI registration until partner credentials and endpoints are configured", async () => {
    actAs(adminA.id);
    const state = await createDeviceAction(
      null,
      toFormData({
        ...demoFields,
        name: "Cloud camera",
        host: "192.168.1.65",
        connectionMethod: "OPENAPI",
        username: "admin",
        password: "secret",
      }),
    );
    expect(state?.ok).toBe(false);
    expect(state?.message).toMatch(/partner|not configured/i);
    expect(await prisma.device.count({ where: { companyId: companyA.id } })).toBe(0);
  });

  it("rejects invalid hosts and enforces the per-company device limit", async () => {
    actAs(adminA.id);
    const invalid = await createDeviceAction(null, toFormData({ ...demoFields, host: "http://192.168.1.64" }));
    expect(invalid?.ok).toBe(false);

    process.env.HIKVISION_MAX_DEVICES_PER_COMPANY = "1";
    expect((await createDeviceAction(null, toFormData({ ...demoFields, name: "First" })))?.ok).toBe(true);
    const second = await createDeviceAction(null, toFormData({ ...demoFields, name: "Second" }));
    expect(second?.ok).toBe(false);
    expect(second?.message).toMatch(/limit/i);
  });

  it("denies device registration to a security officer without devices:write", async () => {
    actAs(officerA.id);
    const state = await createDeviceAction(null, toFormData(demoFields));
    expect(state?.ok).toBe(false);
    expect(state?.message).toMatch(/permission/i);
    expect(await prisma.device.count({ where: { companyId: companyA.id } })).toBe(0);
  });
});

describe("tenant isolation", () => {
  it("prevents another organisation from synchronising, deleting or grouping a device", async () => {
    actAs(adminA.id);
    await createDeviceAction(null, toFormData(demoFields));
    const device = await prisma.device.findFirstOrThrow({ where: { companyId: companyA.id } });

    actAs(adminB.id);
    expect((await syncDeviceAction({ deviceId: device.id })).ok).toBe(false);
    expect((await deleteDeviceAction({ deviceId: device.id })).ok).toBe(false);
    expect((await setDeviceGroupsAction({ deviceId: device.id, groupIds: [] })).ok).toBe(false);
    expect(await prisma.device.findFirst({ where: { id: device.id, deletedAt: null } })).not.toBeNull();
  });

  it("prevents acknowledging another organisation's event", async () => {
    actAs(adminA.id);
    await createDeviceAction(null, toFormData(demoFields));
    const device = await prisma.device.findFirstOrThrow({ where: { companyId: companyA.id } });
    const event = await prisma.securityEvent.create({
      data: {
        companyId: companyA.id,
        deviceId: device.id,
        category: "MOTION",
        eventType: "VMD",
        severity: "LOW",
        status: "NEW",
        title: "Motion detection",
        occurredAt: new Date(),
        isDemo: true,
      },
    });

    actAs(adminB.id);
    const result = await acknowledgeEventAction(
      null,
      toFormData({ eventId: event.id, status: "ACKNOWLEDGED", note: "should not apply" }),
    );
    expect(result?.ok).toBe(false);
    const stored = await prisma.securityEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(stored.status).toBe("NEW");
  });

  it("scopes overview statistics per company", async () => {
    actAs(adminA.id);
    await createDeviceAction(null, toFormData(demoFields));
    actAs(adminB.id);
    const overviewB = await getHikvisionOverview(companyB.id);
    expect(overviewB.devices).toBe(0);
    const overviewA = await getHikvisionOverview(companyA.id);
    expect(overviewA.devices).toBe(1);
  });
});

describe("event ingestion and acknowledgement", () => {
  it("stores normalised JSON events, deduplicates and resolves the channel", async () => {
    const token = generateSecretToken(24);
    const device = await createRealDevice(companyA.id, { eventTokenHash: hashSecret(token) });
    const channel = await addChannel(device.id, companyA.id, 1);
    const body = JSON.stringify({
      eventType: "VMD",
      occurredAt: "2026-01-02T03:04:05Z",
      channel: 1,
      eventDescription: "Motion at gate",
    });

    const first = await ingestDevicePush({ deviceId: device.id, token, body, contentType: "application/json" });
    expect(first.stored).toBe(1);
    const stored = await prisma.securityEvent.findFirstOrThrow({ where: { deviceId: device.id } });
    expect(stored).toMatchObject({
      companyId: companyA.id,
      channelId: channel.id,
      category: "MOTION",
      severity: "LOW",
      title: "Motion detection",
      isDemo: false,
    });
    const second = await ingestDevicePush({ deviceId: device.id, token, body, contentType: "application/json" });
    expect(second.stored).toBe(0);
    expect(second.duplicates).toBe(1);
    expect(await prisma.securityEvent.count({ where: { deviceId: device.id } })).toBe(1);
  });

  it("parses XML alarm pushes and maps line crossing", async () => {
    const token = generateSecretToken(24);
    const device = await createRealDevice(companyA.id, { eventTokenHash: hashSecret(token) });
    await addChannel(device.id, companyA.id, 2);
    const xml = `<EventNotificationAlert><eventType>linedetection</eventType><eventState>active</eventState><channelID>2</channelID><dateTime>2026-01-02T03:04:05Z</dateTime><eventDescription>Line crossed</eventDescription></EventNotificationAlert>`;
    const result = await ingestDevicePush({ deviceId: device.id, token, body: xml, contentType: "application/xml" });
    expect(result.stored).toBe(1);
    const event = await prisma.securityEvent.findFirstOrThrow({ where: { deviceId: device.id } });
    expect(event.category).toBe("LINE_CROSSING");
    expect(event.severity).toBe("MEDIUM");
  });

  it("rejects a missing or invalid event push token", async () => {
    const device = await createRealDevice(companyA.id, { eventTokenHash: hashSecret("correct-token") });
    await expect(
      ingestDevicePush({ deviceId: device.id, token: "wrong-token", body: "{}", contentType: "application/json" }),
    ).rejects.toThrow(/invalid/i);
    await expect(
      ingestDevicePush({ deviceId: device.id, token: undefined, body: "{}", contentType: "application/json" }),
    ).rejects.toThrow(/required/i);
  });

  it("allows a security officer to acknowledge with an audit trail", async () => {
    const token = generateSecretToken(24);
    const device = await createRealDevice(companyA.id, { eventTokenHash: hashSecret(token) });
    await ingestDevicePush({
      deviceId: device.id,
      token,
      body: JSON.stringify({ eventType: "VMD", occurredAt: new Date().toISOString(), channel: 1 }),
      contentType: "application/json",
    });
    const event = await prisma.securityEvent.findFirstOrThrow({ where: { deviceId: device.id } });

    actAs(officerA.id);
    const result = await acknowledgeEventAction(
      null,
      toFormData({ eventId: event.id, status: "ACKNOWLEDGED", note: "Guard dispatched" }),
    );
    expect(result?.ok).toBe(true);
    const updated = await prisma.securityEvent.findUniqueOrThrow({ where: { id: event.id } });
    expect(updated.status).toBe("ACKNOWLEDGED");
    expect(updated.operatorNote).toBe("Guard dispatched");
    expect(updated.acknowledgedById).toBe(officerA.id);
    expect(await prisma.eventAcknowledgement.count({ where: { eventId: event.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "integration.event.acknowledged", entityId: event.id } })).toBe(1);
  });

  it("supports supervisor acknowledgement but not device writes", async () => {
    const token = generateSecretToken(24);
    const device = await createRealDevice(companyA.id, { eventTokenHash: hashSecret(token) });
    await ingestDevicePush({
      deviceId: device.id,
      token,
      body: JSON.stringify({ eventType: "tamperdetection", occurredAt: new Date().toISOString() }),
      contentType: "application/json",
    });
    const event = await prisma.securityEvent.findFirstOrThrow({ where: { deviceId: device.id } });
    actAs(supervisorA.id);
    expect((await acknowledgeEventAction(null, toFormData({ eventId: event.id, status: "RESOLVED" })))?.ok).toBe(true);
    const create = await createDeviceAction(null, toFormData(demoFields));
    expect(create?.ok).toBe(false);
  });
});

describe("event push tokens", () => {
  it("stores only a hash, shows the token once and rotates it", async () => {
    const device = await createRealDevice(companyA.id);
    actAs(adminA.id);
    const first = await generateEventTokenAction({ deviceId: device.id });
    expect(first.ok).toBe(true);
    expect(first.token).toBeTruthy();
    const stored = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
    expect(stored.eventTokenHash).not.toBe(first.token);
    expect(stored.eventTokenHash).toBe(hashSecret(first.token!));

    const second = await generateEventTokenAction({ deviceId: device.id });
    expect(second.token).not.toBe(first.token);
    await expect(
      ingestDevicePush({
        deviceId: device.id,
        token: first.token,
        body: JSON.stringify({ eventType: "VMD" }),
        contentType: "application/json",
      }),
    ).rejects.toThrow(/invalid/i);
  });

  it("does not issue tokens for simulation devices", async () => {
    actAs(adminA.id);
    await createDeviceAction(null, toFormData(demoFields));
    const device = await prisma.device.findFirstOrThrow({ where: { companyId: companyA.id } });
    const result = await generateEventTokenAction({ deviceId: device.id });
    expect(result.ok).toBe(false);
  });
});

describe("health monitoring and offline handling", () => {
  it("skips simulation devices", async () => {
    actAs(adminA.id);
    await createDeviceAction(null, toFormData(demoFields));
    const device = await prisma.device.findFirstOrThrow({ where: { companyId: companyA.id } });
    const result = await checkDeviceHealth(device.id, companyA.id, { force: true });
    expect(result.skipped).toBe(true);
    if (result.skipped) expect(result.reason).toMatch(/simulation/i);
  });

  it("marks an unreachable device offline and records the failure", async () => {
    const device = await createRealDevice(companyA.id, { host: "127.0.0.1", port: 9 });
    await addChannel(device.id, companyA.id, 1);
    await storeDeviceCredentials(device.id, companyA.id, { username: "admin", password: "secret" });

    const result = await checkDeviceHealth(device.id, companyA.id, { force: true });
    expect(result.skipped).toBe(false);
    if (!result.skipped) {
      expect(result.status).toBe("OFFLINE");
      expect(result.message).not.toContain("secret");
    }
    const updated = await prisma.device.findUniqueOrThrow({ where: { id: device.id } });
    expect(updated.status).toBe("OFFLINE");
    const record = await prisma.deviceHealthRecord.findFirstOrThrow({ where: { deviceId: device.id } });
    expect(record.status).toBe("OFFLINE");
  });

  it("scheduled checks respect company boundaries and report outcomes", async () => {
    const device = await createRealDevice(companyA.id, { host: "127.0.0.1", port: 9 });
    await storeDeviceCredentials(device.id, companyA.id, { username: "admin", password: "secret" });
    const summary = await runScheduledHealthChecks(10);
    expect(summary.checked).toBe(1);
    expect(summary.offline).toBe(1);
    expect(await prisma.deviceHealthRecord.count({ where: { deviceId: device.id } })).toBe(1);
  });

  it("runs manual company checks without touching other companies", async () => {
    const deviceA = await createRealDevice(companyA.id, { host: "127.0.0.1", port: 9 });
    const deviceB = await createRealDevice(companyB.id, { host: "127.0.0.1", port: 9 });
    await storeDeviceCredentials(deviceA.id, companyA.id, { username: "admin", password: "secret" });
    await storeDeviceCredentials(deviceB.id, companyB.id, { username: "admin", password: "secret" });
    actAs(adminA.id);
    const result = await runCompanyHealthChecksAction();
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/Checked 1 device/);
    expect((await prisma.device.findUniqueOrThrow({ where: { id: deviceB.id } })).status).toBe("UNKNOWN");
  });
});

describe("device DTO and stream sessions", () => {
  it("never exposes connection secrets or internal addresses through the API DTO", async () => {
    const device = await createRealDevice(companyA.id);
    const channel = await addChannel(device.id, companyA.id, 1);
    await storeDeviceCredentials(device.id, companyA.id, { username: "admin", password: "super-secret" });
    const loaded = await prisma.device.findUniqueOrThrow({
      where: { id: device.id },
      include: { site: true, integration: true, channels: true, healthRecords: true },
    });
    const dto = toSafeDevice(loaded);
    const serialised = JSON.stringify(dto);
    expect(serialised).not.toContain("super-secret");
    expect(serialised).not.toContain("admin");
    expect(serialised).not.toContain("192.168.1.64");
    expect(dto.channels?.[0]?.channelId).toBe(channel.channelId);
  });

  it("refuses live sessions for simulation devices", async () => {
    actAs(adminA.id);
    await createDeviceAction(null, toFormData(demoFields));
    const device = await prisma.device.findFirstOrThrow({ where: { companyId: companyA.id } });
    const session = await createStreamSessionAction({ deviceId: device.id, channelId: 1 });
    expect(session?.ok).toBe(false);
    expect(session?.message).toMatch(/simulation/i);
  });

  it("refuses live sessions when the media gateway is not configured", async () => {
    const device = await createRealDevice(companyA.id);
    await addChannel(device.id, companyA.id, 1);
    await storeDeviceCredentials(device.id, companyA.id, { username: "admin", password: "secret" });
    delete process.env.HIKVISION_MEDIA_GATEWAY_API_URL;
    delete process.env.HIKVISION_MEDIA_GATEWAY_HLS_URL;
    actAs(adminA.id);
    const session = await createStreamSessionAction({ deviceId: device.id, channelId: 1 });
    expect(session?.ok).toBe(false);
    expect(session?.message).toMatch(/gateway|configured/i);
  });
});
