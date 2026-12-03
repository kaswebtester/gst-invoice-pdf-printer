import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs, MetaFunction } from "react-router";
import { Form, useLoaderData, useNavigation, useRevalidator, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { assignInvoiceNumber, getInvoiceAppearance, getInvoiceNumber } from "../invoice-number.server";
import { authenticate } from "../shopify.server";
import { formatMoney, processedDate, type MoneySet } from "../order-format";
import { invoiceLayouts, isInvoiceLayout, type InvoiceLayout } from "../invoice-appearance";
import query from "../order-invoice.graphql?raw";
import styles from "../invoice.module.css";

type Item = {
  id: string;
  name: string;
  sku: string | null;
  currentQuantity: number;
  originalUnitPriceSet: MoneySet;
  taxLines: { ratePercentage: number | null }[];
};
type Order = {
  name: string;
  processedAt: string;
  currentSubtotalPriceSet: MoneySet;
  currentTotalPriceSet: MoneySet;
  currentTotalTaxSet: MoneySet;
  currentTaxLines: { title: string; ratePercentage: number | null; priceSet: MoneySet }[];
  lineItems: {
    nodes: Item[];
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
  };
};

function getOrderId(orderId: string | undefined) {
  if (!orderId || !/^\d+$/.test(orderId)) {
    throw new Response("Order not found.", { status: 404 });
  }
  return `gid://shopify/Order/${orderId}`;
}

export async function action({ request, params }: ActionFunctionArgs): Promise<null> {
  const { admin, session } = await authenticate.admin(request);
  const id = getOrderId(params.orderId);
  const response = await admin.graphql(
    `#graphql
      query InvoiceOrderAccess($id: ID!) { order(id: $id) { id } }
    `,
    { variables: { id } },
  );
  const result: { data?: { order: { id: string } | null }; errors?: unknown[] } =
    await response.json();
  if (!response.ok || result.errors?.length || !result.data) {
    throw new Response("Could not verify the order.", { status: 502 });
  }
  if (result.data.order?.id !== id) {
    throw new Response("Order not found.", { status: 404 });
  }
  await assignInvoiceNumber(session.shop, id);
  return null;
}

export async function loader({ request, params }: LoaderFunctionArgs) {
  const { admin, session } = await authenticate.admin(request);
  const id = getOrderId(params.orderId);

  async function loadPage(after: string | null) {
    let response: Response;
    try {
      response = await admin.graphql(query, { variables: { id, after } });
    } catch (error) {
      if (error instanceof Error && error.message.includes("not approved to access the Order object")) {
        throw new Response("Shopify order access is required to preview this invoice.", { status: 403 });
      }
      throw error;
    }
    const result: { errors?: unknown[]; data?: { shop: { name: string }; order: Order | null } } =
      await response.json();
    if (!response.ok || result.errors?.length || !result.data) {
      throw new Response("Could not load the Shopify order.", { status: 502 });
    }
    if (!result.data.order) throw new Response("Order not found.", { status: 404 });
    return { shop: result.data.shop, order: result.data.order };
  }

  const { shop, order } = await loadPage(null);
  const { lineItems, ...invoice } = order;
  const items = [...lineItems.nodes];
  let { pageInfo } = lineItems;
  while (pageInfo.hasNextPage) {
    if (!pageInfo.endCursor) {
      throw new Response("Could not load all order items.", { status: 502 });
    }
    const page = await loadPage(pageInfo.endCursor);
    items.push(...page.order.lineItems.nodes);
    pageInfo = page.order.lineItems.pageInfo;
  }

  const [invoiceNumber, appearance] = await Promise.all([
    getInvoiceNumber(session.shop, id),
    getInvoiceAppearance(session.shop),
  ]);
  return {
    shopName: shop.name,
    loadedAt: new Date().toISOString(),
    invoice,
    invoiceNumber,
    appearance,
    items: items.filter((item) => item.currentQuantity > 0),
  };
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: data ? `Invoice preview ${data.invoice.name}` : "Invoice preview" },
];

export default function InvoicePreview() {
  const { shopName, loadedAt, invoice, invoiceNumber, appearance, items } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const [layoutOverride, setLayoutOverride] = useState<InvoiceLayout>();
  const [logoOverride, setLogoOverride] = useState<boolean>();
  const [failedLogo, setFailedLogo] = useState("");
  const layout = layoutOverride ?? appearance.layout;
  const showLogo = logoOverride ?? appearance.showLogo;
  const [copyMessage, setCopyMessage] = useState("");
  const refreshing = revalidator.state !== "idle";
  const busy = refreshing || navigation.state !== "idle";
  const [searchParams] = useSearchParams();
  const currency = invoice.currentTotalPriceSet.shopMoney.currencyCode;

  async function copyInvoiceNumber() {
    if (!invoiceNumber) return;
    try {
      await navigator.clipboard.writeText(invoiceNumber);
      setCopyMessage("Invoice number copied.");
    } catch {
      setCopyMessage("Copy failed. Select the invoice number on the document to copy it.");
    }
  }

  return (
    <s-page heading={`Invoice preview ${invoice.name}`} inlineSize="large">
      <div className={styles.workspace}>
        <aside className={styles.controls} aria-label="Invoice controls">
          <s-section heading="Order controls">
            <s-stack gap="base">
              <s-link href={`/app?${searchParams}`}>Back to invoices</s-link>
              <s-badge tone={invoiceNumber ? "success" : "info"}>
                {invoiceNumber ? "Number assigned" : "Number unassigned"}
              </s-badge>
              <s-text type="strong">{invoiceNumber ?? invoice.name}</s-text>
              {invoiceNumber ? (
                <s-button disabled={busy} onClick={copyInvoiceNumber}>Copy invoice number</s-button>
              ) : (
                <Form method="post">
                  <s-button type="submit" disabled={refreshing} loading={navigation.state !== "idle"}>
                    Assign invoice number
                  </s-button>
                </Form>
              )}
              <s-button variant="primary" disabled={busy} onClick={() => window.print()}>
                Print / Save as PDF
              </s-button>
              {copyMessage && <span role="status">{copyMessage}</span>}
            </s-stack>
          </s-section>
          <s-section heading="Document appearance">
            <s-stack gap="small">
              <s-select label="Layout" onChange={(event) => {
                const value = event.currentTarget.value;
                if (isInvoiceLayout(value)) setLayoutOverride(value);
              }}>
                {Object.entries(invoiceLayouts).map(([value, label]) => (
                  <s-option key={value} value={value} selected={layout === value}>{label}</s-option>
                ))}
              </s-select>
              {appearance.logoUrl && (
                <s-checkbox label="Show logo" checked={showLogo} onChange={(event) => setLogoOverride(event.currentTarget.checked)} />
              )}
              {showLogo && appearance.logoUrl && failedLogo === appearance.logoUrl && (
                <s-text color="subdued">The logo could not be loaded. Check its URL in Invoice settings.</s-text>
              )}
              <s-link href={`/app/settings?${searchParams}`}>Edit defaults and logo</s-link>
              <s-text color="subdued">Layout and logo changes here apply to this preview.</s-text>
            </s-stack>
          </s-section>
          <s-section heading="Shopify data">
            <s-stack gap="small">
              <s-text color="subdued">
                Loaded <time dateTime={loadedAt}>{processedDate.format(new Date(loadedAt))} UTC</time>
              </s-text>
              <s-button
                disabled={navigation.state !== "idle"}
                loading={refreshing}
                onClick={() => revalidator.revalidate()}
              >
                Refresh order
              </s-button>
            </s-stack>
          </s-section>
        </aside>
        <div className={styles.preview} aria-busy={busy}>
          <article className={styles.paper} data-layout={layout}>
            <header className={styles.header}>
              <div className={styles.brand}>
                <p className={styles.shop}>{shopName}</p>
                {showLogo && appearance.logoUrl && failedLogo !== appearance.logoUrl && (
                  <img className={styles.logo} src={appearance.logoUrl} alt={`${shopName} logo`} referrerPolicy="no-referrer"
                    onError={() => setFailedLogo(appearance.logoUrl)} />
                )}
              </div>
              <h1>{appearance.heading}</h1>
              <dl className={styles.metadata}>
                <div>
                  <dt>Shopify order</dt>
                  <dd>{invoice.name}</dd>
                </div>
                <div>
                  <dt>Order date (UTC)</dt>
                  <dd><time dateTime={invoice.processedAt}>{processedDate.format(new Date(invoice.processedAt))}</time></dd>
                </div>
                <div>
                  <dt>Invoice number</dt>
                  <dd>{invoiceNumber ?? "Unassigned"}</dd>
                </div>
              </dl>
            </header>

            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users need to scroll the wide table. */}
            <div className={styles.tableScroll} tabIndex={0} role="region" aria-label="Order line items">
              <table className={styles.items}>
                <caption>Current order items</caption>
                <thead>
                  <tr>
                    <th scope="col">No.</th>
                    <th scope="col">Item</th>
                    <th scope="col">Unit price*</th>
                    <th scope="col">Tax rates</th>
                    <th scope="col">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => (
                    <tr key={item.id}>
                      <td>{String(index + 1).padStart(2, "0")}</td>
                      <th scope="row">
                        {item.name}
                        {item.sku && <span className={styles.sku}>SKU {item.sku}</span>}
                      </th>
                      <td>{formatMoney(item.originalUnitPriceSet.shopMoney)}</td>
                      <td>{item.taxLines.flatMap(({ ratePercentage }) =>
                        ratePercentage === null ? [] : [`${ratePercentage}%`],
                      ).join(" + ") || "—"}</td>
                      <td>{item.currentQuantity}</td>
                    </tr>
                  ))}
                  {items.length === 0 && <tr><td colSpan={5}>No remaining items.</td></tr>}
                </tbody>
              </table>
            </div>

            <dl className={styles.totals}>
              <div>
                <dt>Current subtotal</dt>
                <dd>{formatMoney(invoice.currentSubtotalPriceSet.shopMoney)}</dd>
              </div>
              {invoice.currentTaxLines.map((tax, index) => (
                <div key={`${tax.title}-${tax.ratePercentage}-${index}`}>
                  <dt>{tax.title}{tax.ratePercentage === null ? "" : ` (${tax.ratePercentage}%)`}</dt>
                  <dd>{formatMoney(tax.priceSet.shopMoney)}</dd>
                </div>
              ))}
              <div>
                <dt>Current total tax</dt>
                <dd>{formatMoney(invoice.currentTotalTaxSet.shopMoney)}</dd>
              </div>
              <div className={styles.grandTotal}>
                <dt>Current order total ({currency})</dt>
                <dd>{formatMoney(invoice.currentTotalPriceSet.shopMoney)}</dd>
              </div>
            </dl>
            {appearance.footer && <p className={styles.footer}>{appearance.footer}</p>}
            <p className={styles.note}>*Unit prices are original Shopify prices before discounts. Quantities and order totals reflect the current order and may change after edits or refunds.</p>
          </article>
        </div>
      </div>
    </s-page>
  );
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
