import type { ConnectionMethod } from "@prisma/client";
import type { NormalisedEvent } from "./normalise";

export type ConnectorCredentials = { username: string; password: string };

export type ConnectorTarget = {
  deviceId: string;
  host: string;
  port: number;
  connectionMethod: ConnectionMethod;
  timeoutMs: number;
  useTls: boolean;
  verifyTls: boolean;
  isDemo: boolean;
};

export type ConnectionState =
  | "CONNECTED"
  | "UNREACHABLE"
  | "AUTH_FAILED"
  | "UNSUPPORTED"
  | "TLS_ERROR"
  | "BLOCKED"
  | "ERROR";

export type ConnectionTestResult = {
  ok: boolean;
  state: ConnectionState;
  message: string;
  latencyMs: number;
  checkedAt: string;
  device?: DeviceInformation;
  channelCount?: number;
};

export type DeviceInformation = {
  manufacturer: string;
  model?: string;
  firmwareVersion?: string;
  serialNumber?: string;
  deviceType?: string;
  hardwareType?: string;
  channelCount?: number;
  ptzSupported?: boolean;
};

export type DiscoveredChannel = {
  channelId: number;
  streamId?: string;
  name: string;
  source?: string;
  resolution?: string;
  ptzSupported: boolean;
  online?: boolean;
};

export type DiscoveredDevice = {
  host: string;
  port: number;
  name?: string;
  manufacturer?: string;
  model?: string;
  xaddr?: string;
};

export type DeviceChannelStatus = { channelId: number; online: boolean };

export type DeviceStatusResult = {
  online: boolean;
  status: "ONLINE" | "WARNING" | "OFFLINE";
  message?: string;
  latencyMs: number;
  channelStatus?: DeviceChannelStatus[];
};

export type StreamInformation = {
  channelId: number;
  protocol: "RTSP" | "HLS" | "WEBRTC";
  /** RTSP path only (no credentials). Safe to display. */
  displayPath?: string;
  /**
   * Secret-bearing RTSP URL with device credentials. Server-side use only: handed to the media
   * gateway, never to a browser, API response or log.
   */
  gatewaySourceUrl?: string;
};

export const PTZ_ACTIONS = ["LEFT", "RIGHT", "UP", "DOWN", "ZOOM_IN", "ZOOM_OUT", "STOP"] as const;
export type PtzAction = (typeof PTZ_ACTIONS)[number];

/**
 * Provider-independent connector contract. Hikvision is the first implementation; Genetec,
 * Milestone, Axis and other providers are added by implementing this interface without changing
 * the WasMan device, event, health or UI layers.
 */
export interface IntegrationConnector {
  readonly providerKey: string;
  readonly method: ConnectionMethod;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  testConnection(): Promise<ConnectionTestResult>;
  discoverDevices(): Promise<DiscoveredDevice[]>;
  getDeviceInformation(): Promise<DeviceInformation>;
  getChannels(): Promise<DiscoveredChannel[]>;
  getDeviceStatus(): Promise<DeviceStatusResult>;
  getStreamInformation(channel: { channelId: number; streamId?: string | null }): Promise<StreamInformation>;
  retrieveEvents(since: Date): Promise<NormalisedEvent[]>;
  ptz(channelId: number, action: PtzAction, speed: number): Promise<void>;
}
