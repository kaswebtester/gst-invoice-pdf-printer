import { PrismaClient } from "@prisma/client";

declare global {
  // eslint-disable-next-line no-var
  var prismaGlobal: PrismaClient | undefined;
}

const cachedClient = global.prismaGlobal;
// Reuse the development client only while Vite is using the same generated client.
const prisma =
  cachedClient?.constructor === PrismaClient ? cachedClient : new PrismaClient();

if (process.env.NODE_ENV !== "production") {
  global.prismaGlobal = prisma;
}

export default prisma;
