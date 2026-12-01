import { useEffect, useRef, useState } from 'react';
import { loadAssetUtilitySettings, loadContractUnits, loadMeterReadings, loadMeteringConfiguration, loadMeterUnitPriceCalculations } from '../lib/meteringRepository';
import { supabase } from '../lib/supabase';
import { isHotelAllocationSchemaMissing, loadHotelAllocationDraft, loadHotelAllocationSettings, saveHotelAllocationDraft, saveHotelAllocationSettings } from '../lib/hotelAllocationRepository';
import { calculateHotelAllocation, calculateOsakaElectricPercentageAllocation, combineMonthlySpecialResults, inspectPercentageAllocation, meterReadingUsage, osakaElectricMeterValues, type OsakaElectricAllocationItem } from '../lib/hotelAllocation';
import { fukushimaAllocationName } from '../lib/specialCalculation';
import type { Asset, AssetUtilitySetting, ContractUnit, MeterReadingRow, MeterSubItem, MeterUnitPriceCalculation } from '../types';

type Building = 'fukushima' | 'osaka' | 'kobe';
type Utility = 'electric' | 'water' | 'gas';
type MeterItem = { id: string; name: string; meterId: string; referenceMethod?: 'meter' | 'special'; specialKey?: string };
type MeterGroup = { hotel: MeterItem[]; tenant: MeterItem[] };
type SpecialDefinition = { id: string; name: string; definition: { fields: Array<{ key: string; label: string; source: string }> }; subItem: { category: Utility } };
type SpecialResult = { calculation_id: string; result_snapshot: Record<string, number> };
const names: Record<Building, string> = { fukushima: '福島', osaka: '大阪RH', kobe: '神戸' };
const utilities: Record<Building, Utility[]> = { fukushima: ['electric', 'water'], osaka: ['electric', 'water', 'gas'], kobe: ['electric'] };
const utilityNames: Record<Utility, string> = { electric: '電気', water: '水道', gas: 'ガス' };
const units: Record<Utility, string> = { electric: 'kWh', water: '㎥', gas: '㎥' };
const numeric = (raw: string) => raw.trim() === '' ? null : Number(raw.replace(/,/g, ''));
const usageOf = meterReadingUsage;
const format = (value: number) => value.toLocaleString('ja-JP', { maximumFractionDigits: 12 });
const formatInteger = (value: number) => Math.round(value).toLocaleString('ja-JP');
const defaultGroup = (utility: Utility): MeterGroup => ({ hotel: [{ id: 'hotelMain', name: utility === 'water' ? 'ホテル水道メーター' : 'ホテル棟使用量メーター', meterId: '' }], tenant: [] });
const recovery = (key: string): Record<string, unknown> => {
  if (!import.meta.env.DEV) return {};
  try { return JSON.parse(import.meta.env[key] ?? '{}') as Record<string, unknown>; }
  catch { return {}; }
};
type OsakaSettings = { method: 'percentage' | 'meter'; remainderDestination: 'hotel' | 'building'; items: OsakaElectricAllocationItem[] };
const defaultOsakaSettings = (): OsakaSettings => ({ method: 'percentage', remainderDestination: 'hotel', items: [
  { id: 'restaurant', name: 'SK（レストラン）', destination: 'hotel', source: 'percentage', percent: '2', meterIds: [] },
  { id: 'tenant', name: '個別メーターテナント', destination: 'building', source: 'meter', percent: '2', meterIds: [] },
  { id: 'tkp', name: 'TKP', destination: 'building', source: 'percentage', percent: '38', meterIds: [] },
  { id: 'remainder', name: '残りのすべて', destination: 'hotel', source: 'remainder', percent: '', meterIds: [] },
] });
const withRemainder = (settings: OsakaSettings): OsakaSettings => settings.items.some(item => item.source === 'remainder')
  ? settings : { ...settings, items: [...settings.items, { id: crypto.randomUUID(), name: '残りのすべて', destination: settings.remainderDestination, source: 'remainder', percent: '', meterIds: [] }] };
const draftFields = ['periodStart', 'periodEnd', 'totalUsage', 'amount', 'previousHotelUsage'];

export function HotelUtilityAllocation({ assets, initialMonth, initialBuilding = 'kobe', initialUtility = 'electric', onMonthChange, onOpenMetering }: { assets: Asset[]; initialMonth: string; initialBuilding?: Building; initialUtility?: Utility; onMonthChange?: (month: string) => void; onOpenMetering: (assetId: string, month: string, utility: Utility) => void }) {
  const [building, setBuilding] = useState<Building>(initialBuilding);
  const [utility, setUtility] = useState<Utility>(initialUtility);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const draggedItemId = useRef<string | null>(null);
  const [osakaSettings, setOsakaSettings] = useState<OsakaSettings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('kanameter-osaka-electric-allocation-settings') ?? 'null') as Partial<OsakaSettings> | null;
      return saved?.items && (saved.method === 'percentage' || saved.method === 'meter') ? withRemainder({ ...defaultOsakaSettings(), ...saved } as OsakaSettings) : defaultOsakaSettings();
    } catch { return defaultOsakaSettings(); }
  });
  const [otherSettings, setOtherSettings] = useState<Record<string, OsakaSettings>>(() => {
    try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem('kanameter-hotel-allocation-settings') ?? '{}') as Record<string, OsakaSettings>).map(([key, value]) => [key, withRemainder(value)])); }
    catch { return {}; }
  });
  const [osakaContracts, setOsakaContracts] = useState<ContractUnit[]>([]);
  const [osakaSubItems, setOsakaSubItems] = useState<MeterSubItem[]>([]);
  const [osakaUtilitySettings, setOsakaUtilitySettings] = useState<AssetUtilitySetting[]>([]);
  const [osakaPriceCalculations, setOsakaPriceCalculations] = useState<MeterUnitPriceCalculation[]>([]);
  const [osakaConfigLoadedKey, setOsakaConfigLoadedKey] = useState('');
  const [months, setMonths] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Record<string, string>>(() => {
    const recovered = recovery('VITE_KOBE_ALLOCATION_RECOVERY_DRAFT') as Record<string, string>;
    try { return { ...recovered, ...JSON.parse(localStorage.getItem('kanameter-hotel-allocation-draft') ?? '{}') as Record<string, string> }; }
    catch { return recovered; }
  });
  const [groups, setGroups] = useState<Record<string, MeterGroup>>(() => {
    const recovered = recovery('VITE_KOBE_ALLOCATION_RECOVERY_METERS') as Record<string, MeterGroup>;
    try {
      const saved = { ...recovered, ...JSON.parse(localStorage.getItem('kanameter-hotel-allocation-meters') ?? '{}') as Record<string, MeterGroup> };
      if (saved['kobe:electric']) return saved;
      const legacy = (role: string) => draft[`kobe:electric:meter:${role}`] ?? '';
      if (!['hotelMain', 'sevenEleven', 'kudo', 'taisei'].some(legacy)) return saved;
      return { ...saved, 'kobe:electric': {
        hotel: [{ id: 'hotelMain', name: 'ホテル棟使用量メーター', meterId: legacy('hotelMain') }],
        tenant: [['sevenEleven', 'セブン-イレブン'], ['kudo', 'クドウ'], ['taisei', '大成観光開発']]
          .filter(([role]) => legacy(role))
          .map(([role, name]) => ({ id: role, name, meterId: legacy(role) })),
      } };
    } catch { return recovered; }
  });
  const [meters, setMeters] = useState<MeterReadingRow[]>([]);
  const [previousMeters, setPreviousMeters] = useState<MeterReadingRow[]>([]);
  const [meterLoadedKey, setMeterLoadedKey] = useState('');
  const [specialDefinitions, setSpecialDefinitions] = useState<SpecialDefinition[]>([]);
  const [specialResults, setSpecialResults] = useState<SpecialResult[]>([]);
  const [previousSpecialResults, setPreviousSpecialResults] = useState<SpecialResult[]>([]);
  const [specialLoadedKey, setSpecialLoadedKey] = useState('');
  const [specialError, setSpecialError] = useState('');
  const [specialLoading, setSpecialLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState('');
  const [dbAvailable, setDbAvailable] = useState(true);
  const [loadedSettingsKey, setLoadedSettingsKey] = useState('');
  const [loadedDraftKey, setLoadedDraftKey] = useState('');
  const dirtySettingsKeys = useRef(new Set<string>());
  const dirtyDraftKeys = useRef(new Set<string>());
  const monthKey = `${building}:${utility}`;
  const asset = assets.find(row => building === 'kobe' ? /神戸.*ツイン|ツイン.*神戸/.test(row.asset_name) : building === 'fukushima' ? /福島/.test(row.asset_name) : row.short_name === '大阪RH（ビル）' || row.asset_name === '大阪リバーサイドホテル会館棟');
  const settingsDbKey = `${asset?.asset_id ?? ''}:${utility}`;
  const settings = monthKey === 'osaka:electric' ? osakaSettings : otherSettings[monthKey] ?? { method: 'meter' as const, remainderDestination: 'hotel' as const, items: [] };
  const updateSettings = (change: (current: OsakaSettings) => OsakaSettings) => {
    dirtySettingsKeys.current.add(settingsDbKey);
    if (monthKey === 'osaka:electric') setOsakaSettings(change);
    else setOtherSettings(current => ({ ...current, [monthKey]: change(current[monthKey] ?? { method: 'meter', remainderDestination: 'hotel', items: [] }) }));
  };
  const month = months[monthKey] ?? initialMonth;
  const draftDbKey = `${settingsDbKey}:${month}`;
  const previousMonth = (() => { const [year, number] = month.split('-').map(Number); const date = new Date(Date.UTC(year, number - 2, 1)); return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`; })();
  const fukushimaDefinition = building === 'fukushima' ? specialDefinitions.find(definition => definition.name === fukushimaAllocationName(utility === 'water' ? 'water' : 'electric')) : undefined;
  const defaultFukushimaGroup: MeterGroup | undefined = fukushimaDefinition && { hotel: [{ id: 'hotelUsage', name: 'ホテル側使用量合計', meterId: '', referenceMethod: 'special', specialKey: `${fukushimaDefinition.id}:usage` }], tenant: [] };
  const savedGroup = groups[monthKey];
  const group = savedGroup?.hotel.some(row => row.meterId || row.specialKey) || savedGroup?.tenant.length
    ? savedGroup : defaultFukushimaGroup ?? savedGroup ?? defaultGroup(utility);
  const updateGroup = (next: MeterGroup) => { dirtySettingsKeys.current.add(settingsDbKey); setGroups(current => ({ ...current, [monthKey]: next })); };
  const updateAllocationItem = (id: string, patch: Partial<OsakaElectricAllocationItem>) => updateSettings(current => ({ ...current, items: current.items.map(item => item.id === id ? { ...item, ...patch } : item) }));
  const moveAllocationItem = (sourceId: string, targetId: string) => updateSettings(current => {
    const from = current.items.findIndex(item => item.id === sourceId);
    const to = current.items.findIndex(item => item.id === targetId);
    if (from < 0 || to < 0 || from === to) return current;
    const items = [...current.items];
    items.splice(to, 0, ...items.splice(from, 1));
    return { ...current, items };
  });
  const updateMeter = (section: keyof MeterGroup, id: string, patch: Partial<MeterItem>) => updateGroup({ ...group, [section]: group[section].map(row => row.id === id ? { ...row, ...patch } : row) });
  const addMeter = (section: keyof MeterGroup) => updateGroup({ ...group, [section]: [...group[section], { id: crypto.randomUUID(), name: '', meterId: '' }] });
  const removeMeter = (section: keyof MeterGroup, id: string) => updateGroup({ ...group, [section]: group[section].filter(row => row.id !== id) });
  const fieldKey = (field: string) => field.startsWith('meter:') ? `${building}:${utility}:${field}` : `${building}:${utility}:${month}:${field}`;
  const get = (field: string) => draft[fieldKey(field)] ?? '';
  const set = (field: string, value: string) => { dirtyDraftKeys.current.add(draftDbKey); setDraft(current => ({ ...current, [fieldKey(field)]: value })); };
  useEffect(() => { localStorage.setItem('kanameter-hotel-allocation-draft', JSON.stringify(draft)); }, [draft]);
  useEffect(() => { localStorage.setItem('kanameter-hotel-allocation-meters', JSON.stringify(groups)); }, [groups]);
  useEffect(() => { localStorage.setItem('kanameter-osaka-electric-allocation-settings', JSON.stringify(osakaSettings)); }, [osakaSettings]);
  useEffect(() => { localStorage.setItem('kanameter-hotel-allocation-settings', JSON.stringify(otherSettings)); }, [otherSettings]);
  useEffect(() => {
    if (!asset) return;
    let active = true;
    setLoadedSettingsKey('');
    void loadHotelAllocationSettings(supabase!, asset.asset_id, utility).then(async saved => {
      if (!active) return;
      if (saved) {
        const incoming = saved.settings as Partial<OsakaSettings>;
        const normalized = withRemainder({ method: incoming.method === 'percentage' ? 'percentage' : 'meter', remainderDestination: incoming.remainderDestination === 'building' ? 'building' : 'hotel', items: Array.isArray(incoming.items) ? incoming.items : [] });
        if (monthKey === 'osaka:electric') setOsakaSettings(normalized);
        else setOtherSettings(current => ({ ...current, [monthKey]: normalized }));
        setGroups(current => saved.meter_group && Array.isArray(saved.meter_group.hotel)
          ? { ...current, [monthKey]: saved.meter_group as MeterGroup }
          : Object.fromEntries(Object.entries(current).filter(([key]) => key !== monthKey)));
      } else {
        const localGroup = groups[monthKey];
        const hasLocalSettings = monthKey === 'osaka:electric' || Boolean(otherSettings[monthKey]) || Boolean(localGroup);
        if (hasLocalSettings) await saveHotelAllocationSettings(supabase!, asset.asset_id, utility, settings as unknown as Record<string, unknown>, (localGroup ?? {}) as Record<string, unknown>);
      }
      if (active) setLoadedSettingsKey(settingsDbKey);
    }).catch((reason: Error) => { if (active) { if (isHotelAllocationSchemaMissing(reason)) { setDbAvailable(false); setStorageError('DB移行SQLが未適用のため、現在のブラウザーに下書きを保存しています'); } else setStorageError(`按分設定をDBから読み込めませんでした：${reason.message}`); setLoadedSettingsKey(settingsDbKey); } });
    return () => { active = false; };
  }, [asset?.asset_id, monthKey]);
  useEffect(() => {
    if (!asset) return;
    let active = true;
    setLoadedDraftKey('');
    void loadHotelAllocationDraft(supabase!, asset.asset_id, utility, month).then(async saved => {
      if (!active) return;
      const prefix = `${monthKey}:${month}:`;
      if (saved) {
        setDraft(current => {
          const next = { ...current };
          for (const field of draftFields) delete next[`${prefix}${field}`];
          for (const [field, value] of Object.entries(saved)) if (draftFields.includes(field)) next[`${prefix}${field}`] = String(value);
          return next;
        });
      } else {
        const local = Object.fromEntries(draftFields.map(field => [field, draft[`${prefix}${field}`] ?? '']).filter(([, value]) => value !== ''));
        if (Object.keys(local).length) await saveHotelAllocationDraft(supabase!, asset.asset_id, utility, month, local);
      }
      if (active) setLoadedDraftKey(draftDbKey);
    }).catch((reason: Error) => { if (active) { if (isHotelAllocationSchemaMissing(reason)) { setDbAvailable(false); setStorageError('DB移行SQLが未適用のため、現在のブラウザーに下書きを保存しています'); } else setStorageError(`引落明細をDBから読み込めませんでした：${reason.message}`); setLoadedDraftKey(draftDbKey); } });
    return () => { active = false; };
  }, [asset?.asset_id, monthKey, month]);
  useEffect(() => {
    if (!asset || !dbAvailable || loadedSettingsKey !== settingsDbKey || !dirtySettingsKeys.current.has(settingsDbKey)) return;
    const key = settingsDbKey;
    void saveHotelAllocationSettings(supabase!, asset.asset_id, utility, settings as unknown as Record<string, unknown>, (groups[monthKey] ?? {}) as Record<string, unknown>)
      .then(() => dirtySettingsKeys.current.delete(key))
      .catch((reason: Error) => setStorageError(`按分設定をDBへ保存できませんでした：${reason.message}`));
  }, [osakaSettings, otherSettings, groups, loadedSettingsKey, settingsDbKey, dbAvailable]);
  useEffect(() => {
    if (!asset || !dbAvailable || loadedDraftKey !== draftDbKey || !dirtyDraftKeys.current.has(draftDbKey)) return;
    const key = draftDbKey;
    const prefix = `${monthKey}:${month}:`;
    const monthly = Object.fromEntries(draftFields.map(field => [field, draft[`${prefix}${field}`] ?? '']));
    void saveHotelAllocationDraft(supabase!, asset.asset_id, utility, month, monthly)
      .then(() => dirtyDraftKeys.current.delete(key))
      .catch((reason: Error) => setStorageError(`引落明細をDBへ保存できませんでした：${reason.message}`));
  }, [draft, loadedDraftKey, draftDbKey, dbAvailable]);
  useEffect(() => {
    if (!asset) return;
    let active = true;
    setOsakaConfigLoadedKey('');
    void Promise.all([loadContractUnits(supabase!, asset.asset_id, month), loadMeteringConfiguration(supabase!, asset.asset_id), loadAssetUtilitySettings(supabase!, asset.asset_id), loadMeterUnitPriceCalculations(supabase!, asset.asset_id, month)])
      .then(([contracts, configuration, utilitySettings, calculations]) => { if (active) { setOsakaContracts(contracts); setOsakaSubItems(configuration.subItems); setOsakaUtilitySettings(utilitySettings); setOsakaPriceCalculations(calculations); setOsakaConfigLoadedKey(`${asset.asset_id}:${month}`); } })
      .catch((reason: Error) => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [asset?.asset_id, building, utility, month]);
  useEffect(() => {
    if (!asset) { setMeters([]); setPreviousMeters([]); setMeterLoadedKey(''); return; }
    let active = true;
    setLoading(true); setError(''); setMeters([]); setPreviousMeters([]); setMeterLoadedKey('');
    void Promise.all([loadMeterReadings(supabase!, asset.asset_id, month, utility),
      ...(building === 'fukushima' && utility === 'water' ? [loadMeterReadings(supabase!, asset.asset_id, previousMonth, utility)] : [])])
      .then(([current, previous]) => { if (active) { setMeters(current.rows); setPreviousMeters(previous?.rows ?? []); setMeterLoadedKey(`${asset.asset_id}:${utility}:${month}`); } })
      .catch((reason: Error) => { if (active) setError(reason.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [asset?.asset_id, building, utility, month, previousMonth]);
  useEffect(() => {
    if (!asset) { setSpecialDefinitions([]); setSpecialResults([]); setPreviousSpecialResults([]); setSpecialLoadedKey(''); return; }
    let active = true;
    setSpecialLoading(true); setSpecialError(''); setSpecialDefinitions([]); setSpecialResults([]); setPreviousSpecialResults([]); setSpecialLoadedKey('');
    void Promise.all([
      supabase!.from('asset_meter_special_calculation').select('id,name,definition,subItem:asset_meter_sub_item!inner(category)').eq('asset_id', asset.asset_id).eq('subItem.category', utility),
      supabase!.from('meter_reading_month_special_calculation').select('calculation_id,result_snapshot').eq('asset_id', asset.asset_id).eq('billing_month', `${month}-01`),
      ...(building === 'fukushima' && utility === 'water' ? [supabase!.from('meter_reading_month_special_calculation').select('calculation_id,result_snapshot').eq('asset_id', asset.asset_id).eq('billing_month', `${previousMonth}-01`)] : []),
    ]).then(([definitions, results, previous]) => {
      if (definitions.error) throw definitions.error;
      if (results.error) throw results.error;
      if (previous?.error) throw previous.error;
      if (!active) return;
      setSpecialDefinitions((definitions.data ?? []) as unknown as SpecialDefinition[]);
      setSpecialResults((results.data ?? []) as SpecialResult[]);
      setPreviousSpecialResults((previous?.data ?? []) as SpecialResult[]);
      setSpecialLoadedKey(`${asset.asset_id}:${utility}:${month}`);
    }).catch((reason: Error) => { if (active) setSpecialError(reason.message); })
      .finally(() => { if (active) setSpecialLoading(false); });
    return () => { active = false; };
  }, [asset?.asset_id, building, utility, month, previousMonth]);

  if (asset && (loadedSettingsKey !== settingsDbKey || loadedDraftKey !== draftDbKey)) {
    return <section className="hotel-allocation"><p>按分設定と引落明細を読み込んでいます…</p></section>;
  }
  const amount = numeric(get('amount'));
  const percentageMode = settings.method === 'percentage';
  const totalUsage = numeric(get('totalUsage'));
  const previousHotelUsage = numeric(get('previousHotelUsage'));
  const currentFukushimaResult = fukushimaDefinition && specialResults.find(result => result.calculation_id === fukushimaDefinition.id);
  const previousFukushimaResult = fukushimaDefinition && previousSpecialResults.find(result => result.calculation_id === fukushimaDefinition.id);
  const previousSpecialResultsForAllocation = building === 'fukushima' && utility === 'water' && fukushimaDefinition && !previousFukushimaResult && previousHotelUsage !== null && Number.isFinite(previousHotelUsage) && previousHotelUsage >= 0
    ? [...previousSpecialResults, { calculation_id: fukushimaDefinition.id, result_snapshot: { usage: previousHotelUsage } }]
    : previousSpecialResults;
  const unitPrice = amount !== null && Number.isInteger(amount) && amount >= 0 && totalUsage !== null && totalUsage > 0 ? amount / totalUsage : null;
  const selectedRows = [...group.hotel, ...group.tenant];
  const selectedIds = selectedRows.filter(row => row.referenceMethod !== 'special').map(row => row.meterId).filter(Boolean);
  const usageFor = (row: MeterItem): number | null => {
    if (row.referenceMethod === 'special') {
      if (specialLoadedKey !== `${asset?.asset_id}:${utility}:${month}`) return null;
      const [calculationId, fieldKey] = (row.specialKey ?? '').split(':');
      const value = specialResults.find(result => result.calculation_id === calculationId)?.result_snapshot?.[fieldKey];
      if (typeof value !== 'number' || !Number.isFinite(value)) return null;
      if (building !== 'fukushima' || utility !== 'water') return value;
      const previous = previousSpecialResultsForAllocation.find(result => result.calculation_id === calculationId)?.result_snapshot?.[fieldKey];
      return typeof previous === 'number' && Number.isFinite(previous) ? previous + value : null;
    }
    if (meterLoadedKey !== `${asset?.asset_id}:${utility}:${month}`) return null;
    const current = usageOf(meters.find(meter => meter.asset_meter_id === row.meterId));
    if (building !== 'fukushima' || utility !== 'water' || current === null) return current;
    const previous = usageOf(previousMeters.find(meter => meter.asset_meter_id === row.meterId));
    return previous === null ? null : current + previous;
  };
  const hotelValues = group.hotel.map(row => (row.referenceMethod === 'special' ? row.specialKey : row.meterId) ? usageFor(row) : null);
  const tenantValues = group.tenant.map(row => row.meterId ? usageFor(row) : null);
  const hotelUsage = group.hotel.length > 0 && [...hotelValues, ...tenantValues].every(value => value !== null)
    ? hotelValues.reduce<number>((sum, value) => sum + (value ?? 0), 0) - tenantValues.reduce<number>((sum, value) => sum + (value ?? 0), 0) : null;
  const duplicateMeter = new Set(selectedIds).size !== selectedIds.length;
  const selectedSpecialKeys = group.hotel.filter(row => row.referenceMethod === 'special').map(row => row.specialKey).filter(Boolean);
  const duplicateSpecialKey = new Set(selectedSpecialKeys).size !== selectedSpecialKeys.length;
  const combinedSpecialResults = building === 'fukushima' && utility === 'water'
    ? combineMonthlySpecialResults(specialResults, previousSpecialResultsForAllocation)
    : specialResults;
  const meterValues = osakaElectricMeterValues(meterLoadedKey === `${asset?.asset_id}:${utility}:${month}` && osakaConfigLoadedKey === `${asset?.asset_id}:${month}` ? meters : [], osakaSubItems, osakaContracts, osakaUtilitySettings, osakaPriceCalculations, month, utility);
  const percentagePreview = percentageMode ? inspectPercentageAllocation(settings.items, totalUsage, amount, meterValues) : null;
  const percentageAllocation = percentageMode ? calculateOsakaElectricPercentageAllocation(month, draft, settings.items, meterValues, settings.remainderDestination, building, utility) : null;
  const allocation = percentageMode ? percentageAllocation : calculateHotelAllocation(
    building, utility, month, draft, group,
    meterLoadedKey === `${asset?.asset_id}:${utility}:${month}` ? meters : [],
    specialLoadedKey === `${asset?.asset_id}:${utility}:${month}` ? combinedSpecialResults : [],
    building === 'fukushima' && utility === 'water'
      ? Object.fromEntries(meters.map(meter => [meter.asset_meter_id, usageFor({ id: '', name: '', meterId: meter.asset_meter_id })])) : {},
  );
  const valid = allocation !== null;
  const hotelAmount = allocation?.hotelAmount ?? null;
  const buildingAmount = allocation?.buildingAmount ?? null;
  const displayedHotelUsage = allocation?.hotelUsage ?? null;
  const displayedBuildingUsage = allocation?.buildingUsage ?? null;

  const meterSection = (section: keyof MeterGroup, title: string) => <div className="hotel-allocation-meter-section">
    <div className="hotel-allocation-meter-heading"><h4>{title}</h4>{settingsOpen && <button type="button" className="hotel-allocation-action" onClick={() => addMeter(section)}>＋ メーターを追加</button>}</div>
    {settingsOpen && <div className={`hotel-allocation-meter-columns ${section === 'hotel' ? 'with-method' : ''}`} aria-hidden="true"><span>識別名</span>{section === 'hotel' && <span>参照方法</span>}<span>参照先（参照メーター）</span><span>使用量</span><span /></div>}
    {group[section].map(row => settingsOpen ? <div className={`hotel-allocation-meter-row ${section === 'hotel' ? 'with-method' : ''}`} key={row.id}>
      <input aria-label="識別名" value={row.name} placeholder="例：ホテル主メーター" onChange={event => updateMeter(section, row.id, { name: event.target.value })} />
      {section === 'hotel' && <select aria-label="参照方法" value={row.referenceMethod ?? 'meter'} onChange={event => updateMeter(section, row.id, { referenceMethod: event.target.value as 'meter' | 'special', meterId: '', specialKey: '' })}>
        <option value="meter">メーターの使用量を参照</option><option value="special">特殊計算の結果を参照</option>
      </select>}
      {section === 'hotel' && row.referenceMethod === 'special' ? <select aria-label="参照先" value={row.specialKey ?? ''} onChange={event => updateMeter(section, row.id, { specialKey: event.target.value })}>
        <option value="">特殊計算の結果キーを選択</option>
        {specialDefinitions.map(calculation => <optgroup key={calculation.id} label={calculation.name}>
          {calculation.definition.fields.map(field => <option key={field.key} value={`${calculation.id}:${field.key}`}>{field.label}（{field.key}）</option>)}
        </optgroup>)}
      </select> : <select aria-label="参照メーター" value={row.meterId} onChange={event => updateMeter(section, row.id, { meterId: event.target.value })}>
        <option value="">メーターを選択</option>
        {meters.map(meter => <option key={meter.asset_meter_id} value={meter.asset_meter_id}>
          {meter.subItem.sub_item_name} / {meter.meter_code}{meter.assignments.length ? '' : '（テナント紐づけなし）'} — {usageFor({ id: '', name: '', meterId: meter.asset_meter_id }) === null ? '使用量未入力' : `${format(usageFor({ id: '', name: '', meterId: meter.asset_meter_id })!)} ${units[utility]}`}
        </option>)}
      </select>}
      <span className="hotel-allocation-meter-value">{usageFor(row) !== null ? `${format(usageFor(row)!)} ${units[utility]}` : '—'}</span>
      <button type="button" className="hotel-allocation-action hotel-allocation-remove" onClick={() => removeMeter(section, row.id)}>削除</button>
    </div> : <div className="hotel-allocation-meter-summary" key={row.id}><span>{row.name || '名称未設定'}</span><strong>{usageFor(row) !== null ? `${format(usageFor(row)!)} ${units[utility]}` : '—'}</strong></div>)}
  </div>;

  return <section className="hotel-allocation">
    {storageError && <p className="hotel-allocation-error" role="alert">{storageError}。このブラウザーには下書きを保持しています。</p>}
    <div className="hotel-allocation-heading"><div><h2>公共料金按分</h2><p>引落明細と検針・特殊計算の結果から、ホテルとビルの使用量・金額を計算します。</p></div>
      <div className="hotel-allocation-heading-actions"><label className="hotel-allocation-building-picker"><span>対象棟</span><select value={building} onChange={event => { const next = event.target.value as Building; setBuilding(next); setUtility(utilities[next][0]); setSettingsOpen(false); }}>
        {(Object.keys(names) as Building[]).map(key => <option key={key} value={key}>{names[key]}</option>)}
      </select></label><button type="button" className="hotel-allocation-open-metering" disabled={!asset} onClick={() => asset && onOpenMetering(asset.asset_id, month, utility)}>検針画面へ移動</button></div></div>
    <div className="hotel-allocation-switches">{utilities[building].map(key => <button type="button" key={key} className={`utility-${key} ${utility === key ? 'active' : ''}`} onClick={() => { setUtility(key); setSettingsOpen(false); }}>{utilityNames[key]}</button>)}</div>
    <label className="hotel-allocation-month-picker">精算月 <span className="month-control"><button type="button" className="month-arrow" aria-label="前月へ" onClick={() => { const [y, m] = month.split('-').map(Number); const next = new Date(Date.UTC(y, m - 2, 1)); const value = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`; setMonths(current => ({ ...current, [monthKey]: value })); onMonthChange?.(value); }}>◀</button><input type="month" value={month} onChange={event => { setMonths(current => ({ ...current, [monthKey]: event.target.value })); onMonthChange?.(event.target.value); }} /><button type="button" className="month-arrow" aria-label="翌月へ" onClick={() => { const [y, m] = month.split('-').map(Number); const next = new Date(Date.UTC(y, m, 1)); const value = `${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}`; setMonths(current => ({ ...current, [monthKey]: value })); onMonthChange?.(value); }}>▶</button></span></label>
    <section className="hotel-allocation-card"><h3>公共料金会社の引落明細</h3>
      <div className="hotel-allocation-fields">
        <label>使用期間 開始<input type="date" value={get('periodStart')} onChange={event => set('periodStart', event.target.value)} /></label>
        <label>使用期間 終了<input type="date" value={get('periodEnd')} onChange={event => set('periodEnd', event.target.value)} /></label>
        <label>{building === 'fukushima' && utility === 'water' ? '引落使用量（2か月合計）' : '使用量'}<span><input type="number" min="0" step="any" value={get('totalUsage')} onChange={event => set('totalUsage', event.target.value)} /> {units[utility]}</span></label>
        <label>引落額（税込）<span><input type="number" min="0" step="1" value={get('amount')} onChange={event => set('amount', event.target.value)} /> 円</span></label>
      </div>{!percentageMode && <div className="hotel-allocation-unit-price"><span>原単価（引落額 ÷ 使用量）</span><strong>{unitPrice === null ? '—' : `${unitPrice} 円/${units[utility]}`}</strong></div>}
      <p className="hotel-allocation-note">{percentageMode ? '％指定は引落額から、メーター参照は検針画面の税抜メーター金額を税込へ換算（小数点以下切り捨て）して按分します。' : '原単価は丸めずに計算します。'} 入力値はこのブラウザーに下書き保存されます。</p>
    </section>
    <section className="hotel-allocation-card"><div className="hotel-allocation-card-heading"><h3>計算</h3><button type="button" className="hotel-allocation-action" aria-expanded={settingsOpen} onClick={() => setSettingsOpen(current => !current)}>{settingsOpen ? '設定を閉じる' : '設定'}</button></div>
      {settingsOpen && <div className="hotel-allocation-percentage">
        <label className="hotel-allocation-method">按分方法 <select value={settings.method} onChange={event => updateSettings(current => withRemainder({ ...current, method: event.target.value as OsakaSettings['method'] }))}><option value="percentage">％で按分</option><option value="meter">メーター使用量で按分</option></select></label>
        {percentageMode && <>
          <div className="hotel-allocation-percent-grid"><strong aria-label="並び替え" /><strong>項目名</strong><strong>按分先</strong><strong>参照方法・比率</strong><strong>参照メーター</strong><strong />
            {settings.items.map((item, index) => <div className="hotel-allocation-percent-item" key={item.id} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); if (draggedItemId.current) moveAllocationItem(draggedItemId.current, item.id); draggedItemId.current = null; }}>
              <span className="hotel-allocation-drag-handle" draggable role="button" tabIndex={0} aria-label={`${item.name || '項目'}を並び替え。上下矢印キーでも移動できます`} onKeyDown={event => { const offset = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0; const target = settings.items[index + offset]; if (offset && target) { event.preventDefault(); moveAllocationItem(item.id, target.id); } }} onDragStart={event => { draggedItemId.current = item.id; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', item.id); }} onDragEnd={() => { draggedItemId.current = null; }}>☰</span>
              <input aria-label="項目名" value={item.name} onChange={event => updateAllocationItem(item.id, { name: event.target.value })} />
              <select aria-label={`${item.name}の按分先`} value={item.destination} onChange={event => updateAllocationItem(item.id, { destination: event.target.value as 'hotel' | 'building' })}><option value="hotel">ホテル</option><option value="building">ビル</option></select>
              <span className="hotel-allocation-source"><select aria-label={`${item.name}の参照方法`} value={item.source} disabled={item.source === 'remainder'} onChange={event => { const source = event.target.value as OsakaElectricAllocationItem['source']; if (source === 'remainder' && settings.items.some(row => row.source === 'remainder' && row.id !== item.id)) return; updateAllocationItem(item.id, { source }); }}><option value="percentage">比率で指定</option><option value="meter">メーターから参照</option><option value="remainder" disabled={settings.items.some(row => row.source === 'remainder' && row.id !== item.id)}>残りのすべて</option></select>{item.source === 'percentage' && <label className="hotel-allocation-ratio"><input aria-label={`${item.name}の比率`} type="number" min="0" max="100" step="any" value={item.percent} onChange={event => updateAllocationItem(item.id, { percent: event.target.value })} /><span>％</span></label>}</span>
              <div>{item.source === 'meter' ? <details className="hotel-allocation-meter-dropdown"><summary>{item.meterIds.length ? `${item.meterIds.length}件選択中` : 'メーターを選択'}</summary><div className="hotel-allocation-meter-options">{meters.map(meter => <label className="hotel-allocation-meter-choice" key={meter.asset_meter_id}><input type="checkbox" checked={item.meterIds.includes(meter.asset_meter_id)} onChange={event => updateAllocationItem(item.id, { meterIds: event.target.checked ? [...item.meterIds, meter.asset_meter_id] : item.meterIds.filter(id => id !== meter.asset_meter_id) })} /><span>{meter.subItem.sub_item_name} / {meter.meter_code}<small>{meterValues[meter.asset_meter_id]?.usage == null ? '—' : formatInteger(meterValues[meter.asset_meter_id].usage!)} {units[utility]}・{meterValues[meter.asset_meter_id]?.amount == null ? '—' : formatInteger(meterValues[meter.asset_meter_id].amount!)} 円</small></span></label>)}</div></details> : '—'}</div>
              <button type="button" className="hotel-allocation-action" disabled={item.source === 'remainder'} onClick={() => updateSettings(current => ({ ...current, items: current.items.filter(row => row.id !== item.id) }))}>削除</button>
            </div>)}
          </div>
          <button type="button" className="hotel-allocation-action" onClick={() => updateSettings(current => ({ ...current, items: [...current.items, { id: crypto.randomUUID(), name: '', destination: 'building', source: 'percentage', percent: '', meterIds: [] }] }))}>＋ 項目を追加</button>
        </>}
      </div>}
      {percentageMode && <div className="hotel-allocation-percent-result"><strong>項目別の按分結果</strong>{percentagePreview?.details.map(row => <div className="hotel-allocation-percent-result-row" key={row.id}><span>{row.name || '名称未設定'} <small>（{row.destination === 'hotel' ? 'ホテル' : 'ビル'}）</small></span><span>{row.usage == null ? '—' : formatInteger(row.usage)} {units[utility]}</span><span>{row.amount == null ? '—' : formatInteger(row.amount)} 円</span>{row.issue && <small className="hotel-allocation-error">{row.issue}</small>}</div>)}{percentagePreview?.exceeds && <p className="hotel-allocation-error">項目の使用量または金額の合計が引落明細を超えています。参照メーターの選択を確認してください。</p>}</div>}
      <>
        {!percentageMode && <p className="hotel-allocation-note">{building === 'fukushima' && utility === 'water' ? '水道は2か月ごとの引落使用量・引落額で按分します。ホテル側は冷却用補給水、低層用貯湯槽、1・2階北側、1階客用便所、2階南側、ホテル高層主管の使用量を参照します。' : building === 'fukushima' ? 'ホテル動力盤 No.1・No.2、ホテル電灯盤 No.1・No.2、保安動力盤 WH44・WH45、防災動力盤 WH35、防災電灯盤 WHS32・WHS31をホテル側に設定します。' : 'ホテル棟使用量メーターの合計から、ホテル棟内テナントメーターの合計を差し引きます。テナントに紐づかないメーターも選択できます。'}</p>}
        {(loading || specialLoading) && <p>参照データを読み込んでいます…</p>}{error && <p className="hotel-allocation-error">{error}</p>}{specialError && <p className="hotel-allocation-error">{specialError}</p>}{!asset && <p className="hotel-allocation-error">{names[building]}のビルが見つかりません。</p>}
        {building === 'fukushima' && !specialLoading && !fukushimaDefinition && <p className="hotel-allocation-error">福島の特殊計算を検針画面で登録してください。</p>}
        {building === 'fukushima' && fukushimaDefinition && <div className="hotel-allocation-evidence"><h4>特殊計算の内訳</h4><table><thead><tr><th>メーター</th>{utility === 'water' && <th>{previousMonth}</th>}<th>{month}</th></tr></thead><tbody>{fukushimaDefinition.definition.fields.filter(field => field.source === 'reading').map(field => <tr key={field.key}><th>{field.label}</th>{utility === 'water' && <td>{previousFukushimaResult?.result_snapshot[field.key] == null ? '—' : format(previousFukushimaResult.result_snapshot[field.key])}</td>}<td>{currentFukushimaResult?.result_snapshot[field.key] == null ? '—' : format(currentFukushimaResult.result_snapshot[field.key])}</td></tr>)}<tr className="hotel-allocation-evidence-total"><th>ホテル側使用量合計</th>{utility === 'water' && <td>{previousFukushimaResult?.result_snapshot.usage == null ? '—' : format(previousFukushimaResult.result_snapshot.usage)}</td>}<td>{currentFukushimaResult?.result_snapshot.usage == null ? '—' : format(currentFukushimaResult.result_snapshot.usage)}</td></tr></tbody></table></div>}
        {building === 'fukushima' && utility === 'water' && !specialLoading && !previousFukushimaResult && <label className="hotel-allocation-previous-usage">前月のホテル使用量（初回のみ）<span><input type="number" min="0" step="any" value={get('previousHotelUsage')} onChange={event => set('previousHotelUsage', event.target.value)} /> ㎥</span><small>前月の特殊計算結果が未登録の場合だけ使用します。前月の結果を保存すると自動参照に切り替わります。</small></label>}
        {!percentageMode && meterSection('hotel', building === 'fukushima' && utility === 'water' ? `ホテル水道メーター（${previousMonth}・${month}の合計）` : 'ホテル棟使用量メーター')}
        {!percentageMode && meterSection('tenant', 'ホテル棟内テナントメーター（控除）')}
        {!percentageMode && duplicateMeter && <p className="hotel-allocation-error">同じメーターを複数の項目に選択できません。</p>}
        {!percentageMode && duplicateSpecialKey && <p className="hotel-allocation-error">同じ特殊計算の結果キーを複数の項目に選択できません。</p>}
        {!percentageMode && group.hotel.some(row => row.referenceMethod === 'special' && row.specialKey && usageFor(row) === null) && !specialLoading && <p className="hotel-allocation-error">特殊計算の結果が不足しています。水道は前月・当月の両方が必要です。</p>}
        {!percentageMode && hotelUsage !== null && !valid && <p className="hotel-allocation-error">{utility === 'water' ? 'ホテル棟使用量と引落使用量、引落額を確認してください。' : 'ホテル棟使用量は0以上、請求使用量以下にしてください。'}</p>}
        {percentageMode && amount !== null && totalUsage !== null && !valid && <p className="hotel-allocation-error">項目の割合、参照メーターの使用量・金額、按分先を確認してください。按分合計は引落明細を超えないようにしてください。</p>}
        {utility === 'water' && allocation && allocation.buildingUsage < 0 && <p className="hotel-allocation-error">ホテル使用量が引落使用量を上回っています。按分表に合わせてビル側をマイナスとして計算しています。期間とメーターを確認してください。</p>}
      </>
      <div className="hotel-allocation-results"><div><span>ホテル</span><small>使用量</small><strong>{displayedHotelUsage === null ? '—' : `${formatInteger(displayedHotelUsage)} ${units[utility]}`}</strong><small>金額</small><strong>{hotelAmount === null ? '—' : `${formatInteger(hotelAmount)} 円`}</strong></div>
        <div><span>ビル</span><small>使用量</small><strong>{displayedBuildingUsage === null ? '—' : `${formatInteger(displayedBuildingUsage)} ${units[utility]}`}</strong><small>金額</small><strong>{buildingAmount === null ? '—' : `${formatInteger(buildingAmount)} 円`}</strong></div></div>
      {allocation && <p className="hotel-allocation-note">按分合計は引落額 {formatInteger(amount!)} 円と一致しています。</p>}
    </section>
  </section>;
}
