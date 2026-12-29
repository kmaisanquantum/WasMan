import { apiError, apiJson, requireApiActor } from "@/lib/api";
import { hasModule } from "@/lib/subscription";
import { getHikvisionOverview } from "@/modules/integrations/overview";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireApiActor("devices:read");
  if ("response" in auth) return auth.response;
  if (!(await hasModule(auth.actor.companyId!, "integrations"))) {
    return apiError("The integrations module is not included in the current plan.", 403, "MODULE_NOT_INCLUDED");
  }
  const overview = await getHikvisionOverview(auth.actor.companyId!);
  return apiJson({ provider: "hikvision", overview });
}
