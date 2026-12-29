# WasMan Status — Phase 1 (platform baseline) and Phase 2 (Platform Administrator expansion)

This file is the audit record for the Phase 1 checklist, with the Phase 2 Platform Administrator
expansion recorded at the end. The **Initial audit** column reflects what the code actually did
before this branch. The **Final status** column reflects the state of this branch after the
completion work.

| # | Feature | Initial audit | Final status | Evidence / notes |
|---|---------|---------------|--------------|------------------|
| 1 | Audit-log immutability trigger | DONE | DONE | `prisma/migrations/20261206114515_init/migration.sql` installs `audit_no_change` on `AuditLog`; `tests/audit.test.ts` proves UPDATE/DELETE fail. |
| 2 | Public company registration with all fields + logo | PARTIAL | DONE | Registration, logo upload, PENDING company, invited COMPANY_ADMIN and platform notification already existed. The Industry field was disabled and not persisted; it is now part of `Company`, the registration/profile forms and the validation schema. |
| 3 | Invitations and password reset | DONE | DONE | Hashed, single-use, expiring `AuthToken`s; set-password page; SMTP mailer with console fallback; `tests/invitations.test.ts`. |
| 4 | Platform admin area | DONE | DONE | Company lifecycle with confirm dialogs, plan editor, users list, filterable/paginated audit log, announcements, platform settings. Actions are guarded by `requirePlatformAdmin`. |
| 5 | Company workspace | DONE | DONE | Dashboard, profile/logo, users, customers + portal users, sites + MapLibre/OSM, subscription/history/limits, integrations, notifications, settings, company audit log. All reads use `scoped(actor)`. |
| 6 | Customer portal | PARTIAL | DONE | Sites, notifications, service info and own-contact editing existed. Reports and shared incidents previously rendered live data; they now render the required **Coming soon** empty state. |
| 7 | Integration adapter interface, registry and stubs | PARTIAL | DONE | Interface and stubs existed. The directory, dashboard and docs used the static capability list while the database had its own rows. They now all read the `Integration` table through one catalogue helper. Catalogue stubs still report `NOT_CONFIGURED`; the Hikvision device connector was added separately and reports real device status. |
| 8 | Secure uploads | DONE | DONE | PNG/JPEG/WebP only, 2 MB cap, magic-byte check, UUID filenames under `UPLOAD_DIR`, authenticated `/api/files/[...path]`. File access is additionally restricted to the actor's company (platform admins may read any logo). |
| 9 | Responsive UI, empty states, skeletons, toasts, form errors | DONE | DONE | Mobile sidebar, responsive grids, horizontally scrollable tables, root `loading.tsx` skeleton, `ToastProvider`, `ComingSoon`/`EmptyState`, and field-level errors. |

## Rules audit

| Rule | Status | Evidence |
|------|--------|----------|
| Protected actions/pages call `requirePermission` / `requireTenant` / `requirePlatformAdmin` / `requirePortal` | DONE | All action modules and protected layouts call the tenant helpers. Public auth actions are intentionally unauthenticated. |
| Tenant-owned queries use `scoped(actor)` or server-resolved `companyId` | DONE | Workspace pages/actions use `scoped(actor)`; portal pages use `portalScoped(actor)`. |
| Customer-portal users only see their own customer | DONE | `portalScoped` filters sites by `customerIds`; portal pages use it. Reports/incidents are now Coming soon. |
| Zod validation | DONE | Registration, profile, customer, site, report, incident, invite, plan, announcement, settings and subscription inputs are validated. ID-only action payloads are validated with UUID schemas. |
| Audit every create/update/status/login/approval | DONE | `recordAudit` is called by auth, registration, admin, workspace and portal mutations. |
| Audit append-only | DONE | Database trigger + append-only helper; no app update/delete paths. |
| No default passwords, no payment gateway, no secrets in repo | DONE | Demo seed generates a random password; admin creation requires `FIRST_ADMIN_*`; no gateway or committed secrets. |
| Connectivity stubs never show Connected | DONE | Legacy stubs return `NOT_CONFIGURED` and render **Planned**. The Hikvision connector is a real provider and reports actual device status; planned manufacturers remain **Soon/Planned**. |
| Unfinished work labelled Coming soon / no dead buttons | DONE | Portal reports/incidents and notification preferences are Coming soon. Integration placeholders are Planned. |
| Demo records carry DEMO badge | DONE | Demo companies, customers, sites, reports, incidents and demo users are badged. |
| Remaining SentriX text renamed | DONE | Only historical migration WHERE clauses reference the old name; no user-facing text remains. |

## Test and build status

- `npm test` — 16 files, 108 tests passing after the Platform Administrator Integration Management work (46 pre-existing, 55 Hikvision, 7 admin integration).
- `npm run lint` — no warnings or errors.
- `npm run build` — production build succeeds.

The completion branch adds coverage for the industry field, no-plan limits, upload tenant
isolation and the integration catalogue. The Hikvision branch adds connector, device registration,
event, health, credential-encryption, SSRF, RBAC and tenant-isolation tests. The Platform
Administrator branch adds provider-registry, provider-switch, organisation-access and
integration-health tests. Physical hardware validation is still required; see `TESTING_REPORT.md`.

## Phase 2 — Platform Administrator Expansion

Adds the Super Administrator "Integration Management" area required by the brief. This is additive:
the existing Platform navigation (Dashboard, Notifications, Companies, Users, Subscription plans)
and Governance section are unchanged.

| # | Feature | Status | Evidence / notes |
|---|---------|--------|------------------|
| 1 | "Integration Management" navigation section | DONE | `src/app/admin/layout.tsx` inserts the section with Integration Providers, Hikvision, Genetec, Milestone, Axis and Integration Health. |
| 2 | Integration Providers registry | DONE | `/admin/integrations` — status, connector version, integration methods, organisations granted/configured, devices, health %, enable/disable. |
| 3 | Provider enable/disable switch | DONE | `Integration.enabled` column + `toggleProviderAction`; planned providers cannot be enabled (`ValidationError`). Audited as `integration.provider.enabled`/`.disabled`. |
| 4 | Hikvision administration dashboard | DONE | `/admin/integrations/hikvision` — provider status, version, methods, API configuration status, organisation connections, device/camera/NVR/offline counts, recent alarms, recent events, last sync, health. |
| 5 | Planned-provider pages (Genetec/Milestone/Axis) | DONE | `PlannedProviderPanel` renders an explicit "No connector is implemented" notice and refuses to display fabricated capabilities. |
| 6 | Organisation access control | DONE | `OrganisationAccessTable` + `setOrganisationAccessAction` grant/revoke per-company access; audited as `integration.organisation.access.granted`/`.revoked`. |
| 7 | Integration Health monitoring | DONE | `/admin/integrations/health` — provider availability, API connectivity, connection failures, last communication, error history, average latency, filters by provider/company/status. |
| 8 | Company-side access enforcement | DONE | `getProviderAccess()` gates the company workspace server-side (disabled provider or revoked org access); `requireDeviceAccess` and the Hikvision layout both check it. |
| 9 | Honest method reporting | DONE | `providerMethods()` maps the `capabilities` JSON to `implemented` / `requires-credentials` / `not-integrated` / `planned`. ISAPI + ONVIF are implemented, OpenAPI requires partner credentials, SDK is not integrated. |
| 10 | Audit logging of admin integration actions | DONE | Provider and organisation-access changes write `AuditLog` rows via the existing append-only helper. |
