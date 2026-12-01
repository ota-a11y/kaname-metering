import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('./hotelAllocation.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { calculateHotelAllocation, calculateOsakaElectricPercentageAllocation, combineMonthlySpecialResults, inspectPercentageAllocation, meterReadingUsage, osakaElectricMeterValues } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);

const osakaItems = [
  { id: 'restaurant', name: 'SK（レストラン）', destination: 'hotel', source: 'percentage', percent: '2', meterIds: [] },
  { id: 'tenant', name: '個別メーター', destination: 'building', source: 'meter', percent: '', meterIds: ['tenant-1', 'tenant-2'] },
  { id: 'tkp', name: 'TKP', destination: 'building', source: 'percentage', percent: '38', meterIds: [] },
];

test('大阪RHの2026年9月使用分はTKPを38％、個別メーターを実績で控除する', () => {
  const draft = {
    'osaka:electric:2026-10:amount': '2620920',
    'osaka:electric:2026-10:totalUsage': '99865',
  };
  const result = calculateOsakaElectricPercentageAllocation('2026-10', draft, osakaItems, { 'tenant-1': { usage: 1300, amount: 47000 }, 'tenant-2': { usage: 119, amount: 4508 } });
  assert.ok(result);
  assert.equal(result.detail.find(row => row.id === 'tkp').usage, 37948.7);
  assert.equal(result.detail.find(row => row.id === 'tkp').amount, 995949.6);
  assert.equal(result.hotelUsage, 60497.3);
  assert.equal(result.hotelAmount, 1573462.4);
  assert.equal(result.buildingUsage, 39367.7);
  assert.equal(result.buildingAmount, 1047457.6);
  assert.equal(result.remainder.usage, 58500);
});

test('大阪RHの2026年9月請求表の電気按分を再現する', () => {
  const result = calculateOsakaElectricPercentageAllocation('2026-09', {
    'osaka:electric:2026-09:amount': '2969289',
    'osaka:electric:2026-09:totalUsage': '127376',
  }, osakaItems, { 'tenant-1': { usage: 1900, amount: 70000 }, 'tenant-2': { usage: 72.79, amount: 1612 } });
  assert.ok(result);
  assert.equal(result.detail.find(row => row.id === 'tkp').usage, 48402.88);
  assert.equal(result.detail.find(row => row.id === 'tkp').amount, 1128329.82);
  assert.equal(result.hotelUsage, 77000.33);
  assert.equal(result.hotelAmount, 1769347.18);
  assert.equal(result.hotelAmount + result.buildingAmount, 2969289);
});

test('メーター参照は使用量と金額を使い、未入力や重複参照を拒否する', () => {
  const draft = { 'osaka:electric:2026-10:amount': '1000', 'osaka:electric:2026-10:totalUsage': '100' };
  assert.equal(calculateOsakaElectricPercentageAllocation('2026-10', draft, osakaItems, {}), null);
  const duplicate = [...osakaItems, { id: 'other', name: '重複', destination: 'hotel', source: 'meter', percent: '', meterIds: ['tenant-1'] }];
  assert.equal(calculateOsakaElectricPercentageAllocation('2026-10', draft, duplicate, { 'tenant-1': { usage: 1, amount: 1 }, 'tenant-2': { usage: 1, amount: 1 } }), null);
  const values = osakaElectricMeterValues([{ asset_meter_id: 'fixed', fixedValue: { mode: 'usage_amount', usage: 12.5, amount: 500 }, subItem: { asset_meter_sub_item_id: 'electric' }, assignments: [] }], [], [], [], [], '2026-10');
  assert.deepEqual(values.fixed, { usage: 12.5, amount: 550 });
  const readingValues = osakaElectricMeterValues([{ asset_meter_id: 'reading', use_reading_input: true, entry: { usage_amount: 999, previous_reading: 100, current_reading: 115.25 }, subItem: { asset_meter_sub_item_id: 'electric', input_mode: 'reading' }, assignments: [] }], [], [], [], [], '2026-10');
  assert.equal(readingValues.reading.usage, 15.25);
});

test('検針値ではなく検針画面と同じ差分使用量を参照する', () => {
  const meter = (previous, current) => ({ use_reading_input: true, subItem: { input_mode: 'reading' }, entry: { previous_reading: previous, current_reading: current, usage_amount: current } });
  assert.ok(Math.abs(meterReadingUsage(meter(41236.4, 41822.3)) - 585.9) < 1e-8);
  assert.ok(Math.abs(meterReadingUsage(meter(37464.1, 38244)) - 779.9) < 1e-8);
  assert.equal(meterReadingUsage({ ...meter(4006.38, 4039.62), subItem: { input_mode: 'reading', aggregation_decimal_digits: 1, usage_rounding_mode: 'round' } }), 33.2);
  assert.equal(meterReadingUsage({ ...meter(998, 3), entry: { previous_reading: 998, current_reading: 3, usage_amount: 5 } }), 5);
});

test('メーター参照項目の金額は引落原単価ではなくメーター金額を使う', () => {
  const meter = { asset_meter_id: 'tenant-meter', use_reading_input: true, entry: { previous_reading: 100, current_reading: 110, usage_amount: 110 },
    subItem: { asset_meter_sub_item_id: 'power', input_mode: 'reading' }, assignments: [] };
  const subItems = [{ asset_meter_sub_item_id: 'power', default_unit_price: 30, tax_mode: 'exclusive', price_mode: 'fixed' }];
  const values = osakaElectricMeterValues([meter], subItems, [], [], [], '2026-10');
  assert.deepEqual(values['tenant-meter'], { usage: 10, amount: 330 });
  const result = calculateOsakaElectricPercentageAllocation('2026-10', {
    'osaka:electric:2026-10:amount': '1000', 'osaka:electric:2026-10:totalUsage': '100',
  }, [
    { id: 'meter', name: 'テナント', destination: 'building', source: 'meter', percent: '', meterIds: ['tenant-meter'] },
    { id: 'rest', name: '残り', destination: 'hotel', source: 'remainder', percent: '', meterIds: [] },
  ], values);
  assert.equal(result?.detail[0].amount, 330);
  assert.equal(result?.detail[0].usage, 10);
});

test('税抜メーター金額は各メーターごとに税込換算し小数点以下を切り捨てる', () => {
  const meters = [101, 102].map((amount, index) => ({ asset_meter_id: `m${index}`, fixedValue: { mode: 'usage_amount', usage: 1, amount }, subItem: { asset_meter_sub_item_id: 'electric' }, assignments: [] }));
  const values = osakaElectricMeterValues(meters, [], [], [], [], '2026-10');
  assert.equal(values.m0.amount, 111);
  assert.equal(values.m1.amount, 112);
  const result = calculateOsakaElectricPercentageAllocation('2026-10', {
    'osaka:electric:2026-10:amount': '1000', 'osaka:electric:2026-10:totalUsage': '100',
  }, [{ id: 'meters', name: 'メーター', destination: 'building', source: 'meter', percent: '', meterIds: ['m0', 'm1'] }], values);
  assert.equal(result?.detail[0].amount, 223);
});

test('項目ごとの比率・按分先と残額の行き先を変更できる', () => {
  const draft = { 'osaka:electric:2026-10:amount': '1000', 'osaka:electric:2026-10:totalUsage': '100' };
  const items = [
    { id: 'a', name: 'ホテル設備', destination: 'hotel', source: 'percentage', percent: '12.5', meterIds: [] },
    { id: 'b', name: 'ビル設備', destination: 'building', source: 'meter', percent: '', meterIds: ['m'] },
  ];
  const result = calculateOsakaElectricPercentageAllocation('2026-10', draft, items, { m: { usage: 10, amount: 80 } }, 'building');
  assert.ok(result);
  assert.deepEqual(result.detail.map(row => [row.name, row.usage, row.amount]), [['ホテル設備', 12.5, 125], ['ビル設備', 10, 80]]);
  assert.equal(result.hotelUsage, 12.5);
  assert.equal(result.buildingAmount, 875);
});

test('残りのすべてを指定した項目へ割り当て、表示順を維持する', () => {
  const draft = { 'osaka:electric:2026-10:amount': '1000', 'osaka:electric:2026-10:totalUsage': '100' };
  const items = [
    { id: 'remaining', name: '残り', destination: 'building', source: 'remainder', percent: '', meterIds: [] },
    { id: 'share', name: 'ホテル分', destination: 'hotel', source: 'percentage', percent: '25', meterIds: [] },
  ];
  const result = calculateOsakaElectricPercentageAllocation('2026-10', draft, items, {});
  assert.ok(result);
  assert.deepEqual(result.detail.map(row => [row.id, row.usage, row.amount]), [['remaining', 75, 750], ['share', 25, 250]]);
  assert.equal(result.buildingAmount, 750);
  assert.equal(calculateOsakaElectricPercentageAllocation('2026-10', draft, [...items, { ...items[0], id: 'another' }], {}), null);
});

test('一部メーターの金額が未設定でも計算できる項目と原因を表示する', () => {
  const items = [
    { id: 'share', name: 'レストラン', destination: 'hotel', source: 'percentage', percent: '2', meterIds: [] },
    { id: 'meter', name: 'テナント', destination: 'building', source: 'meter', percent: '', meterIds: ['m'] },
    { id: 'rest', name: '残り', destination: 'hotel', source: 'remainder', percent: '', meterIds: [] },
  ];
  const preview = inspectPercentageAllocation(items, 100, 1000, { m: { usage: 5, amount: null } });
  assert.deepEqual(preview.details.map(row => [row.usage, row.amount]), [[2, 20], [5, null], [null, null]]);
  assert.match(preview.details[1].issue, /金額を計算できません/);
  const exceeded = inspectPercentageAllocation(items, 100, 1000, { m: { usage: 110, amount: 200 } });
  assert.equal(exceeded.exceeds, true);
});

test('福島・神戸・大阪の設定はそれぞれの請求入力を参照する', () => {
  const items = [{ id: 'share', name: '共通設備', destination: 'building', source: 'percentage', percent: '25', meterIds: [] }];
  const draft = {
    'fukushima:water:2026-12:amount': '1000', 'fukushima:water:2026-12:totalUsage': '80',
    'kobe:electric:2026-12:amount': '2000', 'kobe:electric:2026-12:totalUsage': '100',
  };
  const fukushima = calculateOsakaElectricPercentageAllocation('2026-12', draft, items, {}, 'hotel', 'fukushima', 'water');
  const kobe = calculateOsakaElectricPercentageAllocation('2026-12', draft, items, {}, 'hotel', 'kobe', 'electric');
  assert.equal(fukushima?.buildingAmount, 250);
  assert.equal(fukushima?.buildingUsage, 20);
  assert.equal(kobe?.buildingAmount, 500);
  assert.equal(kobe?.buildingUsage, 25);
});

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
