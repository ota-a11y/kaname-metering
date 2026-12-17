import type { ContractUnit, UtilityCategory } from "../types";

export type FixedChargeFocus = "basic" | "fixed" | "all";

// 定額は契約区画IDに紐づける。同じ物理区画でもテナントが入れ替われば別の契約区画になる。
export function isUtilityChargeContract(
  contract: ContractUnit,
  fixedCharges: Record<string, number>,
  meters: Array<{ assignments: Array<{ unit_id: string; tenant_id?: string | null }> }> = [],
): boolean {
  const kind = (contract.unit?.unit_type ?? "").toLowerCase();
  if (["office", "warehouse", "storage", "signage"].includes(kind)) return true;
  if (kind !== "antenna") return false;
  return contract.basics.some((item) => Number(item.amount) !== 0)
    || Object.entries(fixedCharges).some(([key, amount]) => key.startsWith(`${contract.lease_contract_unit_id}|`) && Number(amount) !== 0)
    || meters.some((meter) => meter.assignments.some((assignment) =>
      assignment.unit_id === contract.unit?.unit_id
      || (assignment.tenant_id != null && assignment.tenant_id === contract.contract?.tenant_id)));
}

export function showsConfiguredFixedCharge(
  contract: ContractUnit,
  category: UtilityCategory,
  focus: FixedChargeFocus,
  subItemId: string | null,
  fixedCharges: Record<string, number>,
  fixedSubItemIds: string[] = [],
): boolean {
  if (focus === "all") return true;
  if (focus === "basic") return contract.basics.some((item) => item.category === category)
    || fixedSubItemIds.some((id) => Number(fixedCharges[`${contract.lease_contract_unit_id}|${id}`] ?? 0) !== 0);
  return subItemId != null && Number(fixedCharges[`${contract.lease_contract_unit_id}|${subItemId}`] ?? 0) !== 0;
}
