# Hikvision Integration

Status: implemented for the WasMan Phase 1 platform, pending validation against physical Hikvision
equipment. This document describes what is built, what is gated, and what still needs hardware,
Hikvision partner credentials or a licence.

## 1. What the module does

The Hikvision module lets an authorised organisation connect and manage supported Hikvision
equipment from the WasMan company workspace:

- register IP cameras, NVRs, DVRs and supported access controllers;
- test the connection before saving;
- encrypt device credentials at rest;
- discover channels and device information;
- monitor device health on a configurable schedule;
- receive, normalise, display and acknowledge security events;
- view snapshots, control PTZ and, when a media gateway is deployed, view live and recorded video in
  the browser.

Everything is tenant-scoped. A device, credential, channel, event or stream belongs to exactly one
company and is never returned to another company.

## 2. Entry points

| Path | Purpose |
| --- | --- |
| `/app/integrations` | Integration directory; Hikvision is the only available manufacturer |
| `/app/integrations/hikvision` | Overview: status, devices, cameras, NVRs, alarms, last sync, health |
| `/app/integrations/hikvision/devices` | Device list, filters and ONVIF discovery |
| `/app/integrations/hikvision/devices/new` | Add-device form with connection test |
| `/app/integrations/hikvision/devices/[id]` | Device detail, channels, health, events, groups, PTZ, event token |
| `/app/integrations/hikvision/video` | Camera groups, live video wall, fullscreen, PTZ, playback |
| `/app/integrations/hikvision/events` | Filterable event timeline, acknowledgement and notes |
| `/app/integrations/hikvision/health` | Healthy / warning / offline dashboard and recent failures |

The sidebar group **INTEGRATIONS** contains Hikvision, Genetec, Milestone, Axis and Other
integrations. Only Hikvision is marked available; the other entries render an honest “not
implemented” page.

## 3. Architecture

```
UI (server components + server actions)
  app/app/integrations/hikvision/*
  app/app/integrations/actions.ts
        |
        v
Provider-independent services
  modules/integrations/devices.ts      registration, sync, credentials, probe
  modules/integrations/monitoring.ts   health polling, status transitions
  modules/integrations/eventing.ts     ingest, deduplicate, normalise, poll
  modules/integrations/overview.ts     dashboard statistics
  modules/integrations/dto.ts          safe API shapes (no secrets/addresses)
  modules/integrations/providers.ts    provider registry
        |
        v
Common connector contract
  connect/disconnect/testConnection/discoverDevices/getDeviceInformation/
  getChannels/getDeviceStatus/getStreamInformation/retrieveEvents
        |
        v
Hikvision implementations
  hikvision/connector.ts   facade selects the method
  hikvision/isapi.ts       Hikvision ISAPI (primary)
  hikvision/onvif.ts       ONVIF (standards-based fallback)
  hikvision/openapi.ts     readiness + SDK status only
  hikvision/demo.ts        clearly labelled simulation
```

Supporting modules:

- `security/credentials.ts` — AES-256-GCM envelope encryption.
- `security/network-policy.ts` — SSRF and private-network policy.
- `core/http-client.ts` — timeout, size limit, redirect refusal, digest auth.
- `core/normalise.ts` — vendor-neutral event mapping.
- `core/media-gateway.ts` — MediaMTX path management and HLS asset fetch.
- `streaming/session.ts` — short-lived HMAC stream tokens.

## 4. Connection methods

### ISAPI — implemented

Used for Hikvision cameras, NVRs and DVRs exposed on the network.

Implemented operations:

- HTTP Digest authentication (and Basic when the device only offers Basic);
- `GET /ISAPI/System/deviceInfo` — manufacturer, model, firmware, serial, device type;
- `GET /ISAPI/System/capabilities` — PTZ and access-control capability flags;
- `GET /ISAPI/System/status` — device status and uptime;
- `GET /ISAPI/ContentMgmt/InputProxy/channels` and `/status` — NVR/DVR channels;
- `GET /ISAPI/System/Video/inputs/channels` and `/ISAPI/Streaming/channels` — camera channels,
  resolutions and PTZ flags;
- `GET /ISAPI/Streaming/channels/{id}/picture` — JPEG snapshot;
- `PUT /ISAPI/PTZCtrl/channels/{id}/continuous` — pan, tilt, zoom and stop;
- `GET /ISAPI/Event/notification/alertStream` — short bounded event pull;
- RTSP live and recorded playback URLs, passed only to the server-side media gateway.

Connection testing reports authentication failure, unreachable host, TLS failure, timeout and
unsupported firmware separately. A failed test never saves the device.

### ONVIF — implemented

Used for standards-based discovery and as a fallback when ISAPI is unavailable.

Implemented operations:

- WS-Discovery probe (`239.255.255.250:3702`, `NetworkVideoTransmitter`) on the device LAN;
- `GetDeviceInformation`;
- `GetCapabilities` and media service discovery;
- `GetProfiles` — camera profiles;
- `GetStreamUri` — RTSP stream URI;
- `GetSystemDateAndTime` / `GetStatus` style health checks used by `getDeviceStatus`.

Not implemented for ONVIF in this release: event pull and PTZ. The UI states this rather than
pretending the controls work.

### Hikvision OpenAPI — gated, not implemented

The module contains `openApiReadiness()`. Registration with `connectionMethod=OPENAPI` is refused
until all of these are configured:

- `HIKVISION_OPENAPI_BASE_URL`
- `HIKVISION_OPENAPI_APP_KEY`
- `HIKVISION_OPENAPI_APP_SECRET`

No endpoint paths are hard-coded. Hikvision OpenAPI/ISUP endpoints, signing rules and event
subscriptions must come from the Hikvision Technology Partner documentation supplied with the
partner account. Until that catalogue is available and implemented, the UI says “not configured”
and the connector refuses cloud registration.

### Hikvision SDK — not integrated

`sdkStatus()` is a status module only. The Device Network SDK is not bundled or redistributed.
Before integration, Deeps Systems must confirm through the Technology Partner Portal:

1. SDK availability for the required platform and firmware;
2. redistribution and deployment rights for a hosted multi-tenant product;
3. supported Linux build and dependencies;
4. licensing terms for customer deployments.

The UI and API never claim SDK support.

### Simulation / demo — implemented

`connectionMethod=DEMO` creates a device with four simulated channels, simulated device
information and a visible **Simulation** badge. It does not contact hardware, is excluded from
real health monitoring, provides no live video, and cannot issue an event-push token. It exists so
the workflow can be demonstrated without presenting fake video as operational.

## 5. Device registration

The form collects:

- device name, manufacturer, model, category (IP camera, NVR, DVR, access control);
- IP address or hostname, port, transport (HTTP/HTTPS) and TLS verification;
- connection method (ISAPI, ONVIF, OpenAPI, SDK, DEMO);
- username and password (ISAPI/ONVIF);
- organisation (implicit from the signed-in actor), site/location, description;
- polling interval, timeout and retries.

Before saving, WasMan runs a connection test with the same SSRF policy and credentials. The test
result shows state, latency, channel count and device information. A device is only saved after a
successful test.

Credentials are encrypted with AES-256-GCM using `DEVICE_CREDENTIALS_KEY`. They are never returned
by an API, never serialised into a client component and never written to logs. The API DTO omits
host, username, password and ciphertext.

## 6. Video

Browsers cannot play RTSP. WasMan uses a server-side media gateway (MediaMTX is the reference):

1. WasMan asks the Hikvision device for a stream URI.
2. WasMan creates a gateway path with `sourceOnDemand` enabled.
3. WasMan issues a signed, short-lived token bound to company, device, channel, user and mode.
4. The browser receives only `/api/integrations/hikvision/stream/{token}/index.m3u8`.
5. The route proxies the HLS manifest and segments from the gateway. The manifest is rewritten to
   keep every segment behind the same authenticated token.
6. On each manifest request WasMan re-checks that the device still belongs to the company and the
   channel is still enabled.

Live tokens expire after 15 minutes; playback tokens after 10 minutes. Playback is limited to four
hours per request and cannot request a future end time. The RTSP URL and camera credentials never
reach the browser.

If the gateway is not configured, the UI shows an explicit warning and the video wall shows a
clearly labelled simulation placeholder. No fake live stream is presented as operational.

## 7. Events

Supported categories are normalised into the shared WasMan event engine:

- motion detection;
- video loss;
- video tampering;
- intrusion detection;
- line crossing;
- field detection;
- access-control events;
- device/system status events;
- other (unmapped vendor events, severity LOW).

Two ingestion paths exist:

1. **Device push** — Hikvision devices can POST `EventNotificationAlert` XML or JSON to
   `/api/integrations/hikvision/events/{deviceId}` with a per-device token. The token is stored only
   as a SHA-256 hash and shown once.
2. **ISAPI alert stream pull** — an operator can request a bounded pull from
   `/ISAPI/Event/notification/alertStream`.

Every event stores company, device, channel, site, category, severity, status, timestamps,
description, raw payload and an external event ID. Duplicate external IDs are ignored per device.
Only categories actually reported by the device are shown.

Acknowledgement supports NEW → ACKNOWLEDGED / RESOLVED / DISMISSED, an operator note and a full
acknowledgement history. Each acknowledgement is also written to the append-only audit log.

## 8. Health monitoring

`modules/integrations/monitoring.ts` checks:

- device reachability and authentication;
- channel availability;
- last successful communication;
- connection failures and latency;
- status transitions (ONLINE / WARNING / OFFLINE / UNKNOWN).

Polling honours each device's interval, the global minimum (`HIKVISION_MIN_POLL_SECONDS`, default
60), the configured timeout and retry count. A secret-protected scheduler endpoint is available at
`POST /api/integrations/health` with the `x-scheduler-secret` header. It is safe to call every
minute because due devices are selected server-side.

Simulation devices are excluded. A device with no stored credentials is marked OFFLINE with a
clear “credentials not found” message rather than being retried endlessly.

## 9. Multi-tenancy and roles

Every query uses the server-resolved `companyId`. Device, channel, credential, event,
acknowledgement, group and health queries include the tenant. Cross-tenant identifiers return 404
or a permission error.

Permissions added to the existing matrix:

| Permission | Company Admin | Operations Manager | Supervisor | Security Officer |
| --- | --- | --- | --- | --- |
| `devices:read` | yes | yes | yes | yes |
| `devices:write` | yes | yes | no | no |
| `video:read` | yes | yes | yes | yes |
| `events:read` | yes | yes | yes | yes |
| `events:write` (acknowledge) | yes | yes | yes | yes |

The existing WasMan roles are used instead of introducing a second RBAC system:

- Company Administrator — organisation administrator, full device and event control.
- Operations Manager — security manager, full device and event control.
- Supervisor — operator, read devices, view video and acknowledge events; cannot add devices.
- Security Officer — operator, read devices, view video and acknowledge events; cannot add devices.

The platform has no separate read-only company role in this release. If one is added, grant only
`devices:read`, `video:read` and `events:read`. No new authentication system was introduced;
existing Auth.js sessions, company registration, invitations, platform admin and the customer
portal are unchanged.

## 10. Security controls

- HTTPS-compatible device transport; TLS verification is on by default.
- AES-256-GCM credential encryption with authenticated additional data binding the device ID.
- Device credentials never returned to the client.
- SSRF policy: loopback, link-local, multicast, unspecified, reserved and cloud-metadata addresses
  are always blocked; private ranges require explicit opt-in or allowlist; public ranges require
  explicit opt-in or allowlist; hostnames are resolved and every resolved address is checked.
- Device host format validation rejects schemes, paths, userinfo and spaces.
- Per-device event-push token, SHA-256 hashed, compared in constant time.
- Signed stream tokens bound to tenant/device/channel/user; no raw RTSP or credentials in browser.
- Role checks and subscription module checks on every action and route.
- Rate limits on connection tests, sync, PTZ, stream sessions and event ingestion.
- Input size limits on JSON and event push bodies.
- Append-only audit log for device create/update/delete, sync, health, event token, stream session
  and acknowledgement.
- Safe error messages: device credentials and internal addresses are not included.

## 11. Configuration

See `.env.example` and `DEPLOYMENT_GUIDE.md`. Required for real devices:

- `DEVICE_CREDENTIALS_KEY`
- `HIKVISION_ALLOW_PRIVATE_NETWORKS=true` for a typical camera LAN
- `HIKVISION_ALLOWED_HOSTS` / `HIKVISION_BLOCKED_HOSTS` for tighter control

Required for browser video:

- `HIKVISION_MEDIA_GATEWAY_API_URL`
- `HIKVISION_MEDIA_GATEWAY_HLS_URL`
- optional gateway username/password

Required for scheduled health checks:

- `SCHEDULER_SECRET`

OpenAPI and SDK variables are documented but do not enable a working connector until the partner
catalogue and licence are available.

## 12. Validation status

| Area | Status |
| --- | --- |
| Device registration, validation, encryption | Automated tests pass |
| Tenant isolation | Automated tests pass |
| Event ingestion, normalisation, dedupe, acknowledgement | Automated tests pass |
| Health monitoring and offline handling | Automated tests pass |
| Stream token signing, expiry, tamper rejection | Automated tests pass |
| ISAPI protocol behaviour | Mocked HTTP server tests pass; **needs physical device validation** |
| ONVIF profile/stream URI parsing | Mocked SOAP tests pass; **needs physical device validation** |
| ONVIF WS-Discovery | **Needs device on the same LAN** |
| Live HLS video | **Needs MediaMTX + physical camera** |
| PTZ, snapshot, playback | **Needs physical PTZ camera/NVR** |
| OpenAPI | **Needs Hikvision partner credentials and endpoint catalogue** |
| SDK | **Needs SDK licence and supported Linux build** |

Do not claim production hardware validation until the items marked above have been tested on site.

## 13. Known limitations

- RTSP streaming assumes port 554. Devices with a customised RTSP port are not yet supported.
- ONVIF event pull and ONVIF PTZ are not implemented in this release.
- Hikvision OpenAPI is not implemented; credentials alone do not activate it.
- The Hikvision SDK is not bundled or integrated.
- Health polling is pull-based; a device that cannot be reached is detected on the next poll.
- ISAPI XML element names vary by firmware. The parser is defensive, but real-device validation is
  required before a customer deployment.
- Rate limiting is in-memory and is not shared between multiple application instances.
- Event categories appear in the filter only after the platform has received an event of that
  category; this avoids advertising categories a device or firmware may not support.
