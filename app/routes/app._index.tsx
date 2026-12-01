import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import query from "../orders.graphql?raw";

type MoneySet = { shopMoney: { amount: string; currencyCode: string } };
type Order = {
  name: string;
  processedAt: string;
  currentTotalTaxSet: MoneySet;
  currentTotalPriceSet: MoneySet;
};

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  const after = new URL(request.url).searchParams.get("after");
  const response = await admin.graphql(query, { variables: { after } });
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
  return result.data.orders;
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
  const { nodes, pageInfo } = useLoaderData<typeof loader>();
  return (
    <s-page heading="GST Invoice and Reports">
      <s-section heading="Order tax summary">
        <s-paragraph>Review current order totals and taxes in your shop currency. Each CSV contains the orders on this page.</s-paragraph>
        {nodes.length === 0 ? (
          <s-paragraph>No orders are available.</s-paragraph>
        ) : (
          <>
            <s-button onClick={() => downloadCsv(nodes)}>Download CSV</s-button>
            <div style={{ overflowX: "auto", marginBlock: "1rem" }}>
              <table cellPadding={8} style={{ width: "100%", textAlign: "left" }}>
                <thead>
                  <tr>{columns.map((column) => <th scope="col" key={column}>{column}</th>)}</tr>
                </thead>
                <tbody>
                  {nodes.map((order) => (
                    <tr key={order.name}>
                      {orderRow(order).map((value, index) => <td key={columns[index]}>{value}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
        {pageInfo.hasNextPage && pageInfo.endCursor && (
          <s-link href={`?after=${encodeURIComponent(pageInfo.endCursor)}`}>Next page</s-link>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
