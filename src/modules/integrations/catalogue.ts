import type { Integration } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { IntegrationAdapter } from "./adapter";
import { getAdapter, registerAdapter } from "./registry";
import { createStubAdapter } from "./stubs";

export type IntegrationCatalogueItem = Integration & { adapter: IntegrationAdapter };

/**
 * The database is the single source of truth for the integration directory, dashboard cards,
 * docs and the adapter registry. A placeholder adapter is registered on demand for any row
 * that does not already have one.
 */
export async function getIntegrationCatalogue(): Promise<IntegrationCatalogueItem[]> {
  const rows = await prisma.integration.findMany({
    orderBy: [{ category: "asc" }, { name: "asc" }],
  });

  return rows.map((row) => {
    let adapter = getAdapter(row.key);
    if (!adapter) {
      adapter = createStubAdapter(row.key, row.name);
      registerAdapter(adapter);
    }
    return { ...row, adapter };
  });
}
