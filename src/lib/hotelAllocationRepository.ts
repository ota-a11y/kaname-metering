import type { SupabaseClient } from '@supabase/supabase-js';
import type { UtilityCategory } from '../types';

export type SavedHotelAllocationSettings = {
  settings: Record<string, unknown>;
  meter_group: Record<string, unknown>;
};
export function isHotelAllocationSchemaMissing(error: unknown) {
  const value = error as { code?: string; message?: string } | null;
  return value?.code === 'PGRST205' || value?.code === '42P01'
    || /hotel_allocation.*schema cache|schema cache.*hotel_allocation/i.test(value?.message ?? '');
}
const writeChains = new Map<string, Promise<void>>();
function enqueueWrite(key: string, write: () => Promise<void>) {
  const next = (writeChains.get(key) ?? Promise.resolve()).catch(() => {}).then(write);
  writeChains.set(key, next);
  void next.finally(() => { if (writeChains.get(key) === next) writeChains.delete(key); }).catch(() => {});
  return next;
}
export async function waitForHotelAllocationWrites(assetId: string, category: UtilityCategory, month: string) {
  await Promise.all([
    writeChains.get(`settings:${assetId}:${category}`),
    writeChains.get(`draft:${assetId}:${category}:${month}`),
  ]);
}

export async function loadHotelAllocationSettings(client: SupabaseClient, assetId: string, category: UtilityCategory): Promise<SavedHotelAllocationSettings | null> {
  const { data, error } = await client.from('asset_hotel_utility_allocation_setting')
    .select('settings,meter_group').eq('asset_id', assetId).eq('category', category).maybeSingle();
  if (error) throw error;
  return data as SavedHotelAllocationSettings | null;
}

export async function saveHotelAllocationSettings(client: SupabaseClient, assetId: string, category: UtilityCategory, settings: Record<string, unknown>, meterGroup: Record<string, unknown>) {
  return enqueueWrite(`settings:${assetId}:${category}`, async () => {
    const { error } = await client.from('asset_hotel_utility_allocation_setting').upsert({
      asset_id: assetId, category, settings, meter_group: meterGroup, updated_at: new Date().toISOString(),
    }, { onConflict: 'asset_id,category' });
    if (error) throw error;
  });
}

export async function loadHotelAllocationDraft(client: SupabaseClient, assetId: string, category: UtilityCategory, month: string): Promise<Record<string, string> | null> {
  const { data, error } = await client.from('meter_reading_month_hotel_allocation')
    .select('draft').eq('asset_id', assetId).eq('category', category).eq('billing_month', `${month}-01`).maybeSingle();
  if (error) throw error;
  return data?.draft as Record<string, string> | null ?? null;
}

export async function saveHotelAllocationDraft(client: SupabaseClient, assetId: string, category: UtilityCategory, month: string, draft: Record<string, string>) {
  return enqueueWrite(`draft:${assetId}:${category}:${month}`, async () => {
    const { error } = await client.from('meter_reading_month_hotel_allocation').upsert({
      asset_id: assetId, category, billing_month: `${month}-01`, draft, updated_at: new Date().toISOString(),
    }, { onConflict: 'asset_id,category,billing_month' });
    if (error) throw error;
  });
}
