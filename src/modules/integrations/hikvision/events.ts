import { normaliseEvent, type NormalisedEvent, type RawEventInput } from "../core/normalise";
import { firstNode, int, parseXml, text } from "../core/xml";

/**
 * Parses Hikvision ISAPI event payloads (alert stream blocks and HTTP event push bodies) and
 * normalises them into the WasMan event engine shape. Both XML and the simple JSON form used by
 * WasMan's own push documentation are accepted.
 */
export function parseHikvisionAlertXml(xml: string, since?: Date): NormalisedEvent[] {
  const blocks = xml.match(/<EventNotificationAlert[\s\S]*?<\/EventNotificationAlert>/g) ?? [];
  const events: NormalisedEvent[] = [];
  for (const block of blocks) {
    try {
      const parsed = parseXml<Record<string, unknown>>(block);
      const alert = firstNode(parsed, "EventNotificationAlert") ?? parsed;
      const eventType = text(firstNode(alert, "eventType"));
      if (!eventType) continue;
      const active = (text(firstNode(alert, "eventState")) ?? "active").toLowerCase() !== "inactive";
      if (!active) continue;
      const occurredAt = text(firstNode(alert, "dateTime")) ?? text(firstNode(alert, "eventTime")) ?? new Date().toISOString();
      if (since && new Date(occurredAt).getTime() < since.getTime()) continue;
      events.push(
        normaliseEvent({
          eventType,
          occurredAt,
          channelNumber: int(firstNode(alert, "channelID")) ?? int(firstNode(alert, "dynChannelID")),
          externalEventId:
            text(firstNode(alert, "UUID")) ?? text(firstNode(alert, "eventId")) ?? text(firstNode(alert, "uuid")),
          message: text(firstNode(alert, "eventDescription")),
          source: text(firstNode(alert, "ipAddress")),
          active,
          raw: alert,
        }),
      );
    } catch {
      // A stream can be cut mid-document at the timeout; skip incomplete blocks.
    }
  }
  return events;
}

export function parseHikvisionPushPayload(body: string, contentType: string): NormalisedEvent[] {
  const trimmed = body.trim();
  if (!trimmed) return [];
  if (contentType.includes("json") || trimmed.startsWith("{")) {
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return [];
    }
    const eventType = String(payload.eventType ?? payload.type ?? "").trim();
    if (!eventType) return [];
    const input: RawEventInput = {
      eventType,
      occurredAt: payload.occurredAt ?? payload.timestamp,
      channelNumber:
        typeof payload.channel === "number"
          ? payload.channel
          : typeof payload.channel === "string"
            ? Number.parseInt(payload.channel, 10)
            : undefined,
      externalEventId: typeof payload.externalEventId === "string" ? payload.externalEventId : undefined,
      severity: payload.severity,
      message: typeof payload.message === "string" ? payload.message : undefined,
      source: typeof payload.source === "string" ? payload.source : undefined,
      raw: payload,
    };
    return [normaliseEvent(input)];
  }
  return parseHikvisionAlertXml(trimmed);
}
