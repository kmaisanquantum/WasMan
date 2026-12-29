import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { requireTenant } from "@/lib/tenant";
import { prisma } from "@/lib/prisma";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import { Input, Label, Select } from "@/components/ui/field";
import { Pagination } from "@/components/ui/pagination";
import { formatDateTime } from "@/lib/utils";
import { EVENT_CATEGORY_LABELS } from "@/modules/integrations/core/normalise";
import { EventAckButton } from "./event-actions";

export const dynamic = "force-dynamic";

const STATUSES = ["NEW", "ACKNOWLEDGED", "RESOLVED", "DISMISSED"] as const;
const SEVERITIES = ["INFO", "LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
const PAGE_SIZE = 25;

export default async function EventsPage({
  searchParams,
}: {
  searchParams: {
    status?: string;
    severity?: string;
    category?: string;
    deviceId?: string;
    from?: string;
    to?: string;
    page?: string;
  };
}) {
  const actor = await requireTenant();
  if (!actor.permissions.includes("events:read")) {
    return (
      <Card>
        <CardContent>
          <EmptyState title="Access restricted" description="You do not have permission to view security events." />
        </CardContent>
      </Card>
    );
  }
  const companyId = actor.companyId!;
  const canWrite = actor.permissions.includes("events:write");
  const status = STATUSES.find((value) => value === searchParams.status);
  const severity = SEVERITIES.find((value) => value === searchParams.severity);
  const page = Math.max(1, Number.parseInt(searchParams.page ?? "1", 10) || 1);

  const categoryRows = await prisma.securityEvent.groupBy({ by: ["category"], where: { companyId }, _count: { _all: true } });
  const categories = categoryRows.map((row) => row.category).sort();
  const category = categories.find((value) => value === searchParams.category);

  const where: Prisma.SecurityEventWhereInput = { companyId };
  if (status) where.status = status;
  if (severity) where.severity = severity;
  if (category) where.category = category;
  if (searchParams.deviceId) where.deviceId = searchParams.deviceId;
  const occurredAt: Prisma.DateTimeFilter = {};
  if (searchParams.from) {
    const date = new Date(searchParams.from);
    if (!Number.isNaN(date.getTime())) occurredAt.gte = date;
  }
  if (searchParams.to) {
    const date = new Date(searchParams.to);
    if (!Number.isNaN(date.getTime())) occurredAt.lte = date;
  }
  if (occurredAt.gte || occurredAt.lte) where.occurredAt = occurredAt;

  const [events, total, devices, counts, demoCount] = await Promise.all([
    prisma.securityEvent.findMany({
      where,
      include: {
        device: { select: { id: true, name: true } },
        site: { select: { id: true, name: true } },
        channel: true,
        acknowledgements: { orderBy: { createdAt: "desc" }, take: 5, include: { user: { select: { name: true } } } },
      },
      orderBy: { occurredAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.securityEvent.count({ where }),
    prisma.device.findMany({
      where: { companyId, deletedAt: null, integration: { key: "hikvision" } },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.securityEvent.groupBy({ by: ["status"], where: { companyId }, _count: { _all: true } }),
    prisma.securityEvent.count({ where: { companyId, isDemo: true } }),
  ]);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const countOf = (value: string) => counts.find((row) => row.status === value)?._count._all ?? 0;

  return (
    <div>
      <PageHeader
        title="Security events"
        description="Normalised alarms from Hikvision devices and recorders feed the same WasMan event engine."
      />

      {demoCount > 0 ? (
        <p className="mb-4 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {demoCount} simulated event{demoCount === 1 ? "" : "s"} are included and labelled Demo. They come from
          simulation devices, not real hardware.
        </p>
      ) : null}

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Card><CardContent><p className="text-xs uppercase text-slate-500">New</p><p className="text-2xl font-semibold">{countOf("NEW")}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase text-slate-500">Acknowledged</p><p className="text-2xl font-semibold">{countOf("ACKNOWLEDGED")}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase text-slate-500">Resolved</p><p className="text-2xl font-semibold">{countOf("RESOLVED")}</p></CardContent></Card>
        <Card><CardContent><p className="text-xs uppercase text-slate-500">Dismissed</p><p className="text-2xl font-semibold">{countOf("DISMISSED")}</p></CardContent></Card>
      </div>

      <Card className="mb-4">
        <CardHeader>
          <CardTitle>Filters</CardTitle>
        </CardHeader>
        <CardContent>
          <form method="get" className="flex flex-wrap items-end gap-3">
            <div>
              <Label htmlFor="status">Status</Label>
              <Select id="status" name="status" defaultValue={status ?? ""} className="w-40">
                <option value="">All</option>
                {STATUSES.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="severity">Severity</Label>
              <Select id="severity" name="severity" defaultValue={severity ?? ""} className="w-36">
                <option value="">All</option>
                {SEVERITIES.map((value) => (
                  <option key={value} value={value}>{value}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="category">Category</Label>
              <Select id="category" name="category" defaultValue={category ?? ""} className="w-48">
                <option value="">All</option>
                {categories.map((value) => (
                  <option key={value} value={value}>{EVENT_CATEGORY_LABELS[value]}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="deviceId">Device</Label>
              <Select id="deviceId" name="deviceId" defaultValue={searchParams.deviceId ?? ""} className="w-48">
                <option value="">All devices</option>
                {devices.map((device) => (
                  <option key={device.id} value={device.id}>{device.name}</option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="from">From</Label>
              <Input id="from" name="from" type="date" defaultValue={searchParams.from ?? ""} className="w-40" />
            </div>
            <div>
              <Label htmlFor="to">To</Label>
              <Input id="to" name="to" type="date" defaultValue={searchParams.to ?? ""} className="w-40" />
            </div>
            <Button type="submit" variant="outline">Apply</Button>
            <Link href="/app/integrations/hikvision/events" className="text-sm text-slate-500 hover:underline">Reset</Link>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Event timeline</CardTitle>
        </CardHeader>
        <CardContent>
          {events.length === 0 ? (
            <EmptyState
              title="No events found"
              description="Events arrive through the per-device push endpoint or when polling the ISAPI alert stream."
            />
          ) : (
            <ol className="relative space-y-4 border-l border-slate-200 pl-4">
              {events.map((event) => (
                <li key={event.id} className="relative">
                  <span className="absolute -left-[22px] top-1 h-3 w-3 rounded-full border-2 border-white bg-brand-600" />
                  <div className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                          {event.title}
                          {event.isDemo ? <Badge tone="amber">Demo</Badge> : null}
                          <StatusBadge status={event.severity} />
                          <StatusBadge status={event.status} />
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {EVENT_CATEGORY_LABELS[event.category]} · {event.eventType} ·{" "}
                          <Link href={`/app/integrations/hikvision/devices/${event.device.id}`} className="text-brand-600 hover:underline">
                            {event.device.name}
                          </Link>
                          {event.channel ? ` · ${event.channel.name}` : ""}
                          {event.site ? ` · ${event.site.name}` : ""}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          Occurred {formatDateTime(event.occurredAt)} · received {formatDateTime(event.receivedAt)}
                        </p>
                      </div>
                      {canWrite ? <EventAckButton eventId={event.id} status={event.status} note={event.operatorNote} /> : null}
                    </div>
                    {event.description ? <p className="mt-2 text-sm text-slate-600">{event.description}</p> : null}
                    {event.operatorNote ? (
                      <p className="mt-2 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-700">Operator note: {event.operatorNote}</p>
                    ) : null}
                    {event.acknowledgements.length > 0 ? (
                      <details className="mt-2 text-xs text-slate-500">
                        <summary className="cursor-pointer">Acknowledgement history ({event.acknowledgements.length})</summary>
                        <ul className="mt-1 space-y-1">
                          {event.acknowledgements.map((entry) => (
                            <li key={entry.id}>
                              {formatDateTime(entry.createdAt)} · {entry.user.name}
                              {entry.note ? ` — ${entry.note}` : ""}
                            </li>
                          ))}
                        </ul>
                      </details>
                    ) : null}
                  </div>
                </li>
              ))}
            </ol>
          )}
          <Pagination
            page={page}
            totalPages={totalPages}
            basePath="/app/integrations/hikvision/events"
            query={{
              status: searchParams.status,
              severity: searchParams.severity,
              category: searchParams.category,
              deviceId: searchParams.deviceId,
              from: searchParams.from,
              to: searchParams.to,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );
}
