import type { ContractUnit } from "../types";

export function contractsForBillingPeriod(
  contracts: ContractUnit[],
  periodsToBill: Array<{ start: string; end: string }>,
  advances: Array<{ tenantId: string }> = [],
): ContractUnit[] {
  const advanceTenantIds = new Set(advances.map((advance) => advance.tenantId));
  return contracts.filter((contract) => {
    if (contract.contract?.tenant_id && advanceTenantIds.has(contract.contract.tenant_id)) return true;
    const periods = contract.member_periods?.length
      ? contract.member_periods
      : [{
          start: contract.lease_start_date ?? contract.contract?.contract_start_date ?? null,
          end: contract.lease_end_date ?? contract.contract?.actual_end_date ?? contract.contract?.contract_end_date ?? null,
        }];
    return periods.some((occupancy) =>
      periodsToBill.some((period) =>
        (!occupancy.start || occupancy.start <= period.end) && (!occupancy.end || occupancy.end >= period.start)));
  });
}
