# Future Vendor Integrations

Hikvision is the first manufacturer connector. The WasMan core is provider-independent: device
registration, credentials, channels, health, events, video sessions, tenant isolation and audit are
shared services. A new manufacturer supplies a connector, not a new application.

## 1. Current state

| Provider | State | Notes |
| --- | --- | --- |
| Hikvision | Implemented | ISAPI and ONVIF; OpenAPI gated; SDK not integrated |
| Genetec | Planned | No connector. The UI says so. |
| Milestone | Planned | No connector. The UI says so. |
| Axis | Planned | No connector. The UI says so. |
| Other integrations | Planned | Assessed per deployment |

The directory, sidebar badges and placeholder pages must never show a planned provider as
connected or available.

## 2. Common connector contract

Defined in `src/modules/integrations/core/types.ts`:

```ts
interface IntegrationConnector {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  testConnection(): Promise<ConnectionTestResult>;
  discoverDevices(): Promise<DiscoveredDevice[]>;
  getDeviceInformation(): Promise<DeviceInformation>;
  getChannels(): Promise<DiscoveredChannel[]>;
  getDeviceStatus(): Promise<DeviceStatusResult>;
  getStreamInformation(channel: StreamChannel): Promise<StreamInformation>;
  retrieveEvents(since: Date): Promise<NormalisedEvent[]>;
}
```

Optional vendor capabilities (PTZ, snapshot, playback, event push) are exposed through
provider-specific interfaces such as `IsapiConnector` and guarded with
`isIsapiConnector()`/capability checks. Do not add vendor-only methods to the shared contract.

Shared types:

- `ConnectionTestResult` — ok/state/message/latency/checkedAt/device/channelCount.
- `DeviceInformation` — manufacturer, model, firmware, serial, hardware type.
- `DiscoveredChannel` — channel number, stream ID, name, status, resolution, PTZ flag.
- `DeviceStatusResult` — status, message, channels, uptime where available.
- `StreamInformation` — protocol, display path (safe for UI), gateway source URL (server-only).
- `NormalisedEvent` — category, event type, severity, title, description, timestamp, channel,
  external ID, raw payload, active flag.

## 3. Shared services a connector gets for free

- Tenant-scoped `Device`, `DeviceChannel`, `DeviceCredential`, `DeviceGroup` persistence.
- AES-256-GCM credential encryption and the SSRF/private-network policy.
- Connection testing, sync and channel reconciliation.
- Health polling, retries and status transitions.
- Event ingestion, deduplication, timeline, acknowledgement and audit.
- Signed stream sessions and the HLS proxy.
- Role checks (`devices:*`, `video:*`, `events:*`) and subscription module checks.
- Provider directory and honest availability states.

## 4. Adding a manufacturer

1. **Confirm interface access and licensing.** Obtain official API/SDK documentation and written
   permission for hosted, multi-tenant deployment. Do not reverse-engineer undocumented endpoints.
2. **Add the provider record.** Extend `MANUFACTURER_PROVIDERS` in `src/lib/capabilities.ts` with a
   key, description, docs link, `implemented: false` and declared capabilities. Seed/upsert it.
3. **Implement the connector.** Create `src/modules/integrations/<vendor>/connector.ts` and protocol
   modules. Implement the common contract. Throw explicit `UnsupportedOperationError` for anything
   not supported; never return fake data.
4. **Register the factory.** Add the provider to `buildConnector()` in
   `src/modules/integrations/devices.ts` (or the provider registry). Unknown keys must fail closed.
5. **Map events.** Extend `src/modules/integrations/core/normalise.ts` only with vendor event names
   that are documented. Unknown events fall back to `OTHER`/`LOW`; do not silently drop them.
6. **Add a safe stream path.** Return a `gatewaySourceUrl` for the media gateway and a clean
   `displayPath` for the UI. Never return credentials or a raw RTSP URL to the browser.
7. **Add capability detection.** PTZ, snapshot, playback, event push and access control must be
   advertised per device/channel, not assumed from the brand.
8. **Add tests.** Cover authentication success/failure, device info, channel parsing, event
   normalisation, unsupported operations, tenant isolation, credential handling and SSRF policy.
9. **Update documentation and UI.** Mark the provider available only after automated tests and
   hardware validation. Update `FUTURE_VENDOR_INTEGRATIONS.md`, the docs page and the provider
   description.
10. **Validate on hardware.** Complete a matrix equivalent to `TESTING_REPORT.md` before a customer
    deployment.

## 5. Design rules

- One connector per vendor/protocol family; do not put vendor logic in pages, server actions or the
  event engine.
- Provider-specific credentials stay encrypted and server-side.
- Every device, channel, event and stream query carries `companyId`.
- New permissions should reuse the existing role matrix and existing Auth.js sessions.
- New infrastructure must be optional; device management and events must work without a media
  gateway.
- Never claim support for a protocol, device or firmware that has not been tested.
- Keep the existing `IntegrationAdapter` placeholder contract for connectivity cards; the new
  connector contract is separate so legacy placeholders do not pretend to be real connectors.

## 6. Suggested order

1. **Axis** — ONVIF is common; the existing ONVIF client and event normaliser are a useful base.
2. **Milestone** — likely an SDK/API integration; licensing and server-side deployment must be
   confirmed.
3. **Genetec** — Security Center/Synergis APIs; enterprise deployment and certification requirements
   are significant.
4. **Other** — assess demand, official API availability, licensing and customer network topology.

No dates or commitments are implied. Each provider starts as **Planned** until its connector,
tests and hardware validation are complete.
