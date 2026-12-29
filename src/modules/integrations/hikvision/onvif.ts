import crypto from "node:crypto";
import dgram from "node:dgram";
import { URL } from "node:url";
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
import { asArray, firstNode, int, parseXml, text } from "../core/xml";
import { UnsafeDeviceAddressError, networkPolicy } from "../security/network-policy";
import { formatHost } from "./isapi";

const SOAP_ENV = "http://www.w3.org/2003/05/soap-envelope";
const DEVICE_NS = "http://www.onvif.org/ver10/device/wsdl";
const MEDIA_NS = "http://www.onvif.org/ver10/media/wsdl";
const SCHEMA_NS = "http://www.onvif.org/ver10/schema";

/**
 * ONVIF client (Device + Media services).
 *
 * ONVIF is used for standards-based discovery, profiles, media stream URIs and device health.
 * Event pulling and PTZ are intentionally reported as unsupported here: this module does not
 * invent ONVIF behaviour, and Hikvision event delivery runs through ISAPI.
 */
export class OnvifClient {
  private readonly http: HttpClient;
  private readonly origin: string;

  constructor(
    private readonly target: ConnectorTarget,
    private readonly credentials: ConnectorCredentials,
    transport?: HttpTransport,
  ) {
    const scheme = target.useTls ? "https" : "http";
    this.origin = `${scheme}://${formatHost(target.host)}:${target.port}`;
    this.http = new HttpClient({
      baseUrl: this.origin,
      username: credentials.username,
      password: credentials.password,
      timeoutMs: target.timeoutMs,
      verifyTls: target.verifyTls,
      transport,
    });
  }

  private soapEnvelope(body: string): string {
    const nonce = crypto.randomBytes(16);
    const created = new Date().toISOString();
    const digest = crypto
      .createHash("sha1")
      .update(Buffer.concat([nonce, Buffer.from(created, "utf8"), Buffer.from(this.credentials.password, "utf8")]))
      .digest("base64");
    const wsse =
      "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd";
    const wsu = "http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd";
    return `<?xml version="1.0" encoding="UTF-8"?>
<s:Envelope xmlns:s="${SOAP_ENV}" xmlns:tds="${DEVICE_NS}" xmlns:trt="${MEDIA_NS}" xmlns:tt="${SCHEMA_NS}">
  <s:Header>
    <wsse:Security xmlns:wsse="${wsse}" xmlns:wsu="${wsu}" s:mustUnderstand="1">
      <wsse:UsernameToken>
        <wsse:Username>${escapeXml(this.credentials.username)}</wsse:Username>
        <wsse:Password Type="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-username-token-profile-1.0#PasswordDigest">${digest}</wsse:Password>
        <wsse:Nonce EncodingType="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-soap-message-security-1.0#Base64Binary">${nonce.toString("base64")}</wsse:Nonce>
        <wsu:Created>${created}</wsu:Created>
      </wsse:UsernameToken>
    </wsse:Security>
  </s:Header>
  <s:Body>${body}</s:Body>
</s:Envelope>`;
  }

  private servicePath(xaddr?: string): string {
    if (!xaddr) return "/onvif/device_service";
    try {
      const url = new URL(xaddr);
      // Never follow an XAddr to a different host: keep the configured device target and use only
      // its path. This prevents a malicious device from redirecting WasMan to another service.
      return `${url.pathname}${url.search}` || "/onvif/device_service";
    } catch {
      return "/onvif/device_service";
    }
  }

  private ensureOk(response: HttpResponse, context: string): void {
    if (response.status === 401) throw new ConnectorError("The device rejected the ONVIF username or password.", "AUTH_FAILED");
    if (response.status === 404) throw new ConnectorError("The device does not expose the ONVIF service.", "NOT_FOUND");
    if (response.status >= 400) {
      throw new ConnectorError(`The device returned HTTP ${response.status} for ${context}.`, "PROTOCOL");
    }
  }

  private async call(action: string, body: string, xaddr?: string): Promise<Record<string, unknown>> {
    const path = this.servicePath(xaddr);
    const response = await this.http.requestWithDigest(path, {
      method: "POST",
      headers: { "Content-Type": `application/soap+xml; charset=utf-8; action="${action}"` },
      body: this.soapEnvelope(body),
    });
    this.ensureOk(response, action);
    let parsed: Record<string, unknown>;
    try {
      parsed = parseXml<Record<string, unknown>>(response.body.toString("utf8"));
    } catch {
      throw new ConnectorError("The device returned an unreadable ONVIF response.", "PROTOCOL");
    }
    const fault = firstNode(parsed, "Envelope", "Body", "Fault");
    if (fault) {
      const reason = text(firstNode(fault, "Reason", "Text")) ?? text(firstNode(fault, "faultstring"));
      throw new ConnectorError(
        `The device rejected ${action}${reason ? `: ${reason}` : "."}`,
        /NotAuthorized|FailedAuthentication/i.test(JSON.stringify(fault)) ? "AUTH_FAILED" : "PROTOCOL",
      );
    }
    return parsed;
  }

  async testConnection(): Promise<ConnectionTestResult> {
    const started = Date.now();
    try {
      const info = await this.getDeviceInformation();
      let channelCount = 0;
      try {
        channelCount = (await this.getChannels()).length;
      } catch {
        // Media service is optional on some devices (e.g. pure access controllers).
      }
      return {
        ok: true,
        state: "CONNECTED",
        message: `Connected to ${info.model ?? "ONVIF device"}.`,
        latencyMs: Date.now() - started,
        checkedAt: new Date().toISOString(),
        device: info,
        channelCount,
      };
    } catch (error) {
      return {
        ok: false,
        state:
          error instanceof ConnectorError
            ? error.reason === "AUTH_FAILED"
              ? "AUTH_FAILED"
              : error.reason === "UNREACHABLE"
                ? "UNREACHABLE"
                : error.reason === "TLS_ERROR"
                  ? "TLS_ERROR"
                  : error.reason === "UNSUPPORTED"
                    ? "UNSUPPORTED"
                    : "ERROR"
            : "ERROR",
        message: connectorErrorMessage(error),
        latencyMs: Date.now() - started,
        checkedAt: new Date().toISOString(),
      };
    }
  }

  async getDeviceInformation(): Promise<DeviceInformation> {
    const parsed = await this.call("GetDeviceInformation", `<tds:GetDeviceInformation/>`);
    const info = firstNode(parsed, "Envelope", "Body", "GetDeviceInformationResponse") ?? {};
    return {
      manufacturer: text(firstNode(info, "Manufacturer")) ?? "Hikvision",
      model: text(firstNode(info, "Model")),
      firmwareVersion: text(firstNode(info, "FirmwareVersion")),
      serialNumber: text(firstNode(info, "SerialNumber")),
      hardwareType: text(firstNode(info, "HardwareId")),
      deviceType: text(firstNode(info, "HardwareId")),
    };
  }

  private async getMediaService(): Promise<{ xaddr?: string; ptz: boolean }> {
    const parsed = await this.call("GetCapabilities", `<tds:GetCapabilities><tds:Category>All</tds:Category></tds:GetCapabilities>`);
    const capabilities = firstNode(parsed, "Envelope", "Body", "GetCapabilitiesResponse", "Capabilities");
    return {
      xaddr: text(firstNode(capabilities, "Media", "XAddr")),
      ptz: Boolean(firstNode(capabilities, "PTZ", "XAddr")),
    };
  }

  async getChannels(): Promise<DiscoveredChannel[]> {
    const service = await this.getMediaService();
    const parsed = await this.call("GetProfiles", `<trt:GetProfiles/>`, service.xaddr);
    const profiles = asArray<Record<string, unknown>>(
      firstNode(parsed, "Envelope", "Body", "GetProfilesResponse", "Profiles", "Profile"),
    );
    return profiles.map((profile, index) => {
      const token = text(profile["@token"]) ?? text(firstNode(profile, "token")) ?? String(index + 1);
      const resolution = firstNode(profile, "VideoEncoderConfiguration", "Resolution");
      const width = int(firstNode(resolution, "Width"));
      const height = int(firstNode(resolution, "Height"));
      return {
        channelId: index + 1,
        streamId: token,
        name: text(firstNode(profile, "Name")) ?? `Profile ${index + 1}`,
        resolution: width && height ? `${width}×${height}` : undefined,
        ptzSupported: service.ptz,
      } satisfies DiscoveredChannel;
    });
  }

  async getDeviceStatus(): Promise<DeviceStatusResult> {
    const started = Date.now();
    await this.getDeviceInformation();
    return { online: true, status: "ONLINE", latencyMs: Date.now() - started };
  }

  async getStreamInformation(channel: { channelId: number; streamId?: string | null }): Promise<StreamInformation> {
    const service = await this.getMediaService();
    const token = channel.streamId ?? String(channel.channelId);
    const parsed = await this.call(
      "GetStreamUri",
      `<trt:GetStreamUri>
        <trt:StreamSetup>
          <tt:Stream>RTP-Unicast</tt:Stream>
          <tt:Transport><tt:Protocol>RTSP</tt:Protocol></tt:Transport>
        </trt:StreamSetup>
        <trt:ProfileToken>${escapeXml(token)}</trt:ProfileToken>
      </trt:GetStreamUri>`,
      service.xaddr,
    );
    const uri = text(firstNode(parsed, "Envelope", "Body", "GetStreamUriResponse", "MediaUri", "Uri"));
    if (!uri) throw new ConnectorError("The device did not return a stream URI for this profile.", "PROTOCOL");
    return {
      channelId: channel.channelId,
      protocol: "RTSP",
      displayPath: safeDisplayUri(uri),
      gatewaySourceUrl: addCredentials(uri, this.credentials),
    };
  }

  async retrieveEvents(): Promise<NormalisedEvent[]> {
    throw new UnsupportedOperationError(
      "ONVIF event pull is not implemented for this WasMan release. Use ISAPI event push or the ISAPI alert stream.",
    );
  }

  async ptz(): Promise<void> {
    throw new UnsupportedOperationError("ONVIF PTZ control is not implemented for this WasMan release.");
  }

  async discoverDevices(): Promise<DiscoveredDevice[]> {
    return [];
  }
}

function escapeXml(value: string): string {
  return value.replace(/[<>&'"]/g, (char) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[char]!);
}

function safeDisplayUri(uri: string): string {
  try {
    const url = new URL(uri);
    return `${url.host}${url.pathname}`;
  } catch {
    return "RTSP stream";
  }
}

function addCredentials(uri: string, credentials: ConnectorCredentials): string {
  try {
    const url = new URL(uri);
    url.username = credentials.username;
    url.password = credentials.password;
    return url.toString();
  } catch {
    throw new ConnectorError("The device returned an invalid stream URI.", "PROTOCOL");
  }
}

export type OnvifDiscoveryResult = { devices: DiscoveredDevice[]; message: string };

/**
 * Standards-based WS-Discovery probe (UDP multicast 239.255.255.250:3702). This only works when the
 * WasMan server shares the device LAN, so it is gated by the same private-network policy.
 */
export async function discoverOnvifDevices(timeoutMs = 3000): Promise<OnvifDiscoveryResult> {
  if (!networkPolicy().allowPrivate) {
    throw new UnsafeDeviceAddressError(
      "ONVIF LAN discovery requires HIKVISION_ALLOW_PRIVATE_NETWORKS=true because it sends a multicast probe on the local network.",
    );
  }
  const probe = `<?xml version="1.0" encoding="UTF-8"?>
<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope"
  xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing"
  xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery"
  xmlns:dn="http://www.onvif.org/ver10/network/wsdl">
  <e:Header>
    <w:MessageID>uuid:${crypto.randomUUID()}</w:MessageID>
    <w:To e:mustUnderstand="true">urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>
    <w:Action e:mustUnderstand="true">http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action>
  </e:Header>
  <e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body>
</e:Envelope>`;

  const found = new Map<string, DiscoveredDevice>();
  const socket = dgram.createSocket({ type: "udp4", reuseAddr: true });

  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      try {
        socket.close();
      } catch {
        // already closed
      }
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);

    socket.on("error", () => {
      clearTimeout(timer);
      finish();
    });
    socket.on("message", (message) => {
      const body = message.toString("utf8");
      if (!/ProbeMatches|ProbeMatch/i.test(body)) return;
      try {
        const parsed = parseXml<Record<string, unknown>>(body);
        const matches = asArray(
          firstNode(parsed, "Envelope", "Body", "ProbeMatches", "ProbeMatch") ??
            firstNode(parsed, "Body", "ProbeMatches", "ProbeMatch"),
        );
        for (const match of matches) {
          const addresses = (text(firstNode(match, "XAddrs")) ?? "").split(/\s+/).filter(Boolean);
          for (const xaddr of addresses) {
            try {
              const url = new URL(xaddr);
              const key = `${url.hostname}:${url.port || 80}`;
              if (found.has(key)) continue;
              found.set(key, {
                host: url.hostname,
                port: Number(url.port) || (url.protocol === "https:" ? 443 : 80),
                xaddr,
                name: text(firstNode(match, "Scopes"))?.split(/\s+/).pop(),
                manufacturer: "ONVIF",
              });
            } catch {
              // Ignore malformed addresses.
            }
          }
        }
      } catch {
        // Ignore malformed probe matches.
      }
    });
    socket.bind(() => {
      try {
        socket.setBroadcast(true);
        socket.send(probe, 3702, "239.255.255.250", (error) => {
          if (error) {
            clearTimeout(timer);
            finish();
          }
        });
      } catch {
        clearTimeout(timer);
        finish();
      }
    });
  });

  return {
    devices: [...found.values()],
    message:
      found.size > 0
        ? `Found ${found.size} ONVIF device${found.size === 1 ? "" : "s"} on the local network.`
        : "No ONVIF devices answered the WS-Discovery probe. Some cameras have ONVIF or discovery disabled.",
  };
}
