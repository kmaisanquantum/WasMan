import { AppError } from "@/lib/errors";

export class ConnectorError extends AppError {
  constructor(
    message: string,
    public readonly reason:
      | "UNREACHABLE"
      | "AUTH_FAILED"
      | "TLS_ERROR"
      | "UNSUPPORTED"
      | "CONFIGURATION"
      | "PROTOCOL"
      | "BLOCKED"
      | "RATE_LIMITED"
      | "NOT_FOUND" = "PROTOCOL",
  ) {
    super(message, reason === "AUTH_FAILED" ? "CONNECTOR_AUTH" : "CONNECTOR_ERROR");
    this.name = "ConnectorError";
  }
}

export class UnsupportedOperationError extends ConnectorError {
  constructor(message: string) {
    super(message, "UNSUPPORTED");
    this.name = "UnsupportedOperationError";
  }
}

export function isConnectorError(error: unknown): error is ConnectorError {
  return error instanceof ConnectorError;
}

/** A safe message that never contains credentials, URLs with userinfo or raw device payloads. */
export function connectorErrorMessage(error: unknown): string {
  if (error instanceof ConnectorError) return error.message;
  if (error instanceof AppError) return error.message;
  if (error instanceof Error) {
    if (/ENOTFOUND|EAI_AGAIN/.test(error.message)) return "The device hostname could not be resolved.";
    if (/ECONNREFUSED/.test(error.message)) return "The device refused the connection.";
    if (/ETIMEDOUT|timeout/i.test(error.message)) return "The device did not respond before the timeout.";
    if (/certificate|self.signed|CERT_/i.test(error.message)) {
      return "The device TLS certificate could not be verified. Check the certificate or disable TLS verification for this device if the device uses a self-signed certificate.";
    }
  }
  return "The device request failed.";
}
