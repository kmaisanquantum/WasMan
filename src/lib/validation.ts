import { isIP } from "node:net";

import { z } from "zod";

// Shared, reusable field rules.
const optionalText = (max = 200) =>
  z
    .string()
    .max(max)
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined));

export const passwordSchema = z
  .string()
  .min(12, "Password must be at least 12 characters.")
  .max(200, "Password is too long.");
export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.");

// Checkboxes are absent from FormData when unchecked, so treat undefined/"" as false.
const checkboxSchema = z
  .union([
    z.literal("true"),
    z.literal("on"),
    z.literal("1"),
    z.literal("false"),
    z.literal(""),
    z.boolean(),
    z.undefined(),
  ])
  .transform((value) => value === true || value === "true" || value === "on" || value === "1");

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
});

export const setPasswordSchema = z
  .object({
    token: z.string().min(10, "This link is invalid."),
    type: z.enum(["INVITE", "RESET"]),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

export const forgotPasswordSchema = z.object({ email: emailSchema });

export const registrationSchema = z.object({
  companyName: z.string().trim().min(2, "Company name is required.").max(160),
  registrationNumber: optionalText(80),
  industry: optionalText(80),
  country: z.string().trim().min(2, "Country is required.").max(80),
  province: optionalText(80),
  city: optionalText(80),
  address: optionalText(200),
  contactPerson: z.string().trim().min(2, "Contact person is required.").max(120),
  companyEmail: emailSchema,
  phone: optionalText(40),
  website: z
    .string()
    .max(200)
    .optional()
    .transform((v) => (v && v.trim() !== "" ? v.trim() : undefined))
    .refine((v) => v === undefined || /^https?:\/\//.test(v), "Website must start with http:// or https://"),
  description: optionalText(2000),
  adminName: z.string().trim().min(2, "Your name is required.").max(120),
  adminEmail: emailSchema,
  password: passwordSchema,
  confirmPassword: z.string(),
}).refine((d) => d.password === d.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"],
});

export const companyProfileSchema = z.object({
  name: z.string().trim().min(2, "Company name is required.").max(160),
  registrationNumber: optionalText(80),
  industry: optionalText(80),
  country: z.string().trim().min(2, "Country is required.").max(80),
  province: optionalText(80),
  city: optionalText(80),
  address: optionalText(200),
  contactPerson: z.string().trim().min(2, "Contact person is required.").max(120),
  email: emailSchema,
  phone: optionalText(40),
  website: optionalText(200),
  description: optionalText(2000),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2, "Customer name is required.").max(160),
  registrationNumber: optionalText(80),
  contactPerson: optionalText(120),
  email: z
    .union([z.string().email("Enter a valid email address."), z.literal("")])
    .optional()
    .transform((v) => (v ? v : undefined)),
  phone: optionalText(40),
  address: optionalText(200),
  industry: optionalText(80),
  serviceNotes: optionalText(2000),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
  portalUserEmail: z
    .union([z.string().email("Enter a valid email address."), z.literal("")])
    .optional()
    .transform((v) => (v ? v : undefined)),
  portalUserName: optionalText(120),
});

export const siteSchema = z.object({
  name: z.string().trim().min(2, "Site name is required.").max(160),
  reference: z.string().trim().min(1, "Reference is required.").max(60),
  customerId: z.string().uuid("Choose a customer."),
  category: optionalText(80),
  address: optionalText(200),
  province: optionalText(80),
  city: optionalText(80),
  latitude: z.coerce.number().min(-90).max(90).optional(),
  longitude: z.coerce.number().min(-180).max(180).optional(),
  contactPerson: optionalText(120),
  contactPhone: optionalText(40),
  description: optionalText(2000),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
});

export const inviteUserSchema = z.object({
  name: z.string().trim().min(2, "Name is required.").max(120),
  email: emailSchema,
  roleKey: z.enum(["COMPANY_ADMIN", "OPERATIONS_MANAGER", "SUPERVISOR", "SECURITY_OFFICER"]),
});

const optionalDate = z
  .union([z.string().date(), z.literal("")])
  .optional()
  .transform((value) => (value ? new Date(value) : undefined));

export const reportSchema = z.object({
  customerId: z.string().uuid("Choose a customer."),
  title: z.string().trim().min(2, "Title is required.").max(160),
  summary: optionalText(4000),
  periodStart: optionalDate,
  periodEnd: optionalDate,
  sharedWithCustomer: checkboxSchema,
});

export const incidentSchema = z.object({
  customerId: z.string().uuid("Choose a customer."),
  siteId: z
    .union([z.string().uuid(), z.literal("")])
    .optional()
    .transform((value) => (value ? value : undefined)),
  title: z.string().trim().min(2, "Title is required.").max(160),
  description: optionalText(4000),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).default("MEDIUM"),
  status: z.enum(["OPEN", "INVESTIGATING", "RESOLVED", "CLOSED"]).default("OPEN"),
  occurredAt: optionalDate,
  sharedWithCustomer: checkboxSchema,
});

export const shareRecordSchema = z.object({
  id: z.string().uuid(),
  shared: checkboxSchema,
});

export const contactDetailsSchema = z.object({
  name: z.string().trim().min(2, "Name is required.").max(120),
  phone: optionalText(40),
});

export const planSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(2).max(80),
  description: optionalText(400),
  monthlyPrice: z.coerce.number().min(0).max(1_000_000),
  annualPrice: z.coerce.number().min(0).max(10_000_000),
  maxUsers: z.coerce.number().int().min(1).max(1_000_000),
  maxCustomers: z.coerce.number().int().min(1).max(1_000_000),
  maxSites: z.coerce.number().int().min(1).max(1_000_000),
  modules: z
    .string()
    .max(500)
    .optional()
    .transform((v) =>
      (v ?? "")
        .split(",")
        .map((m) => m.trim().toLowerCase())
        .filter(Boolean),
    ),
  active: checkboxSchema,
});

export const announcementSchema = z.object({
  title: z.string().trim().min(2, "Title is required.").max(160),
  body: z.string().trim().min(2, "Message is required.").max(4000),
  companyId: z
    .union([z.string().uuid(), z.literal("")])
    .optional()
    .transform((v) => (v ? v : undefined)),
});

export const settingsSchema = z.object({
  supportEmail: emailSchema,
  platformName: z.string().trim().min(2).max(80),
  allowRegistrations: checkboxSchema,
  maintenanceMode: checkboxSchema,
});

export const subscriptionChangeSchema = z.object({
  companyId: z.string().uuid(),
  planId: z.string().min(1),
  status: z.enum(["TRIAL", "ACTIVE", "EXPIRED", "SUSPENDED", "CANCELLED"]),
  renewsAt: z
    .union([z.string().date(), z.literal("")])
    .optional()
    .transform((v) => (v ? v : undefined)) as unknown as z.ZodType<string | undefined>,
});

/* ------------------------------------------------------------------ Hikvision / devices */

export const CONNECTION_METHODS = ["ISAPI", "ONVIF", "OPENAPI", "SDK", "DEMO"] as const;
export const DEVICE_CATEGORIES = ["IP_CAMERA", "NVR", "DVR", "ACCESS_CONTROL"] as const;

// Hostnames, IPv4 and IPv6 literals only. No scheme, path, credentials or port (the port is a field).
export function isHostFormatValid(host: string): boolean {
  if (isIP(host) !== 0) return true;
  if (!host || host.length > 253) return false;
  if (!/^[a-zA-Z0-9.-]+$/.test(host)) return false;
  const labels = host.split(".");
  return labels.every((label) => label.length > 0 && label.length <= 63 && !label.startsWith("-") && !label.endsWith("-"));
}

const hostSchema = z
  .string()
  .trim()
  .min(1, "Enter the device IP address or hostname.")
  .max(253)
  .refine(isHostFormatValid, "Enter a valid IP address or hostname without http://, a path or credentials.");

const checkboxDefault = (defaultValue: boolean) =>
  z
    .union([z.literal("true"), z.literal("false"), z.literal("on"), z.literal(""), z.boolean(), z.undefined()])
    .transform((value) => (value === undefined || value === "" ? defaultValue : value === true || value === "true" || value === "on"));

export const deviceSchema = z.object({
  name: z.string().trim().min(2, "Device name is required.").max(120),
  manufacturer: z.string().trim().min(2).max(80).default("Hikvision"),
  model: optionalText(120),
  host: hostSchema,
  port: z.coerce.number().int().min(1, "Port must be between 1 and 65535.").max(65535, "Port must be between 1 and 65535."),
  connectionMethod: z.enum(CONNECTION_METHODS),
  category: z.enum(DEVICE_CATEGORIES),
  siteId: z
    .union([z.string().uuid(), z.literal("")])
    .optional()
    .transform((value) => (value ? value : undefined)),
  username: optionalText(120),
  password: z.string().max(200).optional(),
  description: optionalText(500),
  pollingIntervalSeconds: z.coerce.number().int().min(60, "Poll at most once per minute.").max(86400).default(300),
  timeoutMs: z.coerce.number().int().min(1000).max(30000).default(8000),
  maxRetries: z.coerce.number().int().min(0).max(3).default(1),
  useTls: checkboxDefault(true),
  verifyTls: checkboxDefault(true),
});

export const deviceTestSchema = deviceSchema.extend({
  name: z.string().trim().max(120).optional(),
});

export const ptzSchema = z.object({
  deviceId: z.string().uuid(),
  channelId: z.coerce.number().int().min(1).max(9999),
  action: z.enum(["LEFT", "RIGHT", "UP", "DOWN", "ZOOM_IN", "ZOOM_OUT", "STOP"]),
  speed: z.coerce.number().int().min(1).max(8).default(4),
});

export const eventAcknowledgementSchema = z.object({
  eventId: z.string().uuid(),
  status: z.enum(["ACKNOWLEDGED", "RESOLVED", "DISMISSED"]),
  note: optionalText(1000),
});

export const deviceGroupSchema = z.object({
  name: z.string().trim().min(2, "Group name is required.").max(80),
  description: optionalText(200),
});

export const streamSessionSchema = z.object({
  deviceId: z.string().uuid(),
  channelId: z.coerce.number().int().min(1).max(9999),
});

export const deviceIdSchema = z.object({ deviceId: z.string().uuid() });

