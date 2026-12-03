import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useFetcher, useLoaderData, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import query from "../orders.graphql?raw";
import productsQuery from "../ordered-products.graphql?raw";

import { formatMoney, processedDate, type MoneySet } from "../order-format";
type Order = {
  id: string;
  name: string;
  processedAt: string;
  currentTotalTaxSet: MoneySet;
  currentTotalPriceSet: MoneySet;
};

type Admin = Awaited<ReturnType<typeof authenticate.admin>>["admin"];
type ProductLine = {
  id: string;
  name: string;
  sku: string | null;
  quantity: number;
  currentQuantity: number;
  originalUnitPriceSet: MoneySet;
  taxLines: { title: string; ratePercentage: number | null; priceSet: MoneySet }[];
};

async function loadProductRows(admin: Admin, order: Order, signal: AbortSignal) {
  const rows = new Map<string, string[]>();
  const cursors = new Set<string>();
  let after: string | null = null;

  do {
    signal.throwIfAborted();
    const response = await admin.graphql(productsQuery, { variables: { id: order.id, after } });
    const result: {
      errors?: unknown[];
      data?: { order: { lineItems: {
        nodes: ProductLine[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      } } | null };
    } = await response.json();
    if (!response.ok || result.errors?.length || !result.data?.order) {
      throw new Error("Could not load ordered products");
    }
    const { nodes, pageInfo } = result.data.order.lineItems;
    for (const item of nodes) {
      const { amount, currencyCode } = item.originalUnitPriceSet.shopMoney;
      rows.set(item.id, [
        order.name, order.processedAt, item.name, item.sku ?? "", String(item.quantity),
        String(item.currentQuantity), amount, currencyCode,
        item.taxLines.map(({ title }) => title).join(" | "),
        item.taxLines.map(({ ratePercentage }) => ratePercentage === null ? "—" : String(ratePercentage)).join(" | "),
        item.taxLines.map(({ priceSet }) => priceSet.shopMoney.amount).join(" | "),
      ]);
    }
    if (!pageInfo.hasNextPage) break;
    after = pageInfo.endCursor;
    if (!after || cursors.has(after)) throw new Error("Invalid order line cursor");
    cursors.add(after);
  } while (after);

  return [...rows.values()];
}

async function loadOrderPage(
  admin: Admin,
  after: string | null,
) {
  let response: Response;
  try {
    response = await admin.graphql(query, { variables: { after } });
  } catch (error) {
    if (error instanceof Error && error.message.includes("not approved to access the Order object")) {
      return { status: "order-access-required" } as const;
    }
    throw error;
  }
  const result: {
    errors?: unknown;
    data?: {
      orders: {
        nodes: Order[];
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
      };
    };
  } = await response.json();
  if (!response.ok || result.errors || !result.data?.orders) {
    throw new Response("Could not load Shopify orders.", { status: 502 });
  }
  return { status: "ready", ...result.data.orders } as const;
}

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  return loadOrderPage(admin, new URL(request.url).searchParams.get("after"));
}

export async function action({ request }: ActionFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  const includeProducts = (await request.formData()).get("includeProducts") === "yes";
  const orders = new Map<string, Order>();
  const cursors = new Set<string>();
  let after: string | null = null;

  try {
    do {
      request.signal.throwIfAborted();
      const page = await loadOrderPage(admin, after);
      if (page.status === "order-access-required") {
        return { status: "failed", message: "Shopify order access is required before syncing." } as const;
      }
      for (const order of page.nodes) orders.set(order.id, order);
      if (!page.pageInfo.hasNextPage) break;
      after = page.pageInfo.endCursor;
      if (!after || cursors.has(after)) {
        throw new Error("Shopify returned an invalid order cursor");
      }
      cursors.add(after);
    } while (after);

    const products: string[][] | null = includeProducts ? [] : null;
    if (products) {
      for (const order of orders.values()) {
        products.push(...await loadProductRows(admin, order, request.signal));
      }
    }
    return { status: "synced", orders: [...orders.values()], products } as const;
  } catch (error) {
    request.signal.throwIfAborted();
    if (error instanceof Response && error.status !== 502) throw error;
    return {
      status: "failed",
      message: includeProducts
        ? "The ordered products sync did not complete. Try syncing again."
        : "The order sync did not complete. Try syncing again.",
    } as const;
  }

}

function csvCell(value: string) {
  const safeValue = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
  return '"' + safeValue.replaceAll('"', '""') + '"';
}

const columns = ["Order", "Processed at (UTC)", "Shop currency", "Current tax", "Current total"];

function orderRow(order: Order) {
  const total = order.currentTotalPriceSet.shopMoney;
  return [order.name, order.processedAt, total.currencyCode, order.currentTotalTaxSet.shopMoney.amount, total.amount];
}

function downloadCsv(orders: readonly Order[], filename = "shopify-order-tax-summary.csv") {
  exportCsv([columns, ...orders.map(orderRow)], filename);
}

const productColumns = [
  "Order", "Processed at (UTC)", "Product", "SKU", "Ordered quantity",
  "Current quantity", "Original unit price", "Shop currency",
  "Recorded tax names", "Recorded tax rates (%)", "Recorded tax amounts before returns",
];

function exportCsv(rows: readonly (readonly string[])[], filename: string) {
  const csv = rows
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function OrderTaxReport() {
  const report = useLoaderData<typeof loader>();
  const sync = useFetcher<typeof action>();
  const [syncedPage, setSyncedPage] = useState(0);
  const syncing = sync.state !== "idle";
  const syncedOrders = sync.data?.status === "synced" ? sync.data.orders : undefined;
  const syncedProducts = sync.data?.status === "synced" ? sync.data.products : undefined;
  const syncingProducts = sync.formData?.get("includeProducts") === "yes";

  function startSync(includeProducts: boolean) {
    setSyncedPage(0);
    void sync.submit({ includeProducts: includeProducts ? "yes" : "no" }, { method: "post" });
  }
  const [searchParams] = useSearchParams();
  const firstPage = new URLSearchParams(searchParams);
  firstPage.delete("after");

  if (report.status === "order-access-required") {
    return (
      <s-page heading="Invoices">
        <s-button slot="secondary-actions" href={`/app/checks?${searchParams}`}>Workflow checks</s-button>
        <s-banner heading="Order access required" tone="warning">
          <s-paragraph>
            To view your order tax report, ask the app developer to enable
            protected customer data access in the Shopify Dev Dashboard.
          </s-paragraph>
          <s-link href="https://shopify.dev/docs/apps/launch/protected-customer-data#request-access-to-protected-customer-data" target="_blank">
            View Shopify access instructions
          </s-link>
        </s-banner>
      </s-page>
    );
  }

  const { pageInfo } = report;
  const pageSize = 100;
  const start = syncedPage * pageSize;
  const nodes = syncedOrders?.slice(start, start + pageSize) ?? report.nodes;
  const nextPage = new URLSearchParams(firstPage);
  if (pageInfo.endCursor) nextPage.set("after", pageInfo.endCursor);
  const taxedOrders = nodes.filter(
    (order) => Number(order.currentTotalTaxSet.shopMoney.amount) > 0,
  ).length;

  return (
    <s-page heading="Invoices" inlineSize="large">
      <s-button slot="secondary-actions" href={`/app/checks?${searchParams}`}>
        Workflow checks
      </s-button>
      <s-button
        slot="primary-action"
        variant="primary"
        disabled={syncing}
        loading={syncing}
        onClick={() => startSync(false)}
      >
        Sync all orders
      </s-button>

      {syncing && (
        <s-banner tone="info">{syncingProducts ? "Syncing orders and their products from Shopify…" : "Syncing orders from Shopify…"}</s-banner>
      )}
      {!syncing && sync.data?.status === "failed" && <s-banner tone="critical">{sync.data.message}</s-banner>}
      {!syncing && syncedOrders && (
        <s-banner tone="success">
          {syncedOrders.length.toLocaleString()} accessible orders synced from Shopify.
          {syncedProducts && ` ${syncedProducts.length.toLocaleString()} product line items included.`}
        </s-banner>
      )}

      <s-section heading="Invoicing workspace">
        <s-stack gap="base">
          <s-paragraph color="subdued">
            Review order taxes, assign invoice numbers, and print invoice previews.
          </s-paragraph>
          <s-paragraph color="subdued">
            Sync includes orders available under the app’s Shopify permissions.
          </s-paragraph>
          <s-stack direction="inline" gap="small">
            <s-button disabled={syncing} onClick={() => startSync(true)}>
              Sync orders with products
            </s-button>
            {syncedProducts && (
              <s-button
                disabled={syncing || syncedProducts.length === 0}
                onClick={() => exportCsv([productColumns, ...syncedProducts], "shopify-ordered-products.csv")}
              >
                Download ordered products CSV
              </s-button>
            )}
            <s-button disabled={syncing || nodes.length === 0} onClick={() => downloadCsv(nodes)}>
              Download page CSV
            </s-button>
            {syncedOrders && (
              <s-button
                disabled={syncing || syncedOrders.length === 0}
                onClick={() => downloadCsv(syncedOrders, "shopify-all-synced-orders.csv")}
              >
                Download all synced orders
              </s-button>
            )}
          </s-stack>
          <s-grid gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 12rem), 1fr))" gap="base">
            <s-box background="subdued" borderRadius="base" padding="base">
              <s-stack gap="small">
                <s-text color="subdued">Orders on this page</s-text>
                <s-heading>{nodes.length}</s-heading>
              </s-stack>
            </s-box>
            <s-box background="subdued" borderRadius="base" padding="base">
              <s-stack gap="small">
                <s-text color="subdued">Orders with tax on this page</s-text>
                <s-heading>{taxedOrders}</s-heading>
              </s-stack>
            </s-box>
          </s-grid>
        </s-stack>
      </s-section>

      <s-section heading="Shopify orders">
        <s-stack gap="base">
          {nodes.length === 0 ? (
            <s-box background="subdued" borderRadius="base" padding="large">
              <s-stack gap="small">
                <s-heading>No orders on this page</s-heading>
                <s-paragraph color="subdued">
                  Shopify orders appear here when they are available to the app.
                </s-paragraph>
              </s-stack>
            </s-box>
          ) : (
            <s-table variant="auto">
              <s-table-header-row>
                <s-table-header listSlot="primary">Order</s-table-header>
                <s-table-header listSlot="labeled">Processed at (UTC)</s-table-header>
                <s-table-header listSlot="labeled">Currency</s-table-header>
                <s-table-header listSlot="labeled" format="currency">Current tax</s-table-header>
                <s-table-header listSlot="labeled" format="currency">Current total</s-table-header>
                <s-table-header listSlot="labeled">Invoice</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {nodes.map((order) => (
                  <s-table-row key={order.id}>
                    <s-table-cell><s-text type="strong">{order.name}</s-text></s-table-cell>
                    <s-table-cell>
                      <time dateTime={order.processedAt}>
                        {processedDate.format(new Date(order.processedAt))}
                      </time>
                    </s-table-cell>
                    <s-table-cell>{order.currentTotalPriceSet.shopMoney.currencyCode}</s-table-cell>
                    <s-table-cell>{formatMoney(order.currentTotalTaxSet.shopMoney)}</s-table-cell>
                    <s-table-cell>{formatMoney(order.currentTotalPriceSet.shopMoney)}</s-table-cell>
                    <s-table-cell>
                      <s-link href={`/app/invoices/${order.id.slice(order.id.lastIndexOf("/") + 1)}?${searchParams}`}>
                        Preview {order.name}
                      </s-link>
                    </s-table-cell>
                  </s-table-row>
                ))}
              </s-table-body>
            </s-table>
          )}
          <s-stack direction="inline" gap="base">
            {syncedOrders ? (
              <>
                <s-button disabled={syncing || syncedPage === 0} onClick={() => setSyncedPage(syncedPage - 1)}>Previous page</s-button>
                {syncedOrders.length > 0 && <s-text>{start + 1}–{start + nodes.length} of {syncedOrders.length}</s-text>}
                <s-button disabled={syncing || start + pageSize >= syncedOrders.length} onClick={() => setSyncedPage(syncedPage + 1)}>Next page</s-button>
              </>
            ) : (
              <>
                {searchParams.has("after") && <s-button href={`?${firstPage}`}>First page</s-button>}
                {pageInfo.hasNextPage && pageInfo.endCursor && <s-button href={`?${nextPage}`}>Next page</s-button>}
              </>
            )}
          </s-stack>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
