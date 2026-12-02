import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { getInvoicePrefix } from "../invoice-number.server";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const [ordersCheck, settingsCheck] = await Promise.allSettled([
    (async () => {
      const response = await admin.graphql(`#graphql
        query InvoiceWorkspaceCheck {
          orders(first: 1, sortKey: PROCESSED_AT, reverse: true) {
            nodes { id name }
          }
        }
      `);
      const result: { data?: { orders: { nodes: { id: string; name: string }[] } }; errors?: unknown[] } =
        await response.json();
      if (!response.ok || result.errors?.length || !result.data?.orders) {
        throw new Error("Could not read orders");
      }
      return result.data.orders.nodes[0] ?? null;
    })(),
    getInvoicePrefix(session.shop),
  ]);

  return {
    canReadOrders: ordersCheck.status === "fulfilled",
    order: ordersCheck.status === "fulfilled" ? ordersCheck.value : null,
    prefix: settingsCheck.status === "fulfilled" ? settingsCheck.value : null,
  };
}

const pendingFlows = [
  ["GST return reports", "GSTR‑1 and GSTR‑3B exports are pending. The workspace CSV contains the current page’s order totals and taxes."],
  ["E-invoicing", "IRP registration requires a provider connection and credentials."],
  ["Address-based GST", "The preview currently displays taxes recorded by Shopify."],
  ["Shopify POS", "Printing from a POS tile is pending."],
];

export default function WorkflowChecks() {
  const { canReadOrders, order, prefix } = useLoaderData<typeof loader>();
  const [params] = useSearchParams();
  const revalidator = useRevalidator();

  return (
    <s-page heading="Workflow checks">
      <s-link slot="breadcrumb-actions" href={`/app?${params}`}>Invoices</s-link>
      <s-button
        slot="primary-action"
        variant="primary"
        loading={revalidator.state !== "idle"}
        onClick={() => revalidator.revalidate()}
      >
        Run checks again
      </s-button>

      <s-section heading="Connection checks">
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 15rem), 1fr))" gap="base">
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack gap="small">
              <s-heading>Shopify orders</s-heading>
              <s-badge tone={canReadOrders ? "success" : "warning"}>
                {canReadOrders ? "Connected" : "Needs attention"}
              </s-badge>
              <s-paragraph color="subdued">
                {canReadOrders
                  ? (order ? `Latest order: ${order.name}` : "Shopify returned no accessible orders.")
                  : "Check the app’s order scope and protected customer data access in Shopify."}
              </s-paragraph>
            </s-stack>
          </s-box>
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack gap="small">
              <s-heading>Invoice settings</s-heading>
              <s-badge tone={prefix ? "success" : "warning"}>{prefix ? "Connected" : "Needs attention"}</s-badge>
              <s-paragraph color="subdued">
                {prefix ? `Current prefix: ${prefix}` : "Could not read the invoice settings database."}
              </s-paragraph>
            </s-stack>
          </s-box>
        </s-grid>
      </s-section>

      <s-section heading="Test in Shopify Admin">
        <s-stack gap="base">
          <s-ordered-list>
            <s-list-item>Save an invoice prefix in Settings and reopen the page to check it persisted.</s-list-item>
            <s-list-item>Open a test order, assign a number, then reopen the preview to check the same number appears.</s-list-item>
            <s-list-item>Choose Print / Save as PDF and check the items, tax, and total against the Shopify order.</s-list-item>
            <s-list-item>Download the page CSV and check that it contains the orders displayed on that page.</s-list-item>
          </s-ordered-list>
          <s-stack direction="inline" gap="base">
            <s-button href={`/app/settings?${params}`}>Open settings</s-button>
            {order && (
              <s-button href={`/app/invoices/${order.id.slice(order.id.lastIndexOf("/") + 1)}?${params}`}>
                Preview {order.name}
              </s-button>
            )}
            <s-button href={`/app?${params}`}>Open order report</s-button>
          </s-stack>
        </s-stack>
      </s-section>

      <s-section heading="Pending integrations">
        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 15rem), 1fr))" gap="base">
          {pendingFlows.map(([name, description]) => (
            <s-box key={name} padding="base" background="subdued" borderRadius="base">
              <s-stack gap="small">
                <s-heading>{name}</s-heading>
                <s-paragraph color="subdued">{description}</s-paragraph>
              </s-stack>
            </s-box>
          ))}
        </s-grid>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
