import test from 'node:test';
import assert from 'node:assert/strict';
import { surchargeConfirmedUsage } from './surchargeConfirmedUsage.ts';

test('増額分使用量は電灯・空調の小分類確定値を足し、メーター値を再集計しない', () => {
  const rows = [
    { category: 'electric', source_kind: 'subItem', source_id: 'lighting', usage_amount: 574.2 },
    { category: 'electric', source_kind: 'subItem', source_id: 'air', usage_amount: 36.4 },
    { category: 'electric', source_kind: 'surcharge', source_id: 'extra', usage_amount: 610.7 },
  ];
  assert.equal(surchargeConfirmedUsage(rows, 'lighting') + surchargeConfirmedUsage(rows, 'air'), 610.6);
});
