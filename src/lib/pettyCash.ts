/** How a bill's or payment's vendor is shown: "Petty Cash · <payee>" for the petty cash vendor. */
export function vendorLabel(
  name: string | null | undefined,
  isPettyCash: boolean | null | undefined,
  payeeName: string | null | undefined,
): string {
  const base = name?.trim() || "Unknown vendor";
  if (!isPettyCash) return base;
  const payee = payeeName?.trim();
  return payee ? `${base} · ${payee}` : base;
}
