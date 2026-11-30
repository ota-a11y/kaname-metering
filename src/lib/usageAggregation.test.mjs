import test from 'node:test';
import assert from 'node:assert/strict';
import { groupUsageByRoundingPolicy, roundAllocationResult, sumUsageThenRound } from './usageAggregation.ts';

test('区画内の複数メーターは生の使用量を合算してから丸める', () => {
  const readings = [{ usage: 6.433 }, { usage: 18.754 }];
  assert.equal(sumUsageThenRound(readings, 0, 'round'), 25);
  assert.equal(sumUsageThenRound([{ usage: 0.4 }, { usage: 0.4 }], 0, 'round'), 1);
});

test('明細の小数桁数を保ち、合計前に丸めない', () => {
  assert.equal(sumUsageThenRound([{ usage: 1.24 }, { usage: 1.24 }], 1, 'round'), 2.5);
  assert.equal(sumUsageThenRound([{ usage: 1.24, usageDigits: 2 }, { usage: 1.24 }], 1, 'round'), 2.48);
});

test('複数区画按分の四捨五入を小分類の切り上げより優先する', () => {
  const rawUsage = 442 * 6804 / (7560 + 18900 + 6804);
  assert.equal(sumUsageThenRound([{ usage: rawUsage }], 0, 'ceil'), 91);
  const groups = groupUsageByRoundingPolicy(
    [{ usage: roundAllocationResult(442, 6804 / (7560 + 18900 + 6804), 0, 'round'), roundingDigits: 0, roundingMode: 'round' }],
    () => 'unit-506', 0, 'ceil',
  );
  assert.equal(groups[0].usage, 90);
});

test('通常メーターは同じ区画で生の使用量を合算してから丸める', () => {
  const groups = groupUsageByRoundingPolicy(
    [{ usage: 0.4, roundingMode: 'round' }, { usage: 0.4, roundingMode: 'round' }],
    () => 'same-unit', 0, 'ceil',
  );
  assert.equal(groups.length, 1);
  assert.equal(groups[0].usage, 1);
});

test('按分済みの整数100と83は区画合計でも183のままにする', () => {
  const allocated = [100.4, 83.4].map((usage) => ({
    usage: roundAllocationResult(usage, 1, 0, 'round'),
    roundingDigits: 0,
    roundingMode: 'round',
  }));
  assert.deepEqual(allocated.map((row) => row.usage), [100, 83]);
  assert.equal(sumUsageThenRound([{ usage: 100.4 }, { usage: 83.4 }], 0, 'round'), 184);
  const groups = groupUsageByRoundingPolicy(allocated, () => 'same-unit', 0, 'ceil');
  assert.equal(groups[0].usage, 183);
});
