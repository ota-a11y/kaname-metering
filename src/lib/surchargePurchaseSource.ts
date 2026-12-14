import type { SupabaseClient } from '@supabase/supabase-js';

export type PurchaseInputMethod = 'manual' | 'detail';
export type PurchaseSource = { input_method: PurchaseInputMethod; external_contract_id: string | null; processing_month_offset: -2 | -1 | 0 };
export type PurchaseDetail = { external_contract_id: string; processing_month: string; purchase_period_start: string; purchase_period_end: string; purchase_usage: number; purchase_amount_inclusive: number };
export const manualPurchaseSource: PurchaseSource = { input_method: 'manual', external_contract_id: null, processing_month_offset: 0 };

export function processingMonth(billingMonth: string, offset: number): string {
  const year = Number(billingMonth.slice(0, 4));
  const month = Number(billingMonth.slice(5, 7));
  return new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
}

export async function loadPurchaseSource(client: SupabaseClient, surchargeId: string): Promise<PurchaseSource> {
  const { data, error } = await client.from('asset_meter_surcharge_purchase_source')
    .select('input_method,external_contract_id,processing_month_offset').eq('asset_meter_surcharge_id', surchargeId).maybeSingle();
  if (error) throw new Error(`仕入の参照設定を読み込めませんでした: ${error.message}`);
  return (data ?? manualPurchaseSource) as PurchaseSource;
}

export async function loadPurchaseDetail(client: SupabaseClient, assetId: string, billingMonth: string, source: PurchaseSource): Promise<PurchaseDetail | null> {
  if (!source.external_contract_id) return null;
  const month = processingMonth(billingMonth, source.processing_month_offset);
  const { data, error } = await client.rpc('kanameter_choho_electric_purchase', {
    p_asset_id: assetId, p_external_contract_id: source.external_contract_id, p_processing_month: month,
  });
  if (error) throw new Error(`KANAMEISAI明細を読み込めませんでした: ${error.message}`);
  const detail = (data ?? [])[0] as (PurchaseDetail & { entry_count: number }) | undefined;
  if (!detail) return null;
  if (Number(detail.entry_count) !== 1) throw new Error(`${month.slice(0, 7)}の処理明細が${detail.entry_count}件あります。KANAMEISAIで確認してください。`);
  if (!detail.purchase_period_start || !detail.purchase_period_end || detail.purchase_usage == null || detail.purchase_amount_inclusive == null)
    throw new Error(`${month.slice(0, 7)}の明細に対象期間・使用量・請求額の未登録項目があります。`);
  return detail;
}

export async function loadElectricContracts(client: SupabaseClient, assetId: string): Promise<Array<{ external_contract_id: string; contract_name: string; supplier: string }>> {
  const { data, error } = await client.rpc('kanameter_choho_electric_contract_options', { p_asset_id: assetId });
  if (error) throw new Error(`電気契約を読み込めませんでした: ${error.message}`);
  return data ?? [];
}

export async function savePurchaseSource(client: SupabaseClient, surchargeId: string, source: PurchaseSource): Promise<void> {
  const { error } = await client.from('asset_meter_surcharge_purchase_source').upsert({ asset_meter_surcharge_id: surchargeId, ...source });
  if (error) throw new Error(`仕入の参照設定を保存できませんでした: ${error.message}`);
}
