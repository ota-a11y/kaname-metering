import test from 'node:test';
import assert from 'node:assert/strict';
import { confirmedTenantGroups, settlementBillingGroupKey, settlementConfirmedGroupKey } from './settlementBilling.ts';

test('同じ請求グループ内でも敷金精算の区画をA/Bそれぞれ分ける', () => {
  const base = { meterBilling: [{ meter_reading_contract_id: 'group' }], contract: { tenant_id: 'tenant' } };
  assert.equal(settlementBillingGroupKey(base), 'group');
  assert.equal(settlementBillingGroupKey({ ...base, settlement_lease_contract_unit_id: 'unit-a' }), 'group:deposit:unit-a');
  assert.equal(settlementBillingGroupKey({ ...base, settlement_lease_contract_unit_id: 'unit-b' }), 'group:deposit:unit-b');
  assert.equal(settlementConfirmedGroupKey({ meter_reading_contract_id: 'group', tenant_id: 'tenant', settlement_lease_contract_unit_id: 'unit-a' }), 'group:deposit:unit-a');
});

test('集計は請求グループをテナント単位にまとめ、KANAMEのテナント順を保つ', () => {
  const rows = [
    { tenant_id: 'second', meter_reading_contract_id: 'split-b', usage_amount: 36.4, amount: 1274 },
    { tenant_id: 'first', meter_reading_contract_id: 'group-a', usage_amount: 12, amount: 400 },
    { tenant_id: 'second', meter_reading_contract_id: 'split-a', usage_amount: 574.2, amount: 20097 },
  ];
  const groups = confirmedTenantGroups(rows, ['first', 'second']);
  assert.deepEqual(groups.map((group) => group.tenantId), ['first', 'second']);
  assert.equal(groups[1].rows.reduce((sum, row) => sum + row.usage_amount, 0), 610.6);
  assert.equal(groups[1].rows.reduce((sum, row) => sum + row.amount, 0), 21371);
});
