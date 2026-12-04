import type { ContractUnit, MeterReadingRow, TenantAdvanceBilling } from "../types";

// A previous tenant's advance applies to the physical unit after it changes hands.
// Some older flags have no meter-level record, so recover the end date by unit.
export function withPreviousTenantAdvanceEnds(
  meters: MeterReadingRow[], contracts: ContractUnit[], advances: TenantAdvanceBilling[], billingMonth: string,
): MeterReadingRow[] {
  const endByUnit = new Map<string, string>();
  for (const flag of advances.filter((row) => row.billingMonth < billingMonth)) {
    for (const contract of contracts.filter((row) => row.contract?.tenant_id === flag.tenantId)) {
      for (const unitId of contract.member_unit_ids?.length ? contract.member_unit_ids : contract.unit?.unit_id ? [contract.unit.unit_id] : []) {
        if ((endByUnit.get(unitId) ?? "") < flag.terminationDate) endByUnit.set(unitId, flag.terminationDate);
      }
    }
  }
  return meters.map((meter) => {
    if (meter.previousAdvanceEnd) return meter;
    const end = meter.assignments.reduce((latest, assignment) => {
      const candidate = endByUnit.get(assignment.unit_id) ?? "";
      return candidate > latest ? candidate : latest;
    }, "");
    return end ? { ...meter, previousAdvanceEnd: end } : meter;
  });
}
