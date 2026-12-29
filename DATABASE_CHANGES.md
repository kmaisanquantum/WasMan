# Database Changes — Hikvision Integration

The module is additive. No existing table is renamed, dropped or destructively altered. Existing
company registration, authentication, customer, site, report, incident and audit data is preserved.

Migrations:

- `prisma/migrations/20261229134213_hikvision_integration/migration.sql` — the original Hikvision integration module.
- `prisma/migrations/20261230120000_admin_integration_management/migration.sql` — the Platform Administrator provider switch (see section 2a).

## 1. Apply the migration

```bash
# local development
npx prisma migrate dev

# production / Coolify (also run automatically by start.sh)
npx prisma migrate deploy
npx prisma generate
```

The seed is idempotent and must be run once after migration:

```bash
npm run db:seed
```

It upserts the provider catalogue (Hikvision `AVAILABLE`, the others `PLANNED`) and the new
permissions/role mappings. It does not delete tenant data.

## 2. Existing tables extended

### `Integration`

| Column | Type | Purpose |
| --- | --- | --- |
| `state` | `IntegrationProviderState` (`AVAILABLE`, `PLANNED`) | Honest provider state |
| `implemented` | `BOOLEAN NOT NULL DEFAULT false` | True only for shipped connectors |
| `capabilities` | `JSONB NULL` | Declared protocol/feature support |

The legacy `available` flag is retained for compatibility.

## 2a. `Integration.enabled` (migration `20261230120000_admin_integration_management`)

Adds a single additive boolean column:

```sql
ALTER TABLE "Integration" ADD COLUMN "enabled" BOOLEAN NOT NULL DEFAULT true;
```

| Column | Type | Purpose |
| --- | --- | --- |
| `enabled` | `BOOLEAN NOT NULL DEFAULT true` | Platform-wide on/off switch for a provider, controlled only by the Super Administrator |

`enabled` is distinct from the existing `state`/`implemented` columns:

- `implemented` = a connector is actually shipped for this provider (code fact).
- `state` = the honest lifecycle label (`AVAILABLE` / `PLANNED`).
- `enabled` = runtime switch the Super Administrator flips to take an implemented provider offline
  for every tenant without removing code. Only implemented providers can be toggled; the server
  action refuses to enable a planned provider.

The default is `true` so existing rows (and the seeded Hikvision row) are unaffected. The company
workspace gates on this value together with the per-tenant `IntegrationConfiguration.enabled` —
see `getProviderAccess()` in `src/modules/integrations/access.ts`. No other column or table is
touched by this migration. `tests/db.ts` resets `enabled` back to `true` between tests.

### `IntegrationConfiguration`

| Column | Type | Purpose |
| --- | --- | --- |
| `enabled` | `BOOLEAN NOT NULL DEFAULT false` | Per-tenant provider enablement |
| `encryptedSettings` | `TEXT NULL` | AES-256-GCM envelope for provider-level secrets |
| `keyVersion` | `INTEGER NOT NULL DEFAULT 1` | Encryption key rotation support |

`settings` remains for non-secret settings only. A new index covers `companyId`.

### `AuditLog`

| Column | Type | Purpose |
| --- | --- | --- |
| `deviceId` | `TEXT NULL` | Links integration audit entries to a device |

There is deliberately no foreign key on `deviceId`, so audit history survives device removal. The
table remains append-only via the existing trigger. New index: `AuditLog(deviceId, createdAt)`.

### Back-relations only

`Company`, `User` and `Site` receive relation fields; no scalar columns are added to them.

## 3. New enums

| Enum | Values |
| --- | --- |
| `IntegrationProviderState` | `AVAILABLE`, `PLANNED` |
| `ConnectionMethod` | `ISAPI`, `ONVIF`, `OPENAPI`, `SDK`, `DEMO` |
| `DeviceCategory` | `IP_CAMERA`, `NVR`, `DVR`, `ACCESS_CONTROL` |
| `DeviceStatus` | `UNKNOWN`, `ONLINE`, `WARNING`, `OFFLINE`, `DISABLED` |
| `DeviceChannelStatus` | `UNKNOWN`, `ONLINE`, `OFFLINE` |
| `HealthStatus` | `HEALTHY`, `WARNING`, `OFFLINE`, `UNKNOWN` |
| `SecurityEventCategory` | `MOTION`, `VIDEO_LOSS`, `TAMPERING`, `INTRUSION`, `LINE_CROSSING`, `FIELD_DETECTION`, `ACCESS_CONTROL`, `SYSTEM`, `OTHER` |
| `SecurityEventSeverity` | `INFO`, `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` |
| `SecurityEventStatus` | `NEW`, `ACKNOWLEDGED`, `RESOLVED`, `DISMISSED` |

## 4. New tables

### `Device`

One row per registered camera, NVR, DVR or access controller.

Key columns: `id`, `companyId`, `integrationId`, `siteId`, `name`, `manufacturer`, `model`, `host`,
`port`, `connectionMethod`, `category`, `description`, `status`, `statusMessage`,
`firmwareVersion`, `serialNumber`, `hardwareType`, `channelCount`, `ptzSupported`, `isDemo`,
`pollingIntervalSeconds` (default 300), `timeoutMs` (8000), `maxRetries` (1), `useTls` (true),
`verifyTls` (true), `eventTokenHash` (unique), `lastSeenAt`, `lastSyncedAt`,
`lastHealthCheckAt`, `createdAt`, `updatedAt`, `deletedAt`.

Relations:

- `company` → `Company` (`ON DELETE CASCADE`)
- `integration` → `Integration` (`ON DELETE RESTRICT`)
- `site` → `Site` (`ON DELETE SET NULL`)

Indexes: `(companyId, status)`, `(companyId, integrationId)`, `(companyId, lastSeenAt)`, `(siteId)`.

Deletion is soft (`deletedAt`) so events and audit history survive. Queries filter
`deletedAt: null`. The device credential row is deleted when a device is removed.

### `DeviceCredential`

One encrypted credential row per device.

Columns: `id`, `companyId`, `deviceId` (unique), `ciphertext`, `iv`, `authTag`, `keyVersion`,
`createdAt`, `updatedAt`.

The ciphertext is an AES-256-GCM envelope containing the username and password. The plaintext is
never stored. Additional authenticated data binds the credential to its `deviceId`, so moving a
ciphertext to another device fails authentication. `ON DELETE CASCADE`; index on `companyId`.

### `DeviceChannel`

Discovered camera/profile/channel rows.

Columns: `id`, `companyId`, `deviceId`, `channelId`, `streamId`, `name`, `source`, `status`,
`resolution`, `ptzSupported`, `enabled`, timestamps.

Unique `(deviceId, channelId)`. Indexes `(companyId, status)` and `(deviceId)`. `streamId` stores the
ISAPI stream ID (for example `101`) or ONVIF profile token. `source` records the physical NVR/DVR
channel.

### `DeviceGroup` / `DeviceGroupMember`

Camera groups for the video wall.

`DeviceGroup`: `id`, `companyId`, `name`, `description`, timestamps; unique `(companyId, name)`.
`DeviceGroupMember`: composite primary key `(groupId, deviceId)`; index on `deviceId`. Both sides
cascade on delete.

### `DeviceHealthRecord`

Append-only health samples.

Columns: `id`, `companyId`, `deviceId`, `status`, `latencyMs`, `message`, `channelCount`,
`checkedAt`. Indexes `(deviceId, checkedAt)` and `(companyId, checkedAt)`.

These records power the health dashboard and the 24-hour failure list. They are not the audit log;
device lifecycle actions are also written to `AuditLog`.

### `SecurityEvent`

Normalised vendor events.

Columns: `id`, `companyId`, `deviceId`, `channelId`, `siteId`, `category`, `eventType`, `severity`,
`status`, `title`, `description`, `occurredAt`, `receivedAt`, `externalEventId`, `raw`,
`operatorNote`, `acknowledgedAt`, `acknowledgedById`, `resolvedAt`, `isDemo`, timestamps.

Unique `(deviceId, externalEventId)` provides idempotent ingestion. Indexes:

- `(companyId, occurredAt)`
- `(companyId, status)`
- `(deviceId, occurredAt)`
- `(severity)`

Foreign keys cascade from `Company` and `Device`; `channelId` and `siteId` are `ON DELETE SET NULL`;
`acknowledgedById` is `ON DELETE SET NULL`.

### `EventAcknowledgement`

Acknowledgement history.

Columns: `id`, `companyId`, `eventId`, `userId`, `note`, `createdAt`. Cascades from company, event
and user. Indexes `(eventId, createdAt)` and `(companyId)`.

## 5. Tenant isolation

Every tenant-owned table carries `companyId`. The application always filters by the server-resolved
company, including joins:

- device lookup: `{ id, companyId, deletedAt: null }`;
- channel lookup: inside the already-scoped device;
- event lookup: `{ companyId }`;
- credential lookup: `{ deviceId, companyId }`;
- health/group queries: `{ companyId }`.

Database foreign keys prevent dangling references between devices, channels, events, credentials
and companies. They do not by themselves prove that a child row's `companyId` matches its parent's
company, so the application also enforces ownership on every read and write. Cross-tenant
identifiers return not-found or forbidden, not data. A future hardening step is PostgreSQL row-level
security or composite tenant foreign keys.

## 6. Indexes summary

| Table | Index |
| --- | --- |
| `Device` | `(companyId, status)`, `(companyId, integrationId)`, `(companyId, lastSeenAt)`, `(siteId)` |
| `DeviceCredential` | `(companyId)` |
| `DeviceChannel` | `(companyId, status)`, `(deviceId)` |
| `DeviceGroup` | `(companyId)` |
| `DeviceGroupMember` | `(deviceId)` |
| `DeviceHealthRecord` | `(deviceId, checkedAt)`, `(companyId, checkedAt)` |
| `SecurityEvent` | `(companyId, occurredAt)`, `(companyId, status)`, `(deviceId, occurredAt)`, `(severity)` |
| `EventAcknowledgement` | `(eventId, createdAt)`, `(companyId)` |
| `AuditLog` | `(deviceId, createdAt)` |
| `IntegrationConfiguration` | `(companyId)` |

## 7. Rollback

The migration is additive, but dropping the new tables destroys device, event and health data.

Safe rollback (application only):

1. Redeploy the previous application image.
2. Keep the new tables in place. The previous code ignores them.

Full rollback (only with a verified backup and explicit approval):

```sql
-- Review the exact constraint names in the migration before running.
DROP TABLE "EventAcknowledgement";
DROP TABLE "SecurityEvent";
DROP TABLE "DeviceHealthRecord";
DROP TABLE "DeviceGroupMember";
DROP TABLE "DeviceGroup";
DROP TABLE "DeviceChannel";
DROP TABLE "DeviceCredential";
DROP TABLE "Device";
ALTER TABLE "AuditLog" DROP COLUMN "deviceId";
ALTER TABLE "IntegrationConfiguration" DROP COLUMN "keyVersion", DROP COLUMN "encryptedSettings", DROP COLUMN "enabled";
ALTER TABLE "Integration" DROP COLUMN "enabled", DROP COLUMN "capabilities", DROP COLUMN "implemented", DROP COLUMN "state";
DROP TYPE "SecurityEventStatus";
DROP TYPE "SecurityEventSeverity";
DROP TYPE "SecurityEventCategory";
DROP TYPE "HealthStatus";
DROP TYPE "DeviceChannelStatus";
DROP TYPE "DeviceStatus";
DROP TYPE "DeviceCategory";
DROP TYPE "ConnectionMethod";
DROP TYPE "IntegrationProviderState";
```

Prisma does not generate down migrations. Prefer restoring the pre-deployment database backup and
redeploying the previous image.

## 8. Backup notes

Back up at least:

- `Device`, `DeviceCredential`, `DeviceChannel`, `DeviceGroup`, `DeviceGroupMember`;
- `SecurityEvent`, `EventAcknowledgement`, `DeviceHealthRecord`;
- `Integration`, `IntegrationConfiguration`;
- `AuditLog`.

`DEVICE_CREDENTIALS_KEY` is required to decrypt `DeviceCredential` after a restore. Back it up in a
secret manager separately from the database. Losing the key makes stored device passwords
unrecoverable; devices must be re-entered.
