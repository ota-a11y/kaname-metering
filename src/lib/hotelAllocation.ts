import type { AssetUtilitySetting, ContractUnit, MeterReadingRow, MeterSubItem, MeterUnitPriceCalculation } from '../types';

export type HotelAllocationBuilding = 'fukushima' | 'osaka' | 'kobe';
export type HotelAllocationUtility = 'electric' | 'water' | 'gas';
export type HotelAllocationMeterItem = { id: string; name: string; meterId: string; referenceMethod?: 'meter' | 'special'; specialKey?: string };
export type HotelAllocationMeterGroup = { hotel: HotelAllocationMeterItem[]; tenant: HotelAllocationMeterItem[] };
export type HotelAllocationSpecialResult = { calculation_id: string; result_snapshot: Record<string, number> };

const allocationNumber = (value: string | undefined): number | null => {
  if (!value?.trim()) return null;
  const number = Number(value.replace(/,/g, ''));
  return Number.isFinite(number) && number >= 0 ? number : null;
};
const roundHundredth = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const inclusiveFromExclusive = (exclusive: number) => Math.floor(exclusive * 1.1 + 1e-9);

export function meterReadingUsage(meter?: MeterReadingRow): number | null {
  if (!meter) return null;
  if (meter.fixedValue) return meter.fixedValue.usage;
  const entry = meter.entry;
  if (!entry) return null;
  const rounded = (usage: number) => {
    const digits = meter.subItem.aggregation_decimal_digits;
    const mode = meter.subItem.usage_rounding_mode;
    if (!Number.isInteger(digits) || digits < 0 || !mode) return usage;
    const factor = 10 ** digits;
    return (mode === 'ceil' ? Math.ceil(usage * factor) : mode === 'floor' ? Math.floor(usage * factor) : Math.round(usage * factor)) / factor;
  };
  const usesReading = !meter.specialCalculation && (meter.use_reading_input || meter.subItem.input_mode === 'reading');
  if (usesReading && entry.previous_reading != null && entry.current_reading != null) {
    const previous = Number(entry.previous_reading);
    const current = Number(entry.current_reading);
    if (Number.isFinite(previous) && Number.isFinite(current)) {
      // 検針画面と同じく、通常は当月検針値と前回値の差を使用量とする。
      // 一周したメーターは保存済みの補正後使用量を使う。
      if (current >= previous) return rounded(current - previous);
    }
  }
  return entry.usage_amount == null ? null : rounded(Number(entry.usage_amount));
}

export type OsakaElectricAllocationItem = {
  id: string;
  name: string;
  destination: 'hotel' | 'building';
  source: 'percentage' | 'meter' | 'remainder';
  percent: string;
  meterIds: string[];
};

export function osakaElectricMeterValues(
  meters: MeterReadingRow[],
  subItems: MeterSubItem[],
  contracts: ContractUnit[],
  utilitySettings: AssetUtilitySetting[],
  priceCalculations: MeterUnitPriceCalculation[],
  billingMonth: string,
  category: HotelAllocationUtility = 'electric',
) {
  const monthNumber = Number(billingMonth.slice(5, 7));
  const periodPrice = (price: { unit_price: number; billing_month_prices: Array<{ start_month: number; end_month: number; unit_price: number }> } | undefined) => {
    if (!price) return null;
    const period = price.billing_month_prices?.find(row => row.start_month <= row.end_month
      ? row.start_month <= monthNumber && monthNumber <= row.end_month
      : monthNumber >= row.start_month || monthNumber <= row.end_month);
    return Number(period?.unit_price ?? price.unit_price);
  };
  return Object.fromEntries(meters.map(meter => {
    const usage = meterReadingUsage(meter);
    const directAmount = meter.specialCalculation?.amountMode === 'special' ? meter.specialCalculation.billedAmount
      : meter.fixedValue?.mode === 'usage_amount' ? meter.fixedValue.amount : null;
    if (usage == null || !Number.isFinite(Number(usage))) return [meter.asset_meter_id, { usage: null, amount: null }];
    if (directAmount != null) return [meter.asset_meter_id, { usage: Number(usage), amount: inclusiveFromExclusive(Number(directAmount)) }];
    const item = subItems.find(row => row.asset_meter_sub_item_id === meter.subItem.asset_meter_sub_item_id);
    const unitIds = [...new Set(meter.assignments.map(row => row.unit_id))];
    const contract = unitIds.length === 1 ? contracts.find(row => row.unit?.unit_id === unitIds[0]) : undefined;
    const linePrice = contract?.prices.find(row => row.asset_billing_line_item_id === item?.asset_billing_line_item_id);
    const categoryPrice = contract?.categoryPrices.find(row => row.category === category);
    const utility = utilitySettings.find(row => row.category === category);
    const calculatedPrice = priceCalculations.find(row => row.asset_meter_sub_item_id === item?.asset_meter_sub_item_id)?.unit_price;
    const contractPrice = periodPrice(linePrice) ?? periodPrice(categoryPrice);
    const defaultPrice = (utility?.price_scope === 'category' ? utility.default_unit_price : item?.default_unit_price) ?? null;
    const meterTerm = contract?.meterTerms?.find(row => row.asset_meter_sub_item_id === item?.asset_meter_sub_item_id);
    const mode = meterTerm?.price_mode ?? item?.price_mode ?? 'fixed';
    const price = meterTerm
      ? mode === 'fixed' ? contractPrice ?? defaultPrice : calculatedPrice ?? null
      : item?.variable_price_for_unpriced_only ? contractPrice ?? calculatedPrice ?? defaultPrice
      : mode === 'fixed' ? contractPrice ?? defaultPrice : calculatedPrice ?? contractPrice ?? defaultPrice;
    if (price == null || !Number.isFinite(Number(price))) return [meter.asset_meter_id, { usage: Number(usage), amount: null }];
    const taxMode = meterTerm?.tax_mode ?? linePrice?.tax_mode ?? categoryPrice?.tax_mode ?? (utility?.price_scope === 'category' ? utility.default_tax_mode : item?.tax_mode) ?? 'exclusive';
    const exclusivePrice = taxMode === 'inclusive' ? Math.ceil(Number(price) / 1.1 * 100) / 100 : Number(price);
    const amount = Math.ceil(Number(usage) * exclusivePrice);
    return [meter.asset_meter_id, { usage: Number(usage), amount: inclusiveFromExclusive(amount) }];
  })) as Record<string, { usage: number | null; amount: number | null }>;
}

export function calculateOsakaElectricPercentageAllocation(
  month: string,
  draft: Record<string, string>,
  items: OsakaElectricAllocationItem[],
  meterValues: Record<string, { usage: number | null; amount: number | null }>,
  remainderDestination: 'hotel' | 'building' = 'hotel',
  building: HotelAllocationBuilding = 'osaka',
  utility: HotelAllocationUtility = 'electric',
) {
  const key = `${building}:${utility}:${month}:`;
  const amount = allocationNumber(draft[`${key}amount`]);
  const totalUsage = allocationNumber(draft[`${key}totalUsage`]);
  if (amount == null || !Number.isInteger(amount) || totalUsage == null || totalUsage <= 0 || !items.length) return null;
  const selectedIds = items.flatMap(item => item.source === 'meter' ? item.meterIds : []);
  if (new Set(selectedIds).size !== selectedIds.length) return null;
  const remainderItems = items.filter(item => item.source === 'remainder');
  if (remainderItems.length > 1) return null;
  const rows = items.filter(item => item.source !== 'remainder').map(item => {
    if (!item.name.trim()) return null;
    if (item.source === 'percentage') {
      const percent = allocationNumber(item.percent);
      if (percent == null || percent > 100) return null;
      return { ...item, usage: roundHundredth(totalUsage * percent / 100), amount: roundHundredth(amount * percent / 100) };
    }
    if (!item.meterIds.length || item.meterIds.some(id => meterValues[id]?.usage == null || meterValues[id]?.amount == null)) return null;
    return { ...item, usage: roundHundredth(item.meterIds.reduce((sum, id) => sum + meterValues[id].usage!, 0)), amount: roundHundredth(item.meterIds.reduce((sum, id) => sum + meterValues[id].amount!, 0)) };
  });
  if (rows.some(row => !row)) return null;
  const detail = rows as Array<OsakaElectricAllocationItem & { usage: number; amount: number }>;
  const allocatedUsage = roundHundredth(detail.reduce((sum, row) => sum + row.usage, 0));
  const allocatedAmount = roundHundredth(detail.reduce((sum, row) => sum + row.amount, 0));
  if (allocatedUsage > totalUsage || allocatedAmount > amount) return null;
  const remainder = { usage: roundHundredth(totalUsage - allocatedUsage), amount: roundHundredth(amount - allocatedAmount) };
  const remainderItem = remainderItems[0];
  if (remainderItem && !remainderItem.name.trim()) return null;
  const destination = remainderItem?.destination ?? remainderDestination;
  const orderedDetail = items.map(item => item.source === 'remainder'
    ? { ...item, ...remainder }
    : detail.find(row => row.id === item.id)!).filter(Boolean);
  const hotelUsage = roundHundredth(detail.filter(row => row.destination === 'hotel').reduce((sum, row) => sum + row.usage, 0) + (destination === 'hotel' ? remainder.usage : 0));
  const hotelAmount = roundHundredth(detail.filter(row => row.destination === 'hotel').reduce((sum, row) => sum + row.amount, 0) + (destination === 'hotel' ? remainder.amount : 0));
  return { rawHotelUsage: hotelUsage, hotelUsage, buildingUsage: roundHundredth(totalUsage - hotelUsage), hotelAmount, buildingAmount: roundHundredth(amount - hotelAmount), detail: orderedDetail, remainder };
}

export function inspectPercentageAllocation(
  items: OsakaElectricAllocationItem[],
  totalUsage: number | null,
  amount: number | null,
  meterValues: Record<string, { usage: number | null; amount: number | null }>,
) {
  const details = items.map(item => {
    if (item.source === 'remainder') return { ...item, usage: null as number | null, amount: null as number | null, issue: '' };
    if (item.source === 'percentage') {
      const percent = allocationNumber(item.percent);
      const valid = percent != null && percent <= 100;
      return { ...item, usage: valid && totalUsage != null ? roundHundredth(totalUsage * percent / 100) : null,
        amount: valid && amount != null ? roundHundredth(amount * percent / 100) : null,
        issue: valid ? '' : '比率を入力してください' };
    }
    const values = item.meterIds.map(id => meterValues[id]);
    const usage = item.meterIds.length && values.every(value => value?.usage != null)
      ? roundHundredth(values.reduce((sum, value) => sum + value.usage!, 0)) : null;
    const billed = item.meterIds.length && values.every(value => value?.amount != null)
      ? roundHundredth(values.reduce((sum, value) => sum + value.amount!, 0)) : null;
    return { ...item, usage, amount: billed, issue: !item.meterIds.length ? 'メーターを選択してください'
      : usage == null ? '参照メーターの使用量が未入力です' : billed == null ? '参照メーターの金額を計算できません。検針画面の単価設定を確認してください' : '' };
  });
  const assigned = details.filter(row => row.source !== 'remainder');
  const complete = assigned.every(row => row.usage != null && row.amount != null);
  const assignedUsage = complete ? roundHundredth(assigned.reduce((sum, row) => sum + row.usage!, 0)) : null;
  const assignedAmount = complete ? roundHundredth(assigned.reduce((sum, row) => sum + row.amount!, 0)) : null;
  const exceeds = complete && ((totalUsage != null && assignedUsage! > totalUsage) || (amount != null && assignedAmount! > amount));
  return { details: details.map(row => row.source === 'remainder' && complete && !exceeds
    ? { ...row, usage: totalUsage == null ? null : roundHundredth(totalUsage - assignedUsage!), amount: amount == null ? null : roundHundredth(amount - assignedAmount!) }
    : row), exceeds };
}

export function combineMonthlySpecialResults(current: HotelAllocationSpecialResult[], previous: HotelAllocationSpecialResult[]): HotelAllocationSpecialResult[] {
  const prior = new Map(previous.map(row => [row.calculation_id, row.result_snapshot]));
  return current.map(row => ({
    calculation_id: row.calculation_id,
    result_snapshot: Object.fromEntries(Object.entries(row.result_snapshot).map(([key, value]) => {
      const previousValue = prior.get(row.calculation_id)?.[key];
      return [key, Number.isFinite(value) && previousValue !== undefined && Number.isFinite(previousValue) ? value + previousValue : NaN];
    })),
  }));
}

export function calculateHotelAllocation(
  building: HotelAllocationBuilding,
  utility: HotelAllocationUtility,
  month: string,
  draft: Record<string, string>,
  group: HotelAllocationMeterGroup | undefined,
  meters: MeterReadingRow[],
  specialResults: HotelAllocationSpecialResult[],
  usageOverrides: Record<string, number | null> = {},
) {
  if (!group?.hotel.length) return null;
  const amountRaw = draft[`${building}:${utility}:${month}:amount`] ?? '';
  const totalRaw = draft[`${building}:${utility}:${month}:totalUsage`] ?? '';
  const amount = amountRaw.trim() ? Number(amountRaw.replace(/,/g, '')) : NaN;
  const totalUsage = totalRaw.trim() ? Number(totalRaw.replace(/,/g, '')) : NaN;
  if (!Number.isInteger(amount) || amount < 0 || !Number.isFinite(totalUsage) || totalUsage <= 0) return null;
  const rows = [...group.hotel, ...group.tenant];
  const selectedMeterIds = rows.filter(row => row.referenceMethod !== 'special').map(row => row.meterId).filter(Boolean);
  if (new Set(selectedMeterIds).size !== selectedMeterIds.length) return null;
  const selectedSpecialKeys = group.hotel.filter(row => row.referenceMethod === 'special').map(row => row.specialKey).filter(Boolean);
  if (new Set(selectedSpecialKeys).size !== selectedSpecialKeys.length) return null;
  const usageFor = (row: HotelAllocationMeterItem): number | null => {
    if (row.referenceMethod === 'special') {
      const [calculationId, key] = (row.specialKey ?? '').split(':');
      const value = specialResults.find(result => result.calculation_id === calculationId)?.result_snapshot?.[key];
      return typeof value === 'number' && Number.isFinite(value) ? value : null;
    }
    const meter = meters.find(candidate => candidate.asset_meter_id === row.meterId);
    if (Object.prototype.hasOwnProperty.call(usageOverrides, row.meterId)) return usageOverrides[row.meterId];
    return meterReadingUsage(meter);
  };
  const hotelValues = group.hotel.map(row => (row.referenceMethod === 'special' ? row.specialKey : row.meterId) ? usageFor(row) : null);
  const tenantValues = group.tenant.map(row => row.meterId ? usageFor(row) : null);
  if ([...hotelValues, ...tenantValues].some(value => value == null || !Number.isFinite(value))) return null;
  const rawHotelUsage = hotelValues.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    - tenantValues.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  if (rawHotelUsage < 0 || (utility !== 'water' && rawHotelUsage > totalUsage)) return null;
  // 福島の水道按分表はホテル2か月分の使用量合計を小数第2位に丸めて金額に乗じる。
  const amountBasisUsage = building === 'fukushima' && utility === 'water'
    ? Math.round((rawHotelUsage + Number.EPSILON) * 100) / 100 : rawHotelUsage;
  const hotelAmount = Math.round(amount / totalUsage * amountBasisUsage);
  const hotelUsage = Math.round(rawHotelUsage);
  return {
    rawHotelUsage,
    hotelUsage,
    buildingUsage: totalUsage - hotelUsage,
    hotelAmount,
    buildingAmount: amount - hotelAmount,
  };
}
