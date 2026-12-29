# Testing Report — Hikvision Integration

Report date: 2026-12-29. This report separates automated verification, manual browser verification
and validation that still requires physical Hikvision equipment or partner access.

## 1. Summary

| Check | Result |
| --- | --- |
| TypeScript (`npx tsc --noEmit`) | Pass, 0 errors |
| ESLint (`npm run lint`) | Pass, 0 warnings/errors |
| Production build (`npm run build`) | Pass |
| Full Vitest suite | **101 tests, 15 files, all passing** |
| Hikvision-specific tests | **55 tests, 3 files, all passing** |
| Browser login and company workspace | Pass (manual) |
| Device registration (simulation) | Pass (manual) |
| Device detail, events and acknowledgement | Pass (manual) |
| Health dashboard and offline transition | Pass (manual) |
| HTTP event push with per-device token | Pass (manual + automated) |
| Cross-tenant isolation | Pass (automated) |
| Physical ISAPI/ONVIF hardware | **Not tested — no hardware available** |
| Live HLS video | **Not tested — no camera + MediaMTX available** |
| Hikvision OpenAPI | **Not implemented — partner catalogue unavailable** |
| Hikvision SDK | **Not integrated — licence/redistribution unconfirmed** |

## 2. Commands run

```bash
TEST_DATABASE_URL="postgresql://wasman:wasman@127.0.0.1:5432/wasman_test?schema=public" npm test
npx tsc --noEmit
npm run lint
npm run build
```

Observed:

```
Test Files  15 passed (15)
Tests       101 passed (101)
```

Hikvision-only:

```
tests/hikvision-devices.test.ts    22 passed
tests/hikvision-connector.test.ts  13 passed
tests/hikvision-security.test.ts   20 passed
```

The test database is a real PostgreSQL database, truncated between tests. No database mocks are
used.

## 3. Automated coverage

### 3.1 Connector behaviour (`tests/hikvision-connector.test.ts`, 13 tests)

- RFC 2617 Digest authentication response calculation and Hikvision challenge parsing.
- ISAPI authentication, device information and channel discovery against a local fake HTTP device.
- Authentication failure is reported without leaking the password.
- Channel warnings and offline channels are reported correctly.
- Stream information returns a credential-bearing URL only for the gateway and a clean display path
  for the UI.
- ISAPI alert-stream XML parsing and normalisation.
- ONVIF WS-Security authentication, `GetProfiles` parsing and `GetStreamUri` parsing against a local
  fake SOAP endpoint.
- ONVIF event pull and PTZ throw an explicit unsupported-operation error rather than pretending.
- Simulation never offers live video.
- OpenAPI and SDK capabilities are gated, not fabricated.
- Hikvision alarm XML mapping; inactive events are ignored.
- JSON push parsing; empty bodies are rejected.

### 3.2 Device, events, health, tenancy (`tests/hikvision-devices.test.ts`, 22 tests)

- Simulation device registration, channel discovery and explicit simulation flag.
- Simulation connection test without network access.
- OpenAPI registration refused until partner credentials and endpoints exist.
- Invalid hosts and the per-company device limit.
- Security officer cannot register devices (`devices:write` absent).
- Another organisation cannot synchronise, delete, group or acknowledge a device/event.
- Overview statistics are company-scoped.
- JSON event ingestion, channel resolution and deduplication.
- XML alarm push parsing and line-crossing mapping.
- Missing/invalid event push token is rejected.
- Security officer and supervisor can acknowledge with an audit trail; supervisor cannot write
  devices.
- Event token is stored only as a hash, shown once and can be rotated.
- Simulation devices cannot issue event tokens.
- Health monitoring skips simulation devices.
- Unreachable device is marked OFFLINE and the failure is recorded.
- Scheduled and manual company health checks stay inside the company.
- API DTO never exposes host, username, password, ciphertext or internal address.
- Live sessions are refused for simulation devices.
- Live sessions are refused when the media gateway is not configured.

### 3.3 Security (`tests/hikvision-security.test.ts`, 20 tests)

- AES-256-GCM round-trip; plaintext absent from the envelope.
- Ciphertext is bound to the device context; decrypting with another device ID fails.
- Tampered ciphertext/auth tag is rejected.
- Encryption fails closed when `DEVICE_CREDENTIALS_KEY` is missing.
- Event tokens are hashed and compared in constant time.
- Loopback, link-local, multicast, unspecified and cloud-metadata addresses are always blocked.
- Private and public addresses require opt-in or allowlist.
- CIDR allowlist does not open other private ranges.
- Operator block list is honoured.
- Stream tokens are signed, bound, tamper-proof and expire.
- Media gateway paths are namespaced; missing configuration is reported.
- Public gateway configuration does not expose internal API/HLS URLs.
- Raw error text is not returned to the client; authored connector messages remain actionable.
- Host format validation rejects schemes, paths, userinfo and spaces.
- Invalid ports, connection methods and polling intervals are rejected.

### 3.4 Existing application

The 46 pre-existing tests continue to pass, covering registration, login/lockout, approval,
invitations, RBAC, customer/site CRUD, subscription limits, reports, incidents, portal isolation,
audit immutability and tenant isolation. No existing test was modified to accommodate the
Hikvision module.

## 4. Manual browser verification

Performed against a local production build (`next start`) with a seeded demo company:

1. Logged in as the company administrator; existing login redirect and workspace shell work.
2. Opened **Integrations**; Hikvision is available, other manufacturers show **Soon/Planned**.
3. Created a **simulation** device; the list and detail pages show a **Simulation** badge.
4. Opened the video page for the simulation device; it states that simulation has no live video
   and does not present a fake stream.
5. Opened the event timeline; events are visible with severity, device, site, timestamp and status.
6. Acknowledged an event with the note “Guard dispatched to lobby.”; status and note persisted and
   an audit entry was written.
7. Opened the health page; simulation devices are excluded from monitoring.
8. Created a real ISAPI-mode test device without credentials, ran a health check, and confirmed it
   moved to **OFFLINE** with “Stored credentials could not be found.” The failure appeared in the
   recent-failures list.
9. Created a per-device push token for an ISAPI-mode device and POSTed a Hikvision
   `EventNotificationAlert` XML payload over HTTP. The endpoint returned `202` with `stored: 1`,
   and the event appeared in the timeline. A wrong token returned `403`.
10. Called `POST /api/integrations/health` without a secret (`401`) and with the correct
    `x-scheduler-secret` (`200`, `ok: true`).
11. Checked `/api/integrations/providers` and `/api/integrations/hikvision/overview`; both returned
    tenant-scoped JSON. No device host, username, password or ciphertext appeared.
12. Confirmed existing registration, login, customer, site, report and incident pages still render.

## 5. Hardware validation required

The following must be tested on real supported equipment before claiming production hardware
integration. Mocked HTTP tests prove parsing and error handling, not device compatibility.

| Feature | Equipment needed | Status |
| --- | --- | --- |
| ISAPI digest authentication | Hikvision camera or NVR | Not tested |
| Device info / capabilities / status | Hikvision camera or NVR | Not tested |
| NVR/DVR channel discovery (`InputProxy`) | Hikvision NVR/DVR with cameras | Not tested |
| Direct camera channel discovery | Hikvision IP camera | Not tested |
| Snapshot | Hikvision camera | Not tested |
| PTZ | Hikvision PTZ camera | Not tested |
| ISAPI alert stream | Hikvision camera/NVR with events enabled | Not tested |
| HTTP event push from device | Hikvision camera/NVR with HTTP listening host | Not tested from device; route tested with synthetic payload |
| ONVIF device information/profiles/stream URI | Hikvision camera with ONVIF enabled | Not tested |
| ONVIF WS-Discovery | Camera and WasMan on the same LAN | Not tested |
| Live HLS through MediaMTX | Camera + MediaMTX + WasMan | Not tested |
| Playback through MediaMTX | NVR/DVR with recordings | Not tested |
| Access-control events | Supported Hikvision access controller | Not tested |

Recommended validation:

1. Use a lab camera and NVR on an isolated VLAN.
2. Test ISAPI with digest auth and HTTPS with a self-signed certificate (verifyTls on and off).
3. Confirm channel numbering and stream IDs on the NVR (`101`, `102`, `201`, …).
4. Enable motion, line crossing, intrusion and tamper events; confirm the device pushes XML and the
   event categories map correctly.
5. Test PTZ stop behaviour and speed range.
6. Test a camera reboot and network loss; confirm health transitions and recovery.
7. Test playback across a known recording window.
8. Test ONVIF discovery and stream URI on the same LAN.
9. Repeat with at least one other Hikvision firmware family.

## 6. Known limitations

- Live video requires a separately deployed MediaMTX-compatible gateway. Without it, the UI shows a
  clear configuration error; it does not fake a stream.
- RTSP streaming assumes port 554. Devices with a customised RTSP port are not yet supported.
- ONVIF event pull and ONVIF PTZ are not implemented in this release.
- Hikvision OpenAPI is not implemented. Credentials alone do not enable it.
- The Hikvision SDK is not bundled or integrated.
- Rate limiting is in-memory; multiple app instances do not share counters.
- Health checks are pull-based; a device that cannot be reached is detected on the next poll.
- ISAPI firmware differences may change XML element names; the parser is defensive but real-device
  validation is required.
- The local test environment cannot validate TLS certificate chains presented by customer devices.

## 7. Security test notes

- No production credentials or device passwords are present in the repository or test fixtures.
- Tests generate their own encryption key per run.
- The event-push token used in manual testing was created for a disposable local device and removed
  from the demo data set.
- Logs inspected during manual testing did not contain device passwords or raw RTSP URLs.
- The API DTO test asserts that host, username, password, ciphertext and internal addresses are
  absent from device responses.

## 8. Conclusion

The module is implemented and passes automated verification for registration, encryption, tenant
isolation, event handling, health monitoring, RBAC and stream-session security. It is ready for
controlled lab validation with Hikvision hardware. It is **not** yet validated against physical
Hikvision devices, and live video has **not** been demonstrated end-to-end without a gateway and
camera.
