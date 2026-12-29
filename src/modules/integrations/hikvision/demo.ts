import { UnsupportedOperationError } from "../core/errors";
import { normaliseEvent, type NormalisedEvent } from "../core/normalise";
import type {
  ConnectionTestResult,
  ConnectorCredentials,
  ConnectorTarget,
  DeviceInformation,
  DeviceStatusResult,
  DiscoveredChannel,
  DiscoveredDevice,
  IntegrationConnector,
  PtzAction,
  StreamInformation,
} from "../core/types";

/**
 * Clearly labelled simulation connector. It is only used when a device is registered with the
 * DEMO connection method, every record it produces carries isDemo=true, and the UI badges it
 * "Simulation". It never emits a video stream and never pretends to be a real camera.
 */
export class DemoHikvisionConnector implements IntegrationConnector {
  readonly providerKey = "hikvision";
  readonly method = "DEMO" as const;

  constructor(private readonly target: ConnectorTarget) {}

  async connect(): Promise<void> {
    return;
  }
  async disconnect(): Promise<void> {
    return;
  }

  async testConnection(): Promise<ConnectionTestResult> {
    return {
      ok: true,
      state: "CONNECTED",
      message: "Simulation mode: no physical device was contacted.",
      latencyMs: 12,
      checkedAt: new Date().toISOString(),
      device: await this.getDeviceInformation(),
      channelCount: (await this.getChannels()).length,
    };
  }

  async discoverDevices(): Promise<DiscoveredDevice[]> {
    return [];
  }

  async getDeviceInformation(): Promise<DeviceInformation> {
    return {
      manufacturer: "Hikvision (simulation)",
      model: "DS-2CD2143G2-I (simulated)",
      firmwareVersion: "SIMULATED-1.0",
      serialNumber: `SIM-${this.target.deviceId.slice(0, 8).toUpperCase()}`,
      deviceType: "IPCamera (simulated)",
      hardwareType: "Simulated",
      channelCount: 4,
      ptzSupported: true,
    };
  }

  async getChannels(): Promise<DiscoveredChannel[]> {
    return Array.from({ length: 4 }, (_, index) => ({
      channelId: index + 1,
      streamId: `${index + 1}01`,
      name: `Simulated camera ${index + 1}`,
      resolution: index === 0 ? "1920×1080" : "1280×720",
      ptzSupported: index === 0,
      online: index !== 3,
    }));
  }

  async getDeviceStatus(): Promise<DeviceStatusResult> {
    return {
      online: true,
      status: "WARNING",
      message: "Simulation mode: 1 of 4 channels is marked offline.",
      latencyMs: 14,
      channelStatus: [1, 2, 3, 4].map((channelId) => ({ channelId, online: channelId !== 4 })),
    };
  }

  async getStreamInformation(_channel?: { channelId: number; streamId?: string | null }): Promise<StreamInformation> {
    throw new UnsupportedOperationError(
      "Simulation mode does not provide live video. Register a real Hikvision device to view streams.",
    );
  }

  async retrieveEvents(): Promise<NormalisedEvent[]> {
    const bucket = Math.floor(Date.now() / 300_000);
    const occurredAt = new Date(bucket * 300_000 - 60_000);
    return [
      normaliseEvent({
        eventType: "VMD",
        occurredAt,
        channelNumber: 1,
        externalEventId: `sim-motion-${bucket}`,
        message: "Simulated motion detection event (demo mode).",
        source: "simulation",
        raw: { simulated: true },
      }),
      normaliseEvent({
        eventType: "videoloss",
        occurredAt,
        channelNumber: 4,
        externalEventId: `sim-videoloss-${bucket}`,
        message: "Simulated video loss event (demo mode).",
        source: "simulation",
        raw: { simulated: true },
      }),
    ];
  }

  async ptz(_channelId?: number, _action?: string, _speed?: number): Promise<void> {
    throw new UnsupportedOperationError("PTZ is not available in simulation mode.");
  }
}
