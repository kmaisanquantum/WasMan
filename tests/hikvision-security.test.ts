import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  decryptSecret,
  encryptSecret,
  encryptionConfigured,
  hashSecret,
  safeEqual,
} from "@/modules/integrations/security/credentials";
import { assertDeviceHostAllowed, classifyAddress, describeNetworkPolicy } from "@/modules/integrations/security/network-policy";
import { connectorErrorMessage } from "@/modules/integrations/core/errors";
import { gatewayPathFor, mediaGatewayConfig, publicMediaGatewayConfig } from "@/modules/integrations/core/media-gateway";
import { createStreamToken, verifyStreamToken } from "@/modules/integrations/streaming/session";
import { deviceSchema, isHostFormatValid } from "@/lib/validation";

const env = { ...process.env };

beforeEach(() => {
  process.env.DEVICE_CREDENTIALS_KEY = crypto.randomBytes(32).toString("base64");
  process.env.HIKVISION_ALLOW_PRIVATE_NETWORKS = "false";
  process.env.HIKVISION_ALLOW_PUBLIC_NETWORKS = "false";
  delete process.env.HIKVISION_ALLOWED_HOSTS;
  delete process.env.HIKVISION_BLOCKED_HOSTS;
});

const KEYS = [
  "DEVICE_CREDENTIALS_KEY",
  "HIKVISION_ALLOW_PRIVATE_NETWORKS",
  "HIKVISION_ALLOW_PUBLIC_NETWORKS",
  "HIKVISION_ALLOWED_HOSTS",
  "HIKVISION_BLOCKED_HOSTS",
  "HIKVISION_MEDIA_GATEWAY_API_URL",
  "HIKVISION_MEDIA_GATEWAY_HLS_URL",
  "HIKVISION_MEDIA_GATEWAY_PATH_PREFIX",
];

afterEach(() => {
  for (const key of KEYS) {
    if (env[key] === undefined) delete process.env[key];
    else process.env[key] = env[key];
  }
  vi.useRealTimers();
});

describe("credential encryption", () => {
  it("round-trips credentials without storing plaintext", () => {
    const credentials = { username: "admin", password: "S3cret-device-password!" };
    const encrypted = encryptSecret(credentials);
    expect(encryptionConfigured()).toBe(true);
    expect(encrypted.ciphertext).not.toContain("admin");
    expect(JSON.stringify(encrypted)).not.toContain("S3cret");
    expect(decryptSecret(encrypted)).toEqual(credentials);
  });

  it("binds ciphertext to a device context", () => {
    const encrypted = encryptSecret({ username: "admin", password: "secret" }, "device-a");
    expect(decryptSecret(encrypted, "device-a")).toEqual({ username: "admin", password: "secret" });
    expect(() => decryptSecret(encrypted, "device-b")).toThrow(/could not be decrypted/i);
  });

  it("rejects tampered ciphertext or auth tag", () => {
    const encrypted = encryptSecret({ username: "admin", password: "secret" });
    const tampered = {
      ...encrypted,
      authTag: Buffer.from("tampered-auth-tag-value").toString("base64"),
    };
    expect(() => decryptSecret(tampered)).toThrow(/could not be decrypted/i);
  });

  it("fails closed when the key is not configured", () => {
    delete process.env.DEVICE_CREDENTIALS_KEY;
    expect(encryptionConfigured()).toBe(false);
    expect(() => encryptSecret({ username: "admin", password: "secret" })).toThrow(/not configured/i);
  });

  it("hashes event tokens and compares them in constant time", () => {
    const token = "abc123";
    const hash = hashSecret(token);
    expect(hash).toHaveLength(64);
    expect(hash).not.toContain(token);
    expect(safeEqual(hashSecret(token), hash)).toBe(true);
    expect(safeEqual(hashSecret("other"), hash)).toBe(false);
    expect(safeEqual("short", hash)).toBe(false);
  });
});

describe("device network policy (SSRF)", () => {
  it("always blocks loopback, link-local and cloud metadata addresses", async () => {
    await expect(assertDeviceHostAllowed("127.0.0.1")).rejects.toThrow(/loopback/i);
    await expect(assertDeviceHostAllowed("localhost")).rejects.toThrow(/loopback/i);
    await expect(assertDeviceHostAllowed("::1")).rejects.toThrow(/loopback/i);
    await expect(assertDeviceHostAllowed("169.254.169.254")).rejects.toThrow(/metadata/i);
    await expect(assertDeviceHostAllowed("fe80::1")).rejects.toThrow(/always blocked/i);
    await expect(assertDeviceHostAllowed("0.0.0.0")).rejects.toThrow(/always blocked/i);
    await expect(assertDeviceHostAllowed("::ffff:7f00:1")).rejects.toThrow(/loopback/i);
    await expect(assertDeviceHostAllowed("::ffff:a9fe:a9fe")).rejects.toThrow(/metadata/i);
    await expect(assertDeviceHostAllowed("fec0::1")).rejects.toThrow(/always blocked/i);
  });

  it("denies private and public addresses unless configured or allowlisted", async () => {
    await expect(assertDeviceHostAllowed("192.168.1.64")).rejects.toThrow(/private-network/i);
    await expect(assertDeviceHostAllowed("10.0.0.5")).rejects.toThrow(/private-network/i);
    await expect(assertDeviceHostAllowed("100.64.1.1")).rejects.toThrow(/private-network/i);
    await expect(assertDeviceHostAllowed("8.8.8.8")).rejects.toThrow(/public device/i);

    process.env.HIKVISION_ALLOW_PRIVATE_NETWORKS = "true";
    await expect(assertDeviceHostAllowed("10.0.0.5")).resolves.toEqual(["10.0.0.5"]);

    process.env.HIKVISION_ALLOW_PUBLIC_NETWORKS = "true";
    await expect(assertDeviceHostAllowed("8.8.8.8")).resolves.toEqual(["8.8.8.8"]);
  });

  it("supports a CIDR allowlist without opening other private ranges", async () => {
    process.env.HIKVISION_ALLOWED_HOSTS = "10.1.0.0/16";
    await expect(assertDeviceHostAllowed("10.1.2.3")).resolves.toEqual(["10.1.2.3"]);
    await expect(assertDeviceHostAllowed("10.2.0.1")).rejects.toThrow(/private-network/i);
  });

  it("honours the operator block list and never allows loopback even when private networks are enabled", async () => {
    process.env.HIKVISION_BLOCKED_HOSTS = "10.9.9.9";
    process.env.HIKVISION_ALLOW_PRIVATE_NETWORKS = "true";
    await expect(assertDeviceHostAllowed("10.9.9.9")).rejects.toThrow(/block list/i);
    await expect(assertDeviceHostAllowed("127.0.0.1")).rejects.toThrow(/loopback/i);
  });

  it("classifies addresses and describes the policy", () => {
    expect(classifyAddress("10.1.1.1").private).toBe(true);
    expect(classifyAddress("172.16.0.1").private).toBe(true);
    expect(classifyAddress("172.32.0.1").private).toBe(false);
    expect(classifyAddress("192.168.1.1").private).toBe(true);
    expect(classifyAddress("8.8.8.8").private).toBe(false);
    expect(describeNetworkPolicy().join(" ")).toMatch(/loopback/i);
  });
});

describe("stream session tokens", () => {
  const session = {
    companyId: "11111111-1111-4111-8111-111111111111",
    deviceId: "22222222-2222-4222-8222-222222222222",
    channelId: 101,
    userId: "33333333-3333-4333-8333-333333333333",
  };

  it("creates and verifies a signed session token", () => {
    const { token } = createStreamToken(session);
    const payload = verifyStreamToken(token);
    expect(payload).toMatchObject({ ...session, mode: "live" });
  });

  it("rejects tampered and malformed tokens", () => {
    const { token } = createStreamToken({ ...session, mode: "playback" });
    expect(verifyStreamToken(token)).toMatchObject({ mode: "playback" });
    const [payload, signature] = token.split(".");
    expect(verifyStreamToken(`${payload}.${signature!.slice(0, -1)}x`)).toBeNull();
    expect(verifyStreamToken("not-a-token")).toBeNull();
    expect(verifyStreamToken("")).toBeNull();
  });

  it("expires sessions", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const { token } = createStreamToken(session, 30);
    expect(verifyStreamToken(token)).not.toBeNull();
    vi.setSystemTime(new Date("2026-01-01T00:01:00Z"));
    expect(verifyStreamToken(token)).toBeNull();
  });
});

describe("media gateway configuration", () => {
  it("derives namespaced live and playback paths", () => {
    process.env.HIKVISION_MEDIA_GATEWAY_API_URL = "http://mediamtx:9997";
    process.env.HIKVISION_MEDIA_GATEWAY_HLS_URL = "http://mediamtx:8888";
    process.env.HIKVISION_MEDIA_GATEWAY_PATH_PREFIX = "wasman";
    expect(mediaGatewayConfig().configured).toBe(true);
    const deviceId = "22222222-2222-4222-8222-222222222222";
    expect(gatewayPathFor(deviceId, 1)).toBe("wasman_222222222222_1");
    expect(gatewayPathFor(deviceId, 1, "playback")).toBe("wasman_222222222222_1_pb");
  });

  it("reports missing gateway configuration", () => {
    delete process.env.HIKVISION_MEDIA_GATEWAY_API_URL;
    delete process.env.HIKVISION_MEDIA_GATEWAY_HLS_URL;
    const config = mediaGatewayConfig();
    expect(config.configured).toBe(false);
    expect(config.missing).toEqual(["HIKVISION_MEDIA_GATEWAY_API_URL", "HIKVISION_MEDIA_GATEWAY_HLS_URL"]);
  });

  it("does not expose gateway URLs in the public configuration", () => {
    process.env.HIKVISION_MEDIA_GATEWAY_API_URL = "http://10.0.0.10:9997";
    process.env.HIKVISION_MEDIA_GATEWAY_HLS_URL = "http://10.0.0.10:8888";
    const config = publicMediaGatewayConfig();
    expect(config).toEqual({ configured: true, pathPrefix: "wasman", missing: [] });
    expect(JSON.stringify(config)).not.toContain("10.0.0.10");
  });
});

describe("safe error messages", () => {
  it("does not return raw error text that could contain a secret-bearing URL", () => {
    const message = connectorErrorMessage(new Error("request failed for https://admin:secret@10.0.0.5"));
    expect(message).toBe("The device request failed.");
    expect(message).not.toContain("secret");
  });

  it("keeps authored connector errors actionable", () => {
    expect(connectorErrorMessage(new Error("connect ECONNREFUSED 10.0.0.5"))).toBe("The device refused the connection.");
  });
});

describe("device input validation", () => {
  const base = {
    name: "Gate camera",
    manufacturer: "Hikvision",
    host: "192.168.1.64",
    port: "80",
    connectionMethod: "ISAPI",
    category: "IP_CAMERA",
    useTls: "true",
    verifyTls: "true",
    pollingIntervalSeconds: "300",
    timeoutMs: "8000",
    maxRetries: "1",
  };

  it("accepts hostnames and IP literals only", () => {
    expect(isHostFormatValid("192.168.1.64")).toBe(true);
    expect(isHostFormatValid("camera.local")).toBe(true);
    expect(isHostFormatValid("2001:db8::1")).toBe(true);
    expect(isHostFormatValid("http://192.168.1.64")).toBe(false);
    expect(isHostFormatValid("192.168.1.64/path")).toBe(false);
    expect(isHostFormatValid("user@192.168.1.64")).toBe(false);
    expect(isHostFormatValid("bad host")).toBe(false);
  });

  it("rejects invalid ports and connection methods", () => {
    const parsed = deviceSchema.safeParse(base);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.useTls).toBe(true);
      expect(parsed.data.pollingIntervalSeconds).toBe(300);
    }
    expect(deviceSchema.safeParse({ ...base, host: "http://10.0.0.1" }).success).toBe(false);
    expect(deviceSchema.safeParse({ ...base, port: "0" }).success).toBe(false);
    expect(deviceSchema.safeParse({ ...base, port: "70000" }).success).toBe(false);
    expect(deviceSchema.safeParse({ ...base, connectionMethod: "TELNET" }).success).toBe(false);
    expect(deviceSchema.safeParse({ ...base, pollingIntervalSeconds: "10" }).success).toBe(false);
  });
});
