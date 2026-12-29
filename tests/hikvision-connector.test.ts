import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDigestAuthorization, parseDigestChallenge, type HttpTransport } from "@/modules/integrations/core/http-client";
import type { ConnectorTarget } from "@/modules/integrations/core/types";
import { IsapiClient } from "@/modules/integrations/hikvision/isapi";
import { OnvifClient } from "@/modules/integrations/hikvision/onvif";
import { DemoHikvisionConnector } from "@/modules/integrations/hikvision/demo";
import { openApiReadiness, sdkStatus } from "@/modules/integrations/hikvision/openapi";
import { parseHikvisionAlertXml, parseHikvisionPushPayload } from "@/modules/integrations/hikvision/events";

const target: ConnectorTarget = {
  deviceId: "11111111-1111-4111-8111-111111111111",
  host: "192.168.1.64",
  port: 80,
  connectionMethod: "ISAPI",
  timeoutMs: 1000,
  useTls: false,
  verifyTls: false,
  isDemo: false,
};

const challenge = 'Digest realm="IP Camera", qop="auth", nonce="abcdef0123456789", opaque="opaque-value"';

function body(text: string, status = 200, headers: Record<string, string> = {}) {
  return { status, headers, body: Buffer.from(text) };
}

function fakeHikvisionTransport(options: { alwaysUnauthorized?: boolean; offlineChannels?: boolean } = {}): HttpTransport {
  let requests = 0;
  return async (request) => {
    requests += 1;
    if (!request.headers?.Authorization) {
      return body("", 401, { "www-authenticate": challenge });
    }
    if (options.alwaysUnauthorized) return body("", 401);
    const path = new URL(request.url).pathname;
    if (path === "/ISAPI/System/deviceInfo") {
      return body(
        `<DeviceInfo><deviceName>Front Gate</deviceName><deviceID>SERIAL-1</deviceID><model>DS-2CD2143G2-I</model><firmwareVersion>V5.7.3</firmwareVersion><deviceType>IPCamera</deviceType></DeviceInfo>`,
      );
    }
    if (path === "/ISAPI/System/capabilities") {
      return body("<DeviceCapabilities><SysCap><isSupportPTZ>true</isSupportPTZ></SysCap></DeviceCapabilities>");
    }
    if (path === "/ISAPI/ContentMgmt/InputProxy/channels") {
      return body(`<InputProxyChannelList><InputProxyChannel><id>1</id><name>Camera 01</name><sourceInputPortDescriptor><ipAddress>192.168.1.11</ipAddress></sourceInputPortDescriptor></InputProxyChannel></InputProxyChannelList>`);
    }
    if (path === "/ISAPI/System/status") {
      return body("<DeviceStatus><currentDeviceTime>2026-01-01T00:00:00+08:00</currentDeviceTime></DeviceStatus>");
    }
    if (path === "/ISAPI/ContentMgmt/InputProxy/channels/status") {
      return body(`<InputProxyChannelStatusList><InputProxyChannelStatus><id>1</id><online>${options.offlineChannels ? "false" : "true"}</online></InputProxyChannelStatus></InputProxyChannelStatusList>`);
    }
    if (path === "/ISAPI/System/Video/inputs/channels") {
      return body("<VideoInputChannelList><VideoInputChannel><id>1</id><name>Camera 01</name></VideoInputChannel></VideoInputChannelList>");
    }
    if (path === "/ISAPI/Streaming/channels") {
      return body("<StreamingChannelList><StreamingChannel><id>101</id><Video><videoResolutionWidth>1920</videoResolutionWidth><videoResolutionHeight>1080</videoResolutionHeight></Video></StreamingChannel></StreamingChannelList>");
    }
    if (path === "/ISAPI/Event/notification/alertStream") {
      return body(
        `<EventNotificationAlert><eventType>VMD</eventType><eventState>active</eventState><channelID>1</channelID><dateTime>2026-01-01T00:00:00Z</dateTime><eventDescription>Motion</eventDescription></EventNotificationAlert>`,
      );
    }
    return body("", 404);
  };
}

describe("digest authentication", () => {
  it("matches the RFC 2617 example response", () => {
    const header = buildDigestAuthorization({
      username: "Mufasa",
      password: "Circle Of Life",
      method: "GET",
      uri: "/dir/index.html",
      challenge: {
        realm: "testrealm@host.com",
        nonce: "dcd98b7102dd2f0e8b11d0f600bfb0c093",
        qop: "auth",
        opaque: "5ccc069c403ebaf9f0171e9517f40e41",
        algorithm: "MD5",
      },
      cnonce: "0a4f113b",
      nc: "00000001",
    });
    expect(header).toContain('response="6629fae49393a05397450978507c4ef1"');
    expect(header).toContain('qop=auth');
  });

  it("parses a Hikvision digest challenge", () => {
    const parsed = parseDigestChallenge(challenge);
    expect(parsed).toEqual({
      realm: "IP Camera",
      nonce: "abcdef0123456789",
      qop: "auth",
      opaque: "opaque-value",
      algorithm: undefined,
      stale: false,
    });
    expect(parseDigestChallenge("Basic realm=x")).toBeNull();
  });
});

describe("ISAPI client", () => {
  it("authenticates, reads device information and discovers channels", async () => {
    const client = new IsapiClient(target, { username: "admin", password: "secret" }, fakeHikvisionTransport());
    const result = await client.testConnection();
    expect(result.ok).toBe(true);
    expect(result.state).toBe("CONNECTED");
    expect(result.device?.model).toBe("DS-2CD2143G2-I");
    expect(result.device?.serialNumber).toBe("SERIAL-1");
    expect(result.channelCount).toBe(1);

    const channels = await client.getChannels();
    expect(channels[0]).toMatchObject({ channelId: 1, streamId: "101", name: "Camera 01", source: "192.168.1.11" });
  });

  it("reports authentication failures without leaking credentials", async () => {
    const client = new IsapiClient(target, { username: "admin", password: "wrong-password" }, fakeHikvisionTransport({ alwaysUnauthorized: true }));
    const result = await client.testConnection();
    expect(result.ok).toBe(false);
    expect(result.state).toBe("AUTH_FAILED");
    expect(result.message).not.toContain("wrong-password");
  });

  it("reports channel warnings and offline channels", async () => {
    const client = new IsapiClient(target, { username: "admin", password: "secret" }, fakeHikvisionTransport({ offlineChannels: true }));
    const status = await client.getDeviceStatus();
    expect(status.online).toBe(true);
    expect(status.status).toBe("WARNING");
    expect(status.channelStatus).toEqual([{ channelId: 1, online: false }]);
  });

  it("builds a credential-bearing gateway URL but a clean display path", async () => {
    const client = new IsapiClient(target, { username: "admin", password: "p@ss word" }, fakeHikvisionTransport());
    const stream = await client.getStreamInformation({ channelId: 1, streamId: "101" });
    expect(stream.displayPath).toBe("/Streaming/Channels/101");
    expect(stream.gatewaySourceUrl).toContain("rtsp://admin:p%40ss%20word@192.168.1.64:554/Streaming/Channels/101");
  });

  it("retrieves and normalises alert stream events", async () => {
    const client = new IsapiClient(target, { username: "admin", password: "secret" }, fakeHikvisionTransport());
    const events = await client.retrieveEvents(new Date("2025-01-01T00:00:00Z"), 250);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ category: "MOTION", severity: "LOW", channelNumber: 1 });
  });
});

describe("ONVIF client", () => {
  it("authenticates with WS-Security, reads profiles and returns a stream URI", async () => {
    const seenBodies: string[] = [];
    const transport: HttpTransport = async (request) => {
      seenBodies.push(String(request.body ?? ""));
      const soap = (payload: string) => body(`<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body>${payload}</s:Body></s:Envelope>`);
      if (String(request.body).includes("GetDeviceInformation")) {
        return soap("<GetDeviceInformationResponse><Manufacturer>Hikvision</Manufacturer><Model>DS-2DE</Model><FirmwareVersion>V5</FirmwareVersion><SerialNumber>ONVIF-1</SerialNumber><HardwareId>HW</HardwareId></GetDeviceInformationResponse>");
      }
      if (String(request.body).includes("GetCapabilities")) {
        return soap("<GetCapabilitiesResponse><Capabilities><Media><XAddr>http://192.168.1.64/onvif/media_service</XAddr></Media><PTZ><XAddr>http://192.168.1.64/onvif/ptz_service</XAddr></PTZ></Capabilities></GetCapabilitiesResponse>");
      }
      if (String(request.body).includes("GetProfiles")) {
        return soap("<GetProfilesResponse><Profiles><Profile token=\"profile_main\"><Name>Main stream</Name><VideoEncoderConfiguration><Resolution><Width>1920</Width><Height>1080</Height></Resolution></VideoEncoderConfiguration></Profile></Profiles></GetProfilesResponse>");
      }
      if (String(request.body).includes("GetStreamUri")) {
        return soap("<GetStreamUriResponse><MediaUri><Uri>rtsp://192.168.1.64:554/Streaming/Channels/101</Uri></MediaUri></GetStreamUriResponse>");
      }
      return body("", 404);
    };
    const client = new OnvifClient({ ...target, connectionMethod: "ONVIF" }, { username: "admin", password: "secret" }, transport);
    const result = await client.testConnection();
    expect(result.ok).toBe(true);
    expect(result.channelCount).toBe(1);
    expect(seenBodies.some((entry) => entry.includes("UsernameToken"))).toBe(true);
    const channels = await client.getChannels();
    expect(channels[0]).toMatchObject({ streamId: "profile_main", resolution: "1920×1080", ptzSupported: true });
    const stream = await client.getStreamInformation({ channelId: 1, streamId: "profile_main" });
    expect(stream.displayPath).toBe("192.168.1.64:554/Streaming/Channels/101");
    expect(stream.gatewaySourceUrl).toContain("admin:secret@192.168.1.64");
  });

  it("reports unsupported event pull honestly", async () => {
    const client = new OnvifClient({ ...target, connectionMethod: "ONVIF" }, { username: "admin", password: "secret" });
    await expect(client.retrieveEvents()).rejects.toThrow(/not implemented/i);
  });
});

describe("simulation and unimplemented methods", () => {
  it("never pretends simulation offers live video", async () => {
    const connector = new DemoHikvisionConnector({ ...target, connectionMethod: "DEMO", isDemo: true });
    const result = await connector.testConnection();
    expect(result.ok).toBe(true);
    expect(result.message).toMatch(/simulation/i);
    expect((await connector.getChannels()).length).toBeGreaterThan(0);
    await expect(connector.getStreamInformation({ channelId: 1 })).rejects.toThrow(/does not provide live video/i);
    await expect(connector.ptz(1, "LEFT", 4)).rejects.toThrow(/simulation/i);
  });

  it("gates OpenAPI and SDK capabilities instead of inventing endpoints", async () => {
    const previous = {
      base: process.env.HIKVISION_OPENAPI_BASE_URL,
      key: process.env.HIKVISION_OPENAPI_APP_KEY,
      secret: process.env.HIKVISION_OPENAPI_APP_SECRET,
    };
    delete process.env.HIKVISION_OPENAPI_BASE_URL;
    delete process.env.HIKVISION_OPENAPI_APP_KEY;
    delete process.env.HIKVISION_OPENAPI_APP_SECRET;
    const readiness = openApiReadiness();
    expect(readiness.configured).toBe(false);
    expect(readiness.missing).toEqual([
      "HIKVISION_OPENAPI_BASE_URL",
      "HIKVISION_OPENAPI_APP_KEY",
      "HIKVISION_OPENAPI_APP_SECRET",
    ]);
    expect(sdkStatus().available).toBe(false);
    if (previous.base === undefined) delete process.env.HIKVISION_OPENAPI_BASE_URL;
    else process.env.HIKVISION_OPENAPI_BASE_URL = previous.base;
    if (previous.key === undefined) delete process.env.HIKVISION_OPENAPI_APP_KEY;
    else process.env.HIKVISION_OPENAPI_APP_KEY = previous.key;
    if (previous.secret === undefined) delete process.env.HIKVISION_OPENAPI_APP_SECRET;
    else process.env.HIKVISION_OPENAPI_APP_SECRET = previous.secret;
  });
});

describe("event parsing", () => {
  it("maps Hikvision alarm XML and ignores inactive events", () => {
    const xml = `<EventNotificationAlert><eventType>linedetection</eventType><eventState>active</eventState><channelID>2</channelID><dateTime>2026-01-02T03:04:05Z</dateTime><eventDescription>Line 1</eventDescription></EventNotificationAlert>
      <EventNotificationAlert><eventType>VMD</eventType><eventState>inactive</eventState><channelID>1</channelID><dateTime>2026-01-02T03:04:06Z</dateTime></EventNotificationAlert>`;
    const events = parseHikvisionAlertXml(xml);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ category: "LINE_CROSSING", severity: "MEDIUM", channelNumber: 2, title: "Line crossing" });
  });

  it("accepts the JSON push form and rejects an empty body", () => {
    const events = parseHikvisionPushPayload(
      JSON.stringify({ eventType: "tamperdetection", occurredAt: "2026-01-02T03:04:05Z", channel: 1, severity: "critical" }),
      "application/json",
    );
    expect(events[0]).toMatchObject({ category: "TAMPERING", severity: "CRITICAL" });
    expect(parseHikvisionPushPayload("", "application/json")).toEqual([]);
  });
});
