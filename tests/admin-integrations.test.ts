import crypto from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, auth: vi.fn() };
});

import { setOrganisationAccessAction, toggleProviderAction } from "@/app/admin/integrations/actions";
import { createDeviceAction } from "@/app/app/integrations/actions";
import {
  getIntegrationHealth,
  getIntegrationLogs,
  getOrganisationAccess,
  getProviderRegistry,
  providerMethods,
} from "@/modules/integrations/admin";
import { getProviderAccess } from "@/modules/integrations/access";
import { createCompany, createMember, createPlatformAdmin, giveSubscription, prisma, resetDb } from "./db";
import { actAs } from "./session";
import { toFormData } from "./forms";

let companyA: { id: string };
let adminA: { id: string };
let platformAdmin: { id: string };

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

async function hikvision() {
  return prisma.integration.findUniqueOrThrow({ where: { key: "hikvision" } });
}

beforeEach(async () => {
  await resetDb();
  process.env.DEVICE_CREDENTIALS_KEY = crypto.randomBytes(32).toString("base64");
  process.env.HIKVISION_ALLOW_PRIVATE_NETWORKS = "true";
  process.env.HIKVISION_MIN_POLL_SECONDS = "60";
  process.env.HIKVISION_MAX_DEVICES_PER_COMPANY = "100";

  companyA = await createCompany({ name: "Admin Integration Company A" });
  await giveSubscription(companyA.id, "PROFESSIONAL");
  adminA = await createMember(companyA.id, "COMPANY_ADMIN", { email: "admin-int-a@user.test" });
  platformAdmin = await createPlatformAdmin("admin-int-platform@platform.test");
});

describe("provider registry", () => {
  it("reports Hikvision as implemented and the others as planned", async () => {
    const registry = await getProviderRegistry();
    const byKey = new Map(registry.map((provider) => [provider.key, provider]));

    const hikvisionEntry = byKey.get("hikvision");
    expect(hikvisionEntry).toBeDefined();
    expect(hikvisionEntry?.implemented).toBe(true);
    expect(hikvisionEntry?.enabled).toBe(true);
    expect(hikvisionEntry?.connectorVersion).toBe("1.0.0");
    expect(hikvisionEntry?.methods.map((method) => method.method)).toContain("ISAPI");

    for (const key of ["genetec", "milestone", "axis"]) {
      const entry = byKey.get(key);
      expect(entry?.implemented).toBe(false);
      expect(entry?.methods.every((method) => method.status !== "implemented")).toBe(true);
    }
  });

  it("marks OpenAPI and SDK capabilities honestly", async () => {
    const integration = await hikvision();
    const methods = new Map(providerMethods(integration).map((method) => [method.method, method.status]));
    expect(methods.get("ISAPI")).toBe("implemented");
    expect(methods.get("ONVIF")).toBe("implemented");
    expect(methods.get("Hikvision OpenAPI")).toBe("requires-credentials");
    expect(methods.get("Hikvision SDK")).toBe("not-integrated");
  });
});

describe("platform enable/disable", () => {
  it("disables the provider, records an audit entry and blocks company device registration", async () => {
    actAs(platformAdmin.id);
    const result = await toggleProviderAction({ key: "hikvision", enabled: false });
    expect(result.ok).toBe(true);

    const integration = await hikvision();
    expect(integration.enabled).toBe(false);

    const logs = await getIntegrationLogs(20);
    expect(logs.some((log) => log.action === "integration.provider.disabled")).toBe(true);

    // A company device action is now blocked server-side.
    actAs(adminA.id);
    const blocked = await createDeviceAction(null, toFormData(demoFields));
    expect(blocked?.ok).toBe(false);
    expect(blocked?.message).toMatch(/disabled by the platform administrator/i);
    expect(await prisma.device.count({ where: { companyId: companyA.id } })).toBe(0);
  });

  it("refuses to enable a planned provider", async () => {
    actAs(platformAdmin.id);
    const result = await toggleProviderAction({ key: "genetec", enabled: true });
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/planned providers cannot be enabled/i);

    const genetec = await prisma.integration.findUniqueOrThrow({ where: { key: "genetec" } });
    expect(genetec.enabled).toBe(true); // unchanged default; but it is never made connectable
    expect(genetec.implemented).toBe(false);
  });
});

describe("organisation access control", () => {
  it("revokes and re-grants access, enforced server-side", async () => {
    // Default: an implemented provider is available to an organisation with no explicit record.
    expect((await getProviderAccess(companyA.id, "hikvision")).allowed).toBe(true);

    actAs(platformAdmin.id);
    const revoke = await setOrganisationAccessAction({ companyId: companyA.id, providerKey: "hikvision", enabled: false });
    expect(revoke.ok).toBe(true);

    const denied = await getProviderAccess(companyA.id, "hikvision");
    expect(denied.allowed).toBe(false);
    expect(denied.reason).toMatch(/not been authorised/i);

    actAs(adminA.id);
    const blocked = await createDeviceAction(null, toFormData(demoFields));
    expect(blocked?.ok).toBe(false);
    expect(await prisma.device.count({ where: { companyId: companyA.id } })).toBe(0);

    // Grant access again and registration succeeds.
    actAs(platformAdmin.id);
    const grant = await setOrganisationAccessAction({ companyId: companyA.id, providerKey: "hikvision", enabled: true });
    expect(grant.ok).toBe(true);

    actAs(adminA.id);
    const created = await createDeviceAction(null, toFormData(demoFields));
    expect(created?.ok).toBe(true);
    expect(await prisma.device.count({ where: { companyId: companyA.id } })).toBe(1);
  });

  it("lists organisation access rows with the default resolved state", async () => {
    const integration = await hikvision();
    const rows = await getOrganisationAccess(integration.id);
    const row = rows.find((entry) => entry.companyId === companyA.id);
    expect(row).toBeDefined();
    expect(row?.accessEnabled).toBe(true);
  });
});

describe("integration health", () => {
  it("reports provider connectivity and connection failures", async () => {
    const integration = await hikvision();
    await prisma.device.create({
      data: {
        companyId: companyA.id,
        integrationId: integration.id,
        name: "Offline camera",
        host: "192.168.1.64",
        port: 80,
        connectionMethod: "ISAPI",
        category: "IP_CAMERA",
        status: "OFFLINE",
        isDemo: false,
      },
    });

    const health = await getIntegrationHealth({ provider: "hikvision" });
    const hikvisionHealth = health.providers.find((entry) => entry.key === "hikvision");
    expect(hikvisionHealth).toBeDefined();
    expect(hikvisionHealth?.offline).toBe(1);
    expect(hikvisionHealth?.apiConnectivity).toBe("offline");
    expect(health.providers.every((entry) => entry.key === "hikvision")).toBe(true);
  });
});
