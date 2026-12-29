# WasMan — Technical Assessment (Stage 1)

Assessment date: 2026-12-29. Scope: the repository in this workspace, which is the WasMan Phase 1
platform deployed at `https://wasman.dspng.tech`. This document records what exists before the
Hikvision module was added, and the changes the module introduces.

## 1. Existing architecture

| Area | What exists |
| --- | --- |
| Framework | Next.js 14 App Router, React 18, TypeScript (strict) |
| Styling | Tailwind CSS with the WasMan blue/white identity (`brand-500 #2563eb`, `brand-600 #1d4ed8`, navy sidebar) |
| Database | PostgreSQL 16 (compose) / 17 (local validation), Prisma 5 ORM with committed migrations |
| Auth | Auth.js v5 credentials provider, JWT sessions (8 h), bcrypt hashes, account lockout (5 failures → 15 min), in-memory sliding-window rate limiter |
| Authorisation | `src/lib/permissions.ts` role/permission matrix; `requirePermission` / `requireTenant` / `requirePlatformAdmin` / `requirePortal` guards |
| Tenant isolation | `scoped(actor)` / `portalScoped(actor)`; `companyId` always resolved server-side, never taken from a request body |
| UI shell | `src/components/shell/app-shell.tsx`, grouped sidebar sections, responsive mobile drawer, UI kit in `src/components/ui` |
| Domains | Public site/auth, `/admin` platform area, `/app` company workspace, `/portal` customer portal, `/docs` |
| Integrations (before) | `src/modules/integrations` adapter interface + registry + 13 placeholder stubs; catalogue read from the `Integration` table; nothing reports `CONNECTED` |
| Deployment | Multi-stage Dockerfile (Next standalone), `start.sh` runs `prisma migrate deploy` then the server, `docker-compose.yml` with a Coolify network, GitHub Actions CI (lint, test against Postgres, build) |
| Security controls | HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, Zod validation on every form, append-only `AuditLog` (DB trigger), authenticated upload route, no secrets committed |
| Tests | Vitest against a real Postgres; 12 files / 46 tests; covers registration, auth/lockout, invitations, RBAC, CRUD, limits, portal isolation, audit immutability, tenant isolation |

### Existing data model (relevant parts)

- `Company` is the tenant root. Every tenant-owned row carries `companyId`.
- `Site` belongs to a `Company` and a `Customer`; it is the natural attachment point for physical devices.
- `Integration` + `IntegrationConfiguration` already exist as the integration directory and per-tenant
  configuration record. **The Hikvision module extends these tables instead of creating a second
  provider catalogue.**
- `AuditLog` is append-only and is the single audit engine. Integration activity is recorded there
  (with a new nullable `deviceId`) rather than in a duplicate audit table.

## 2. Gaps identified

1. No device entity, channel model, credential store, health history or security-event model.
2. No encryption helper for secret material at rest.
3. No outbound HTTP client with timeouts, digest authentication, size limits or SSRF checks.
4. No provider-independent connector contract beyond the two-method placeholder adapter.
5. No media gateway integration; RTSP cannot be played by browsers directly.
6. No event normalisation layer.
7. No health-polling scheduler hook.
8. Nav is a single "Integrations" item; the requested INTEGRATIONS group does not exist.
9. `IntegrationConfiguration.settings` is JSON with a comment reserving encryption for later.

## 3. Proposed changes (implemented by this work)

### Database (additive migration)

- Extend `Integration` with `state`, `implemented`, `capabilities`; extend `IntegrationConfiguration`
  with `enabled`, `encryptedSettings`, `keyVersion`.
- Extend `AuditLog` with `deviceId`; add `Site.devices`, `Company`/`User` back-relations.
- New: `Device`, `DeviceCredential`, `DeviceChannel`, `DeviceGroup`, `DeviceGroupMember`,
  `DeviceHealthRecord`, `SecurityEvent`, `EventAcknowledgement`.
- Indexes on organisation, device, status, event timestamps and last-seen columns.
- No existing table is dropped or renamed. No destructive change.

### Backend

- `src/modules/integrations/core`: connector contract, errors, XML/HTTP helpers, event
  normalisation, media-gateway client, provider registry.
- `src/modules/integrations/hikvision`: ISAPI, ONVIF, OpenAPI (gated, no invented endpoints) and an
  SDK status module; one facade connector that implements the common contract.
- `src/modules/integrations/security`: AES-256-GCM credential encryption and SSRF/private-network
  policy.
- Health monitoring service with per-device polling interval, timeout, retry and minimum-interval
  enforcement, plus a secret-protected scheduler route.
- REST endpoints under `/api/integrations/...` for programmatic access, stream sessions and device
  event push.

### Frontend

- INTEGRATIONS nav group: Hikvision (active), Genetec, Milestone, Axis, Other integrations.
- `/app/integrations/hikvision`: status dashboard, devices, device detail, video wall, events,
  health.
- Honest states for unavailable methods (OpenAPI without partner credentials, SDK without licence),
  missing media gateway and unconfigured simulation mode.

### Security

- Credentials encrypted server-side; never returned by any API or passed to a client component.
- Device addresses validated against an SSRF policy (loopback, link-local, metadata, multicast
  blocked; private ranges only with explicit opt-in/allowlist).
- Per-device event-push token stored as a SHA-256 hash and shown once.
- Stream sessions are short-lived HMAC-signed tokens bound to company, device, channel and user.
- RBAC extended with `devices:read/write`, `video:read`, `events:read/write`; existing roles reused.

## 4. Compatibility

- Authentication, registration, invitations, admin area, workspace, portal, limits and audit are
  untouched except for additive permissions and nav items.
- The existing `IntegrationAdapter` contract stays in place for placeholder connectivity cards; the
  new connector contract is separate and provider-oriented.
- Deployment remains Dockerfile + Coolify with `prisma migrate deploy` on start. New configuration is
  environment-variable only, with safe defaults that fail closed for secrets.

## 5. What cannot be validated in this environment

- No Hikvision camera, NVR or DVR is reachable from the build environment.
- Hikvision OpenAPI/ISUP credentials and the Technology Partner SDK are not available.
- A production media gateway (MediaMTX) is not deployed here.

These limits are recorded in `TESTING_REPORT.md` and `HIKVISION_INTEGRATION.md`; the UI never
presents them as working.
