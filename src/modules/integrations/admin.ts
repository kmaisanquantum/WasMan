import type { Integration, IntegrationProviderState } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * Read model for the Platform Administrator "Integration Management" area.
 *
 * Everything here is derived from real rows (Integration, IntegrationConfiguration, Device,
 * DeviceChannel, DeviceHealthRecord, SecurityEvent, AuditLog). Nothing is fabricated: a provider
 * only ever reports data for connectors that are actually implemented, and planned providers are
 * reported as planned.
 */

/** Connector versions are code facts, not user-editable data. */
export const CONNECTOR_VERSIONS: Record<string, string> = {
  hikvision: "1.0.0",
};

export function connectorVersion(key: string): string {
  return CONNECTOR_VERSIONS[key] ?? "—";
}

export type MethodStatus = "implemented" | "requires-credentials" | "not-integrated" | "planned";

export type ProviderMethod = { method: string; status: MethodStatus; note?: string };

const METHOD_LABELS: Record<string, string> = {
  isapi: "ISAPI",
  onvif: "ONVIF",
  openapi: "Hikvision OpenAPI",
  sdk: "Hikvision SDK",
};

function methodStatus(value: unknown): MethodStatus {
  if (value === true) return "implemented";
  if (typeof value === "string") {
    if (value.includes("requires")) return "requires-credentials";
    if (value.includes("not-integrated")) return "not-integrated";
    return "planned";
  }
  return "not-integrated";
}

/** Normalises the raw `capabilities` JSON into the integration methods shown to the administrator. */
export function providerMethods(integration: Pick<Integration, "implemented" | "capabilities">): ProviderMethod[] {
  const capabilities = (integration.capabilities ?? {}) as Record<string, unknown>;
  const methods: ProviderMethod[] = [];
  for (const [key, label] of Object.entries(METHOD_LABELS)) {
    if (key in capabilities) {
      methods.push({ method: label, status: methodStatus(capabilities[key]) });
    }
  }
  if (methods.length === 0) {
    methods.push({ method: "Connector", status: integration.implemented ? "implemented" : "planned" });
  }
  return methods;
}

export function stateLabel(integration: Pick<Integration, "implemented" | "state" | "enabled">): string {
  if (!integration.implemented) return "Planned";
  if (!integration.enabled) return "Disabled";
  return "Available";
}

export type ProviderSummary = {
  id: string;
  key: string;
  name: string;
  description: string;
  category: string;
  docsUrl: string | null;
  implemented: boolean;
  enabled: boolean;
  state: IntegrationProviderState;
  connectorVersion: string;
  methods: ProviderMethod[];
  configuredOrganisations: number;
  connectedOrganisations: number;
  devices: number;
  online: number;
  offline: number;
  cameras: number;
  lastSyncedAt: Date | null;
  healthPercent: number | null;
};

async function providerDeviceStats(integrationId: string) {
  const [grouped, cameras, lastSync] = await Promise.all([
    prisma.device.groupBy({ by: ["status"], where: { integrationId, deletedAt: null }, _count: { _all: true } }),
    prisma.deviceChannel.count({ where: { device: { integrationId, deletedAt: null }, enabled: true } }),
    prisma.device.aggregate({ where: { integrationId, deletedAt: null }, _max: { lastSyncedAt: true } }),
  ]);
  const countOf = (status: string) => grouped.find((row) => row.status === status)?._count._all ?? 0;
  const devices = grouped.reduce((total, row) => total + row._count._all, 0);
  const online = countOf("ONLINE");
  const offline = countOf("OFFLINE");
  const monitored = online + countOf("WARNING") + offline;
  return {
    devices,
    online,
    offline,
    cameras,
    lastSyncedAt: lastSync._max.lastSyncedAt ?? null,
    healthPercent: monitored > 0 ? Math.round((online / monitored) * 100) : null,
  };
}

export async function getProviderRegistry(): Promise<ProviderSummary[]> {
  const providers = await prisma.integration.findMany({
    where: { category: "Manufacturer" },
    orderBy: [{ implemented: "desc" }, { name: "asc" }],
  });

  const configCounts = await prisma.integrationConfiguration.groupBy({
    by: ["integrationId"],
    _count: { _all: true },
  });
  const enabledConfigCounts = await prisma.integrationConfiguration.groupBy({
    by: ["integrationId"],
    where: { enabled: true },
    _count: { _all: true },
  });
  const configMap = new Map(configCounts.map((row) => [row.integrationId, row._count._all]));
  const enabledMap = new Map(enabledConfigCounts.map((row) => [row.integrationId, row._count._all]));

  const summaries: ProviderSummary[] = [];
  for (const provider of providers) {
    const stats = provider.implemented
      ? await providerDeviceStats(provider.id)
      : { devices: 0, online: 0, offline: 0, cameras: 0, lastSyncedAt: null, healthPercent: null };
    summaries.push({
      id: provider.id,
      key: provider.key,
      name: provider.name,
      description: provider.description,
      category: provider.category,
      docsUrl: provider.docsUrl,
      implemented: provider.implemented,
      enabled: provider.enabled,
      state: provider.state,
      connectorVersion: connectorVersion(provider.key),
      methods: providerMethods(provider),
      configuredOrganisations: configMap.get(provider.id) ?? 0,
      connectedOrganisations: enabledMap.get(provider.id) ?? 0,
      ...stats,
    });
  }
  return summaries;
}

export async function getProviderByKey(key: string) {
  const integration = await prisma.integration.findUnique({ where: { key } });
  if (!integration) return null;
  const stats = integration.implemented
    ? await providerDeviceStats(integration.id)
    : { devices: 0, online: 0, offline: 0, cameras: 0, lastSyncedAt: null, healthPercent: null };
  const [configuredOrganisations, connectedOrganisations] = await Promise.all([
    prisma.integrationConfiguration.count({ where: { integrationId: integration.id } }),
    prisma.integrationConfiguration.count({ where: { integrationId: integration.id, enabled: true } }),
  ]);
  return {
    integration,
    connectorVersion: connectorVersion(integration.key),
    methods: providerMethods(integration),
    configuredOrganisations,
    connectedOrganisations,
    ...stats,
  };
}

/* ------------------------------------------------------------------ Organisation access control */

export type OrganisationAccessRow = {
  companyId: string;
  companyName: string;
  companyStatus: string;
  deviceCount: number;
  accessEnabled: boolean;
  configStatus: string | null;
  lastCheckedAt: Date | null;
};

/**
 * "Control which organisations can access each provider." A row is materialised for every active
 * company so the administrator can grant/revoke access even before the company has touched the
 * provider.
 */
export async function getOrganisationAccess(integrationId: string): Promise<OrganisationAccessRow[]> {
  const companies = await prisma.company.findMany({
    where: { deletedAt: null },
    orderBy: { name: "asc" },
    select: { id: true, name: true, status: true },
  });
  const [configs, deviceCounts] = await Promise.all([
    prisma.integrationConfiguration.findMany({ where: { integrationId } }),
    prisma.device.groupBy({ by: ["companyId"], where: { integrationId, deletedAt: null }, _count: { _all: true } }),
  ]);
  const configMap = new Map(configs.map((config) => [config.companyId, config]));
  const deviceMap = new Map(deviceCounts.map((row) => [row.companyId, row._count._all]));

  return companies.map((company) => {
    const config = configMap.get(company.id);
    return {
      companyId: company.id,
      companyName: company.name,
      companyStatus: company.status,
      deviceCount: deviceMap.get(company.id) ?? 0,
      accessEnabled: config?.enabled ?? true,
      configStatus: config?.status ?? null,
      lastCheckedAt: config?.lastCheckedAt ?? null,
    };
  });
}

export async function setOrganisationAccess(companyId: string, integrationId: string, enabled: boolean): Promise<void> {
  await prisma.integrationConfiguration.upsert({
    where: { companyId_integrationId: { companyId, integrationId } },
    update: { enabled, status: enabled ? "CONFIGURED" : "NOT_CONFIGURED" },
    create: { companyId, integrationId, enabled, status: enabled ? "CONFIGURED" : "NOT_CONFIGURED" },
  });
}

/* ------------------------------------------------------------------ Logs & errors */

export type IntegrationLogRow = {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  companyName: string | null;
  userName: string | null;
  createdAt: Date;
  metadata: unknown;
};

async function integrationAudit(where: Record<string, unknown>, take: number): Promise<IntegrationLogRow[]> {
  const rows = await prisma.auditLog.findMany({
    where: { action: { startsWith: "integration." }, ...where },
    orderBy: { createdAt: "desc" },
    take,
    include: { company: { select: { name: true } }, user: { select: { name: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    companyName: row.company?.name ?? null,
    userName: row.user?.name ?? null,
    createdAt: row.createdAt,
    metadata: row.metadata,
  }));
}

export function getIntegrationLogs(take = 50): Promise<IntegrationLogRow[]> {
  return integrationAudit({}, take);
}

/** "Errors" = failed/error audit actions. Deliberately excludes successes so the list is signal. */
export async function getIntegrationErrors(take = 50): Promise<IntegrationLogRow[]> {
  const rows = await prisma.auditLog.findMany({
    where: {
      OR: [
        { action: { endsWith: "failed" } },
        { action: { contains: "error" } },
        { action: { equals: "integration.device.status.changed" }, metadata: { path: ["to"], equals: "OFFLINE" } },
      ],
    },
    orderBy: { createdAt: "desc" },
    take,
    include: { company: { select: { name: true } }, user: { select: { name: true } } },
  });
  return rows.map((row) => ({
    id: row.id,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    companyName: row.company?.name ?? null,
    userName: row.user?.name ?? null,
    createdAt: row.createdAt,
    metadata: row.metadata,
  }));
}

/* ------------------------------------------------------------------ Integration health */

export type HealthFilters = { provider?: string; companyId?: string; status?: string };

export type ProviderHealth = {
  key: string;
  name: string;
  implemented: boolean;
  enabled: boolean;
  apiConnectivity: "operational" | "degraded" | "offline" | "not-monitored";
  devices: number;
  healthy: number;
  warning: number;
  offline: number;
  unknown: number;
  connectionFailures: number;
  lastCommunicationAt: Date | null;
  averageLatencyMs: number | null;
};

export type IntegrationHealth = {
  providers: ProviderHealth[];
  recentErrors: IntegrationLogRow[];
  measuredAt: Date;
};

async function providerHealth(
  integration: Integration,
  filters: HealthFilters,
): Promise<ProviderHealth> {
  const deviceWhere = {
    integrationId: integration.id,
    deletedAt: null,
    ...(filters.companyId ? { companyId: filters.companyId } : {}),
  };
  const [grouped, devices, latency] = await Promise.all([
    prisma.device.groupBy({ by: ["status"], where: deviceWhere, _count: { _all: true } }),
    prisma.device.findMany({
      where: deviceWhere,
      select: { lastSeenAt: true, status: true, lastHealthCheckAt: true },
    }),
    prisma.deviceHealthRecord.aggregate({
      where: { device: deviceWhere },
      _avg: { latencyMs: true },
    }),
  ]);
  const countOf = (status: string) => grouped.find((row) => row.status === status)?._count._all ?? 0;
  const total = grouped.reduce((sum, row) => sum + row._count._all, 0);
  const healthy = countOf("ONLINE");
  const warning = countOf("WARNING");
  const offline = countOf("OFFLINE");
  const unknown = countOf("UNKNOWN");
  const lastCommunicationAt = devices.reduce<Date | null>((latest, device) => {
    if (!device.lastSeenAt) return latest;
    return !latest || device.lastSeenAt > latest ? device.lastSeenAt : latest;
  }, null);

  let apiConnectivity: ProviderHealth["apiConnectivity"];
  if (!integration.implemented) apiConnectivity = "not-monitored";
  else if (total === 0) apiConnectivity = "not-monitored";
  else if (offline === total) apiConnectivity = "offline";
  else if (offline > 0 || warning > 0) apiConnectivity = "degraded";
  else apiConnectivity = "operational";

  return {
    key: integration.key,
    name: integration.name,
    implemented: integration.implemented,
    enabled: integration.enabled,
    apiConnectivity,
    devices: total,
    healthy,
    warning,
    offline,
    unknown,
    connectionFailures: offline,
    lastCommunicationAt,
    averageLatencyMs: latency._avg.latencyMs != null ? Math.round(latency._avg.latencyMs) : null,
  };
}

export async function getIntegrationHealth(filters: HealthFilters = {}): Promise<IntegrationHealth> {
  const providers = await prisma.integration.findMany({
    where: {
      category: "Manufacturer",
      ...(filters.provider ? { key: filters.provider } : {}),
    },
    orderBy: [{ implemented: "desc" }, { name: "asc" }],
  });

  const health = await Promise.all(providers.map((integration) => providerHealth(integration, filters)));
  const filtered = filters.status
    ? health.filter((entry) => (filters.status === "operational" ? entry.apiConnectivity === "operational" : entry.apiConnectivity === filters.status))
    : health;

  const recentErrors = await getIntegrationErrors(20);
  return { providers: filtered, recentErrors, measuredAt: new Date() };
}

/** Distinct organisations that have any integration configuration, for the health filter. */
export async function listConfiguredOrganisations(): Promise<{ id: string; name: string }[]> {
  const companies = await prisma.company.findMany({
    where: { deletedAt: null, integrationConfigs: { some: {} } },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return companies;
}

/** Non-secret platform health snapshot used by the Hikvision admin dashboard. */
export async function getHikvisionAdminDashboard() {
  const integration = await prisma.integration.findUnique({ where: { key: "hikvision" } });
  if (!integration) return null;

  const deviceWhere = { integrationId: integration.id, deletedAt: null };
  const [stats, activeAlarms, recentEvents, recentLogs, recentErrors, configStatus] = await Promise.all([
    providerDeviceStats(integration.id),
    prisma.securityEvent.count({ where: { status: "NEW", severity: { in: ["HIGH", "CRITICAL"] } } }),
    prisma.securityEvent.findMany({
      where: { device: { integrationId: integration.id } },
      orderBy: { occurredAt: "desc" },
      take: 6,
      select: {
        id: true,
        title: true,
        category: true,
        severity: true,
        status: true,
        occurredAt: true,
        company: { select: { name: true } },
        device: { select: { name: true } },
      },
    }),
    getIntegrationLogs(8),
    getIntegrationErrors(6),
    prisma.integrationConfiguration.groupBy({ by: ["status"], where: { integrationId: integration.id }, _count: { _all: true } }),
  ]);

  const [nvrs, offline] = await Promise.all([
    prisma.device.count({ where: { ...deviceWhere, category: "NVR", status: "ONLINE" } }),
    prisma.device.count({ where: { ...deviceWhere, status: "OFFLINE" } }),
  ]);

  const [configuredOrganisations, connectedOrganisations] = await Promise.all([
    prisma.integrationConfiguration.count({ where: { integrationId: integration.id } }),
    prisma.integrationConfiguration.count({ where: { integrationId: integration.id, enabled: true } }),
  ]);

  return {
    integration,
    connectorVersion: connectorVersion(integration.key),
    methods: providerMethods(integration),
    stats,
    activeNvrs: nvrs,
    offline,
    configuredOrganisations,
    connectedOrganisations,
    activeAlarms,
    recentEvents,
    recentLogs,
    recentErrors,
    configStatus,
  };
}
