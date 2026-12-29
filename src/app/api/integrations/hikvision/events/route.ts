import type { Prisma } from "@prisma/client";
import { apiError, apiJson, requireApiActor } from "@/lib/api";
import { prisma } from "@/lib/prisma";
import { hasModule } from "@/lib/subscription";
import { toSafeEvent } from "@/modules/integrations/dto";

export const dynamic = "force-dynamic";

const STATUSES = ["NEW", "ACKNOWLEDGED", "RESOLVED", "DISMISSED"] as const;
const SEVERITIES = ["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
const CATEGORIES = [
  "MOTION",
  "VIDEO_LOSS",
  "TAMPERING",
  "INTRUSION",
  "LINE_CROSSING",
  "FIELD_DETECTION",
  "ACCESS_CONTROL",
  "SYSTEM",
  "OTHER",
] as const;

export async function GET(request: Request) {
  const auth = await requireApiActor("events:read");
  if ("response" in auth) return auth.response;
  if (!(await hasModule(auth.actor.companyId!, "integrations"))) {
    return apiError("The integrations module is not included in the current plan.", 403, "MODULE_NOT_INCLUDED");
  }
  const params = new URL(request.url).searchParams;
  const where: Prisma.SecurityEventWhereInput = { companyId: auth.actor.companyId! };

  const status = params.get("status");
  if (status && (STATUSES as readonly string[]).includes(status)) {
    where.status = status as (typeof STATUSES)[number];
  }
  const severity = params.get("severity");
  if (severity && (SEVERITIES as readonly string[]).includes(severity)) {
    where.severity = severity as (typeof SEVERITIES)[number];
  }
  const deviceId = params.get("deviceId");
  if (deviceId) where.deviceId = deviceId;
  const siteId = params.get("siteId");
  if (siteId) where.siteId = siteId;
  const category = params.get("category");
  if (category && !(CATEGORIES as readonly string[]).includes(category)) {
    return apiError("Invalid event category.", 400, "VALIDATION");
  }
  if (category) where.category = category as (typeof CATEGORIES)[number];
  const from = params.get("from");
  const to = params.get("to");
  const occurredAt: Prisma.DateTimeFilter = {};
  if (from) {
    const date = new Date(from);
    if (!Number.isNaN(date.getTime())) occurredAt.gte = date;
  }
  if (to) {
    const date = new Date(to);
    if (!Number.isNaN(date.getTime())) occurredAt.lte = date;
  }
  if (occurredAt.gte || occurredAt.lte) where.occurredAt = occurredAt;

  const limit = Math.min(200, Math.max(1, Number.parseInt(params.get("limit") ?? "50", 10) || 50));
  const events = await prisma.securityEvent.findMany({
    where,
    include: { device: { select: { id: true, name: true } }, site: { select: { id: true, name: true } }, channel: true },
    orderBy: { occurredAt: "desc" },
    take: limit,
  });
  return apiJson({ events: events.map(toSafeEvent) });
}
