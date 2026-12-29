import { ConnectorError, UnsupportedOperationError, connectorErrorMessage } from "../core/errors";
import { HttpClient, type HttpTransport, type HttpResponse } from "../core/http-client";
import type { NormalisedEvent } from "../core/normalise";
import type {
  ConnectionTestResult,
  ConnectorCredentials,
  ConnectorTarget,
  DeviceInformation,
  DeviceStatusResult,
  DiscoveredChannel,
  DiscoveredDevice,
  PtzAction,
  StreamInformation,
} from "../core/types";
import { asArray, bool, buildXml, firstNode, int, parseXml, text } from "../core/xml";
import { parseHikvisionAlertXml } from "./events";

/**
 * Hikvision ISAPI client.
 *
 * Endpoints used here are the documented ISAPI paths used by Hikvision IP cameras, NVRs and DVRs:
 *   /ISAPI/System/deviceInfo, /ISAPI/System/capabilities, /ISAPI/System/status
 *   /ISAPI/ContentMgmt/InputProxy/channels[/status]
 *   /ISAPI/System/Video/inputs/channels, /ISAPI/Streaming/channels
 *   /ISAPI/Streaming/channels/{id}/picture, /ISAPI/Event/notification/alertStream
 *   /ISAPI/PTZCtrl/channels/{id}/continuous
 * No endpoint is invented here; capabilities vary by model and firmware and failures are surfaced,
 * never hidden behind fabricated data.
 */
const PATHS = {
  deviceInfo: "/ISAPI/System/deviceInfo",
  capabilities: "/ISAPI/System/capabilities",
  status: "/ISAPI/System/status",
  inputProxyChannels: "/ISAPI/ContentMgmt/InputProxy/channels",
  inputProxyStatus: "/ISAPI/ContentMgmt/InputProxy/channels/status",
  videoInputs: "/ISAPI/System/Video/inputs/channels",
  streamingChannels: "/ISAPI/Streaming/channels",
  alertStream: "/ISAPI/Event/notification/alertStream",
} as const;

export class IsapiClient {
  private readonly http: HttpClient;

  constructor(
    private readonly target: ConnectorTarget,
    private readonly credentials: ConnectorCredentials,
    transport?: HttpTransport,
  ) {
    const scheme = target.useTls ? "https" : "http";
    this.http = new HttpClient({
      baseUrl: `${scheme}://${formatHost(target.host)}:${target.port}`,
      username: credentials.username,
      password: credentials.password,
      timeoutMs: target.timeoutMs,
      verifyTls: target.verifyTls,
      transport,
    });
  }

  private ensureOk(response: HttpResponse, context: string): void {
    if (response.status === 401) throw new ConnectorError("The device rejected the username or password.", "AUTH_FAILED");
    if (response.status === 403) {
      throw new ConnectorError(`The device account is not permitted to access ${context}.`, "AUTH_FAILED");
    }
    if (response.status === 404) throw new ConnectorError(`${context} is not supported by this device.`, "NOT_FOUND");
    if (response.status >= 400) {
      throw new ConnectorError(`The device returned HTTP ${response.status} for ${context}.`, "PROTOCOL");
    }
  }

  private async get(path: string): Promise<HttpResponse> {
    const response = await this.http.requestWithDigest(path, { method: "GET" });
    this.ensureOk(response, path);
    return response;
  }

  private async getXml(path: string): Promise<Record<string, unknown>> {
    const response = await this.get(path);
    const body = response.body.toString("utf8");
    if (!body.trim()) return {};
    try {
      return parseXml<Record<string, unknown>>(body);
    } catch {
      throw new ConnectorError(`The device returned an unreadable response for ${path}.`, "PROTOCOL");
    }
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const info = await this.getDeviceInformation();
      let channelCount = 0;
      try {
        channelCount = (await this.getChannels()).length;
      } catch {
        // Channel discovery is not available on every firmware; the connection itself is valid.
      }
      return {
        ok: true,
        state: "CONNECTED",
        message: `Connected to ${info.model ?? "Hikvision device"}.`,
        latencyMs: Date.now() - started,
        checkedAt: new Date().toISOString(),
        device: info,
        channelCount,
      };
    } catch (error) {
      return {
        ok: false,
        state: error instanceof ConnectorError ? mapState(error.reason) : "ERROR",
        message: connectorErrorMessage(error),
        latencyMs: Date.now() - started,
        checkedAt: new Date().toISOString(),
      };
    }
  }

  async getDeviceInformation(): Promise<DeviceInformation> {
    const parsed = await this.getXml(PATHS.deviceInfo);
    const info = firstNode(parsed, "DeviceInfo") ?? parsed;
    const model = text(firstNode(info, "model"));
    const serialNumber = text(firstNode(info, "serialNumber")) ?? text(firstNode(info, "deviceID"));
    const hardwareType = text(firstNode(info, "deviceType"));
    return {
      manufacturer: "Hikvision",
      model,
      firmwareVersion: text(firstNode(info, "firmwareVersion")) ?? text(firstNode(info, "encoderVersion")),
      serialNumber,
      deviceType: hardwareType,
      hardwareType,
    };
  }

  async getCapabilities(): Promise<{ ptz: boolean; accessControl: boolean; raw: unknown }> {
    const parsed = await this.getXml(PATHS.capabilities);
    const capabilities = firstNode(parsed, "DeviceCapabilities") ?? parsed;
    const sysCap = firstNode(capabilities, "SysCap");
    const ptzCap = firstNode(capabilities, "PTZCap");
    return {
      ptz: bool(firstNode(sysCap, "isSupportPTZ")) || bool(firstNode(ptzCap, "isSupportPTZ")),
      accessControl: bool(firstNode(sysCap, "isSupportAccessControl")) || Boolean(firstNode(capabilities, "AccessControlCap")),
      raw: capabilities,
    };
  }

  async getChannels(): Promise<DiscoveredChannel[]> {
    const proxy = await this.getInputProxyChannels();
    if (proxy.length > 0) return proxy;
    return this.getVideoInputChannels();
  }

  private async getInputProxyChannels(): Promise<DiscoveredChannel[]> {
    let parsed: Record<string, unknown>;
    try {
      parsed = await this.getXml(PATHS.inputProxyChannels);
    } catch (error) {
      if (error instanceof ConnectorError && error.reason === "NOT_FOUND") return [];
      throw error;
    }
    const list = firstNode(parsed, "InputProxyChannelList");
    const channels = asArray(firstNode<Record<string, unknown>>(list, "InputProxyChannel"));
    return channels.flatMap((channel): DiscoveredChannel[] => {
      const id = int(firstNode(channel, "id"));
      if (id === undefined) return [];
      const descriptor = firstNode(channel, "sourceInputPortDescriptor");
      return [
        {
          channelId: id,
          streamId: `${id}01`,
          name: text(firstNode(channel, "name")) ?? `Channel ${id}`,
          source: text(firstNode(descriptor, "ipAddress")) ?? text(firstNode(channel, "sourceInputPort")),
          ptzSupported: bool(firstNode(channel, "isSupportPTZ")),
        },
      ];
    });
  }

  private async getVideoInputChannels(): Promise<DiscoveredChannel[]> {
    const parsed = await this.getXml(PATHS.videoInputs);
    const list = firstNode(parsed, "VideoInputChannelList");
    const channels = asArray(firstNode<Record<string, unknown>>(list, "VideoInputChannel"));
    const streaming = await this.getStreamingChannelDetails();
    return channels.flatMap((channel): DiscoveredChannel[] => {
      const id = int(firstNode(channel, "id"));
      if (id === undefined) return [];
      const streamId = `${id}01`;
      return [
        {
          channelId: id,
          streamId,
          name: text(firstNode(channel, "name")) ?? `Camera ${id}`,
          resolution: streaming.get(streamId)?.resolution,
          ptzSupported: bool(firstNode(channel, "isSupportPTZ")) || streaming.get(streamId)?.ptz === true,
        },
      ];
    });
  }

  private async getStreamingChannelDetails(): Promise<Map<string, { resolution?: string; ptz?: boolean }>> {
    const result = new Map<string, { resolution?: string; ptz?: boolean }>();
    try {
      const parsed = await this.getXml(PATHS.streamingChannels);
      const list = firstNode(parsed, "StreamingChannelList");
      for (const channel of asArray(firstNode<Record<string, unknown>>(list, "StreamingChannel"))) {
        const id = text(firstNode(channel, "id"));
        if (!id) continue;
        const video = firstNode(channel, "Video");
        const width = text(firstNode(video, "videoResolutionWidth"));
        const height = text(firstNode(video, "videoResolutionHeight"));
        result.set(id, {
          resolution: width && height ? `${width}×${height}` : undefined,
          ptz: bool(firstNode(channel, "isSupportPTZ")),
        });
      }
    } catch {
      // Streaming channel details are optional metadata.
    }
    return result;
  }

  async getDeviceStatus(): Promise<DeviceStatusResult> {
    const started = Date.now();
    let message: string | undefined;
    try {
      await this.get(PATHS.status);
    } catch (error) {
      if (!(error instanceof ConnectorError) || error.reason !== "NOT_FOUND") throw error;
      // Older firmware has no /System/status; deviceInfo still proves reachability.
      await this.get(PATHS.deviceInfo);
      message = "Device reachable; firmware does not expose a system status endpoint.";
    }

    let channelStatus: { channelId: number; online: boolean }[] | undefined;
    try {
      const parsed = await this.getXml(PATHS.inputProxyStatus);
      const list = firstNode(parsed, "InputProxyChannelStatusList");
      channelStatus = asArray(firstNode<Record<string, unknown>>(list, "InputProxyChannelStatus"))
        .map((status) => {
          const channelId = int(firstNode(status, "id"));
          if (channelId === undefined) return null;
          return { channelId, online: bool(firstNode(status, "online")) };
        })
        .filter((value): value is { channelId: number; online: boolean } => value !== null);
    } catch {
      // Channel status is not exposed by every model (e.g. standalone cameras).
    }

    const offlineChannels = channelStatus?.filter((status) => !status.online) ?? [];
    const status: DeviceStatusResult["status"] =
      channelStatus && channelStatus.length > 0 && offlineChannels.length === channelStatus.length
        ? "WARNING"
        : offlineChannels.length > 0
          ? "WARNING"
          : "ONLINE";

    return {
      online: true,
      status,
      message:
        message ??
        (offlineChannels.length > 0
          ? `${offlineChannels.length} channel${offlineChannels.length === 1 ? "" : "s"} offline.`
          : undefined),
      latencyMs: Date.now() - started,
      channelStatus,
    };
  }

  async getStreamInformation(channel: { channelId: number; streamId?: string | null }): Promise<StreamInformation> {
    const streamId = channel.streamId?.replace(/[^0-9]/g, "") || `${channel.channelId}01`;
    const displayPath = `/Streaming/Channels/${streamId}`;
    const host = formatHost(this.target.host);
    const credentials =
      `${encodeURIComponent(this.credentials.username)}:${encodeURIComponent(this.credentials.password)}`;
    return {
      channelId: channel.channelId,
      protocol: "RTSP",
      displayPath,
      // Secret-bearing; only the media gateway receives this value.
      gatewaySourceUrl: `rtsp://${credentials}@${host}:554${displayPath}`,
    };
  }

  /**
   * Hikvision RTSP playback track (documented ISAPI/RTSP form):
   * /Streaming/tracks/{streamId}?starttime=YYYYMMDDTHHMMSSZ&endtime=YYYYMMDDTHHMMSSZ
   */
  async getPlaybackStreamInformation(
    channel: { channelId: number; streamId?: string | null },
    range: { start: Date; end: Date },
  ): Promise<StreamInformation> {
    const streamId = channel.streamId?.replace(/[^0-9]/g, "") || `${channel.channelId}01`;
    const format = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
    const query = `starttime=${format(range.start)}&endtime=${format(range.end)}`;
    const displayPath = `/Streaming/tracks/${streamId}?${query}`;
    const host = formatHost(this.target.host);
    const credentials = `${encodeURIComponent(this.credentials.username)}:${encodeURIComponent(this.credentials.password)}`;
    return {
      channelId: channel.channelId,
      protocol: "RTSP",
      displayPath: `/Streaming/tracks/${streamId}`,
      gatewaySourceUrl: `rtsp://${credentials}@${host}:554${displayPath}`,
    };
  }

  async retrieveEvents(since: Date, durationMs = 4000): Promise<NormalisedEvent[]> {
    let response: HttpResponse;
    try {
      response = await this.http.requestWithDigest(PATHS.alertStream, {
        method: "GET",
        headers: { Accept: "multipart/mixed, application/xml" },
        collectUntilMs: durationMs,
        maxBytes: 2 * 1024 * 1024,
      });
    } catch (error) {
      if (error instanceof ConnectorError && error.reason === "NOT_FOUND") {
        throw new UnsupportedOperationError("This firmware does not expose the ISAPI alert stream.");
      }
      throw error;
    }
    this.ensureOk(response, "the ISAPI alert stream");
    return parseHikvisionAlertXml(response.body.toString("utf8"), since);
  }

  async getSnapshot(channel: { channelId: number; streamId?: string | null }): Promise<{ body: Buffer; contentType: string }> {
    const streamId = channel.streamId?.replace(/[^0-9]/g, "") || `${channel.channelId}01`;
    const response = await this.http.requestWithDigest(`/ISAPI/Streaming/channels/${streamId}/picture`, {
      method: "GET",
      maxBytes: 3 * 1024 * 1024,
    });
    this.ensureOk(response, "the camera snapshot");
    const contentType = String(response.headers["content-type"] ?? "image/jpeg");
    if (!contentType.startsWith("image/")) {
      throw new ConnectorError("The device did not return an image snapshot.", "PROTOCOL");
    }
    return { body: response.body, contentType };
  }

  async ptz(channelId: number, action: PtzAction, speed: number): Promise<void> {
    const clamped = Math.max(1, Math.min(8, speed));
    const values: Record<PtzAction, { pan: number; tilt: number; zoom: number }> = {
      LEFT: { pan: -clamped, tilt: 0, zoom: 0 },
      RIGHT: { pan: clamped, tilt: 0, zoom: 0 },
      UP: { pan: 0, tilt: clamped, zoom: 0 },
      DOWN: { pan: 0, tilt: -clamped, zoom: 0 },
      ZOOM_IN: { pan: 0, tilt: 0, zoom: clamped },
      ZOOM_OUT: { pan: 0, tilt: 0, zoom: -clamped },
      STOP: { pan: 0, tilt: 0, zoom: 0 },
    };
    const movement = values[action];
    const xml = buildXml({
      PTZData: {
        "@xmlns": "http://www.hikvision.com/ver20/XMLSchema",
        pan: movement.pan,
        tilt: movement.tilt,
        zoom: movement.zoom,
      },
    });
    const response = await this.http.requestWithDigest(`/ISAPI/PTZCtrl/channels/${channelId}/continuous`, {
      method: "PUT",
      headers: { "Content-Type": "application/xml" },
      body: xml,
    });
    this.ensureOk(response, "PTZ control");
  }

  async discoverDevices(): Promise<DiscoveredDevice[]> {
    // ISAPI has no LAN discovery protocol; Hikvision uses proprietary SADP. ONVIF discovery is
    // exposed separately rather than inventing an ISAPI discovery broadcast.
    return [];
  }
}

export function formatHost(host: string): string {
  return host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
}

function mapState(reason: ConnectorError["reason"]): ConnectionTestResult["state"] {
  switch (reason) {
    case "AUTH_FAILED":
      return "AUTH_FAILED";
    case "UNREACHABLE":
      return "UNREACHABLE";
    case "TLS_ERROR":
      return "TLS_ERROR";
    case "UNSUPPORTED":
      return "UNSUPPORTED";
    case "BLOCKED":
      return "BLOCKED";
    default:
      return "ERROR";
  }
}
