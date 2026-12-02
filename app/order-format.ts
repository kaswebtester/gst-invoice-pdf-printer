export type MoneySet = { shopMoney: { amount: string; currencyCode: string } };

export const processedDate = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function formatMoney({ amount, currencyCode }: MoneySet["shopMoney"]) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: currencyCode,
  }).format(Number(amount));
}
