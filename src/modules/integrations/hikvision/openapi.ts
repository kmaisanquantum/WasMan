import { ConnectorError, connectorErrorMessage } from "../core/errors";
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

/**
 * Hikvision OpenAPI (cloud / Hik-Connect partner platform) readiness.
 *
 * WasMan has Hikvision Technology Partner Portal membership, but the OpenAPI signing scheme,
 * base URL and endpoint catalogue are issued per partner application and are not published as a
 * generic public contract. This module therefore does not invent endpoints: it reports exactly
 * which configuration is missing and fails closed until an authorised integration is supplied.
 */
const ENV_KEYS = [
  "HIKVISION_OPENAPI_BASE_URL",
  "HIKVISION_OPENAPI_APP_KEY",
  "HIKVISION_OPENAPI_APP_SECRET",
] as const;

export type OpenApiReadiness = {
  configured: boolean;
  missing: string[];
  note: string;
};

export function openApiReadiness(): OpenApiReadiness {
  const missing = ENV_KEYS.filter((key) => !(process.env[key] ?? "").trim());
  return {
    configured: missing.length === 0,
    missing: [...missing],
    note:
      missing.length === 0
        ? "Partner credentials are present. The OpenAPI request signing and endpoint catalogue must still be supplied from the Hikvision partner documentation before this connector can be enabled in production."
        : "Requires Hikvision Technology Partner OpenAPI credentials (base URL, app key and app secret) and the partner endpoint catalogue.",
  };
}

export class OpenApiConnector implements IntegrationConnector {
  readonly providerKey = "hikvision";
  readonly method = "OPENAPI" as const;

  constructor(private readonly target: ConnectorTarget) {}

  private unavailable(): never {
    const readiness = openApiReadiness();
    throw new ConnectorError(
      readiness.configured
        ? "Hikvision OpenAPI is not enabled: the partner endpoint catalogue has not been integrated. Use ISAPI or ONVIF."
        : `Hikvision OpenAPI is not configured. Missing: ${readiness.missing.join(", ")}.`,
      "UNSUPPORTED",
    );
  }

  async connect(): Promise<void> {
    this.unavailable();
  }
  async disconnect(): Promise<void> {
    return;
  }
  async testConnection(): Promise<ConnectionTestResult> {
    const readiness = openApiReadiness();
    return {
      ok: false,
      state: "UNSUPPORTED",
      message: readiness.note,
      latencyMs: 0,
      checkedAt: new Date().toISOString(),
    };
  }
  async discoverDevices(): Promise<DiscoveredDevice[]> {
    this.unavailable();
  }
  async getDeviceInformation(): Promise<DeviceInformation> {
    this.unavailable();
  }
  async getChannels(): Promise<DiscoveredChannel[]> {
    this.unavailable();
  }
  async getDeviceStatus(): Promise<DeviceStatusResult> {
    this.unavailable();
  }
  async getStreamInformation(): Promise<StreamInformation> {
    this.unavailable();
  }
  async retrieveEvents(): Promise<NormalisedEvent[]> {
    this.unavailable();
  }
  async ptz(): Promise<void> {
    this.unavailable();
  }
}

export type SdkStatus = {
  available: boolean;
  licensed: boolean;
  note: string;
};

/**
 * Hikvision Device Network SDK is only obtainable through the Technology Partner Portal and its
 * redistribution/licensing terms must be confirmed before it can be shipped in a container image.
 * No SDK binary is bundled and no JNI/FFI binding is pretended here.
 */
export function sdkStatus(): SdkStatus {
  return {
    available: false,
    licensed: false,
    note:
      "Not integrated. The Hikvision Device Network SDK is not bundled: SDK availability, redistribution rights and licensing must be confirmed through the Hikvision Technology Partner Portal, and a supported Linux build must be obtained before implementation.",
  };
}

export function openApiUserMessage(error: unknown): string {
  return connectorErrorMessage(error);
}
