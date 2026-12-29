import { prisma } from "@/lib/prisma";

/**
 * Server-side access gate for a provider.
 *
 * Access is denied when:
 *  - the provider is not a shipped connector, or
 *  - the Super Administrator has disabled it platform-wide, or
 *  - an organisation-level configuration exists and access has been revoked.
 *
 * A missing organisation configuration means "default allowed" for an implemented provider, so
 * existing tenants are never locked out by introducing the access list.
 */
export type ProviderAccess = { allowed: boolean; reason?: string };

export async function getProviderAccess(companyId: string, providerKey: string): Promise<ProviderAccess> {
  const provider = await prisma.integration.findUnique({ where: { key: providerKey } });
  if (!provider || !provider.implemented) {
    return { allowed: false, reason: "This integration is not available on the platform." };
  }
  if (!provider.enabled) {
    return {
      allowed: false,
      reason: "This integration is temporarily disabled by the platform administrator. Try again later or contact support.",
    };
  }
  const config = await prisma.integrationConfiguration.findUnique({
    where: { companyId_integrationId: { companyId, integrationId: provider.id } },
    select: { enabled: true },
  });
  if (config && !config.enabled) {
    return {
      allowed: false,
      reason: "Your organisation has not been authorised to use this integration. Contact the platform administrator.",
    };
  }
  return { allowed: true };
}
