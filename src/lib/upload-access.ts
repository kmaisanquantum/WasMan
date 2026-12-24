import { prisma } from "./prisma";
import type { Actor } from "./tenant";

/**
 * Uploaded files are authenticated, but a company logo is still tenant data. Only logo uploads
 * are served, and only to the owning company or a platform admin. Unknown paths are not found.
 */
export async function canReadUpload(actor: Actor, relativePath: string): Promise<boolean> {
  if (!relativePath.startsWith("logos/")) return false;

  const company = await prisma.company.findFirst({
    where: { logoPath: relativePath, deletedAt: null },
    select: { id: true },
  });

  if (!company) return false;
  return actor.isPlatformAdmin || actor.companyId === company.id;
}
