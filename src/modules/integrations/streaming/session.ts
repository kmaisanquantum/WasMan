import crypto from "node:crypto";
import { AppError } from "@/lib/errors";

const TOKEN_VERSION = 1;

export type StreamTokenPayload = {
  v: typeof TOKEN_VERSION;
  companyId: string;
  deviceId: string;
  channelId: number;
  mode: "live" | "playback";
  userId: string;
  exp: number;
};

function signingKey(): Buffer {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new AppError("Streaming sessions are unavailable: AUTH_SECRET is not configured.", "CONFIGURATION");
  return Buffer.from(
    crypto.hkdfSync("sha256", Buffer.from(secret, "utf8"), Buffer.from("wasman-stream", "utf8"), Buffer.from("hikvision-stream", "utf8"), 32),
  );
}

function sign(value: string): string {
  return crypto.createHmac("sha256", signingKey()).update(value).digest("base64url");
}

/** Short-lived, company/device/channel/user-bound streaming session token. */
export function createStreamToken(
  input: { companyId: string; deviceId: string; channelId: number; userId: string; mode?: "live" | "playback" },
  ttlSeconds = 300,
): { token: string; expiresAt: Date } {
  const expiresAt = new Date(Date.now() + Math.max(30, Math.min(900, ttlSeconds)) * 1000);
  const payload: StreamTokenPayload = {
    v: TOKEN_VERSION,
    companyId: input.companyId,
    deviceId: input.deviceId,
    channelId: input.channelId,
    mode: input.mode ?? "live",
    userId: input.userId,
    exp: Math.floor(expiresAt.getTime() / 1000),
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  return { token: `${encoded}.${sign(encoded)}`, expiresAt };
}

export function verifyStreamToken(token: string): StreamTokenPayload | null {
  const [encoded, signature] = token.split(".");
  if (!encoded || !signature) return null;
  const expected = sign(encoded);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as StreamTokenPayload;
    if (payload.v !== TOKEN_VERSION) return null;
    if (!payload.companyId || !payload.deviceId || !payload.channelId || !payload.userId) return null;
    if (payload.mode !== "live" && payload.mode !== "playback") return null;
    if (payload.exp * 1000 <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
