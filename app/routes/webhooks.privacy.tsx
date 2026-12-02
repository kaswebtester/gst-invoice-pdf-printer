import type { ActionFunctionArgs } from "react-router";
import { redactInvoiceOrders, redactInvoiceShop } from "../invoice-number.server";
import { authenticate } from "../shopify.server";

export async function action({ request }: ActionFunctionArgs) {
  const { topic, shop, payload } = await authenticate.webhook(request);

  if (topic === "SHOP_REDACT") {
    await redactInvoiceShop(shop);
  }
  if (topic === "CUSTOMERS_REDACT") {
    const orders = (payload as { orders_to_redact?: (string | number)[] }).orders_to_redact ?? [];
    await redactInvoiceOrders(shop, orders.map((id) => `gid://shopify/Order/${id}`));
  }

  return new Response(null, { status: 200 });
}
