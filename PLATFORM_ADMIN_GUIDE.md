# Platform Administrator Guide

This guide is for the WasMan **Super Administrator**. It covers the existing platform
administration area and the new **Integration Management** section introduced for the multi-vendor
expansion. Nothing here changes the existing Platform or Governance navigation; the integration
pages are additive.

Access is restricted to the `PLATFORM_SUPER_ADMIN` role. Every page calls `requirePlatformAdmin()`
and every action re-checks the role server-side before writing, so the UI is never the only guard.

## 1. Navigation

The Platform Admin sidebar has three sections:

**Platform**

- Dashboard
- Notifications
- Companies
- Users
- Subscription plans

**Integration Management** (new)

- Integration Providers
- Hikvision
- Genetec
- Milestone
- Axis
- Integration Health

**Governance**

- Audit log
- Announcements
- Platform settings

## 2. Integration Providers — `/admin/integrations`

The central manufacturer/provider registry. One row per provider that the platform knows about.

| Column | Meaning |
| --- | --- |
| Provider | Name plus description. |
| Status | `Available`, `Disabled` or `Planned`. |
| Version | Connector version (a code fact, shown as `—` when no connector ships). |
| Methods | The integration methods the connector declares, each with an honest status. |
| Organisations | Granted / configured organisations. |
| Devices | Connected devices and cameras. |
| Health | Percentage of monitored devices that are online. |
| Actions | Enable/Disable (implemented providers) or a `Planned` badge. |

### Provider status values

- **Available** — a connector is implemented and the platform switch is on.
- **Disabled** — a connector is implemented but the Super Administrator has switched it off
  platform-wide. All organisations lose access until it is re-enabled.
- **Planned** — no connector is implemented. Planned providers cannot be enabled.

### Integration method statuses

Each provider declares methods as one of:

- `Implemented` — the method works in this build.
- `Requires credentials` — the code path exists but needs partner credentials the platform does not
  yet hold (for example Hikvision OpenAPI).
- `Not integrated` — the method is understood but not built (for example the Hikvision SDK).
- `Planned` — the method is on the roadmap.

These statuses are derived from the provider's stored `capabilities`, not hand-typed, so the UI
cannot overstate what actually works.

### Registering providers

Providers are seeded from the code catalogue (`src/lib/capabilities.ts` → `MANUFACTURER_PROVIDERS`).
Hikvision is registered as the first **implemented** provider. Genetec, Milestone, Axis and Other
integrations are registered as **Planned** and are never presented as connected.

After deploying a new migration or changing the catalogue, run the idempotent seed:

```bash
npm run db:seed
```

### Enabling and disabling a provider

On the Integration Providers page, use the confirm dialog to toggle a provider:

- **Disable** takes the provider offline platform-wide. Company workspaces immediately show
  "temporarily disabled by the platform administrator".
- **Enable** restores access.
- Planned providers show a `Planned` badge instead of a toggle; attempting to enable them is
  refused with "Planned providers cannot be enabled — no connector is implemented."

Each change is written to the audit log as `integration.provider.enabled` or
`integration.provider.disabled` with the provider key and name.

## 3. Hikvision administration — `/admin/integrations/hikvision`

A dedicated dashboard for the first manufacturer integration. All figures come from real rows in
`Device`, `DeviceChannel`, `DeviceHealthRecord`, `SecurityEvent` and `AuditLog`.

Summary cards:

- **Provider status** and connector version.
- **Connected organisations** (enabled) and **configured organisations** (any organisation with a
  configuration row).
- **Total devices**, **cameras**, **online NVRs**, **offline devices**.
- **Active alarms** — `NEW` events of HIGH or CRITICAL severity.
- **Last successful synchronisation** — maximum `Device.lastSyncedAt`.

Sections:

- **Integration methods** — ISAPI, ONVIF, Hikvision OpenAPI and SDK with their statuses.
- **API configuration status** — whether the media gateway, OpenAPI credentials and SDK are
  configured. Shows what is missing, never a fake "connected".
- **Recent alarms** and **recent integration events** — the latest security events.
- **Organisation access control** — see section 4.
- **Device network policy** — the active SSRF/private-network rules (see `SECURITY_ARCHITECTURE.md`).
- **Recent errors** — failed integration actions.

A platform-wide Enable/Disable button is available at the top of the page.

## 4. Organisation access control

Each provider page includes an **Organisation access** table. It materialises a row for every
active company so access can be granted or revoked before the company ever touches the provider.

- **Grant** upserts an `IntegrationConfiguration` with `enabled: true` (status `CONFIGURED`).
- **Revoke** upserts the same row with `enabled: false` (status `NOT_CONFIGURED`).

Access semantics (implemented in `src/modules/integrations/access.ts` → `getProviderAccess()`):

1. If the provider is not implemented → denied.
2. If the provider is disabled platform-wide → denied.
3. If an organisation configuration exists and is disabled → denied.
4. Otherwise → allowed.

A missing configuration means **default allowed**. This is deliberate: introducing the access list
must not lock out existing tenants that are already using Hikvision. Revoking access is the explicit
action that creates a denying row.

Grant/revoke is written to the audit log as `integration.organisation.access.granted` or
`integration.organisation.access.revoked`.

## 5. Planned providers — Genetec, Milestone, Axis

These pages render a shared `PlannedProviderPanel`. They show:

- A clear "No connector is implemented" notice.
- What the provider is expected to cover.
- That no capabilities, devices or credentials are fabricated.

Do not use these pages to advertise features. They exist so the navigation matches the roadmap
without misrepresenting progress.

## 6. Integration Health — `/admin/integrations/health`

A central monitoring view across providers.

Filters (query string, so they are shareable): **provider**, **organisation** and **status**.

For each provider it shows:

- API connectivity: `operational`, `degraded`, `offline` or `not-monitored`.
- Device counts by state: healthy, warning, offline, unknown.
- Connection failures (offline device count).
- Last successful communication (latest `Device.lastSeenAt`).
- Average response time (average `DeviceHealthRecord.latencyMs`, when samples exist).

Connectivity is derived, not invented:

- `not-monitored` — the provider is not implemented, or has no devices.
- `offline` — every device is offline.
- `degraded` — at least one device is offline or in warning.
- `operational` — all monitored devices are online.

The page also lists the most recent integration errors.

## 7. Audit trail

All Super Administrator integration actions are audited (append-only, enforced by a database
trigger):

| Action | Trigger |
| --- | --- |
| `integration.provider.enabled` / `.disabled` | Platform provider switch |
| `integration.organisation.access.granted` / `.revoked` | Organisation access change |

Device lifecycle, credential changes and event acknowledgements are audited by the company
workspace actions and appear in the same log. Passwords and tokens are never written.

The full log is viewable under **Governance → Audit log**.

## 8. Operational checklist

- After deploying a migration, run `npx prisma migrate deploy` and `npm run db:seed`.
- Confirm `DEVICE_CREDENTIALS_KEY` is set before any company can register a real device.
- Confirm the device network policy (`HIKVISION_ALLOW_PRIVATE_NETWORKS`,
  `HIKVISION_ALLOWED_HOSTS`) matches your camera network before enabling Hikvision for customers.
- To take Hikvision offline for maintenance, disable the provider rather than revoking every
  organisation individually; re-enable when done.
- Review **Integration Health** and the audit log regularly.

See `DEPLOYMENT_GUIDE.md` for environment variables and `SECURITY_ARCHITECTURE.md` for the security
model.
