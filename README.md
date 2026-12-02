# GST Invoice & PDF Printer for Shopify

An embedded Shopify Admin app built from Shopify's React Router template. It reads orders live and provides a paginated order tax summary and a CSV export of the current page. Current amounts come from Shopify in the shop currency and can change after order edits and refunds. Shopify's granted order scopes determine how much history is available.

In the order tax report, open **Preview** on an order and choose **Print / Save as PDF**. The A4 preview uses current Shopify order items, tax lines, and totals. Use **Invoice settings** to choose a prefix and **Assign invoice number** on an order preview to reserve the next number for that order. Prefix changes apply to future assignments. The app stores the order ID and assigned number per shop. The printable document remains a live order summary preview, and the CSV is an accounting worksheet. Issued GST invoices, GSTIN and HSN capture, GSTR-1 and GSTR-3B filing exports, IRP e-invoicing, packing slips, refund documents, email delivery, and Tally and Shopify extensions are outside this initial implementation.

## Run against a development store

Requires Node.js 22.12+, npm, and access to a Shopify Dev Dashboard organization and development store.

```sh
npm ci
cp .env.example .env
npm run setup
npm run dev
```

Select or create the app and development store when Shopify CLI prompts you. Keep the configured scope at `read_orders`. Open the CLI preview and install the app in the development store.

Shopify also requires protected customer data access for the Order object. In the Dev Dashboard, open the linked app and go to **Settings → Access requests → Protected customer data → Manage**. Select **Customer data**, explain that the app uses order numbers, dates, totals, and tax amounts for merchant reports, complete the data protection details, and save. The current report requires Level 1 access. Development-store testing can proceed after saving. Public distribution requires Shopify review. See [Shopify's protected customer data requirements](https://shopify.dev/docs/apps/launch/protected-customer-data).

## Run in Docker

Fill in `.env` with the Shopify app's API key, secret, and public HTTPS URL. Link the corresponding Shopify app configuration and use the same domain for the app URL, auth callback, and webhook endpoints.

```sh
docker compose up --build -d
curl -fsS http://127.0.0.1:3000/healthz
```

Compose binds locally on port 3000. Shopify requires a public HTTPS tunnel or reverse proxy to reach it. The container runs database migrations at startup. Its SQLite database stores Shopify sessions on the `session-data` volume. Use one instance and a persistent volume in this setup.

## GitHub Actions and deployment

Push this project to a GitHub repository with `main` as its default branch. Pull requests and pushes to `main` run Prisma setup, lint, type checking, and a Docker smoke test. Successful builds on `main` publish an image tagged with the Git commit SHA at `ghcr.io/<owner>/<repository>`.

For optional automatic hosting deployments, create an image-backed Render web service using that GHCR image. Give Render registry access if the package is private. Add a persistent disk at `/app/data`, configure the Shopify environment variables from `.env.example` and set `DATABASE_URL=file:/app/data/gst.sqlite` and the health check path to `/healthz`. The disk must be writable by the container's `node` user. Add the GitHub repository variable `ENABLE_RENDER_DEPLOY=true` and the `RENDER_DEPLOY_HOOK` secret in the GitHub `production` environment. The workflow requests deployment of the published image digest. Check Render for rollout status.

Link a production Shopify configuration to the intended Shopify app, set its public HTTPS URL and redirect URL, then release that configuration with `npm run deploy -- --config production`. Shopify CLI releases Shopify app configuration. GitHub Actions publishes and optionally rolls out the web server image. See [Shopify's hosting guide](https://shopify.dev/docs/apps/launch/deployment/deploy-to-hosting-service) and [Render deploy hooks](https://render.com/docs/deploy-hooks).
