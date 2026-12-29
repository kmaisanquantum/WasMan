import { UnsupportedOperationError } from "../core/errors";
import type { NormalisedEvent } from "../core/normalise";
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
import { DemoHikvisionConnector } from "./demo";
import { IsapiClient } from "./isapi";
import { OnvifClient } from "./onvif";
import { OpenApiConnector } from "./openapi";

class IsapiConnector implements IntegrationConnector {
  readonly providerKey = "hikvision";
  readonly method = "ISAPI" as const;
  private readonly client: IsapiClient;

  constructor(target: ConnectorTarget, credentials: ConnectorCredentials) {
    this.client = new IsapiClient(target, credentials);
  }
  connect(): Promise<void> {
    return Promise.resolve();
  }
  disconnect(): Promise<void> {
    return Promise.resolve();
  }
  testConnection(): Promise<ConnectionTestResult> {
    return this.client.testConnection();
  }
  discoverDevices(): Promise<DiscoveredDevice[]> {
    return this.client.discoverDevices();
  }
  getDeviceInformation(): Promise<DeviceInformation> {
    return this.client.getDeviceInformation();
  }
  getChannels(): Promise<DiscoveredChannel[]> {
    return this.client.getChannels();
  }
  getDeviceStatus(): Promise<DeviceStatusResult> {
    return this.client.getDeviceStatus();
  }
  getStreamInformation(channel: { channelId: number; streamId?: string | null }): Promise<StreamInformation> {
    return this.client.getStreamInformation(channel);
  }
  retrieveEvents(since: Date): ReturnType<IsapiClient["retrieveEvents"]> {
    return this.client.retrieveEvents(since);
  }
  ptz(channelId: number, action: PtzAction, speed: number): Promise<void> {
    return this.client.ptz(channelId, action, speed);
  }
  getCapabilities(): ReturnType<IsapiClient["getCapabilities"]> {
    return this.client.getCapabilities();
  }
  getSnapshot(channel: { channelId: number; streamId?: string | null }) {
    return this.client.getSnapshot(channel);
  }
  getPlaybackStreamInformation(channel: { channelId: number; streamId?: string | null }, range: { start: Date; end: Date }) {
    return this.client.getPlaybackStreamInformation(channel, range);
  }
}

class OnvifConnector implements IntegrationConnector {
  readonly providerKey = "hikvision";
  readonly method = "ONVIF" as const;
  private readonly client: OnvifClient;

  constructor(target: ConnectorTarget, credentials: ConnectorCredentials) {
    this.client = new OnvifClient(target, credentials);
  }
  connect(): Promise<void> {
    return Promise.resolve();
  }
  disconnect(): Promise<void> {
    return Promise.resolve();
  }
  testConnection(): Promise<ConnectionTestResult> {
    return this.client.testConnection();
  }
  discoverDevices(): Promise<DiscoveredDevice[]> {
    return this.client.discoverDevices();
  }
  getDeviceInformation(): Promise<DeviceInformation> {
    return this.client.getDeviceInformation();
  }
  getChannels(): Promise<DiscoveredChannel[]> {
    return this.client.getChannels();
  }
  getDeviceStatus(): Promise<DeviceStatusResult> {
    return this.client.getDeviceStatus();
  }
  getStreamInformation(channel: { channelId: number; streamId?: string | null }): Promise<StreamInformation> {
    return this.client.getStreamInformation(channel);
  }
  retrieveEvents(): Promise<NormalisedEvent[]> {
    return this.client.retrieveEvents();
  }
  ptz(): Promise<void> {
    return this.client.ptz();
  }
  getSnapshot(): Promise<never> {
    throw new UnsupportedOperationError("Snapshots are not implemented over ONVIF; use ISAPI for this device.");
  }
}

class SdkConnector implements IntegrationConnector {
  readonly providerKey = "hikvision";
  readonly method = "SDK" as const;
  constructor(private readonly target: ConnectorTarget) {}
  private unavailable(): never {
    throw new UnsupportedOperationError(
      "The Hikvision Device Network SDK is not integrated. SDK licensing and redistribution must be confirmed through the Technology Partner Portal first.",
    );
  }
  connect(): Promise<void> {
    return Promise.resolve();
  }
  disconnect(): Promise<void> {
    return Promise.resolve();
  }
  testConnection(): Promise<ConnectionTestResult> {
    return Promise.resolve({
      ok: false,
      state: "UNSUPPORTED",
      message:
        "The Hikvision Device Network SDK is not integrated. Use ISAPI or ONVIF, or confirm SDK licensing through the Technology Partner Portal.",
      latencyMs: 0,
      checkedAt: new Date().toISOString(),
    });
  }
  discoverDevices(): Promise<DiscoveredDevice[]> {
    this.unavailable();
  }
  getDeviceInformation(): Promise<DeviceInformation> {
    this.unavailable();
  }
  getChannels(): Promise<DiscoveredChannel[]> {
    this.unavailable();
  }
  getDeviceStatus(): Promise<DeviceStatusResult> {
    this.unavailable();
  }
  getStreamInformation(): Promise<StreamInformation> {
    this.unavailable();
  }
  retrieveEvents(): Promise<NormalisedEvent[]> {
    this.unavailable();
  }
  ptz(): Promise<void> {
    this.unavailable();
  }
}

export function createHikvisionConnector(
  target: ConnectorTarget,
  credentials: ConnectorCredentials,
): IntegrationConnector {
  switch (target.connectionMethod) {
    case "ISAPI":
      return new IsapiConnector(target, credentials);
    case "ONVIF":
      return new OnvifConnector(target, credentials);
    case "DEMO":
      return new DemoHikvisionConnector(target);
    case "OPENAPI":
      return new OpenApiConnector(target);
    case "SDK":
      return new SdkConnector(target);
    default:
      throw new UnsupportedOperationError(`Unsupported connection method: ${target.connectionMethod}`);
  }
}

export function isIsapiConnector(
  connector: IntegrationConnector,
): connector is IsapiConnector {
  return connector instanceof IsapiConnector;
}

export function isOnvifConnector(connector: IntegrationConnector): connector is OnvifConnector {
  return connector instanceof OnvifConnector;
}

export { IsapiConnector, OnvifConnector, SdkConnector };
