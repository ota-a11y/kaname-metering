import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('./hotelAllocation.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { calculateHotelAllocation, combineMonthlySpecialResults } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);

test('水道の特殊計算結果は前月・当月の同じ項目だけ合算する', () => {
  const current = [{ calculation_id: 'fukushima', result_snapshot: { north: 711.03, guestToilet: 72.934, highRise: 2222.99 } }];
  const previous = [{ calculation_id: 'fukushima', result_snapshot: { north: 500, guestToilet: 50, highRise: 1761.382 } }];
  const [combined] = combineMonthlySpecialResults(current, previous);
  assert.equal(combined.result_snapshot.north, 1211.03);
  assert.ok(Math.abs(Object.values(combined.result_snapshot).reduce((sum, value) => sum + value, 0) - 5318.336) < 1e-8);
  assert.ok(Number.isNaN(combineMonthlySpecialResults(current, [])[0].result_snapshot.north));
});

test('福島の水道は2か月分の使用量を合算してから金額を按分する', () => {
  const group = { hotel: [{ id: 'water', name: 'ホテル水道', meterId: 'water' }], tenant: [] };
  const meters = [{ asset_meter_id: 'water', fixedValue: { usage: 5318.336 } }];
  const draft = { 'fukushima:water:2026-12:amount': '3321964', 'fukushima:water:2026-12:totalUsage': '5486' };
  const result = calculateHotelAllocation('fukushima', 'water', '2026-12', draft, group, meters, []);
  assert.ok(result);
  assert.ok(Math.abs(result.rawHotelUsage - (2311.382 + 3006.954)) < 1e-8);
  assert.equal(result.hotelUsage, 5318);
  assert.equal(result.buildingUsage, 168);
  assert.equal(result.hotelAmount, 3220440);
  assert.equal(result.buildingAmount, 101524);
});

test('福島の電気はホテル使用量とビル使用量で引落額を分ける', () => {
  const group = { hotel: [{ id: 'hotel', name: 'ホテル', meterId: 'hotel' }], tenant: [] };
  const meters = [{ asset_meter_id: 'hotel', fixedValue: { usage: 32775 + 58307 } }];
  const draft = { 'fukushima:electric:2026-11:amount': '4104784', 'fukushima:electric:2026-11:totalUsage': '123524' };
  const result = calculateHotelAllocation('fukushima', 'electric', '2026-11', draft, group, meters, []);
  assert.ok(result);
  assert.equal(result.hotelUsage, 91082);
  assert.equal(result.buildingUsage, 32442);
  assert.equal(result.hotelAmount + result.buildingAmount, 4104784);
});
