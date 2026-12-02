import { Prisma } from "@prisma/client";
import db from "./db.server";

export const defaultInvoicePrefix = "INV-";

// Use parameterized queries so a running Vite process can use the migrated
// invoice tables even if it loaded Prisma before those models were generated.
export async function getInvoicePrefix(shop: string) {
  const [series] = await db.$queryRaw<{ prefix: string }[]>`
    SELECT "prefix" FROM "InvoiceSeries" WHERE "shop" = ${shop}
  `;
  return series?.prefix ?? defaultInvoicePrefix;
}

export async function saveInvoicePrefix(shop: string, prefix: string) {
  await db.$executeRaw`
    INSERT INTO "InvoiceSeries" ("shop", "prefix") VALUES (${shop}, ${prefix})
    ON CONFLICT ("shop") DO UPDATE SET "prefix" = excluded."prefix"
  `;
}

async function readInvoiceNumber(client: Prisma.TransactionClient, shop: string, orderId: string) {
  const [invoice] = await client.$queryRaw<{ number: string }[]>`
    SELECT "number" FROM "InvoiceNumber" WHERE "shop" = ${shop} AND "orderId" = ${orderId}
  `;
  return invoice?.number;
}

export function getInvoiceNumber(shop: string, orderId: string) {
  return readInvoiceNumber(db, shop, orderId);
}

export async function assignInvoiceNumber(shop: string, orderId: string) {
  return db.$transaction(async (transaction) => {
    // Take the SQLite write lock before checking or allocating a number.
    await transaction.$executeRaw`
      INSERT INTO "InvoiceSeries" ("shop") VALUES (${shop}) ON CONFLICT ("shop") DO NOTHING
    `;
    const existing = await readInvoiceNumber(transaction, shop, orderId);
    if (existing) return existing;

    const [series] = await transaction.$queryRaw<{ prefix: string; nextNumber: number }[]>`
      SELECT "prefix", "nextNumber" FROM "InvoiceSeries" WHERE "shop" = ${shop}
    `;
    const number = series.prefix + String(series.nextNumber).padStart(6, "0");
    await transaction.$executeRaw`
      INSERT INTO "InvoiceNumber" ("shop", "orderId", "number") VALUES (${shop}, ${orderId}, ${number})
    `;
    await transaction.$executeRaw`
      UPDATE "InvoiceSeries" SET "nextNumber" = "nextNumber" + 1 WHERE "shop" = ${shop}
    `;
    return number;
  });
}

export async function redactInvoiceShop(shop: string) {
  await db.$transaction([
    db.$executeRaw`DELETE FROM "InvoiceSeries" WHERE "shop" = ${shop}`,
    db.session.deleteMany({ where: { shop } }),
  ]);
}

export async function redactInvoiceOrders(shop: string, orderIds: string[]) {
  if (orderIds.length === 0) return;
  await db.$executeRaw`
    DELETE FROM "InvoiceNumber" WHERE "shop" = ${shop} AND "orderId" IN (${Prisma.join(orderIds)})
  `;
}
