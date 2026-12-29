# Security Architecture

The WasMan security model. This document describes the controls that are actually implemented and
where they live in the code. It does not claim controls that do not exist.

The expansion to a multi-vendor integration platform adds device connectivity — the ability to make
the WasMan server talk to customer equipment. That is exactly the capability an SSRF attack wants, so
the device path is treated as a hostile boundary and controlled explicitly.

## 1. Authentication and sessions

- **Auth.js (Next.js) v5 credentials provider**, JWT sessions. Existing behaviour is unchanged.
- Passwords are hashed with **bcryptjs**; plaintext is never stored or logged.
- **Account lockout** after repeated failed sign-ins.
- Session cookies are HTTP-only; HTTPS is expected in production (`AUTH_URL`, `AUTH_TRUST_HOST`).
- Invitations and password resets use hashed, single-use, expiring tokens
  (`src/lib/tokens.ts`), delivered by SMTP with a console fallback in development.
- Sign-in, registration and password-reset endpoints are rate limited
  (`loginLimiter`, `registerLimiter`, `forgotPasswordLimiter`).

## 2. Authorisation (RBAC)

- One role/permission matrix: `src/lib/permissions.ts`. Roles:
  `PLATFORM_SUPER_ADMIN`, `COMPANY_ADMIN`, `OPERATIONS_MANAGER`, `SUPERVISOR`,
  `SECURITY_OFFICER`, `CUSTOMER_ADMIN`, `CUSTOMER_VIEWER`.
- Every protected page and server action calls a guard from `src/lib/tenant.ts`:
  `requirePermission`, `requireTenant`, `requirePortal` or `requirePlatformAdmin`. The UI is never
  the only check.
- Integration-specific permissions: `integrations:read`, `integrations:write`, `devices:read`,
  `devices:write`, `video:read`, `events:read`, `events:write`.
- The platform provider switch and organisation access are enforced server-side in
  `getProviderAccess()` (`src/modules/integrations/access.ts`), so a company cannot use a provider
  the Super Administrator disabled or that its organisation was not authorised for, even by crafting
  requests.

## 3. Tenant isolation

Every tenant-owned table carries `companyId`, always resolved on the server from the signed-in
actor — never accepted from the client.

- Company reads/writes use `scoped(actor)`; customer-portal reads use `portalScoped(actor)`.
- Integration tables (`Device`, `DeviceCredential`, `DeviceChannel`, `DeviceGroup`,
  `DeviceGroupMember`, `DeviceHealthRecord`, `SecurityEvent`, `EventAcknowledgement`,
  `IntegrationConfiguration`) are filtered by the server-resolved company on every read and write.
- Cross-tenant identifiers return not-found or forbidden, not another tenant's data.
- Database foreign keys prevent dangling references between devices, channels, events, credentials
  and companies. They do not by themselves prove that a child row's company matches its parent's, so
  the application also enforces ownership explicitly. PostgreSQL row-level security or composite
  tenant foreign keys are a future hardening step.

`tests/tenant-isolation.test.ts` and the Hikvision device/security tests assert this.

## 4. Credential protection (encryption at rest)

`src/modules/integrations/security/credentials.ts`.

- **AES-256-GCM** envelope encryption. Key from `DEVICE_CREDENTIALS_KEY` (32 random bytes, base64 or
  hex). The key is never in the database or the repo.
- A random 12-byte IV per secret; the auth tag is stored with the ciphertext.
- **Additional authenticated data** binds the ciphertext to the device id, so moving a ciphertext to
  another device fails authentication.
- Each row records a `keyVersion` to support rotation.
- Plaintext username/password are never stored, never returned by an API, never serialised into a
  client component and never written to logs. The device DTO omits host, username, password and
  ciphertext (`src/modules/integrations/dto.ts`).
- If encryption is not configured, device registration is refused with a clear error rather than
  storing a plaintext secret.

Losing `DEVICE_CREDENTIALS_KEY` makes stored device passwords unrecoverable; back it up in a secret
manager separately from the database (see `DATABASE_CHANGES.md`).

## 5. SSRF and device network policy

`src/modules/integrations/security/network-policy.ts`.

The device host and every address it resolves to are classified and checked before any outbound
request — at registration and again before every operation (to reduce DNS-rebinding risk).

Always blocked, regardless of configuration:

- loopback (`127.0.0.0/8`, `::1`), `localhost` and `*.localhost`;
- link-local (`169.254.0.0/16`, `fe80::/10`);
- multicast (`224.0.0.0/4`, `ff00::/8`);
- unspecified (`0.0.0.0`, `::`);
- reserved and documentation ranges;
- cloud-metadata endpoints (for example `169.254.169.254`, `100.100.100.200`, `fd00:ec2::254`).

Conditionally allowed:

- **Private** ranges (RFC1918, ULA, CGNAT, benchmarking) require
  `HIKVISION_ALLOW_PRIVATE_NETWORKS=true` or an allowlist entry.
- **Public** addresses require `HIKVISION_ALLOW_PUBLIC_NETWORKS=true` or an allowlist entry.

`HIKVISION_ALLOWED_HOSTS` (comma-separated hostnames, IPs or CIDRs) overrides the defaults;
`HIKVISION_BLOCKED_HOSTS` always denies. Host format validation rejects schemes, paths, userinfo and
whitespace. The active policy is shown to the Super Administrator on the Hikvision admin page
(`describeNetworkPolicy()`).

## 6. Outbound HTTP safety

`src/modules/integrations/core/http-client.ts`.

- Only `http:` and `https:` are accepted.
- **No redirect following** (`agent: false`), so a device cannot redirect the server to an internal
  address.
- Hard timeout; response-size cap (default 4 MB) that destroys the stream when exceeded.
- Request paths are validated (must be relative, no scheme, no `//`, no CR/LF).
- TLS verification is on by default (`verifyTls`); a device with an untrusted certificate fails with
  a clear TLS error.
- **HTTP Digest** authentication with MD5 / SHA-256 (and `-SESS` variants); Basic is offered only
  when the device offers nothing better.
- Transport errors are mapped to safe messages (unreachable, TLS, auth, protocol) that never include
  the URL, host or credentials.

## 7. Streaming security

`src/modules/integrations/streaming/session.ts` and `/api/integrations/hikvision/stream/[token]`.

- Browsers never receive RTSP URLs or camera credentials.
- A **short-lived HMAC token** is signed with a key derived (HKDF) from `AUTH_SECRET` and bound to
  `companyId`, `deviceId`, `channelId`, `userId` and mode (`live` / `playback`).
- Live tokens expire after 15 minutes; playback tokens after 10 minutes. Playback is capped at four
  hours per request and cannot request a future end time.
- The browser receives only an authenticated HLS URL served by the WasMan route, which proxies the
  media gateway and rewrites the manifest so every segment stays behind the same token.
- On each manifest request WasMan re-checks that the device still belongs to the company and the
  channel is still enabled, so revoking a device invalidates live sessions.
- Signature comparison is constant-time.
- Camera and NVR administration interfaces are never exposed to the public internet; only the WasMan
  application and its media gateway are.

## 8. Device event ingestion

- Each device can hold an **event-push token**, stored only as a **SHA-256 hash** and shown once.
  Tokens are compared in constant time.
- The event-push endpoint enforces tenant ownership (the token maps to one device in one company),
  body-size limits and rate limits (`eventIngestLimiter`).
- Duplicate external event ids are ignored per device, so a replayed push cannot flood the timeline.

## 9. Input validation and API safety

- **Zod** validation on all forms and action payloads; ID-only payloads are UUID-validated.
- JSON and event-push bodies have size limits.
- Rate limits on the sensitive operations: connection tests, device sync, PTZ, stream sessions and
  event ingestion (keyed per tenant user).
- Server actions convert typed errors (`AppError` subclasses in `src/lib/errors.ts`) into safe
  results; internal messages and secrets are not echoed to the client.

## 10. Audit logging

- Append-only `AuditLog`. A database trigger (`audit_no_change`) rejects UPDATE and DELETE on the
  table, so history cannot be edited from the application or by a normal SQL statement.
- `recordAudit()` is called by authentication, registration, platform admin, workspace and portal
  mutations.
- Integration events audited include: provider enable/disable, organisation access grant/revoke,
  device create/update/delete, device sync, health checks, event-token generation, stream sessions
  and event acknowledgement.
- Passwords, device credentials and access tokens are never written to the audit log.

## 11. Transport and headers

- HTTPS-compatible throughout; production is expected behind HTTPS (`AUTH_URL`).
- Device TLS verification on by default; HTTPS to devices supported with `useTls`/`verifyTls`.
- Standard Next.js security behaviour plus the app's own validation; add or tune security headers at
  the reverse proxy (Coolify/Traefik) as part of the deployment.
- The `start.sh` entrypoint applies migrations before serving; secrets come from the environment,
  never from the repo.

## 12. Secrets and configuration

Secrets are environment variables only (see `.env.example`):

| Variable | Purpose |
| --- | --- |
| `AUTH_SECRET` | Session signing; also derives stream-token keys |
| `DEVICE_CREDENTIALS_KEY` | AES-256-GCM device credential key |
| `DATABASE_URL` | Database connection |
| `SCHEDULER_SECRET` | Protects the health-check scheduler endpoint |
| `HIKVISION_OPENAPI_APP_KEY` / `HIKVISION_OPENAPI_APP_SECRET` | Gated OpenAPI (not active without the partner catalogue) |
| `HIKVISION_MEDIA_GATEWAY_USERNAME` / `_PASSWORD` | Media gateway auth |

None are committed. `.env.example` contains placeholders only, and the demo seed generates a random
password.

## 13. Known limitations

- The rate limiter is **in-memory** and not shared between instances; scaling horizontally requires a
  shared store such as Redis.
- ONVIF discovery broadcasts to `239.255.255.250:3702`, so it only works when the WasMan server is on
  the same network as the devices.
- Row-level security is not enabled in PostgreSQL; isolation relies on application-level scoping plus
  foreign keys.
- OpenAPI/SDK paths are gated and cannot be activated by credentials alone; no endpoint is
  hard-coded.
- Real-device validation (ISAPI/ONVIF behaviour against physical firmware) is still required. See
  `HIKVISION_INTEGRATION.md` and `TESTING_REPORT.md`.
