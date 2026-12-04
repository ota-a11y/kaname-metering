import test from 'node:test';
import assert from 'node:assert/strict';
import { surchargeAssignmentIncluded } from './surchargeAssignment.ts';

test('同一区画を使う前後のテナントには自分の期間だけを算入する', () => {
  const unitIds = new Set(['303']);
  const firstUnitByTenant = new Map([['former', '303'], ['incoming', '303']]);
  const former = { unit_id: '303', tenant_id: 'former' };
  const incoming = { unit_id: '303', tenant_id: 'incoming' };
  assert.equal(surchargeAssignmentIncluded(former, unitIds, firstUnitByTenant, new Set(['former'])), true);
  assert.equal(surchargeAssignmentIncluded(incoming, unitIds, firstUnitByTenant, new Set(['former'])), false);
  assert.equal(surchargeAssignmentIncluded(former, unitIds, firstUnitByTenant, new Set(['incoming'])), false);
  assert.equal(surchargeAssignmentIncluded(incoming, unitIds, firstUnitByTenant, new Set(['incoming'])), true);
});
