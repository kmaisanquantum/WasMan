import crypto from "node:crypto";
import { AppError } from "@/lib/errors";

const ALGORITHM = "aes-256-gcm";
const KEY_ENV = "DEVICE_CREDENTIALS_KEY";
const AAD = Buffer.from("wasman:device-credentials:v1");
export const CURRENT_KEY_VERSION = 1;

function additionalData(context?: string): Buffer {
  return context ? Buffer.concat([AAD, Buffer.from(`:${context}`, "utf8")]) : AAD;
}

export type EncryptedSecret = {
  ciphertext: string;
  iv: string;
  authTag: string;
  keyVersion: number;
};

function decodeKey(raw: string): Buffer | null {
  const value = raw.trim();
  if (!value) return null;
  // Preferred form: 32 random bytes, base64 (openssl rand -base64 32).
  if (/^[A-Za-z0-9+/=]{40,}$/.test(value)) {
    const buffer = Buffer.from(value, "base64");
    if (buffer.length === 32) return buffer;
  }
  if (/^[0-9a-fA-F]{64}$/.test(value)) return Buffer.from(value, "hex");
  return null;
}

export function encryptionConfigured(): boolean {
  return decodeKey(process.env[KEY_ENV] ?? "") !== null;
}

function getKey(): Buffer {
  const key = decodeKey(process.env[KEY_ENV] ?? "");
  if (!key) {
    throw new AppError(
      "Device credential encryption is not configured. Set DEVICE_CREDENTIALS_KEY to 32 random bytes (base64) on the server before adding devices.",
      "ENCRYPTION_NOT_CONFIGURED",
    );
  }
  return key;
}

export function encryptSecret(payload: unknown, context?: string): EncryptedSecret {
  const key = getKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  cipher.setAAD(additionalData(context));
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return {
    ciphertext: ciphertext.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    keyVersion: CURRENT_KEY_VERSION,
  };
}

export function decryptSecret<T = unknown>(
  secret: {
    ciphertext: string;
    iv: string;
    authTag: string;
    keyVersion?: number;
  },
  context?: string,
): T {
  if ((secret.keyVersion ?? CURRENT_KEY_VERSION) !== CURRENT_KEY_VERSION) {
    throw new AppError("The stored credential was encrypted with an unsupported key version.", "ENCRYPTION_VERSION");
  }
  const key = getKey();
  try {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(secret.iv, "base64"));
    decipher.setAAD(additionalData(context));
    decipher.setAuthTag(Buffer.from(secret.authTag, "base64"));
    const plaintext = Buffer.concat([decipher.update(Buffer.from(secret.ciphertext, "base64")), decipher.final()]);
    return JSON.parse(plaintext.toString("utf8")) as T;
  } catch {
    throw new AppError(
      "Stored device credentials could not be decrypted. The encryption key may have changed; re-enter the device password.",
      "ENCRYPTION_FAILED",
    );
  }
}

export function hashSecret(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export function generateSecretToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}
