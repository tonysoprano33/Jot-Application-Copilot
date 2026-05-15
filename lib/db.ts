import { PrismaClient } from "@prisma/client";
import { readDatabaseUrl } from "./local-workspace";

declare global {
  // eslint-disable-next-line no-var
  var prisma: PrismaClient | undefined;
  // eslint-disable-next-line no-var
  var prismaDatabaseUrl: string | undefined;
}

function getPrismaClient() {
  const databaseUrl = readDatabaseUrl() ?? "";

  if (!global.prisma || global.prismaDatabaseUrl !== databaseUrl) {
    void global.prisma?.$disconnect().catch(() => undefined);
    global.prisma = new PrismaClient();
    global.prismaDatabaseUrl = databaseUrl;
  }

  return global.prisma;
}

export const db = new Proxy({} as PrismaClient, {
  get(_target, property) {
    const client = getPrismaClient();
    const value = client[property as keyof PrismaClient];
    return typeof value === "function" ? value.bind(client) : value;
  },
}) as PrismaClient;
