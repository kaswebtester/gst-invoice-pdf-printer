import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { getInvoiceAppearance, getInvoicePrefix, saveInvoiceSettings } from "../invoice-number.server";
import { invoiceLayouts, isInvoiceLayout } from "../invoice-appearance";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const [prefix, appearance] = await Promise.all([
    getInvoicePrefix(session.shop),
    getInvoiceAppearance(session.shop),
  ]);
  return { prefix, appearance };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const prefix = String(form.get("prefix") ?? "").trim().toUpperCase();
  if (!/^[A-Z]{1,6}-$/.test(prefix)) {
    return { error: "Enter one to six letters followed by a hyphen, such as INV-." };
  }
  const layout = String(form.get("layout") ?? "");
  const heading = String(form.get("heading") ?? "").trim();
  const footer = String(form.get("footer") ?? "").trim();
  const logoUrl = String(form.get("logoUrl") ?? "").trim();
  if (!isInvoiceLayout(layout) || !heading || heading.length > 80 || footer.length > 280) {
    return { error: "Choose a layout, enter a heading of up to 80 characters, and limit the footer to 280 characters." };
  }
  if (logoUrl) {
    try {
      const url = new URL(logoUrl);
      if (url.protocol !== "https:" || url.username || url.password || logoUrl.length > 2048) {
        return { error: "Enter a public HTTPS image URL for the logo." };
      }
    } catch {
      return { error: "Enter a public HTTPS image URL for the logo." };
    }
  }
  await saveInvoiceSettings(session.shop, prefix, {
    layout, heading, footer, logoUrl, showLogo: form.has("showLogo"),
  });
  return { saved: true };
}

export default function InvoiceSettings() {
  const { prefix, appearance } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const [params] = useSearchParams();

  return (
    <s-page heading="Invoice settings">
      <s-link slot="breadcrumb-actions" href={`/app?${params}`}>Order workspace</s-link>
      <Form method="post">
        <s-stack gap="base">
          {result?.error && <s-banner tone="critical">{result.error}</s-banner>}
          {result?.saved && <s-banner tone="success">Invoice settings saved.</s-banner>}
          <s-section heading="Invoice appearance">
            <s-stack gap="base">
              <s-select label="Default layout" name="layout">
                {Object.entries(invoiceLayouts).map(([value, label]) => (
                  <s-option key={value} value={value} selected={appearance.layout === value}>{label}</s-option>
                ))}
              </s-select>
              <s-text-field label="Invoice heading" name="heading" defaultValue={appearance.heading} maxLength={80} required />
              <s-text-area label="Footer text" name="footer" defaultValue={appearance.footer} maxLength={280} rows={3} />
              <s-url-field label="Logo image URL" name="logoUrl" defaultValue={appearance.logoUrl} details="Use a public HTTPS image URL, such as a logo uploaded to Shopify Files." />
              <s-checkbox label="Show logo by default" name="showLogo" defaultChecked={appearance.showLogo} />
            </s-stack>
          </s-section>
          <s-section heading="Invoice numbering">
            <s-stack gap="base">
              <s-text-field label="Invoice prefix" name="prefix" defaultValue={prefix} maxLength={7} required />
              <s-paragraph color="subdued">
                Use one to six letters followed by a hyphen, such as INV-. Previously assigned numbers keep their original prefix.
              </s-paragraph>
            </s-stack>
          </s-section>
          <s-stack direction="inline">
            <s-button type="submit" variant="primary" loading={navigation.state !== "idle"}>Save settings</s-button>
          </s-stack>
        </s-stack>
      </Form>
    </s-page>
  );
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
