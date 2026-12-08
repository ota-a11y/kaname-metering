import type { ContractUnit } from '../types';

export function settlementBillingGroupKey(contract: ContractUnit | undefined): string {
  const base = contract?.meterBilling[0]?.meter_reading_contract_id ?? contract?.contract?.tenant_id ?? 'unassigned';
  return contract?.settlement_lease_contract_unit_id ? `${base}:deposit:${contract.settlement_lease_contract_unit_id}` : base;
}

export function settlementConfirmedGroupKey(row: { meter_reading_contract_id: string | null; tenant_id: string; settlement_lease_contract_unit_id?: string | null }): string {
  const base = row.meter_reading_contract_id ?? row.tenant_id;
  return row.settlement_lease_contract_unit_id ? `${base}:deposit:${row.settlement_lease_contract_unit_id}` : base;
}

export function confirmedTenantGroups<T extends { tenant_id: string }>(
  rows: T[], orderedTenantIds: Array<string | null | undefined>,
): Array<{ tenantId: string; rows: T[] }> {
  const tenantIds = new Set(rows.map((row) => row.tenant_id));
  return [...new Set([...orderedTenantIds.filter((id): id is string => Boolean(id)), ...tenantIds])]
    .filter((id) => tenantIds.has(id))
    .map((tenantId) => ({ tenantId, rows: rows.filter((row) => row.tenant_id === tenantId) }));
}

export function surchargeConfirmedUsageForGroups(
  rows: Array<{ category: string; source_kind: string; source_id: string; usage_amount: number | null;
    meter_reading_contract_id: string | null; tenant_id: string; settlement_lease_contract_unit_id?: string | null }>,
  subItemId: string,
  groupKeys: ReadonlySet<string>,
) {
  return rows.filter((row) => row.category === 'electric' && row.source_kind === 'subItem'
    && row.source_id === subItemId && groupKeys.has(settlementConfirmedGroupKey(row)))
    .reduce((sum, row) => sum + Number(row.usage_amount ?? 0), 0);
}

export function surchargeConfirmedTotalUsageForGroup(
  rows: Array<{ category: string; source_kind: string; source_id: string; usage_amount: number | null;
    meter_reading_contract_id: string | null; tenant_id: string; settlement_lease_contract_unit_id?: string | null }>,
  category: string,
  groupKey: string,
  excludedSubItemIds: ReadonlySet<string>,
) {
  return rows.filter((row) => settlementConfirmedGroupKey(row) === groupKey
    && row.category === category && row.source_kind === 'subItem' && !excludedSubItemIds.has(row.source_id))
    .reduce((sum, row) => sum + Number(row.usage_amount ?? 0), 0);
}

export function surchargeConfirmedForGroup(
  rows: Array<{ source_kind: string; source_id: string; meter_reading_contract_id: string | null; tenant_id: string; settlement_lease_contract_unit_id?: string | null; usage_amount: number | null; amount: number | null }>,
  surchargeId: string,
  groupKey: string,
) {
  const matches = rows.filter((row) => row.source_kind === 'surcharge' && row.source_id === surchargeId
    && settlementConfirmedGroupKey(row) === groupKey);
  return {
    usage: matches.reduce((sum, row) => sum + Number(row.usage_amount ?? 0), 0),
    amount: matches.reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
  };
}
