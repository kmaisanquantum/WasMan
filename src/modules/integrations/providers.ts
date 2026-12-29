import type { IntegrationProviderState, Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { MANUFACTURER_PROVIDERS } from "@/lib/capabilities";

/**
 * Manufacturer/provider directory. Only Hikvision is implemented. The others are explicit
 * placeholders: they are shown in navigation as "Soon" and can never report a connection.
 */

export type ProviderDefinition = {
  key: string;
  name: string;
  description: string;
  docsUrl: string;
  implemented: boolean;
  capabilities?: Record<string, unknown>;
};

export const PROVIDER_DEFINITIONS: ProviderDefinition[] = MANUFACTURER_PROVIDERS.map((provider) => ({
  key: provider.key,
  name: provider.name,
  description: provider.description,
  docsUrl: provider.docsUrl,
  implemented: provider.implemented,
  capabilities: "capabilities" in provider ? (provider.capabilities as Record<string, unknown>) : undefined,
}));

export const PROVIDER_KEYS = PROVIDER_DEFINITIONS.map((provider) => provider.key);

export async function ensureProviderRows(): Promise<void> {
  for (const provider of PROVIDER_DEFINITIONS) {
    const data = {
      name: provider.name,
      category: "Manufacturer",
      description: provider.description,
      docsUrl: provider.docsUrl,
      available: provider.implemented,
      state: (provider.implemented ? "AVAILABLE" : "PLANNED") as IntegrationProviderState,
      implemented: provider.implemented,
      capabilities: (provider.capabilities ?? undefined) as Prisma.InputJsonValue | undefined,
    };
    await prisma.integration.upsert({
      where: { key: provider.key },
      update: data,
      create: { key: provider.key, ...data },
    });
  }
}

export async function getHikvisionIntegration() {
  return prisma.integration.findUnique({ where: { key: "hikvision" } });
}

export async function getProvider(key: string) {
  return prisma.integration.findUnique({ where: { key } });
}
