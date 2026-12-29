import { XMLBuilder, XMLParser } from "fast-xml-parser";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  removeNSPrefix: true,
});

const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  format: false,
  suppressEmptyNode: true,
  suppressBooleanAttributes: false,
});

export function parseXml<T = Record<string, unknown>>(text: string): T {
  return parser.parse(text) as T;
}

export function buildXml(value: unknown): string {
  return `<?xml version="1.0" encoding="UTF-8"?>\n${builder.build(value)}`;
}

export function firstNode<T = Record<string, unknown>>(value: unknown, ...keys: string[]): T | undefined {
  let current: unknown = value;
  for (const key of keys) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[key];
  }
  return (current ?? undefined) as T | undefined;
}

export function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

export function text(value: unknown): string | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (value && typeof value === "object" && "#text" in value) {
    return text((value as Record<string, unknown>)["#text"]);
  }
  return undefined;
}

export function bool(value: unknown): boolean {
  return text(value)?.toLowerCase() === "true";
}

export function int(value: unknown): number | undefined {
  const raw = text(value);
  if (!raw) return undefined;
  const parsed = Number.parseInt(raw, 10);
  return Number.isFinite(parsed) ? parsed : undefined;
}
