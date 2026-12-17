export type TenantOrderUnit = {
  tenant_id: string | null;
  unit_id: string | null;
  floor_label?: string | null;
  unit_name?: string | null;
  unit_code?: string | null;
};

export type SavedTenantOrder = { tenant_id: string; sort_order: number };

const collator = new Intl.Collator("ja-JP", { numeric: true, sensitivity: "base" });

export function floorOrder(label: string): number {
  const normalized = label.normalize("NFKC").trim().toUpperCase();
  const basement = normalized.match(/^B(\d+)/);
  if (basement) return -Number(basement[1]);
  const numeric = normalized.match(/-?\d+(?:\.\d+)?/);
  if (numeric) return Number(numeric[0]);
  if (normalized.includes("PH") || normalized.includes("屋上")) return 10000;
  return 5000;
}

export function compareTenantUnits(left: TenantOrderUnit, right: TenantOrderUnit): number {
  const leftFloor = left.floor_label ?? "";
  const rightFloor = right.floor_label ?? "";
  return floorOrder(leftFloor) - floorOrder(rightFloor)
    || collator.compare(leftFloor, rightFloor)
    || collator.compare(left.unit_name ?? "", right.unit_name ?? "")
    || collator.compare(left.unit_code ?? "", right.unit_code ?? "");
}

// KANAMEのテナント請求と同じ、保存済み順序とレントロール順の補完規則。
export function orderTenants(rows: TenantOrderUnit[], saved: SavedTenantOrder[]): string[] {
  const floorRank = new Map<string, number>();
  const unitsOf = new Map<string, Set<string>>();
  for (const row of [...rows].sort(compareTenantUnits)) {
    if (!row.tenant_id) continue;
    if (!floorRank.has(row.tenant_id)) floorRank.set(row.tenant_id, floorRank.size);
    if (row.unit_id) unitsOf.set(row.tenant_id, (unitsOf.get(row.tenant_id) ?? new Set()).add(row.unit_id));
  }
  const savedRank = new Map(saved.map((row) => [row.tenant_id, row.sort_order]));
  const ordered = [...floorRank.keys()].filter((id) => savedRank.has(id))
    .sort((left, right) => savedRank.get(left)! - savedRank.get(right)! || floorRank.get(left)! - floorRank.get(right)!);
  const pending = [...floorRank.keys()].filter((id) => !savedRank.has(id));
  const sharesUnit = (left: string, right: string) => [...(unitsOf.get(left) ?? [])].some((unit) => unitsOf.get(right)?.has(unit));
  for (const tenantId of pending) {
    const anchor = ordered.findIndex((other) => sharesUnit(tenantId, other));
    if (anchor >= 0) {
      let position = anchor + 1;
      while (position < ordered.length && !savedRank.has(ordered[position]) && sharesUnit(tenantId, ordered[position])) position += 1;
      ordered.splice(position, 0, tenantId);
      continue;
    }
    const rank = floorRank.get(tenantId)!;
    const before = ordered.findIndex((other) => floorRank.get(other)! > rank);
    if (before >= 0) ordered.splice(before, 0, tenantId);
    else ordered.push(tenantId);
  }
  return ordered;
}
