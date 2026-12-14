import assert from 'node:assert/strict';
import test from 'node:test';
import { loadPurchaseDetail, processingMonth } from './surchargePurchaseSource.ts';

test('請求月から指定した処理月を年またぎでも求める', () => {
  assert.equal(processingMonth('2026-12', -2), '2026-10-01');
  assert.equal(processingMonth('2026-12', -1), '2026-11-01');
  assert.equal(processingMonth('2026-12', 0), '2026-12-01');
  assert.equal(processingMonth('2027-01', -1), '2026-12-01');
});

test('指定した電気契約と処理月の明細を共通DBから読む', async () => {
  const calls = [];
  const client = { rpc: async (name, args) => {
    calls.push([name, args]);
    return { data: [{ external_contract_id: '42', processing_month: '2026-11-01', purchase_period_start: '2026-10-01', purchase_period_end: '2026-10-31', purchase_usage: 100, purchase_amount_inclusive: 11000, entry_count: 1 }], error: null };
  } };
  const detail = await loadPurchaseDetail(client, 'asset', '2026-12', { input_method: 'detail', external_contract_id: '42', processing_month_offset: -1 });
  assert.equal(detail.purchase_usage, 100);
  assert.deepEqual(calls, [['kanameter_choho_electric_purchase', { p_asset_id: 'asset', p_external_contract_id: '42', p_processing_month: '2026-11-01' }]]);
});

test('同じ契約と処理月に複数明細があれば自動合算しない', async () => {
  const client = { rpc: async () => ({ data: [{ entry_count: 2 }], error: null }) };
  await assert.rejects(loadPurchaseDetail(client, 'asset', '2026-12', { input_method: 'detail', external_contract_id: '42', processing_month_offset: -1 }), /2件/);
});
