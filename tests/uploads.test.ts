import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth")>();
  return { ...actual, auth: vi.fn() };
});

import { GET } from "@/app/api/files/[...path]/route";
import { getActor } from "@/lib/tenant";
import { canReadUpload } from "@/lib/upload-access";
import { actAs } from "./session";
import { createCompany, createMember, createPlatformAdmin, prisma, resetDb } from "./db";

let uploadRoot: string;

beforeAll(async () => {
  uploadRoot = await fs.mkdtemp(path.join(os.tmpdir(), "wasman-uploads-"));
  process.env.UPLOAD_DIR = uploadRoot;
  await fs.mkdir(path.join(uploadRoot, "logos"), { recursive: true });
  await fs.writeFile(path.join(uploadRoot, "logos", "a.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  await fs.writeFile(path.join(uploadRoot, "logos", "b.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
});

afterAll(async () => {
  delete process.env.UPLOAD_DIR;
  await fs.rm(uploadRoot, { recursive: true, force: true });
});

beforeEach(async () => {
  await resetDb();
});

describe("authenticated upload access", () => {
  it("allows the owning company and a platform admin, but not another tenant", async () => {
    const companyA = await createCompany({ name: "Logo A" });
    const companyB = await createCompany({ name: "Logo B" });
    await prisma.company.update({ where: { id: companyA.id }, data: { logoPath: "logos/a.png" } });
    await prisma.company.update({ where: { id: companyB.id }, data: { logoPath: "logos/b.png" } });

    const userA = await createMember(companyA.id, "COMPANY_ADMIN");
    const userB = await createMember(companyB.id, "COMPANY_ADMIN");
    const platform = await createPlatformAdmin();

    actAs(userA.id);
    const actorA = (await getActor())!;
    expect(await canReadUpload(actorA, "logos/a.png")).toBe(true);
    expect(await canReadUpload(actorA, "logos/b.png")).toBe(false);

    actAs(userB.id);
    const actorB = (await getActor())!;
    expect(await canReadUpload(actorB, "logos/a.png")).toBe(false);

    actAs(platform.id);
    const platformActor = (await getActor())!;
    expect(await canReadUpload(platformActor, "logos/b.png")).toBe(true);

    expect(await canReadUpload(actorA, "logos/missing.png")).toBe(false);
  });

  it("serves only files the actor may read", async () => {
    const companyA = await createCompany({ name: "Route A" });
    const companyB = await createCompany({ name: "Route B" });
    await prisma.company.update({ where: { id: companyA.id }, data: { logoPath: "logos/a.png" } });
    await prisma.company.update({ where: { id: companyB.id }, data: { logoPath: "logos/b.png" } });
    const userA = await createMember(companyA.id, "COMPANY_ADMIN");
    const userB = await createMember(companyB.id, "COMPANY_ADMIN");

    actAs(null);
    expect((await GET(new NextRequest("http://localhost/api/files/logos/a.png"), { params: { path: ["logos", "a.png"] } })).status).toBe(401);

    actAs(userA.id);
    const own = await GET(new NextRequest("http://localhost/api/files/logos/a.png"), { params: { path: ["logos", "a.png"] } });
    expect(own.status).toBe(200);
    expect(own.headers.get("content-type")).toBe("image/png");

    const foreign = await GET(new NextRequest("http://localhost/api/files/logos/b.png"), { params: { path: ["logos", "b.png"] } });
    expect(foreign.status).toBe(404);

    actAs(userB.id);
    const foreignAgain = await GET(new NextRequest("http://localhost/api/files/logos/a.png"), { params: { path: ["logos", "a.png"] } });
    expect(foreignAgain.status).toBe(404);
  });
});
