import test from 'node:test';
import assert from 'node:assert/strict';
import { isUtilityChargeContract, showsConfiguredFixedCharge } from './fixedChargeContracts.ts';
import { surchargeIncludedSubItemRows } from './surchargeConfirmedUsage.ts';

const contract = (id, unitType = 'office', basics = []) => ({
  lease_contract_unit_id: id,
  unit: { unit_type: unitType },
  basics,
});

test('基本料画面は設定された契約区画だけを表示する', () => {
  const concurrent = contract('concurrent', 'office', [{ category: 'electric', amount: 50379 }]);
  const other = contract('other');
  assert.equal(showsConfiguredFixedCharge(concurrent, 'electric', 'basic', null, {}), true);
  assert.equal(showsConfiguredFixedCharge(other, 'electric', 'basic', null, {}), false);
});

test('基本料のないアンテナでも同じ分類の定額設定があれば基本料画面に表示する', () => {
  const antenna = contract('antenna-contract', 'antenna');
  const fixed = { 'antenna-contract|antenna-electric': 103604 };
  assert.equal(showsConfiguredFixedCharge(antenna, 'electric', 'basic', null, fixed, ['antenna-electric']), true);
  assert.equal(showsConfiguredFixedCharge(antenna, 'water', 'basic', null, fixed, ['water-fixed']), false);
});

test('アンテナの定額は設定された契約区画だけに残り、後継テナントへ引き継がない', () => {
  const former = contract('old-contract', 'antenna');
  const incoming = contract('new-contract', 'antenna');
  const fixed = { 'old-contract|antenna-electric': 1000 };
  assert.equal(showsConfiguredFixedCharge(former, 'electric', 'fixed', 'antenna-electric', fixed), true);
  assert.equal(showsConfiguredFixedCharge(incoming, 'electric', 'fixed', 'antenna-electric', fixed), false);
  assert.equal(isUtilityChargeContract(former, fixed), true);
  assert.equal(isUtilityChargeContract(incoming, fixed), false);
});

test('アンテナの定額は増額分回収額に入り、小分類を対象外にすると外れる', () => {
  const antenna = contract('antenna-contract', 'antenna');
  const fixed = { 'antenna-contract|antenna-electric': 103604 };
  const recoveryContracts = [antenna].filter((row) => isUtilityChargeContract(row, fixed));
  assert.equal(recoveryContracts.length, 1);
  const rows = [{ category: 'electric', source_kind: 'subItem', source_id: 'antenna-electric', amount: 103604 }];
  const recovery = (excludedIds) => surchargeIncludedSubItemRows(rows, excludedIds)
    .reduce((sum, row) => sum + row.amount, 0);
  assert.equal(recovery(new Set()), 103604);
  assert.equal(recovery(new Set(['antenna-electric'])), 0);
});
