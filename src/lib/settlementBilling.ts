import type { ContractUnit } from '../types';

export function settlementBillingGroupKey(contract: ContractUnit | undefined): string {
  const base = contract?.meterBilling[0]?.meter_reading_contract_id ?? contract?.contract?.tenant_id ?? 'unassigned';
  return contract?.settlement_lease_contract_unit_id ? `${base}:deposit:${contract.settlement_lease_contract_unit_id}` : base;
}

export function settlementConfirmedGroupKey(row: { meter_reading_contract_id: string | null; tenant_id: string; settlement_lease_contract_unit_id?: string | null }): string {
  const base = row.meter_reading_contract_id ?? row.tenant_id;
  return row.settlement_lease_contract_unit_id ? `${base}:deposit:${row.settlement_lease_contract_unit_id}` : base;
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
