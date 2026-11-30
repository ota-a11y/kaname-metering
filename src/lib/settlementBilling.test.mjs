import test from 'node:test';
import assert from 'node:assert/strict';
import { settlementBillingGroupKey, settlementConfirmedGroupKey } from './settlementBilling.ts';

test('同じ請求グループ内でも敷金精算の区画をA/Bそれぞれ分ける', () => {
  const base = { meterBilling: [{ meter_reading_contract_id: 'group' }], contract: { tenant_id: 'tenant' } };
  assert.equal(settlementBillingGroupKey(base), 'group');
  assert.equal(settlementBillingGroupKey({ ...base, settlement_lease_contract_unit_id: 'unit-a' }), 'group:deposit:unit-a');
  assert.equal(settlementBillingGroupKey({ ...base, settlement_lease_contract_unit_id: 'unit-b' }), 'group:deposit:unit-b');
  assert.equal(settlementConfirmedGroupKey({ meter_reading_contract_id: 'group', tenant_id: 'tenant', settlement_lease_contract_unit_id: 'unit-a' }), 'group:deposit:unit-a');
});
