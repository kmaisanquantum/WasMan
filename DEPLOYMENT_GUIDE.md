# Deployment Guide — Hikvision Integration

This guide assumes the existing WasMan deployment on an Ubuntu VPS managed by Coolify, with the
application image built from this repository. It preserves the existing Dockerfile, `start.sh`
migration step and Coolify network.

> The integration adds no required infrastructure for device registration, health or events. A
> media gateway (MediaMTX) is required only for browser live/playback video.

## 1. Prerequisites

- Ubuntu 22.04/24.04 VPS with Coolify and Docker.
- PostgreSQL 16 reachable from the app (Coolify-managed or external).
- The application deployed at `https://wasman.dspng.tech`.
- Network route from the WasMan container to the camera LAN/VPN. Cameras are usually private and
  must not be exposed to the public internet.
- Optional: a MediaMTX container on the same private Docker network for HLS.

## 2. Environment variables

Set these in Coolify → application → Environment Variables. Do not commit production values.

### Required for the existing application

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | Internal PostgreSQL URL |
| `AUTH_SECRET` | Existing session secret; also used to derive stream-token keys |
| `AUTH_TRUST_HOST` | `true` |
| `AUTH_URL` / `APP_URL` | `https://wasman.dspng.tech` |
| `UPLOAD_DIR` | `/app/uploads` |

### Required before saving real device credentials

| Variable | Example | Notes |
| --- | --- | --- |
| `DEVICE_CREDENTIALS_KEY` | `openssl rand -base64 32` | AES-256-GCM key. Losing it makes stored device passwords unrecoverable. Back it up in a secret manager. |

### Device network policy

| Variable | Default | Notes |
| --- | --- | --- |
| `HIKVISION_ALLOW_PRIVATE_NETWORKS` | `false` | Set `true` when cameras are on RFC1918/ULA/CGNAT addresses. This is normal for a camera LAN. |
| `HIKVISION_ALLOW_PUBLIC_NETWORKS` | `false` | Keep `false` unless devices genuinely have public addresses. Prefer VPN. |
| `HIKVISION_ALLOWED_HOSTS` | empty | Comma-separated hostnames/IPs/CIDRs that are allowed regardless of the flags. |
| `HIKVISION_BLOCKED_HOSTS` | empty | Comma-separated hostnames/IPs/CIDRs that are always denied. |
| `HIKVISION_MIN_POLL_SECONDS` | `60` | Server-wide minimum poll interval. |
| `HIKVISION_MAX_DEVICES_PER_COMPANY` | `100` | Per-organisation device cap. |

Loopback, link-local, multicast, unspecified, reserved and cloud-metadata addresses are always
blocked. There is no environment override.

### Browser video (optional)

| Variable | Example |
| --- | --- |
| `HIKVISION_MEDIA_GATEWAY_API_URL` | `http://mediamtx:9997` |
| `HIKVISION_MEDIA_GATEWAY_HLS_URL` | `http://mediamtx:8888` |
| `HIKVISION_MEDIA_GATEWAY_PATH_PREFIX` | `wasman` |
| `HIKVISION_MEDIA_GATEWAY_USERNAME` | optional |
| `HIKVISION_MEDIA_GATEWAY_PASSWORD` | optional |

The API/HLS URLs are server-side only. Do not publish MediaMTX ports to the internet. If the
gateway requires Basic authentication, set the username/password; otherwise leave them empty.

### Scheduled health monitoring

| Variable | Example |
| --- | --- |
| `SCHEDULER_SECRET` | `openssl rand -base64 32` |

### Hikvision OpenAPI (gated)

| Variable | Notes |
| --- | --- |
| `HIKVISION_OPENAPI_BASE_URL` | Supplied by Hikvision Technology Partner programme |
| `HIKVISION_OPENAPI_APP_KEY` | Partner app key |
| `HIKVISION_OPENAPI_APP_SECRET` | Partner app secret |

These values do not activate OpenAPI on their own. The endpoint catalogue and signing rules must be
implemented first. The UI reports “not configured” until all three are present and a connector
exists.

## 3. Database migration

`start.sh` runs `prisma migrate deploy` on every container start. For a controlled deployment:

```bash
# 1. Back up first
pg_dump "$DATABASE_URL" --format=custom --file=wasman-pre-hikvision.dump

# 2. Apply migration
npx prisma migrate deploy

# 3. Regenerate client if you run the app outside the image
npx prisma generate

# 4. Seed provider catalogue and permissions (idempotent)
npm run db:seed
```

Verify:

```bash
npx prisma migrate status
```

Expected: `20261229134213_hikvision_integration` applied, no pending migrations.

The migration is additive. See `DATABASE_CHANGES.md` for tables, indexes and rollback.

## 4. MediaMTX gateway (live/playback video)

Browsers cannot play RTSP. Deploy MediaMTX as a Coolify service on the same private network as the
application. Example `mediamtx.yml`:

```yaml
api: yes
apiAddress: :9997
hls: yes
hlsAddress: :8888
hlsVariant: mpegts
hlsSegmentDuration: 2s
pathDefaults:
  sourceOnDemand: yes
  sourceOnDemandCloseAfter: 30s
  rtspTransport: tcp
```

Docker Compose service (Coolify or a separate composes file):

```yaml
services:
  mediamtx:
    image: bluenviron/mediamtx:latest
    restart: unless-stopped
    command: ["/mediamtx", "/mediamtx.yml"]
    volumes:
      - ./mediamtx.yml:/mediamtx.yml:ro
    networks:
      - coolify
    # No published ports. Only the WasMan app should reach the gateway.

networks:
  coolify:
    external: true
    name: coolify
```

Then set:

```env
HIKVISION_MEDIA_GATEWAY_API_URL=http://mediamtx:9997
HIKVISION_MEDIA_GATEWAY_HLS_URL=http://mediamtx:8888
```

MediaMTX pulls each camera stream on demand. WasMan creates a namespaced path
(`wasman_<device>_<channel>`) and proxies the HLS manifest/segments through the authenticated
application route. Cameras, NVRs and MediaMTX itself must never be exposed publicly as a shortcut.

Verify:

```bash
docker exec -it <mediamtx-container> wget -qO- http://127.0.0.1:9997/v3/config/global
```

If that fails, the app will report “media gateway unavailable” and the video page will show an
explicit error or simulation notice. No fake stream is shown.

## 5. Coolify deployment steps

1. Push the branch to GitHub.
2. In Coolify, confirm the application still uses the repository Dockerfile and port `3000`.
3. Add the environment variables above (at minimum `DEVICE_CREDENTIALS_KEY`, network policy and
   `SCHEDULER_SECRET`).
4. Keep the persistent volume at `/app/uploads`.
5. Deploy. `start.sh` applies migrations before the server starts.
6. Confirm `https://wasman.dspng.tech/api/health` returns `status: "ok"` and the
   `integrations.hikvision` booleans are as expected.
7. Log in as a company administrator, open **Integrations → Hikvision**, and confirm the overview
   page loads.

If the existing application uses a separate Postgres resource, keep it private; do not add a public
database port.

## 6. Scheduled health checks

Create a Coolify scheduled task (or system cron) that calls:

```bash
curl -fsS -X POST https://wasman.dspng.tech/api/integrations/health \
  -H "x-scheduler-secret: $SCHEDULER_SECRET"
```

Run it every minute. Per-device intervals are enforced server-side, so a one-minute scheduler does
not create excessive device traffic. The response reports `checked`, `healthy`, `warning`,
`offline`, `skipped` and `failed`.

Do not put the secret in a URL. Do not expose this endpoint without the header.

## 7. Network and firewall

- Allow outbound HTTPS/HTTP from the WasMan container to the camera/NVR LAN only on the ports you
  configure (typically 80/443 for ISAPI, 80/443 for ONVIF, 554 for RTSP through the gateway).
- Do not port-forward camera web interfaces or RTSP to the public internet.
- Prefer a VPN/WireGuard tunnel between the VPS and each customer site.
- If cameras are on public addresses, use `HIKVISION_ALLOW_PUBLIC_NETWORKS=false` plus a narrow
  `HIKVISION_ALLOWED_HOSTS` entry rather than opening everything.
- Restrict the MediaMTX API/HLS to the Docker network. No public DNS record.
- Keep Postgres on the private Coolify network.

## 8. Health checks and observability

| Check | Expected |
| --- | --- |
| `GET /api/health` | `200`, `db: true`, `status: "ok"` |
| `integrations.hikvision.credentialEncryption` | `true` after setting `DEVICE_CREDENTIALS_KEY` |
| `integrations.hikvision.mediaGateway` | `true` only when both gateway URLs are set |
| `integrations.hikvision.scheduler` | `true` when `SCHEDULER_SECRET` is set |
| Device health page | Devices move between HEALTHY/WARNING/OFFLINE after checks |
| Audit log | Device create/update/delete, sync, stream and acknowledgement entries |

Container logs should never contain device passwords or raw RTSP URLs. If they do, treat it as a
security incident and rotate the affected device credentials.

## 9. Backup

Back up:

1. PostgreSQL (daily, encrypted, off-site):
   ```bash
   pg_dump "$DATABASE_URL" --format=custom --file="wasman-$(date +%F).dump"
   ```
2. `DEVICE_CREDENTIALS_KEY` in a secret manager, separately from the database.
3. The `/app/uploads` volume.
4. The `mediamtx.yml` configuration (no camera passwords should be stored there; WasMan supplies
   stream sources at runtime).

Restore test (quarterly):

```bash
pg_restore --clean --if-exists --dbname=wasman_restore wasman-YYYY-MM-DD.dump
```

Then start a staging instance with the same `DEVICE_CREDENTIALS_KEY` and confirm a device detail
page can load its credentials and health history.

## 10. Rollback

### Application rollback (recommended)

1. In Coolify, redeploy the previous image/tag.
2. Leave the new database tables in place; the previous code ignores them.
3. Rotate `SCHEDULER_SECRET` if the rollback is security-related.
4. Confirm login, registration and existing pages still work.

### Full database rollback

Only with explicit approval and a verified backup. See `DATABASE_CHANGES.md`. Dropping the new
tables deletes device, event and health history. Prefer restoring the pre-deployment dump.

## 11. Post-deployment smoke test

1. Existing company registration still creates a `PENDING` company.
2. Existing login/logout works for a platform admin and a company user.
3. `/app/integrations/hikvision` loads without errors.
4. Add a simulation device; the **Simulation** badge is visible and no live video is offered.
5. Add a real ISAPI device with a successful connection test; channels appear.
6. Run a health check; status and last-contact timestamps update.
7. Send a test event with the per-device token; it appears in the event timeline and can be
   acknowledged with a note.
8. Create a second company and confirm it cannot see the first company's device, channels, events
   or stream.
9. If MediaMTX is deployed, open a real camera and confirm the HLS manifest loads through
   `/api/integrations/hikvision/stream/...`, not directly from the gateway.
10. Confirm `https://wasman.dspng.tech/api/health` is `200`.

## 12. What cannot be validated by deployment alone

- ISAPI/ONVIF behaviour against every Hikvision model and firmware.
- PTZ, snapshot and playback on physical hardware.
- Hikvision OpenAPI (requires partner credentials and endpoint catalogue).
- Hikvision SDK (requires licence, redistribution rights and a supported Linux build).

See `TESTING_REPORT.md` before telling a customer that hardware integration is validated.
