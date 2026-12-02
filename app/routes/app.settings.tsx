import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { getInvoicePrefix, saveInvoicePrefix } from "../invoice-number.server";
import { authenticate } from "../shopify.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session } = await authenticate.admin(request);
  return { prefix: await getInvoicePrefix(session.shop) };
}

export async function action({ request }: ActionFunctionArgs) {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const prefix = String(form.get("prefix") ?? "").trim().toUpperCase();
  if (!/^[A-Z]{1,6}-$/.test(prefix)) {
    return { error: "Enter one to six letters followed by a hyphen, such as INV-." };
  }
  await saveInvoicePrefix(session.shop, prefix);
  return { saved: true };
}

export default function InvoiceSettings() {
  const { prefix } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigation = useNavigation();
  const [params] = useSearchParams();

  return (
    <s-page heading="Invoice settings">
      <s-link slot="breadcrumb-actions" href={`/app?${params}`}>Order workspace</s-link>
      <s-section heading="Invoice numbering">
        <Form method="post">
          <s-stack gap="base">
            {result?.error && <s-banner tone="critical">{result.error}</s-banner>}
            {result?.saved && <s-banner tone="success">Invoice prefix saved.</s-banner>}
            <s-text-field
              label="Invoice prefix"
              name="prefix"
              defaultValue={prefix}
              maxLength={7}
              required
            />
            <s-paragraph color="subdued">
              Use one to six letters followed by a hyphen, such as INV-. The app
              assigns the next number when you select Assign invoice number on a
              preview. Previously assigned numbers keep their original prefix.
            </s-paragraph>
            <s-stack direction="inline">
              <s-button type="submit" variant="primary" loading={navigation.state !== "idle"}>
                Save settings
              </s-button>
            </s-stack>
          </s-stack>
        </Form>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (args) => boundary.headers(args);
