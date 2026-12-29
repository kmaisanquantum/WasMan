import crypto from "node:crypto";
import http from "node:http";
import https from "node:https";
import { URL } from "node:url";
import { ConnectorError } from "./errors";

export type HttpRequestOptions = {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  verifyTls?: boolean;
  maxBytes?: number;
  /** Resolve with whatever has arrived after this many ms (used for ISAPI alert streams). */
  collectUntilMs?: number;
};

export type HttpResponse = {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
};

export type HttpTransport = (options: HttpRequestOptions) => Promise<HttpResponse>;

const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;

function mapTransportError(error: unknown): ConnectorError {
  const code = (error as NodeJS.ErrnoException)?.code ?? "";
  const message = error instanceof Error ? error.message : "";
  if (/CERT_|SELF_SIGNED|UNABLE_TO_VERIFY/.test(code) || /certificate|self.signed/i.test(message)) {
    return new ConnectorError("The device TLS certificate could not be verified.", "TLS_ERROR");
  }
  if (code === "ECONNREFUSED") return new ConnectorError("The device refused the connection.", "UNREACHABLE");
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return new ConnectorError("The device hostname could not be resolved.", "UNREACHABLE");
  if (code === "EHOSTUNREACH" || code === "ENETUNREACH") return new ConnectorError("The device network is unreachable.", "UNREACHABLE");
  if ((error as NodeJS.ErrnoException)?.name === "AbortError" || /timeout/i.test(message)) {
    return new ConnectorError("The device did not respond before the timeout.", "UNREACHABLE");
  }
  return new ConnectorError("The device request failed.", "PROTOCOL");
}

/** Real HTTP transport with no redirect following, a hard timeout and a response-size cap. */
export const nodeTransport: HttpTransport = (options) =>
  new Promise<HttpResponse>((resolve, reject) => {
    let url: URL;
    try {
      url = new URL(options.url);
    } catch {
      reject(new ConnectorError("The device URL is invalid.", "CONFIGURATION"));
      return;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      reject(new ConnectorError("Only HTTP and HTTPS device connections are supported.", "CONFIGURATION"));
      return;
    }

    const body = options.body === undefined ? undefined : Buffer.from(options.body);
    const isHttps = url.protocol === "https:";
    const request = (isHttps ? https : http).request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: options.method ?? "GET",
        headers: {
          ...(options.headers ?? {}),
          ...(body ? { "Content-Length": String(body.length) } : {}),
        },
        timeout: options.timeoutMs ?? 8000,
        rejectUnauthorized: options.verifyTls ?? true,
        agent: false,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let settled = false;
        let collected = false;
        const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
        const finish = () => {
          if (settled) return;
          settled = true;
          resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) });
        };
        response.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > maxBytes) {
            response.destroy(new ConnectorError("The device response was larger than the allowed limit.", "PROTOCOL"));
            return;
          }
          chunks.push(chunk);
        });
        response.on("end", () => {
          collected = true;
          finish();
        });
        response.on("close", () => finish());
        response.on("error", (error) => {
          if (options.collectUntilMs && (settled || collected || chunks.length > 0)) {
            finish();
            return;
          }
          reject(mapTransportError(error));
        });
        if (options.collectUntilMs) {
          const timer = setTimeout(() => {
            finish();
            request.destroy();
          }, options.collectUntilMs);
          timer.unref?.();
        }
      },
    );

    request.on("timeout", () => {
      request.destroy(new ConnectorError("The device did not respond before the timeout.", "UNREACHABLE"));
    });
    request.on("error", (error) => reject(mapTransportError(error)));
    if (body) request.write(body);
    request.end();
  });

export type DigestChallenge = {
  realm: string;
  nonce: string;
  qop?: string;
  opaque?: string;
  algorithm?: string;
  stale?: boolean;
};

export function parseDigestChallenge(header: string | string[] | undefined): DigestChallenge | null {
  const raw = Array.isArray(header) ? header.join(", ") : header;
  if (!raw || !/^Digest\s/i.test(raw.trim())) return null;
  const body = raw.trim().replace(/^Digest\s+/i, "");
  const fields: Record<string, string> = {};
  const pattern = /([a-zA-Z0-9_-]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^,\s]+))/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(body))) {
    fields[match[1]!.toLowerCase()] = match[2] ?? match[3] ?? "";
  }
  if (!fields.realm || !fields.nonce) return null;
  return {
    realm: fields.realm,
    nonce: fields.nonce,
    qop: fields.qop,
    opaque: fields.opaque,
    algorithm: fields.algorithm,
    stale: fields.stale === "true",
  };
}

const DIGEST_ALGORITHMS: Record<string, "md5" | "sha256"> = {
  MD5: "md5",
  "MD5-SESS": "md5",
  SHA256: "sha256",
  "SHA-256": "sha256",
  "SHA-256-SESS": "sha256",
};

function hash(algo: "md5" | "sha256", value: string): string {
  return crypto.createHash(algo).update(value, "utf8").digest("hex");
}

export function buildDigestAuthorization(input: {
  username: string;
  password: string;
  method: string;
  uri: string;
  challenge: DigestChallenge;
  cnonce?: string;
  nc?: string;
}): string {
  const challenge = input.challenge;
  const algorithmName = (challenge.algorithm ?? "MD5").toUpperCase();
  const algo = DIGEST_ALGORITHMS[algorithmName];
  if (!algo) throw new ConnectorError("The device requested an unsupported digest algorithm.", "PROTOCOL");

  const qopOptions = (challenge.qop ?? "").split(",").map((value) => value.trim().toLowerCase()).filter(Boolean);
  const qop = qopOptions.includes("auth") ? "auth" : qopOptions[0];
  if (qop && qop !== "auth") {
    throw new ConnectorError("The device requested an unsupported digest quality-of-protection.", "PROTOCOL");
  }

  const cnonce = input.cnonce ?? crypto.randomBytes(8).toString("hex");
  const nc = input.nc ?? "00000001";
  let ha1 = hash(algo, `${input.username}:${challenge.realm}:${input.password}`);
  if (algorithmName.endsWith("-SESS")) ha1 = hash(algo, `${ha1}:${challenge.nonce}:${cnonce}`);
  const ha2 = hash(algo, `${input.method.toUpperCase()}:${input.uri}`);
  const response = qop
    ? hash(algo, `${ha1}:${challenge.nonce}:${nc}:${cnonce}:${qop}:${ha2}`)
    : hash(algo, `${ha1}:${challenge.nonce}:${ha2}`);

  const parts = [
    `username="${input.username}"`,
    `realm="${challenge.realm}"`,
    `nonce="${challenge.nonce}"`,
    `uri="${input.uri}"`,
    `response="${response}"`,
    `algorithm=${algorithmName}`,
  ];
  if (challenge.opaque) parts.push(`opaque="${challenge.opaque}"`);
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  return `Digest ${parts.join(", ")}`;
}

function safePath(path: string): string {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("://") || /[\r\n]/.test(path)) {
    throw new ConnectorError("The device request path is invalid.", "CONFIGURATION");
  }
  return path;
}

/** Minimal digest-auth HTTP client for device APIs (Hikvision ISAPI/ONVIF use it). */
export class HttpClient {
  private readonly base: URL;

  constructor(
    private readonly options: {
      baseUrl: string;
      username?: string;
      password?: string;
      timeoutMs?: number;
      verifyTls?: boolean;
      maxBytes?: number;
      transport?: HttpTransport;
    },
  ) {
    this.base = new URL(options.baseUrl);
    if (this.base.protocol !== "http:" && this.base.protocol !== "https:") {
      throw new ConnectorError("Only HTTP and HTTPS device connections are supported.", "CONFIGURATION");
    }
  }

  async request(
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: string | Buffer; maxBytes?: number; collectUntilMs?: number } = {},
  ): Promise<HttpResponse> {
    const safe = safePath(path);
    const transport = this.options.transport ?? nodeTransport;
    return transport({
      url: `${this.base.origin}${safe}`,
      method: init.method ?? "GET",
      headers: init.headers,
      body: init.body,
      timeoutMs: this.options.timeoutMs ?? 8000,
      verifyTls: this.options.verifyTls ?? true,
      maxBytes: init.maxBytes ?? this.options.maxBytes,
      collectUntilMs: init.collectUntilMs,
    });
  }

  async requestWithDigest(
    path: string,
    init: { method?: string; headers?: Record<string, string>; body?: string | Buffer; maxBytes?: number; collectUntilMs?: number } = {},
  ): Promise<HttpResponse> {
    const safe = safePath(path);
    const first = await this.request(safe, init);
    if (first.status !== 401) return first;

    const challenge = parseDigestChallenge(first.headers["www-authenticate"]);
    if (!challenge) {
      throw new ConnectorError("The device requested authentication but did not return a digest challenge.", "AUTH_FAILED");
    }
    if (!this.options.username) {
      throw new ConnectorError("Device credentials are not configured.", "AUTH_FAILED");
    }

    // Hikvision challenge is per-request; some devices advertise SHA-256 in addition to MD5.
    const authorization = buildDigestAuthorization({
      username: this.options.username,
      password: this.options.password ?? "",
      method: init.method ?? "GET",
      uri: safe,
      challenge,
    });
    const second = await this.request(safe, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: authorization },
    });
    if (second.status === 401) {
      throw new ConnectorError("The device rejected the username or password.", "AUTH_FAILED");
    }
    return second;
  }
}
