// Catalogue-level adapter interface for connectivity options. It is separate from the device
// connector interface in ./core/types.ts, which Hikvision implements. Catalogue entries without a
// real connector use the stubs in ./stubs.ts and can never report CONNECTED.

export type IntegrationConnectionStatus = "NOT_CONFIGURED" | "CONFIGURED" | "CONNECTED" | "ERROR";

export type IntegrationCheckResult = {
  status: IntegrationConnectionStatus;
  message: string;
  checkedAt: string;
};

export type IntegrationSettings = Record<string, unknown> | null | undefined;

export interface IntegrationAdapter {
  /** Stable key, matches Integration.key in the database. */
  readonly key: string;
  /** Human-readable name. */
  readonly name: string;
  /** True once a real implementation exists. Stubs return false. */
  readonly implemented: boolean;
  /** Attempts a live connection test. Stubs always return NOT_CONFIGURED. */
  testConnection(settings?: IntegrationSettings): Promise<IntegrationCheckResult>;
  /** Returns the current connection status. Stubs always return NOT_CONFIGURED. */
  getStatus(settings?: IntegrationSettings): Promise<IntegrationCheckResult>;
}

function notConfigured(adapterKey: string): IntegrationCheckResult {
  return {
    status: "NOT_CONFIGURED",
    message: `${adapterKey} is a placeholder integration and is not available in Phase 1.`,
    checkedAt: new Date().toISOString(),
  };
}

/** Base class for Phase 1 stub adapters: never reports CONNECTED. */
export abstract class StubAdapter implements IntegrationAdapter {
  abstract readonly key: string;
  abstract readonly name: string;
  readonly implemented = false;

  async testConnection(): Promise<IntegrationCheckResult> {
    return notConfigured(this.key);
  }

  async getStatus(): Promise<IntegrationCheckResult> {
    return notConfigured(this.key);
  }
}
