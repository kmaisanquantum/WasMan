import dns from "node:dns/promises";
import net from "node:net";
import { AppError } from "@/lib/errors";

/**
 * SSRF and private-network policy for device addresses.
 *
 * The WasMan server must be able to reach devices on a customer LAN, which is exactly the
 * capability an SSRF attack wants. The policy is therefore explicit:
 *  - loopback, link-local, metadata, multicast, unspecified and reserved ranges are always blocked;
 *  - RFC1918 / ULA / CGNAT addresses require HIKVISION_ALLOW_PRIVATE_NETWORKS=true or an allowlist;
 *  - public addresses require HIKVISION_ALLOW_PUBLIC_NETWORKS=true or an allowlist.
 * The check is applied when a device is registered and again before every outbound operation.
 */
export class UnsafeDeviceAddressError extends AppError {
  constructor(message: string) {
    super(message, "UNSAFE_HOST");
    this.name = "UnsafeDeviceAddressError";
  }
}

const ALWAYS_BLOCKED = new Set(["169.254.169.254", "100.100.100.200", "fd00:ec2::254", "255.255.255.255"]);

type IpKind = {
  loopback: boolean;
  private: boolean;
  linkLocal: boolean;
  multicast: boolean;
  unspecified: boolean;
  reserved: boolean;
  metadata: boolean;
};

function classifyIPv4(ip: string): IpKind {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return { loopback: false, private: false, linkLocal: false, multicast: false, unspecified: false, reserved: true, metadata: false };
  }
  const [a, b] = parts;
  return {
    loopback: a === 127,
    private:
      a === 10 ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)),
    linkLocal: a === 169 && b === 254,
    multicast: a >= 224 && a <= 239,
    unspecified: a === 0,
    reserved:
      (a === 192 && b === 0 && parts[2] === 0) ||
      (a === 192 && b === 0 && parts[2] === 2) ||
      (a === 198 && b === 51 && parts[2] === 100) ||
      (a === 203 && b === 0 && parts[2] === 113) ||
      a >= 240,
    metadata: ip === "169.254.169.254",
  };
}

function classifyIPv6(raw: string): IpKind {
  const ip = raw.toLowerCase();
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return classifyIPv4(mapped[1]!);
  // IPv4-mapped IPv6 can also be written as ::ffff:7f00:1; normalise it before classifying.
  const mappedHex = ip.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const high = parseInt(mappedHex[1]!, 16);
    const low = parseInt(mappedHex[2]!, 16);
    return classifyIPv4([high >> 8, high & 0xff, low >> 8, low & 0xff].join("."));
  }

  return {
    loopback: ip === "::1",
    private: /^f[cd]/.test(ip),
    linkLocal: /^fe[89ab]/.test(ip),
    multicast: /^ff/.test(ip),
    unspecified: ip === "::",
    reserved: /^2001:db8:/.test(ip) || /^fec/.test(ip),
    metadata: ALWAYS_BLOCKED.has(ip),
  };
}

export function classifyAddress(ip: string): IpKind {
  const family = net.isIP(ip);
  if (family === 4) return classifyIPv4(ip);
  if (family === 6) return classifyIPv6(ip);
  return { loopback: false, private: false, linkLocal: false, multicast: false, unspecified: false, reserved: true, metadata: false };
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
  return ((parts[0]! << 24) >>> 0) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!;
}

function inIpv4Cidr(ip: string, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw);
  if (!base || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const target = ipv4ToInt(ip);
  const network = ipv4ToInt(base);
  if (target === null || network === null) return false;
  if (bits === 0) return true;
  const mask = (0xffffffff << (32 - bits)) >>> 0;
  return (target & mask) === (network & mask);
}

function inIpv6Cidr(ip: string, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split("/");
  const bits = Number(bitsRaw);
  if (!base || !Number.isInteger(bits) || bits < 0 || bits > 128) return false;
  const expand = (value: string) => {
    const sections = value.split("::");
    const head = sections[0] ? sections[0].split(":") : [];
    const tail = sections[1] ? sections[1].split(":") : [];
    const missing = 8 - head.length - tail.length;
    return [...head, ...Array(Math.max(0, missing)).fill("0"), ...tail].map((part) => part.padStart(4, "0")).join("");
  };
  if (!ip.includes(":") || !base.includes(":")) return false;
  try {
    const left = expand(ip);
    const right = expand(base);
    const completeHex = Math.floor(bits / 4);
    return left.slice(0, completeHex * 4) === right.slice(0, completeHex * 4);
  } catch {
    return false;
  }
}

function inCidr(ip: string, cidr: string): boolean {
  return net.isIP(ip) === 4 ? inIpv4Cidr(ip, cidr) : inIpv6Cidr(ip, cidr);
}

function envList(name: string): string[] {
  return (process.env[name] ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

export type NetworkPolicy = {
  allowPrivate: boolean;
  allowPublic: boolean;
  allowedHosts: string[];
  blockedHosts: string[];
};

export function networkPolicy(): NetworkPolicy {
  return {
    allowPrivate: process.env.HIKVISION_ALLOW_PRIVATE_NETWORKS === "true",
    allowPublic: process.env.HIKVISION_ALLOW_PUBLIC_NETWORKS === "true",
    allowedHosts: envList("HIKVISION_ALLOWED_HOSTS"),
    blockedHosts: envList("HIKVISION_BLOCKED_HOSTS"),
  };
}

function allowlisted(host: string, ip: string, policy: NetworkPolicy): boolean {
  const hostname = host.toLowerCase();
  return policy.allowedHosts.some((entry) => {
    if (entry === hostname || entry === ip) return true;
    if (entry.includes("/")) return inCidr(ip, entry);
    return false;
  });
}

function blocked(host: string, ip: string, policy: NetworkPolicy): boolean {
  const hostname = host.toLowerCase();
  return policy.blockedHosts.some((entry) => entry === hostname || entry === ip || (entry.includes("/") && inCidr(ip, entry)));
}

async function resolveHost(host: string): Promise<string[]> {
  if (net.isIP(host)) return [host];
  try {
    const records = await dns.lookup(host, { all: true, verbatim: true });
    return records.map((record) => record.address);
  } catch {
    throw new UnsafeDeviceAddressError("The device hostname could not be resolved.");
  }
}

export async function resolveDeviceAddresses(host: string): Promise<string[]> {
  return resolveHost(host);
}

/**
 * Throws UnsafeDeviceAddressError when the host or any address it resolves to is not permitted.
 * Always re-checked before outbound requests to reduce DNS-rebinding risk.
 */
export async function assertDeviceHostAllowed(host: string): Promise<string[]> {
  const policy = networkPolicy();
  const hostname = host.trim().toLowerCase();
  if (!hostname) throw new UnsafeDeviceAddressError("Enter a device IP address or hostname.");
  if (hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw new UnsafeDeviceAddressError("Loopback and local hostnames are blocked by the device network policy.");
  }

  const addresses = await resolveHost(hostname);
  if (addresses.length === 0) throw new UnsafeDeviceAddressError("The device hostname could not be resolved.");

  for (const address of addresses) {
    if (ALWAYS_BLOCKED.has(address)) {
      throw new UnsafeDeviceAddressError("The device address is in a blocked cloud-metadata range.");
    }
    if (blocked(hostname, address, policy)) {
      throw new UnsafeDeviceAddressError("The device address is on the operator block list.");
    }
    const kind = classifyAddress(address);
    const excludedByBuiltInRules =
      kind.metadata ||
      kind.multicast ||
      kind.unspecified ||
      kind.reserved ||
      kind.linkLocal ||
      kind.loopback;

    if (excludedByBuiltInRules) {
      throw new UnsafeDeviceAddressError(
        "The device address is a loopback, link-local, multicast, metadata or reserved address and is always blocked.",
      );
    }

    if (kind.private && !policy.allowPrivate && !allowlisted(hostname, address, policy)) {
      throw new UnsafeDeviceAddressError(
        "Private-network device addresses require HIKVISION_ALLOW_PRIVATE_NETWORKS=true or an entry in HIKVISION_ALLOWED_HOSTS.",
      );
    }
    if (!kind.private && !policy.allowPublic && !allowlisted(hostname, address, policy)) {
      throw new UnsafeDeviceAddressError(
        "Public device addresses require HIKVISION_ALLOW_PUBLIC_NETWORKS=true or an entry in HIKVISION_ALLOWED_HOSTS.",
      );
    }
  }
  return addresses;
}

export function describeNetworkPolicy(): string[] {
  const policy = networkPolicy();
  return [
    policy.allowPrivate ? "Private (RFC1918/ULA) device ranges are permitted." : "Private device ranges are blocked unless allowlisted.",
    policy.allowPublic ? "Public device addresses are permitted." : "Public device addresses are blocked unless allowlisted.",
    policy.allowedHosts.length > 0 ? `Host allowlist configured (${policy.allowedHosts.length} entries).` : "No host allowlist configured.",
    "Loopback, link-local, multicast and cloud-metadata addresses are always blocked.",
  ];
}
