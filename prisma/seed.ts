// Dev seed: roles/permissions, plans, integration placeholders (+ demo tenant when SEED_DEMO=true).
// All demo rows are flagged isDemo=true. Demo users get a random password printed once; no default passwords.
import { PrismaClient, PlanTier } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { PERMISSIONS, ROLE_PERMISSIONS, ROLE_NAMES, type RoleKey } from "../src/lib/permissions";
import { CONNECTIVITY_OPTIONS, MANUFACTURER_PROVIDERS } from "../src/lib/capabilities";

const db = new PrismaClient();

async function main() {
  for (const p of PERMISSIONS) await db.permission.upsert({ where: { key: p }, update: {}, create: { key: p } });
  for (const key of Object.keys(ROLE_PERMISSIONS) as RoleKey[]) {
    const role = await db.role.upsert({ where: { key }, update: { name: ROLE_NAMES[key] }, create: { key, name: ROLE_NAMES[key] } });
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    for (const p of ROLE_PERMISSIONS[key]) {
      const perm = await db.permission.findUniqueOrThrow({ where: { key: p } });
      await db.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
    }
  }
  const plans: [PlanTier, string, number, number, number, number, number, string[]][] = [
    ["STARTER", "Starter", 49, 490, 5, 10, 20, ["customers", "sites"]],
    ["GROWTH", "Growth", 149, 1490, 20, 50, 100, ["customers", "sites", "reports", "incidents"]],
    ["PROFESSIONAL", "Professional", 399, 3990, 75, 250, 500, ["customers", "sites", "reports", "incidents", "integrations"]],
    ["ENTERPRISE", "Enterprise", 999, 9990, 500, 2000, 5000, ["customers", "sites", "reports", "incidents", "integrations", "api"]],
  ];
  for (const [tier, name, m, a, u, c, s, modules] of plans)
    await db.subscriptionPlan.upsert({ where: { tier }, update: {}, create: { tier, name, monthlyPrice: m, annualPrice: a, maxUsers: u, maxCustomers: c, maxSites: s, modules, description: `${name} plan (placeholder pricing; edit in admin)` } });

  for (const option of CONNECTIVITY_OPTIONS) {
    const description = option.description;
    const docsUrl = `/docs/integrations#${option.key}`;
    await db.integration.upsert({
      where: { key: option.key },
      update: { name: option.name, category: option.category, description, docsUrl, available: false },
      create: {
        key: option.key,
        name: option.name,
        category: option.category,
        description,
        docsUrl,
        available: false,
      },
    });
  }

  // Manufacturer providers: Hikvision is implemented; the rest are explicit placeholders.
  for (const provider of MANUFACTURER_PROVIDERS) {
    const data = {
      name: provider.name,
      category: "Manufacturer",
      description: provider.description,
      docsUrl: provider.docsUrl,
      available: provider.implemented,
      state: provider.implemented ? ("AVAILABLE" as const) : ("PLANNED" as const),
      implemented: provider.implemented,
      capabilities: "capabilities" in provider ? (provider.capabilities as object) : undefined,
    };
    await db.integration.upsert({
      where: { key: provider.key },
      update: data,
      create: { key: provider.key, ...data },
    });
  }

  if (process.env.SEED_DEMO === "true") {
    const pw = crypto.randomBytes(12).toString("base64url");
    const hash = await bcrypt.hash(pw, 12);
    const admin = await db.role.findUniqueOrThrow({ where: { key: "COMPANY_ADMIN" } });
    const company = await db.company.upsert({
      where: { slug: "demo-guardian-security" }, update: {},
      create: { slug: "demo-guardian-security", name: "[DEMO] Guardian Security Services", industry: "Security services", country: "Papua New Guinea", province: "National Capital District", city: "Port Moresby", contactPerson: "Demo Admin", email: "demo-admin@example.com", status: "ACTIVE", approvedAt: new Date(), isDemo: true },
    });
    const user = await db.user.upsert({ where: { email: "demo-admin@example.com" }, update: {}, create: { email: "demo-admin@example.com", name: "Demo Admin", passwordHash: hash, status: "ACTIVE", isDemo: true } });
    await db.companyMembership.upsert({ where: { userId_companyId: { userId: user.id, companyId: company.id } }, update: {}, create: { userId: user.id, companyId: company.id, roleId: admin.id } });
    const plan = await db.subscriptionPlan.findUniqueOrThrow({ where: { tier: "GROWTH" } });
    if (!(await db.subscription.count({ where: { companyId: company.id } })))
      await db.subscription.create({ data: { companyId: company.id, planId: plan.id, status: "TRIAL", renewsAt: new Date(Date.now() + 14 * 864e5) } });
    let demoSite = await db.site.findFirst({ where: { companyId: company.id, reference: "DEMO-001" } });
    if (!demoSite) {
      let cust = await db.customer.findFirst({ where: { companyId: company.id, name: "[DEMO] Waigani Business Park" } });
      if (!cust) {
        cust = await db.customer.create({ data: { companyId: company.id, name: "[DEMO] Waigani Business Park", industry: "Retail", contactPerson: "Jane Demo", email: "jane@example.com", isDemo: true } });
      }
      demoSite = await db.site.create({ data: { companyId: company.id, customerId: cust.id, name: "[DEMO] Main Entrance", reference: "DEMO-001", city: "Port Moresby", province: "National Capital District", latitude: -9.4438, longitude: 147.1803, isDemo: true } });
    }

    const hikvision = await db.integration.findUnique({ where: { key: "hikvision" } });
    if (hikvision && !(await db.device.count({ where: { companyId: company.id, integrationId: hikvision.id } }))) {
      const device = await db.device.create({
        data: {
          companyId: company.id,
          integrationId: hikvision.id,
          siteId: demoSite?.id,
          name: "[DEMO] Lobby camera",
          manufacturer: "Hikvision",
          model: "DS-2CD2143G2-I (simulated)",
          host: "demo.local",
          port: 80,
          connectionMethod: "DEMO",
          category: "IP_CAMERA",
          description: "Clearly labelled simulation device. It does not contact hardware and has no live video.",
          status: "WARNING",
          statusMessage: "Simulation mode: 1 of 4 channels is marked offline.",
          firmwareVersion: "SIMULATED-1.0",
          serialNumber: "SIM-DEMO-0001",
          channelCount: 4,
          ptzSupported: true,
          isDemo: true,
          lastSeenAt: new Date(),
          lastSyncedAt: new Date(),
          lastHealthCheckAt: new Date(),
        },
      });
      await db.deviceChannel.createMany({
        data: [
          { companyId: company.id, deviceId: device.id, channelId: 1, name: "Lobby entrance", status: "ONLINE", resolution: "1920×1080", ptzSupported: true },
          { companyId: company.id, deviceId: device.id, channelId: 2, name: "Reception", status: "ONLINE", resolution: "1280×720", ptzSupported: false },
          { companyId: company.id, deviceId: device.id, channelId: 3, name: "Car park", status: "ONLINE", resolution: "1280×720", ptzSupported: false },
          { companyId: company.id, deviceId: device.id, channelId: 4, name: "Rear access", status: "OFFLINE", resolution: "1280×720", ptzSupported: false },
        ],
      });
      const channels = await db.deviceChannel.findMany({ where: { deviceId: device.id }, orderBy: { channelId: "asc" } });
      await db.securityEvent.createMany({
        data: [
          { companyId: company.id, deviceId: device.id, channelId: channels[0]?.id, siteId: demoSite?.id, category: "MOTION", eventType: "VMD", severity: "LOW", status: "NEW", title: "Motion detection", description: "Simulated motion at the lobby entrance.", occurredAt: new Date(Date.now() - 12 * 60_000), externalEventId: "demo-motion-1", isDemo: true },
          { companyId: company.id, deviceId: device.id, channelId: channels[1]?.id, siteId: demoSite?.id, category: "LINE_CROSSING", eventType: "linedetection", severity: "MEDIUM", status: "ACKNOWLEDGED", title: "Line crossing", description: "Simulated line crossing at reception.", occurredAt: new Date(Date.now() - 42 * 60_000), externalEventId: "demo-line-1", operatorNote: "Demo event acknowledged.", acknowledgedAt: new Date(), isDemo: true },
          { companyId: company.id, deviceId: device.id, channelId: channels[3]?.id, siteId: demoSite?.id, category: "VIDEO_LOSS", eventType: "videoloss", severity: "HIGH", status: "NEW", title: "Video loss", description: "Simulated video loss on the rear access channel.", occurredAt: new Date(Date.now() - 90 * 60_000), externalEventId: "demo-videoloss-1", isDemo: true },
        ],
      });
    }
    console.log(`\nDemo login: demo-admin@example.com / ${pw}\n(random; printed once; re-run on a fresh DB to regenerate)`);
  }
}
main().finally(() => db.$disconnect());
