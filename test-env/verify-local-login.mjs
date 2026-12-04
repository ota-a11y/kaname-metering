import { createClient } from '@supabase/supabase-js';

const url = 'http://127.0.0.1:54321';
const key = process.env.LOCAL_ANON_KEY;
if (!key) throw new Error('LOCAL_ANON_KEY is required');

const client = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
const { data, error } = await client.auth.signInWithPassword({ email: 'tester@local.test', password: 'LocalTest-2026!' });
if (error || !data.user || !data.session) throw error ?? new Error('Local login failed');

const { data: profiles, error: profileError } = await client.from('user_profiles')
  .select('role,account_status,must_change_password')
  .eq('user_id', data.user.id)
  .limit(1);
if (profileError) throw profileError;
const counts = {};
for (const table of ['asset_master', 'asset_meter', 'meter_reading_month', 'asset_hotel_utility_allocation_setting']) {
  const { count, error: readError } = await client.from(table).select('*', { count: 'exact', head: true });
  if (readError) throw new Error(`${table}: ${readError.message}`);
  counts[table] = count;
}
console.log(JSON.stringify({ login: 'ok', profile: profiles?.[0] ?? null, readableRows: counts }));
