export function surchargeConfirmedUsage(
  rows: Array<{ category: string; source_kind: string; source_id: string; usage_amount: number | null }>,
  subItemId: string,
) {
  return rows.filter((row) => row.category === 'electric' && row.source_kind === 'subItem' && row.source_id === subItemId)
    .reduce((sum, row) => sum + Number(row.usage_amount ?? 0), 0);
}

export function surchargeIncludedSubItemRows<T extends { category: string; source_kind: string; source_id: string }>(
  rows: T[], excludedSubItemIds: ReadonlySet<string>,
): T[] {
  return rows.filter((row) => row.category === 'electric' && row.source_kind === 'subItem' && !excludedSubItemIds.has(row.source_id));
}
