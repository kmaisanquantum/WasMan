# API Documentation — Hikvision Integration

This document covers the HTTP endpoints and server actions added for the Hikvision module. Existing
WasMan authentication, registration and tenant APIs are unchanged.

## 1. Authentication

Browser and API clients use the existing Auth.js session cookie (`authjs.session-token`). There is
no separate API key system and no second authentication path.

- All `/api/integrations/*` endpoints except the device event-push endpoint require a signed-in
  session with an active company membership.
- The company is always taken from the session. A request cannot select another company with a
  query parameter or body field.
- Requests must also pass the company's subscription module check for `integrations`.
- Permission failures return `403`; missing/expired sessions return `401`.

The device event-push endpoint is the only unauthenticated route. It requires a per-device token
created in the workspace and can only write events for that device.

## 2. Response conventions

Success responses are JSON:

```json
{ "devices": [ ... ] }
```

Errors use:

```json
{ "error": { "message": "Human-readable message", "code": "MACHINE_CODE" } }
```

Common status codes:

| Status | Meaning |
| --- | --- |
| 200 | Success |
| 202 | Event accepted for ingestion |
| 400 | Invalid input, expired/invalid stream token |
| 401 | Not signed in, or invalid stream/scheduler token |
| 403 | Missing permission, module not included, or cross-tenant access |
| 404 | Device/event not found in the caller's company |
| 405 | Wrong HTTP method |
| 413 | Request body too large |
| 429 | Rate limit exceeded |
| 502 | Media gateway unavailable or rejected the request |
| 503 | Scheduler or credential encryption not configured |

Device DTOs deliberately omit host, username, password, ciphertext and raw stream URLs. Example:

```json
{
  "id": "6a3f...",
  "name": "Gate camera",
  "manufacturer": "Hikvision",
  "model": "DS-2CD2143G2-I",
  "category": "IP_CAMERA",
  "connectionMethod": "ISAPI",
  "tlsEnabled": true,
  "status": "ONLINE",
  "statusMessage": null,
  "firmwareVersion": "V5.7.3",
  "serialNumber": "DS-2CD...",
  "channelCount": 1,
  "ptzSupported": false,
  "simulated": false,
  "site": { "id": "...", "name": "Port Moresby HQ" },
  "lastSeenAt": "2026-12-29T14:00:00.000Z",
  "lastSyncedAt": "2026-12-29T13:59:00.000Z",
  "lastHealthCheckAt": "2026-12-29T14:00:00.000Z",
  "eventPushEnabled": true,
  "channels": [
    { "id": "...", "channelId": 1, "name": "Camera 01", "status": "ONLINE", "resolution": "1920×1080", "ptzSupported": false, "enabled": true }
  ]
}
```

## 3. Endpoints

### 3.1 List providers

`GET /api/integrations/providers`

Returns the provider directory and Hikvision readiness. Other manufacturers are always
`"implemented": false`.

```json
{
  "providers": [
    { "key": "hikvision", "name": "Hikvision", "state": "AVAILABLE", "implemented": true, "devices": 3 },
    { "key": "genetec", "name": "Genetec", "state": "PLANNED", "implemented": false, "devices": 0 }
  ],
  "hikvision": {
    "openApi": { "configured": false, "missing": ["HIKVISION_OPENAPI_BASE_URL"] },
    "sdk": { "available": false, "licensed": false },
    "mediaGateway": { "configured": false, "pathPrefix": "wasman", "missing": ["HIKVISION_MEDIA_GATEWAY_API_URL"] },
    "networkPolicy": ["Private device ranges are blocked unless allowlisted."]
  }
}
```

### 3.2 Overview

`GET /api/integrations/hikvision/overview`

```json
{
  "provider": "hikvision",
  "overview": {
    "devices": 3,
    "connected": 2,
    "warning": 1,
    "offline": 0,
    "unknown": 0,
    "cameras": 12,
    "onlineCameras": 11,
    "activeNvrs": 1,
    "activeAlarms": 0,
    "openEvents": 4,
    "lastSyncAt": "2026-12-29T14:00:00.000Z",
    "lastEventAt": "2026-12-29T13:58:00.000Z",
    "healthPercent": 100
  }
}
```

### 3.3 List devices

`GET /api/integrations/hikvision/devices`

Query parameters:

| Name | Type | Notes |
| --- | --- | --- |
| `status` | `ONLINE`, `WARNING`, `OFFLINE`, `UNKNOWN`, `DISABLED` | optional |
| `category` | `IP_CAMERA`, `NVR`, `DVR`, `ACCESS_CONTROL` | optional |
| `siteId` | UUID | optional; must belong to the caller's company |
| `q` | string | matches device name or model |
| `limit` | integer 1–200 | default 50 |

Only non-deleted Hikvision devices in the caller's company are returned.

### 3.4 Get one device

`GET /api/integrations/hikvision/devices/{id}`

Returns the safe device DTO with channels, site and latest health. A device belonging to another
company returns `404`.

### 3.5 Snapshot

`GET /api/integrations/hikvision/devices/{id}/snapshot?channelId=1`

- Requires `video:read`.
- Real ISAPI devices return `image/jpeg` (or the device's image content type).
- Simulation devices return a clearly labelled `image/svg+xml` placeholder with HTTP `200`.
- Rate limited and size capped.
- Credentials stay server-side.

### 3.6 Live stream session

`POST /api/integrations/hikvision/stream-session`

Request:

```json
{ "deviceId": "6a3f...", "channelId": 1 }
```

Response:

```json
{
  "ok": true,
  "message": "Stream session created.",
  "token": "eyJ2Ijox...signature",
  "expiresAt": "2026-12-29T14:15:00.000Z",
  "manifestUrl": "/api/integrations/hikvision/stream/eyJ2Ijox...signature/index.m3u8",
  "channelName": "Camera 01"
}
```

Requirements:

- `video:read` permission and integrations module.
- A real (non-simulation) device with stored credentials.
- A configured media gateway.
- Channel exists and is enabled.

The token is HMAC-signed and bound to company, device, channel, user and mode. It expires after
15 minutes; the UI renews it by creating a new session.

### 3.7 Playback session

`POST /api/integrations/hikvision/playback-session`

```json
{
  "deviceId": "6a3f...",
  "channelId": 1,
  "start": "2026-12-29T10:00:00.000Z",
  "end": "2026-12-29T10:30:00.000Z"
}
```

- ISAPI devices only.
- Maximum four hours per request.
- End time cannot be in the future.
- Token expires after 10 minutes.
- Requires the media gateway.

### 3.8 Stream proxy

`GET /api/integrations/hikvision/stream/{token}/index.m3u8`

Returns the HLS manifest with segment URIs rewritten to the same authenticated route. Segment
requests use `GET /api/integrations/hikvision/stream/{token}/{path}`. The route:

- verifies the signed token and expiry;
- re-checks device ownership and channel state on every manifest request;
- rejects path traversal and paths outside the WasMan gateway namespace;
- fetches assets from the gateway server-side with the gateway credentials;
- returns `Cache-Control: no-store`.

No RTSP URL, device password or gateway credential is exposed to the browser.

### 3.9 PTZ

`POST /api/integrations/hikvision/ptz`

```json
{ "deviceId": "6a3f...", "channelId": 1, "action": "LEFT", "speed": 4 }
```

Actions: `LEFT`, `RIGHT`, `UP`, `DOWN`, `ZOOM_IN`, `ZOOM_OUT`, `STOP`.

- Requires `video:read` and integrations module.
- ISAPI only; the channel must report PTZ support.
- Speed is clamped to 1–8.
- Rate limited (240 requests/minute per user).

### 3.10 List events

`GET /api/integrations/hikvision/events`

Query parameters:

| Name | Values |
| --- | --- |
| `status` | `NEW`, `ACKNOWLEDGED`, `RESOLVED`, `DISMISSED` |
| `severity` | `INFO`, `LOW`, `MEDIUM`, `HIGH`, `CRITICAL` |
| `category` | `MOTION`, `VIDEO_LOSS`, `TAMPERING`, `INTRUSION`, `LINE_CROSSING`, `FIELD_DETECTION`, `ACCESS_CONTROL`, `SYSTEM`, `OTHER` |
| `deviceId` | UUID |
| `siteId` | UUID |
| `from` / `to` | ISO date-time |
| `limit` | 1–200, default 50 |

Events are ordered newest first and always scoped to the caller's company.

```json
{
  "events": [
    {
      "id": "...",
      "category": "MOTION",
      "eventType": "VMD",
      "severity": "LOW",
      "status": "NEW",
      "title": "Motion detection",
      "description": "Motion at gate",
      "occurredAt": "2026-12-29T13:40:00.000Z",
      "receivedAt": "2026-12-29T13:40:01.000Z",
      "acknowledgedAt": null,
      "operatorNote": null,
      "simulated": false,
      "device": { "id": "...", "name": "Gate camera" },
      "site": { "id": "...", "name": "Port Moresby HQ" },
      "channel": { "id": "...", "channelId": 1, "name": "Camera 01" }
    }
  ]
}
```

### 3.11 Device event push

`POST /api/integrations/hikvision/events/{deviceId}`

No session cookie. Authenticate with one of:

- `x-hikvision-token: <token>`
- `Authorization: Bearer <token>`
- `?token=<token>` (for devices that cannot set headers)

Body: JSON or Hikvision `EventNotificationAlert` XML, up to 256 KB.

JSON example:

```json
{
  "eventType": "VMD",
  "occurredAt": "2026-12-29T13:40:00Z",
  "channel": 1,
  "eventDescription": "Motion at gate"
}
```

XML example:

```xml
<EventNotificationAlert>
  <eventType>VMD</eventType>
  <eventState>active</eventState>
  <channelID>1</channelID>
  <dateTime>2026-12-29T13:40:00Z</dateTime>
  <eventDescription>Motion at gate</eventDescription>
</EventNotificationAlert>
```

Response (`202`):

```json
{
  "ok": true,
  "stored": 1,
  "duplicates": 0,
  "events": [{ "id": "...", "title": "Motion detection", "severity": "LOW", "occurredAt": "2026-12-29T13:40:00.000Z" }]
}
```

Invalid/missing token → `403`; oversized body → `413`; rate limit → `429`. Duplicates are ignored by the provider event ID, or by the normalised
`eventType + channel + occurredAt` key when the device sends no event ID.

Create or rotate the token on the device detail page (Device → Event push). The token is shown once
and only its SHA-256 hash is stored.

### 3.12 Scheduler health check

`POST /api/integrations/health`

Header: `x-scheduler-secret: <SCHEDULER_SECRET>`

Response:

```json
{ "ok": true, "checked": 4, "healthy": 3, "warning": 0, "offline": 1, "skipped": 0, "failed": 0 }
```

Missing/incorrect secret → `401`; `SCHEDULER_SECRET` not configured → `503`; `GET` → `405`.
Calling more often than a device's polling interval does not create extra device traffic.

## 4. Server actions

The workspace UI uses Next.js server actions. These are not public HTTP endpoints and inherit the
same session, permission and tenant checks.

| Action | Permission | Purpose |
| --- | --- | --- |
| `testDeviceConnectionAction` | `devices:write` | Test before saving; no database write |
| `createDeviceAction` | `devices:write` | Validate, test, encrypt credentials, save and sync |
| `updateDeviceAction` | `devices:write` | Update connection settings; re-test when changed |
| `deleteDeviceAction` | `devices:write` | Soft-delete, revoke event token, remove gateway streams |
| `syncDeviceAction` / `syncAllDevicesAction` | `devices:write` | Refresh device info, channels and status |
| `runHealthCheckAction` / `runCompanyHealthChecksAction` | `devices:write` | Manual health checks |
| `pollEventsAction` | `events:read` | Bounded ISAPI alert-stream pull |
| `generateEventTokenAction` | `devices:write` | Create/rotate the per-device event token |
| `createStreamSessionAction` / `createPlaybackSessionAction` | `video:read` | Signed HLS sessions |
| `ptzAction` | `video:read` | PTZ movement |
| `discoverOnvifDevicesAction` | `devices:write` | WS-Discovery on the device LAN |
| `createDeviceGroupAction` / `deleteDeviceGroupAction` / `setDeviceGroupsAction` | `devices:write` | Camera groups |
| `acknowledgeEventAction` | `events:write` | Status, operator note, history, audit |
| `updateSamplingPolicyAction` | `devices:write` | Poll interval, timeout and retries |

## 5. Rate limits

Rate limiting is in-memory and per application instance. In a multi-instance deployment, use a
shared store if strict global limits are required.

| Operation | Limit |
| --- | --- |
| Connection test | 20/minute |
| Device sync | 10/minute |
| PTZ | 240/minute |
| Stream session creation | 60/minute |
| Event ingestion | 300/minute per device |

## 6. Compatibility

- Device create/update/delete are intentionally server actions, matching the existing WasMan UI
  pattern. Read access and streaming/events are available over HTTP.
- Existing `/api/health`, auth, uploads and all pre-existing endpoints are unchanged.
- API responses never include device host, username, password, ciphertext or raw RTSP URLs.
