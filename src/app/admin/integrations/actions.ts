"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requirePlatformAdmin } from "@/lib/tenant";
import { recordAudit } from "@/lib/audit";
import { ValidationError } from "@/lib/errors";
import { runAction, type ActionResult } from "@/lib/action";
import { getProviderByKey, setOrganisationAccess } from "@/modules/integrations/admin";

const PROVIDER_KEYS = ["hikvision", "genetec", "milestone", "axis", "other-integrations"] as const;

function revalidateIntegrationAdmin(key?: string) {
  revalidatePath("/admin/integrations");
  revalidatePath("/admin/integrations/health");
  if (key) revalidatePath(`/admin/integrations/${key}`);
}

/**
 * Platform-level enable/disable. Only a shipped connector can be toggled: a planned provider is
 * never made connectable (its state stays PLANNED), which prevents planned providers from being
 * presented as completed integrations.
 */
export async function toggleProviderAction(fields: { key: string; enabled: boolean }): Promise<ActionResult> {
  return runAction(async () => {
    const { userId } = await requirePlatformAdmin();
    const key = z.enum(PROVIDER_KEYS).safeParse(fields.key);
    if (!key.success) throw new ValidationError("Unknown provider.");
    const integration = await prisma.integration.findUnique({ where: { key: key.data } });
    if (!integration) throw new ValidationError("Provider not found.");
    if (!integration.implemented) {
      throw new ValidationError("Planned providers cannot be enabled — no connector is implemented.");
    }

    const enabled = Boolean(fields.enabled);
    await prisma.integration.update({ where: { id: integration.id }, data: { enabled } });
    await recordAudit({
      userId,
      action: enabled ? "integration.provider.enabled" : "integration.provider.disabled",
      entityType: "Integration",
      entityId: integration.id,
      metadata: { key: integration.key, name: integration.name },
    });
    revalidateIntegrationAdmin(integration.key);
  }, fields.enabled ? "Provider enabled." : "Provider disabled.");
}

export async function setOrganisationAccessAction(fields: {
  companyId: string;
  providerKey: string;
  enabled: boolean;
}): Promise<ActionResult> {
  return runAction(async () => {
    const { userId } = await requirePlatformAdmin();
    const companyId = z.string().uuid("Company is invalid.").safeParse(fields.companyId);
    const providerKey = z.enum(PROVIDER_KEYS).safeParse(fields.providerKey);
    if (!companyId.success) throw new ValidationError("Company is invalid.");
    if (!providerKey.success) throw new ValidationError("Unknown provider.");

    const [company, provider] = await Promise.all([
      prisma.company.findUnique({ where: { id: companyId.data } }),
      getProviderByKey(providerKey.data),
    ]);
    if (!company || company.deletedAt) throw new ValidationError("Company not found.");
    if (!provider) throw new ValidationError("Provider not found.");

    const enabled = Boolean(fields.enabled);
    await setOrganisationAccess(company.id, provider.integration.id, enabled);
    await recordAudit({
      userId,
      companyId: company.id,
      action: enabled ? "integration.organisation.access.granted" : "integration.organisation.access.revoked",
      entityType: "IntegrationConfiguration",
      entityId: provider.integration.id,
      metadata: { provider: providerKey.data, company: company.name },
    });
    revalidateIntegrationAdmin(providerKey.data);
    revalidatePath(`/admin/companies/${company.id}`);
  }, fields.enabled ? "Organisation access granted." : "Organisation access revoked.");
}
