import type { ActionFunctionArgs } from "react-router";
import prisma from "../db.server";
import { authenticate } from "../shopify.server";

export async function action({ request }: ActionFunctionArgs) {
  const { topic, shop } = await authenticate.webhook(request);

  // The report reads orders live and does not persist customer or order data.
  if (topic === "SHOP_REDACT") {
    await prisma.session.deleteMany({ where: { shop } });
  }

  return new Response(null, { status: 200 });
}
