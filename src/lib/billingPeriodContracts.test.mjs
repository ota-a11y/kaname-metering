import test from 'node:test';
import assert from 'node:assert/strict';
import { contractsForBillingPeriod } from './billingPeriodContracts.ts';

const contract = (id, tenantId, start, end, unitCode = '303') => ({
  lease_contract_unit_id: id,
  lease_start_date: start,
  lease_end_date: end,
  unit: { unit_code: unitCode, floor_label: '3' },
  contract: { tenant_id: tenantId, contract_start_date: start, actual_end_date: end },
});

test('同じ区画の旧・新テナントを請求期間内なら両方残す', () => {
  const former = contract('old-303', 'carrier', '2026-01-01', '2026-10-31');
  const incoming = contract('new-303', 'kashiwabara', '2026-11-01', null);
  const unrelated = contract('old-304', 'other', '2026-01-01', '2026-09-30', '304');
  const result = contractsForBillingPeriod([former, incoming, unrelated], [{ start: '2026-10-22', end: '2026-11-24' }]);
  assert.deepEqual(result.map((row) => row.lease_contract_unit_id), ['old-303', 'new-303']);
});

test('請求対象期間が異なる小分類と前倒し請求も対象に含める', () => {
  const exiting = contract('old-701', 'kyowa', '2026-01-01', '2026-11-30', '701');
  const incoming = contract('new-701', 'alten', '2026-12-01', null, '701');
  const result = contractsForBillingPeriod([exiting, incoming], [{ start: '2026-12-01', end: '2026-12-31' }], [{ tenantId: 'kyowa' }]);
  assert.deepEqual(result.map((row) => row.lease_contract_unit_id), ['old-701', 'new-701']);
});
