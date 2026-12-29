# Company Integration Guide

This guide is for staff inside a **security company** (a WasMan tenant) who manage integrations and
connected equipment. It explains the company-workspace **Integrations** area, how access is
controlled, and how to register and operate Hikvision devices.

Everything described here is scoped to your own organisation. Company A can never see Company B's
devices, credentials, video, events, configurations or reports.

## 1. Who can do what

Integration actions use the existing WasMan role matrix (see `src/lib/permissions.ts`). No second
permission system was introduced.

| Permission | Company Admin | Operations Manager | Supervisor | Security Officer |
| --- | --- | --- | --- | --- |
| `integrations:read` | yes | yes | no | no |
| `integrations:write` | yes | yes | no | no |
| `devices:read` | yes | yes | yes | yes |
| `devices:write` (add/edit/remove) | yes | yes | no | no |
| `video:read` | yes | yes | yes | yes |
| `events:read` | yes | yes | yes | yes |
| `events:write` (acknowledge) | yes | yes | yes | yes |

In brief:

- **Company Administrator** — full integration and device control.
- **Operations Manager** — security manager, full device and event control.
- **Supervisor / Security Officer** — operator: view devices and video, acknowledge events; cannot
  add or edit devices.

The Company Administrator is the person who connects equipment.

## 2. Two levels of access

Before your organisation can use a provider, two switches must both allow it:

1. **Platform switch** — the Super Administrator can enable or disable a provider platform-wide.
2. **Organisation authorisation** — the Super Administrator can grant or revoke your organisation's
   access to a specific provider.

If either denies access, the Integrations pages show a clear message ("temporarily disabled by the
platform administrator" or "not authorised to use this integration") instead of failing silently.
This is enforced on the server (`getProviderAccess()`), not just hidden in the UI, so it cannot be
bypassed by crafting requests.

Only **implemented** providers can be granted. Planned providers (Genetec, Milestone, Axis) show a
"not implemented" page.

## 3. The Integrations directory — `/app/integrations`

The directory lists the available providers:

- **Hikvision** — the first operational integration.
- **Genetec**, **Milestone**, **Axis** — planned; not implemented.
- **Other integrations** — assessed per deployment.

Each card shows the provider status and links to its workspace when available. Implementing a new
manufacturer only requires a new connector; the directory, device, event and health layers are
shared.

## 4. Hikvision workspace — `/app/integrations/hikvision`

The overview shows status, device count, cameras, NVRs, alarms, last synchronisation and health.

| Path | Purpose |
| --- | --- |
| `/app/integrations/hikvision` | Overview |
| `/app/integrations/hikvision/devices` | Device list, filters and ONVIF discovery |
| `/app/integrations/hikvision/devices/new` | Add-device form with connection test |
| `/app/integrations/hikvision/devices/[id]` | Device detail: channels, health, events, groups, PTZ, event token |
| `/app/integrations/hikvision/video` | Camera groups, live video wall, fullscreen, PTZ, playback |
| `/app/integrations/hikvision/events` | Filterable event timeline, acknowledgement and notes |
| `/app/integrations/hikvision/health` | Healthy / warning / offline dashboard and recent failures |

## 5. Registering a device

Open **Devices → Add device**. Fields:

- Device name.
- Manufacturer (Hikvision).
- Device model.
- Device category: IP camera, NVR, DVR, access control device or other supported equipment.
- IP address or hostname.
- Port.
- Connection method: ISAPI, ONVIF, OpenAPI, SDK or DEMO.
- Username and password.
- Organisation (your organisation; taken from your signed-in account, not typed).
- Site / location.
- Description.
- Polling interval, timeout and retries.

### Connection test

WasMan validates the address and runs a connection test **before** saving. The test reports the
outcome (connected, unreachable, authentication failed, TLS error, timeout, unsupported) with
latency, channel count and device information. A device is only saved after a successful test.

### Connection methods

- **ISAPI** — the primary Hikvision method; device information, capabilities, channels, status,
  snapshot, PTZ, event pull and RTSP.
- **ONVIF** — standards-based discovery, device information, profiles and stream URI. Discovery uses
  WS-Discovery and needs the device on the same network as the WasMan server.
- **OpenAPI** — requires Hikvision partner credentials that the platform does not hold by default.
  Registration is refused until the platform administrator configures them.
- **SDK** — not integrated; the UI states this rather than pretending it works.
- **DEMO** — creates a simulated device with four channels and a visible **Simulation** badge. It
  never contacts hardware and is not real CCTV.

### Credentials

Device usernames and passwords are encrypted at rest with AES-256-GCM before storage. They are never
returned to the browser, never written to logs and never included in API responses. If a device's
password needs changing, edit the device and enter the new password; the stored ciphertext is
replaced.

If credential encryption has not been configured on the server
(`DEVICE_CREDENTIALS_KEY`), device registration is blocked with a clear message. Contact the platform
administrator.

## 6. Device management

From the device list and detail pages you can:

- test connectivity;
- discover channels;
- view and edit device information;
- remove a device (soft delete — events and audit history are kept);
- group devices;
- search and filter by name, status, category and site.

**Synchronise** re-reads device information and channels from the hardware. **Test connection**
re-checks reachability without changing stored data.

## 7. Video management — `/app/integrations/hikvision/video`

Browsers cannot play RTSP, so live and recorded video is delivered through a server-side media
gateway (MediaMTX is the reference deployment). WasMan:

1. asks the device for a stream URI;
2. creates a gateway path with on-demand sourcing;
3. issues a short-lived, signed token bound to your company, the device, the channel and you;
4. sends the browser only an authenticated HLS URL.

The RTSP URL and camera credentials never reach the browser. Live tokens expire after 15 minutes;
playback tokens after 10 minutes. Playback is limited to four hours per request.

Features: camera listing, groups, live view, recorded playback, stream selection, camera status,
full-screen, PTZ (where supported) and multi-camera layouts.

If the media gateway is not configured, the video wall shows a clearly labelled simulation
placeholder — never as real CCTV.

## 8. Events — `/app/integrations/hikvision/events`

Supported events are normalised into the shared WasMan event engine: motion, video loss, video
tampering, intrusion, line crossing, field detection, access control and device/system events. Only
categories actually reported by your device and firmware appear.

Each event records the device, channel, site, category, severity, status, timestamp and description.
You can:

- filter by category, severity, status, device and date;
- acknowledge, resolve or dismiss an event;
- add an operator note;
- review the acknowledgement history.

Events arrive by device push (a per-device token) or by a bounded ISAPI alert-stream pull.

## 9. Device health — `/app/integrations/hikvision/health`

A dashboard of **Healthy**, **Warning**, **Offline** and **Unknown** devices, plus recent failures
and last-communication times. Health is sampled on each device's polling interval, honouring the
platform minimum, timeout and retry settings. An unreachable device is marked OFFLINE with a clear
message; a device with no stored credentials is not retried endlessly.

## 10. Reports

Device inventory, availability, camera status, event and alarm history and integration health are
available to organisation-level users, filtered by date and restricted to your organisation.
Export where the report offers it.

## 11. What still needs hardware or credentials

Honest status for the current release:

- Device registration, encryption, tenant isolation, event handling, health and stream-token logic
  are covered by automated tests.
- ISAPI and ONVIF behaviour is covered by mocked tests and **needs validation against physical
  Hikvision equipment** before a live deployment.
- Live HLS video needs a deployed media gateway and a physical camera.
- PTZ, snapshot and playback need a physical PTZ camera or NVR.
- OpenAPI needs Hikvision partner credentials; the SDK needs a licence.

WasMan never presents simulated video, devices or events as real. If a feature is gated, the UI says
so.
