export const invoiceLayouts = {
  classic: "Classic red",
  modern: "Modern indigo",
  minimal: "Minimal black and white",
};

export type InvoiceLayout = keyof typeof invoiceLayouts;

export function isInvoiceLayout(value: string): value is InvoiceLayout {
  return Object.prototype.hasOwnProperty.call(invoiceLayouts, value);
}

export const defaultInvoiceAppearance = {
  layout: "classic" as InvoiceLayout,
  heading: "GST invoice preview",
  footer: "",
  logoUrl: "",
  showLogo: true,
};

export type InvoiceAppearance = typeof defaultInvoiceAppearance;
