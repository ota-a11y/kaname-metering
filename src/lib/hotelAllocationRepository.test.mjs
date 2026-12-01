import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

const source = readFileSync(new URL('./hotelAllocationRepository.ts', import.meta.url), 'utf8');
const javascript = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 } }).outputText;
const { isHotelAllocationSchemaMissing, loadHotelAllocationDraft, loadHotelAllocationSettings, saveHotelAllocationDraft, saveHotelAllocationSettings, waitForHotelAllocationWrites } = await import(`data:text/javascript;base64,${Buffer.from(javascript).toString('base64')}`);

test('移行SQL未適用だけをローカル保存への切替条件にする', () => {
  assert.equal(isHotelAllocationSchemaMissing({ code: 'PGRST205' }), true);
  assert.equal(isHotelAllocationSchemaMissing({ code: '42P01' }), true);
  assert.equal(isHotelAllocationSchemaMissing({ code: '42501' }), false);
});

test('設定は物件と分類、引落明細はさらに月で分けてDBから復元できる', async () => {
  const rows = new Map();
  const client = { from(table) { return {
    select() {
      const filters = {};
      const query = { eq(name, value) { filters[name] = value; return query; }, async maybeSingle() {
        return { data: rows.get(`${table}:${filters.asset_id}:${filters.category}:${filters.billing_month ?? ''}`) ?? null, error: null };
      } };
      return query;
    },
    async upsert(value) {
      rows.set(`${table}:${value.asset_id}:${value.category}:${value.billing_month ?? ''}`, value);
      return { error: null };
    },
  }; } };
  await saveHotelAllocationSettings(client, 'osaka', 'electric', { method: 'percentage', items: [{ id: 'a' }] }, { hotel: [], tenant: [] });
  await saveHotelAllocationDraft(client, 'osaka', 'electric', '2026-11', { amount: '2620920', totalUsage: '99865' });
  await waitForHotelAllocationWrites('osaka', 'electric', '2026-11');
  assert.equal((await loadHotelAllocationSettings(client, 'osaka', 'electric')).settings.method, 'percentage');
  assert.equal((await loadHotelAllocationDraft(client, 'osaka', 'electric', '2026-11')).amount, '2620920');
  assert.equal(await loadHotelAllocationDraft(client, 'osaka', 'electric', '2026-10'), null);
  assert.equal(await loadHotelAllocationSettings(client, 'kobe', 'electric'), null);
});

test('同じ月への連続入力は最後の内容が残り、画面遷移前に保存完了を待てる', async () => {
  let saved = '';
  const client = { from() { return { async upsert(row) {
    await new Promise(resolve => setTimeout(resolve, row.draft.amount === '1' ? 20 : 1));
    saved = row.draft.amount;
    return { error: null };
  } }; } };
  const first = saveHotelAllocationDraft(client, 'osaka', 'electric', '2026-11', { amount: '1' });
  const second = saveHotelAllocationDraft(client, 'osaka', 'electric', '2026-11', { amount: '12' });
  await waitForHotelAllocationWrites('osaka', 'electric', '2026-11');
  await Promise.all([first, second]);
  assert.equal(saved, '12');
});
