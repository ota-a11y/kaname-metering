import test from 'node:test';
import assert from 'node:assert/strict';
import { surchargeConfirmedUsage, surchargeIncludedSubItemRows } from './surchargeConfirmedUsage.ts';
import { surchargeConfirmedForGroup, surchargeConfirmedTotalUsageForGroup, surchargeConfirmedUsageForGroups } from './settlementBilling.ts';

test('増額分使用量は電灯・空調の小分類確定値を足し、メーター値を再集計しない', () => {
  const rows = [
    { category: 'electric', source_kind: 'subItem', source_id: 'lighting', usage_amount: 574.2 },
    { category: 'electric', source_kind: 'subItem', source_id: 'air', usage_amount: 36.4 },
    { category: 'electric', source_kind: 'surcharge', source_id: 'extra', usage_amount: 610.7 },
  ];
  assert.equal(surchargeConfirmedUsage(rows, 'lighting') + surchargeConfirmedUsage(rows, 'air'), 610.6);
});

test('集計と増額分は同じ契約グループの小分類確定使用量を参照する', () => {
  const shared = { category: 'electric', meter_reading_contract_id: 'higobashi-203', tenant_id: 'ys' };
  const rows = [
    { ...shared, source_kind: 'subItem', source_id: 'lighting', usage_amount: 574.2 },
    { ...shared, source_kind: 'subItem', source_id: 'air', usage_amount: 36.4 },
    { ...shared, source_kind: 'surcharge', source_id: 'increase', usage_amount: 610.7 },
    { ...shared, meter_reading_contract_id: 'other', source_kind: 'subItem', source_id: 'lighting', usage_amount: 9 },
  ];
  const groups = new Set(['higobashi-203']);
  assert.equal(surchargeConfirmedUsageForGroups(rows, 'lighting', groups)
    + surchargeConfirmedUsageForGroups(rows, 'air', groups), 610.6);
  assert.equal(surchargeConfirmedTotalUsageForGroup(rows, 'electric', 'higobashi-203', new Set()), 610.6);
  assert.equal(surchargeConfirmedTotalUsageForGroup(rows, 'electric', 'other', new Set()), 9);
});

test('対象外の小分類は増額分の回収額と使用量に含めない', () => {
  const rows = [
    { category: 'electric', source_kind: 'subItem', source_id: 'antenna', amount: 103604, usage_amount: 0 },
    { category: 'electric', source_kind: 'subItem', source_id: 'lighting', amount: 25000, usage_amount: 120 },
    { category: 'electric', source_kind: 'surcharge', source_id: 'surcharge', amount: 300, usage_amount: 120 },
  ];
  assert.deepEqual(surchargeIncludedSubItemRows(rows, new Set(['antenna'])), [rows[1]]);
});

test('増額分画面は集計と同じ確定明細の金額を使い、単価から再計算しない', () => {
  const confirmed = [{
    source_kind: 'surcharge', source_id: 'increase', meter_reading_contract_id: 'group-1',
    tenant_id: 'tenant-1', usage_amount: 610.6, amount: 6181,
  }];
  assert.equal(Math.ceil(610.6 * 10.12), 6180);
  assert.deepEqual(surchargeConfirmedForGroup(confirmed, 'increase', 'group-1'), { usage: 610.6, amount: 6181 });
});
