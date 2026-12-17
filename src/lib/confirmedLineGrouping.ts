export function confirmedLineGroupKey(row: {
  effectiveLineItemId: string | null;
  splitByTag: boolean;
  invoiceTagId: string | null;
}): string {
  return `${row.effectiveLineItemId ?? ""}|${row.splitByTag ? row.invoiceTagId ?? "__untagged__" : "__combined__"}`;
}
