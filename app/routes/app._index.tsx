import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import query from "../orders.graphql?raw";

import { formatMoney, processedDate, type MoneySet } from "../order-format";
type Order = {
  id: string;
  name: string;
  processedAt: string;
  currentTotalTaxSet: MoneySet;
  currentTotalPriceSet: MoneySet;
};

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  const after = new URL(request.url).searchParams.get("after");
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

function csvCell(value: string) {
  const safeValue = /^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/u.test(value) ? "'" + value : value;
  return '"' + safeValue.replaceAll('"', '""') + '"';
}

const columns = ["Order", "Processed at (UTC)", "Shop currency", "Current tax", "Current total"];

function orderRow(order: Order) {
  const total = order.currentTotalPriceSet.shopMoney;
  return [order.name, order.processedAt, total.currencyCode, order.currentTotalTaxSet.shopMoney.amount, total.amount];
}

function downloadCsv(orders: Order[]) {
  const csv = [columns, ...orders.map(orderRow)]
    .map((row) => row.map(csvCell).join(","))
    .join("\r\n");
  const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "shopify-order-tax-summary.csv";
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function OrderTaxReport() {
  const report = useLoaderData<typeof loader>();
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

  const { nodes, pageInfo } = report;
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
      {nodes.length > 0 && (
        <s-button slot="primary-action" variant="primary" onClick={() => downloadCsv(nodes)}>
          Download page CSV
        </s-button>
      )}

      <s-section heading="Invoicing workspace">
        <s-stack gap="base">
          <s-paragraph color="subdued">
            Review order taxes, assign invoice numbers, and print invoice previews.
          </s-paragraph>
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
            {searchParams.has("after") && (
              <s-button href={`?${firstPage}`}>First page</s-button>
            )}
            {pageInfo.hasNextPage && pageInfo.endCursor && (
              <s-button href={`?${nextPage}`}>Next page</s-button>
            )}
          </s-stack>
        </s-stack>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
