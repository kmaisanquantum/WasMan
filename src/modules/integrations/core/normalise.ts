import type { SecurityEventCategory, SecurityEventSeverity } from "@prisma/client";

/**
 * Provider-neutral event shape. Every vendor connector (Hikvision now; Genetec/Milestone/Axis
 * later) maps its own payloads into this structure, so the WasMan event engine, timeline,
 * acknowledgement flow and reporting never need vendor-specific code.
 */
export type NormalisedEvent = {
  category: SecurityEventCategory;
  eventType: string;
  severity: SecurityEventSeverity;
  title: string;
  description?: string;
  occurredAt: Date;
  channelNumber?: number;
  externalEventId?: string;
  raw?: Record<string, unknown>;
  active?: boolean;
};

type Mapping = { category: SecurityEventCategory; label: string; severity: SecurityEventSeverity };

const EVENT_MAP: { pattern: RegExp; mapping: Mapping }[] = [
  { pattern: /^(vmd|motion|motiondetection|vmdhumanrecognition|peoplecounting)$/i, mapping: { category: "MOTION", label: "Motion detection", severity: "LOW" } },
  { pattern: /^(videoloss|video_loss|signalLoss|VIID)$/i, mapping: { category: "VIDEO_LOSS", label: "Video loss", severity: "HIGH" } },
  { pattern: /^(tamperdetection|tamper|scenechangedetection|scenecchangedetection)$/i, mapping: { category: "TAMPERING", label: "Video tampering", severity: "HIGH" } },
  { pattern: /^(intrusion|intrusiondetection|regionentrance|regionexiting|loitering|alarmlocal|io)$/i, mapping: { category: "INTRUSION", label: "Intrusion detected", severity: "HIGH" } },
  { pattern: /^(linedetection|crossingline|linecrossing)$/i, mapping: { category: "LINE_CROSSING", label: "Line crossing", severity: "MEDIUM" } },
  { pattern: /^(fielddetection|fielddetectionregion|regiondetection)$/i, mapping: { category: "FIELD_DETECTION", label: "Field detection", severity: "MEDIUM" } },
  {
    pattern: /^(accesscontrol|accesscontrollerevent|acsevent|dooropen|doorclose|cardswiped|cardswipe|legalfacedetection|faceverification)$/i,
    mapping: { category: "ACCESS_CONTROL", label: "Access control event", severity: "MEDIUM" },
  },
  { pattern: /^(devicestatus|offline|online|deviceonline|deviceoffline|health)$/i, mapping: { category: "SYSTEM", label: "Device status", severity: "HIGH" } },
];

const SEVERITY_RANK: Record<SecurityEventSeverity, number> = {
  INFO: 1,
  LOW: 2,
  MEDIUM: 3,
  HIGH: 4,
  CRITICAL: 5,
};

export function severityRank(severity: SecurityEventSeverity): number {
  return SEVERITY_RANK[severity] ?? 0;
}

export function mapEventType(eventType: string): Mapping {
  const cleaned = eventType.trim().replace(/[\s_-]+/g, "");
  const found = EVENT_MAP.find((entry) => entry.pattern.test(cleaned));
  return found?.mapping ?? { category: "OTHER", label: "Security event", severity: "LOW" };
}

export function parseEventSeverity(value: unknown, fallback: SecurityEventSeverity): SecurityEventSeverity {
  if (typeof value === "string") {
    const upper = value.trim().toUpperCase();
    if (upper in SEVERITY_RANK) return upper as SecurityEventSeverity;
  }
  return fallback;
}

export function parseOccurredAt(value: unknown, fallback = new Date()): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === "string" || typeof value === "number") {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return fallback;
}

export type RawEventInput = {
  eventType: string;
  occurredAt?: unknown;
  channelNumber?: number;
  externalEventId?: string;
  severity?: unknown;
  message?: string;
  source?: string;
  active?: boolean;
  raw?: Record<string, unknown>;
};

/** Maps a vendor-neutral raw event into the WasMan event engine shape. */
export function normaliseEvent(input: RawEventInput): NormalisedEvent {
  const mapping = mapEventType(input.eventType);
  const occurredAt = parseOccurredAt(input.occurredAt);
  const severity = parseEventSeverity(input.severity, mapping.severity);
  const externalEventId =
    input.externalEventId?.trim() ||
    `${input.eventType.toLowerCase()}:${input.channelNumber ?? 0}:${occurredAt.toISOString()}`;

  return {
    category: mapping.category,
    eventType: input.eventType,
    severity,
    title: mapping.label,
    description: input.message ?? (input.source ? "Reported by the device." : undefined),
    occurredAt,
    channelNumber: input.channelNumber,
    externalEventId,
    raw: input.raw,
    active: input.active ?? true,
  };
}

export const EVENT_CATEGORY_LABELS: Record<SecurityEventCategory, string> = {
  MOTION: "Motion detection",
  VIDEO_LOSS: "Video loss",
  TAMPERING: "Video tampering",
  INTRUSION: "Intrusion detection",
  LINE_CROSSING: "Line crossing",
  FIELD_DETECTION: "Field detection",
  ACCESS_CONTROL: "Access control",
  SYSTEM: "System / device",
  OTHER: "Other",
};
