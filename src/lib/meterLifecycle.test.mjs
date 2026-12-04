import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceEligible, effectiveMeterPeriod, exchangeUsage, isAdvanceDisplayMeter, splitAdvanceMeter, subtractMeterValues } from './meterLifecycle.ts';
import { splitMeterReading } from './turnoverMeterSplit.ts';
import { withPreviousTenantAdvanceEnds } from './tenantAdvancePeriod.ts';

test('701区画の前テナントの前倒し後は新テナントの期間を12/1から始める', () => {
  const meters = [{ assignments: [{ unit_id: '701' }], previousAdvanceEnd: null }];
  const contracts = [{ contract: { tenant_id: 'former' }, unit: { unit_id: '701' } }, { contract: { tenant_id: 'incoming' }, unit: { unit_id: '701' } }];
  const advances = [{ tenantId: 'former', billingMonth: '2026-11', terminationDate: '2026-11-30' }];
  const [meter] = withPreviousTenantAdvanceEnds(meters, contracts, advances, '2026-12');
  assert.deepEqual(effectiveMeterPeriod({ start: '2026-11-25', end: '2026-12-24' }, null, meter.previousAdvanceEnd), { start: '2026-12-01', end: '2026-12-24' });
});

test('交換月の旧・新メーターの指針を別々に計算する', () => {
  assert.deepEqual(exchangeUsage(100, 130, 5, 25), { oldUsage: 30, newUsage: 20, totalUsage: 50 });
  assert.deepEqual(exchangeUsage(100, 130, 0, 20), { oldUsage: 30, newUsage: 20, totalUsage: 50 });
  assert.throws(() => exchangeUsage(100, 90, 0, 20), /指針/);
});

test('前倒ししたメーター使用量を通常分と独立させる', () => {
  const meter = { advanceBilling: { regularEnd: '2026-11-25', advanceEnd: '2026-11-30' },
    turnoverBreaks: [{ date: '2026-11-25', reading: 145, usage: null }],
    entry: { previous_reading: 100, current_reading: 160, usage_amount: 60 } };
  const parts = splitAdvanceMeter(meter);
  assert.equal(parts.regular.entry.usage_amount, 45);
  assert.equal(parts.advance.entry.usage_amount, 15);
  assert.deepEqual(parts.regular.turnoverBreaks, []);
});

test('前倒し使用量の差分は入力した小数桁で表す', () => {
  assert.equal(subtractMeterValues(133, 41.66), 91.34);
  assert.equal(subtractMeterValues(0.3, 0.2), 0.1);
  const parts = splitAdvanceMeter({
    advanceBilling: { regularEnd: '2026-11-24', advanceEnd: '2026-11-30' },
    turnoverBreaks: [{ date: '2026-11-24', reading: null, usage: 41.66 }],
    entry: { previous_reading: null, current_reading: null, usage_amount: 133 },
  });
  assert.equal(parts.advance.entry.usage_amount, 91.34);
});

test('交換前後のメーターも前倒し期間の行だけを下の表へ分ける', () => {
  const advanceBilling = { regularEnd: '2026-11-24', advanceEnd: '2026-11-30' };
  const rows = [
    { advanceBilling, turnoverPart: { start: '2026-10-22', end: '2026-10-31' }, exchangePart: { side: 'old' } },
    { advanceBilling, turnoverPart: { start: '2026-11-01', end: '2026-11-24' }, exchangePart: { side: 'new' } },
    { advanceBilling, turnoverPart: { start: '2026-11-25', end: '2026-11-30' }, exchangePart: { side: 'new' } },
  ];
  assert.deepEqual(rows.map(isAdvanceDisplayMeter), [false, false, true]);
});

test('交換後の新指針と旧指針を直接引かずに前倒し分を分割する', () => {
  const meter = {
    advanceBilling: { regularEnd: '2026-11-24', advanceEnd: '2026-11-30' },
    exchanges: [{ date: '2026-10-31', oldName: '旧', newName: '新' }],
    turnoverBreaks: [{ date: '2026-11-24', reading: 20, usage: null }],
    entry: { previous_reading: 1000, exchange_removed_reading: 1050,
      exchange_installed_reading: 0, current_reading: 25, usage_amount: 75 },
  };
  const parts = splitAdvanceMeter(meter, { start: '2026-10-22', end: '2026-11-24' });
  assert.equal(parts.regular.entry.usage_amount, 70);
  assert.equal(parts.advance.entry.usage_amount, 5);
});

test('交換時の新メーター指針が未入力なら負の通常使用量を作らない', () => {
  const parts = splitAdvanceMeter({
    advanceBilling: { regularEnd: '2026-11-24', advanceEnd: '2026-11-30' },
    exchanges: [{ date: '2026-10-31', oldName: '旧', newName: '新' }],
    turnoverBreaks: [{ date: '2026-11-24', reading: 20, usage: null }],
    entry: { previous_reading: 9901, exchange_removed_reading: 9916,
      exchange_installed_reading: null, current_reading: null, usage_amount: null },
  }, { start: '2026-10-22', end: '2026-11-24' });
  assert.equal(parts.regular.entry.usage_amount, null);
  assert.equal(parts.advance, null);
});

test('固定値の前倒し分を通常期間の日数で按分する', () => {
  const meter = { advanceBilling: { regularEnd: '2026-11-25', advanceEnd: '2026-11-30' },
    fixedValue: { mode: 'usage_amount', usage: 31, amount: 3100 }, turnoverBreaks: [], entry: null };
  const parts = splitAdvanceMeter(meter, { start: '2026-10-26', end: '2026-11-25' });
  assert.equal(parts.regular.fixedValue.usage, 31);
  assert.equal(parts.advance.fixedValue.usage, 5);
  assert.equal(parts.advance.fixedValue.amount, 500);
});

test('11/26～30の前倒し分を当月に含め、次月は12/1から始める', () => {
  assert.equal(advanceEligible('2026-11-25', '2026-11-30'), true);
  assert.equal(advanceEligible('2026-11-25', '2026-12-26'), false);
  const current = effectiveMeterPeriod({ start: '2026-10-26', end: '2026-11-25' },
    { regularEnd: '2026-11-25', advanceEnd: '2026-11-30' }, null);
  assert.deepEqual(current, { start: '2026-10-26', end: '2026-11-30' });
  assert.deepEqual(splitMeterReading('reading', current, 100, 160, [
    { date: '2026-11-25', reading: 145, usage: null },
  ]).map(({ start, end, usage }) => ({ start, end, usage })), [
    { start: '2026-10-26', end: '2026-11-25', usage: 45 },
    { start: '2026-11-26', end: '2026-11-30', usage: 15 },
  ]);
  assert.deepEqual(effectiveMeterPeriod({ start: '2026-11-26', end: '2026-12-25' }, null, '2026-11-30'),
    { start: '2026-12-01', end: '2026-12-25' });
});
