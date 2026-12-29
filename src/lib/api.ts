import { getActor, type Actor } from "./tenant";
import { AppError } from "./errors";
import type { PermissionKey } from "./permissions";

export function apiJson(data: unknown, status = 200): Response {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function apiError(message: string, status = 400, code?: string): Response {
  return apiJson({ error: { message, code: code ?? statusToCode(status) } }, status);
}

export function statusToCode(status: number): string {
  if (status === 401) return "UNAUTHENTICATED";
  if (status === 403) return "FORBIDDEN";
  if (status === 404) return "NOT_FOUND";
  if (status === 429) return "RATE_LIMITED";
  return "BAD_REQUEST";
}

export function apiErrorFrom(error: unknown): Response {
  if (error instanceof AppError) {
    const status =
      error.code === "FORBIDDEN"
        ? 403
        : error.code === "VALIDATION" || error.code === "UNSAFE_HOST"
          ? 400
          : error.code === "LIMIT"
            ? 409
            : error.code === "NOT_FOUND"
              ? 404
              : error.code === "CONFIGURATION"
                ? 503
                : 400;
    return apiError(error.message, status, error.code);
  }
  return apiError("The request could not be completed.", 500, "INTERNAL");
}

/**
 * API authentication/authorisation. `companyId` is always taken from the server-resolved actor.
 * Customer-portal users are rejected: the integration API is a workspace feature.
 */
export async function requireApiActor(permission?: PermissionKey): Promise<{ actor: Actor } | { response: Response }> {
  const actor = await getActor();
  if (!actor) return { response: apiError("Authentication required.", 401) };
  if (actor.isCustomerPortal) return { response: apiError("Workspace access required.", 403) };
  if (!actor.companyId) return { response: apiError("No company is associated with this account.", 403) };
  if (permission && !actor.permissions.includes(permission)) {
    return { response: apiError("You do not have permission to perform this action.", 403) };
  }
  return { actor };
}
