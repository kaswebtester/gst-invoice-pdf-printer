CREATE TABLE "InvoiceSeries" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "prefix" TEXT NOT NULL DEFAULT 'INV-',
    "nextNumber" INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE "InvoiceNumber" (
    "shop" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    PRIMARY KEY ("shop", "orderId"),
    CONSTRAINT "InvoiceNumber_shop_fkey" FOREIGN KEY ("shop") REFERENCES "InvoiceSeries" ("shop") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "InvoiceNumber_shop_number_key" ON "InvoiceNumber"("shop", "number");
