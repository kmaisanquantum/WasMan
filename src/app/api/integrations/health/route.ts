import crypto from "node:crypto";
import { apiError, apiJson } from "@/lib/api";
import { runScheduledHealthChecks } from "@/modules/integrations/monitoring";

export const dynamic = "force-dynamic";

function secretMatches(provided: string | null, expected: string): boolean {
  if (!provided) return false;
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

/**
 * Health-monitoring scheduler endpoint. Call every minute from Coolify's scheduled task (or any
 * cron) with `x-scheduler-secret: $SCHEDULER_SECRET`. Each device's own interval and the global
 * minimum interval are enforced, so calling more often does not create extra device traffic.
 */
export async function POST(request: Request) {
  const secret = process.env.SCHEDULER_SECRET;
  if (!secret) {
    return apiError("Scheduled health monitoring is not configured. Set SCHEDULER_SECRET.", 503, "SCHEDULER_NOT_CONFIGURED");
  }
  if (!secretMatches(request.headers.get("x-scheduler-secret"), secret)) {
    return apiError("Invalid scheduler secret.", 401, "SCHEDULER_UNAUTHORIZED");
  }
  const summary = await runScheduledHealthChecks(200);
  return apiJson({ ok: true, ...summary });
}

export async function GET() {
  return apiError("Use POST with the scheduler secret.", 405);
}
