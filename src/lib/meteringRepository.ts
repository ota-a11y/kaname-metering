import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  Asset,
  AssetUtilitySetting,
  AssetMeterBuildingSetting,
  BillingPeriodPattern,
  BillingLineItem,
  ConfirmedMeterAmount,
  ContractUnit,
  MeterCategorySetting,
  MeterDateSetting,
  MeterReadingRow,
  MeterSubItem,
  MeterSurcharge,
  MeterTag,
  MeterUnitPriceCalculation,
  MeterUnitOption,
  TenantAdvanceBilling,
  UtilityCategory,
  UtilityTariffTier,
  UtilityTariffVersion,
} from "../types";
import { latestUnitPriceAdjustments, type UnitPriceAdjustment } from "./unitPriceAdjustment";
import { exchangeUsage } from "./meterLifecycle";
import { loadPurchaseDetail, loadPurchaseSource } from "./surchargePurchaseSource";
import { orderTenants, type SavedTenantOrder, type TenantOrderUnit } from "./tenantOrder";

export async function loadUtilityTariff(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
): Promise<UtilityTariffVersion | null> {
  const month = `${billingMonth}-01`;
  const { data, error } = await client
    .from("utility_tariff_version")
    .select("utility_tariff_version_id, tariff_name, effective_from, effective_to, tax_rate, tiers:utility_tariff_tier(component, min_usage, max_usage, rate, deduction, sort_order)")
    .eq("asset_id", assetId)
    .eq("tariff_kind", "osaka_general_water")
    .lte("effective_from", month)
    .or(`effective_to.is.null,effective_to.gte.${month}`)
    .order("effective_from", { ascending: false })
    .limit(1)
    .maybeSingle();
  fail("料金表を読み込めませんでした", error);
  if (!data) return null;
  return {
    ...data,
    tax_rate: Number(data.tax_rate),
    tiers: ((data.tiers ?? []) as UtilityTariffTier[]).map((tier) => ({
      ...tier,
      min_usage: Number(tier.min_usage),
      max_usage: tier.max_usage == null ? null : Number(tier.max_usage),
      rate: Number(tier.rate),
      deduction: Number(tier.deduction),
      sort_order: Number(tier.sort_order),
    })).sort((left, right) => left.component.localeCompare(right.component) || left.sort_order - right.sort_order),
  } as UtilityTariffVersion;
}

export async function saveNextUtilityTariffVersion(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  tariffName: string,
  taxRate: number,
  tiers: UtilityTariffTier[],
) {
  const { data, error } = await client.rpc("save_next_utility_tariff_version", {
    p_asset_id: assetId,
    p_billing_month: `${billingMonth}-01`,
    p_tariff_name: tariffName,
    p_tax_rate: taxRate,
    p_tiers: tiers,
  });
  fail("翌月適用の料金表を保存できませんでした", error);
  return data as string;
}

export async function loadMeterUnitPriceCalculations(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
): Promise<MeterUnitPriceCalculation[]> {
  const { data, error } = await client
    .from("meter_reading_month_sub_item")
    .select("asset_meter_sub_item_id, unit_price, billed_inclusive, billed_basic_charge, billed_tax, billed_exclusive, billed_usage, rate_source_meter_id, tariff_code, water_inclusive, sewer_inclusive, unit_price_rounding_digits, unit_price_rounding_mode, unit_price_adjustment_enabled, unit_price_adjustment_factor")
    .eq("asset_id", assetId)
    .eq("billing_month", `${billingMonth}-01`);
  fail("月次単価計算を読み込めませんでした", error);
  return (data ?? []) as MeterUnitPriceCalculation[];
}

export async function loadPreviousMeterUnitPriceAdjustments(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
): Promise<UnitPriceAdjustment[]> {
  const { data, error } = await client
    .from("meter_reading_month_sub_item")
    .select("billing_month, asset_meter_sub_item_id, unit_price_adjustment_enabled, unit_price_adjustment_factor")
    .eq("asset_id", assetId)
    .lt("billing_month", `${billingMonth}-01`)
    .order("billing_month", { ascending: false });
  fail("前月までの単価補正設定を読み込めませんでした", error);
  return latestUnitPriceAdjustments((data ?? []) as Array<UnitPriceAdjustment & { billing_month: string }>);
}

export async function saveMeterUnitPriceCalculation(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  calculation: MeterUnitPriceCalculation,
) {
  const month = `${billingMonth}-01`;
  const monthResult = await client.from("meter_reading_month").upsert(
    { asset_id: assetId, billing_month: month },
    { onConflict: "asset_id,billing_month" },
  );
  fail("月次検針データを準備できませんでした", monthResult.error);
  const { error } = await client.from("meter_reading_month_sub_item").upsert({
    asset_id: assetId,
    billing_month: month,
    ...calculation,
  }, { onConflict: "asset_id,billing_month,asset_meter_sub_item_id" });
  fail("月次単価計算を保存できませんでした", error);
}

export async function saveMeterChildren(
  client: SupabaseClient,
  parentMeterId: string,
  childMeterIds: string[],
) {
  const { error } = await client.rpc("set_kanameter_meter_children", {
    p_parent_asset_meter_id: parentMeterId,
    p_child_asset_meter_ids: childMeterIds,
  });
  fail("子メーター設定を保存できませんでした", error);
}

export async function saveMeterTag(
  client: SupabaseClient,
  meterId: string,
  tagId: string | null,
) {
  const { error } = await client.from("asset_meter").update({ asset_meter_tag_id: tagId }).eq("asset_meter_id", meterId);
  fail("メーターのタグを保存できませんでした", error);
}

export async function saveMeterTagBillingLineItemUse(client: SupabaseClient, meterId: string, enabled: boolean) {
  const { error } = await client.from("asset_meter").update({ use_tag_billing_line_item: enabled }).eq("asset_meter_id", meterId);
  fail("タグの請求明細項目設定を保存できませんでした", error);
}

export async function createMeterTag(
  client: SupabaseClient,
  assetId: string,
  subItemId: string,
  tagName: string,
  color: string,
  lineItemId: string | null = null,
): Promise<MeterTag> {
  const { data, error } = await client.from("asset_meter_tag").insert({
    asset_id: assetId,
    asset_meter_sub_item_id: subItemId,
    tag_name: tagName.trim(),
    color,
    asset_billing_line_item_id: lineItemId,
  }).select("asset_meter_tag_id, asset_id, asset_meter_sub_item_id, tag_name, color, asset_billing_line_item_id, created_at").single();
  fail("新しいメータータグを追加できませんでした", error);
  return data as MeterTag;
}

export async function updateMeterTag(
  client: SupabaseClient,
  tagId: string,
  tagName: string,
  color: string,
  lineItemId: string | null = null,
): Promise<MeterTag> {
  const { data, error } = await client.from("asset_meter_tag").update({
    tag_name: tagName.trim(),
    color,
    asset_billing_line_item_id: lineItemId,
  }).eq("asset_meter_tag_id", tagId).select("asset_meter_tag_id, asset_id, asset_meter_sub_item_id, tag_name, color, asset_billing_line_item_id, created_at").single();
  fail("タグを更新できませんでした", error);
  return data as MeterTag;
}

export async function deleteMeterTag(client: SupabaseClient, tagId: string) {
  const { error } = await client
    .from("asset_meter_tag")
    .delete()
    .eq("asset_meter_tag_id", tagId);
  fail("タグを削除できませんでした", error);
}

export async function saveMeterBillingAdjustment(
  client: SupabaseClient,
  meterId: string,
  adjustment: {
    enabled: boolean;
    method: "ratio" | "percent";
    percent: number | null;
    numerator: number | null;
    denominator: number | null;
    note: string;
    order: "before_children" | "after_children";
    roundingDigits: number | null;
    roundingMode: "floor" | "round" | "ceil" | null;
  },
) {
  const { error } = await client
    .from("asset_meter")
    .update({
      billing_adjustment_enabled: adjustment.enabled,
      billing_adjustment_method: adjustment.enabled ? adjustment.method : null,
      billing_adjustment_percent: adjustment.enabled && adjustment.method === "percent" ? adjustment.percent : null,
      billing_adjustment_numerator: adjustment.enabled && adjustment.method === "ratio" ? adjustment.numerator : null,
      billing_adjustment_denominator: adjustment.enabled && adjustment.method === "ratio" ? adjustment.denominator : null,
      billing_adjustment_note: adjustment.note.trim() || null,
      billing_adjustment_order: adjustment.order,
      billing_adjustment_rounding_digits: adjustment.roundingDigits,
      billing_adjustment_rounding_mode: adjustment.roundingMode,
    })
    .eq("asset_meter_id", meterId);
  fail("メーター補正設定を保存できませんでした", error);
}

export async function saveMeterInputDigitOverrides(
  client: SupabaseClient,
  meterId: string,
  readingDecimalDigits: number | null,
  usageInputDecimalDigits: number | null,
) {
  const { error } = await client.from("asset_meter").update({
    reading_decimal_digits: readingDecimalDigits,
    usage_input_decimal_digits: usageInputDecimalDigits,
  }).eq("asset_meter_id", meterId);
  fail("メーター個別の入力桁数を保存できませんでした", error);
}

function withDatabaseMeterParent<T extends { asset_meter_id: string; parent_asset_meter_id?: string | null; childMeters?: Array<{ child_asset_meter_id: string }> }>(meter: T) {
  const { parent_asset_meter_id: parentMeterId, childMeters, ...rest } = meter;
  return {
    ...rest,
    parent_meter_id: parentMeterId ?? null,
    child_meter_ids: childMeters?.map((row) => row.child_asset_meter_id) ?? (parentMeterId ? [parentMeterId] : []),
  };
}

function fail(context: string, error: { message: string } | null) {
  if (error) throw new Error(`${context}: ${error.message}`);
}

function isMissingRecoveryInclusiveModeColumn(error: { code?: string; message: string } | null) {
  if (!error) return false;
  return ["42703", "PGRST204"].includes(error.code ?? "")
    || (error.message.includes("recovery_inclusive_mode") && error.message.includes("schema cache"));
}

function isMissingVariablePriceForUnpricedOnlyColumn(error: { code?: string; message: string } | null) {
  if (!error) return false;
  return ["42703", "PGRST204"].includes(error.code ?? "")
    || (error.message.includes("variable_price_for_unpriced_only") && (
      error.message.includes("schema cache") || error.message.includes("does not exist")
    ));
}

function isMissingMeterDateSettingSchema(error: { code?: string; message: string } | null) {
  return Boolean(error && (["42703", "42P01", "PGRST204", "PGRST205"].includes(error.code ?? "") || error.message.includes("asset_meter_date_setting")));
}

const billingUnitValue = (id: string) => `billing:${id}`;
const billingUnitIdOf = (value: string | null) => value?.startsWith("billing:") ? value.slice(8) : null;
const tenantValue = (id: string) => `tenant:${id}`;
const tenantIdOf = (value: string | null) => value?.startsWith("tenant:") ? value.slice(7) : null;
function normalizeAssignment<T extends { unit_id: string | null; tenant_id?: string | null; tenant?: { tenant_name: string } | Array<{ tenant_name: string }> | null; lease_contract_billing_unit_id?: string | null; billingUnit?: { billing_unit_name: string; members?: Array<{ contractUnit: { unit: { floor_label: string | null } | Array<{ floor_label: string | null }> } | Array<{ unit: { floor_label: string | null } | Array<{ floor_label: string | null }> }> }> } | Array<{ billing_unit_name: string; members?: Array<{ contractUnit: { unit: { floor_label: string | null } | Array<{ floor_label: string | null }> } | Array<{ unit: { floor_label: string | null } | Array<{ floor_label: string | null }> }> }> }> | null }>(row: T) {
  if (row.tenant_id) {
    const tenant = Array.isArray(row.tenant) ? row.tenant[0] : row.tenant;
    return { ...row, unit_id: tenantValue(row.tenant_id), unit: { unit_id: tenantValue(row.tenant_id), unit_code: tenant?.tenant_name ?? "テナント", unit_name: tenant?.tenant_name ?? "テナント", floor_label: null, rentable_area_sqm: null } };
  }
  if (!row.lease_contract_billing_unit_id) return row;
  const billingUnit = Array.isArray(row.billingUnit) ? row.billingUnit[0] : row.billingUnit;
  const member = billingUnit?.members?.[0]?.contractUnit;
  const contractUnit = Array.isArray(member) ? member[0] : member;
  const memberUnit = Array.isArray(contractUnit?.unit) ? contractUnit.unit[0] : contractUnit?.unit;
  return { ...row, unit_id: billingUnitValue(row.lease_contract_billing_unit_id), unit: { unit_id: billingUnitValue(row.lease_contract_billing_unit_id), unit_code: billingUnit?.billing_unit_name ?? "請求区画", unit_name: billingUnit?.billing_unit_name ?? "請求区画", floor_label: memberUnit?.floor_label ?? null, rentable_area_sqm: null } };
}

export async function loadBillingAssets(
  client: SupabaseClient,
): Promise<Asset[]> {
  const { data, error } = await client
    .from("asset_master")
    .select("asset_id, asset_code, asset_name, short_name")
    .eq("is_tenant_billing_enabled", true)
    .order("asset_code");
  fail("請求対象ビルを読み込めませんでした", error);
  return (data ?? []) as Asset[];
}

export async function loadAssetUtilitySettings(
  client: SupabaseClient,
  assetId: string,
): Promise<AssetUtilitySetting[]> {
  const { data, error } = await client
    .from("asset_utility_price_setting")
    .select("category, price_scope, default_unit_price, default_tax_mode, show_in_rent_roll, billing_frequency")
    .eq("asset_id", assetId)
    .order("category");
  fail("ビルの公共料金設定を読み込めませんでした", error);
  return (data ?? []) as AssetUtilitySetting[];
}

export async function saveAssetUtilitySettings(
  client: SupabaseClient,
  assetId: string,
  settings: AssetUtilitySetting[],
) {
  const { error } = await client.from("asset_utility_price_setting").upsert(
    settings.map((setting) => ({ ...setting, asset_id: assetId })),
    { onConflict: "asset_id,category" },
  );
  fail("分類ごとの既定単価設定を保存できませんでした", error);
}

export async function loadAssetMeterBuildingSetting(client: SupabaseClient, assetId: string): Promise<AssetMeterBuildingSetting> {
  const { data, error } = await client.from("asset_meter_building_setting").select("meter_date_mode").eq("asset_id", assetId).maybeSingle();
  fail("ビルの検針日設定を読み込めませんでした", error);
  return { meter_date_mode: data?.meter_date_mode === "category" ? "category" : "shared" };
}

export async function saveAssetMeterBuildingSetting(client: SupabaseClient, assetId: string, setting: AssetMeterBuildingSetting) {
  const { error } = await client.from("asset_meter_building_setting").upsert({ asset_id: assetId, ...setting }, { onConflict: "asset_id" });
  fail("ビルの検針日設定を保存できませんでした", error);
}

export async function loadMeterDateSettings(client: SupabaseClient, assetId: string): Promise<MeterDateSetting[]> {
  const { data, error } = await client.from("asset_meter_date_setting")
    .select("asset_meter_date_setting_id, date_number, setting_name")
    .eq("asset_id", assetId).order("date_number");
  if (error && (["42P01", "PGRST205"].includes((error as { code?: string }).code ?? "") || error.message.includes("asset_meter_date_setting"))) return [];
  fail("複数検針日の設定を読み込めませんでした", error);
  return (data ?? []) as MeterDateSetting[];
}

export async function saveMeterDateSettings(client: SupabaseClient, assetId: string, settings: MeterDateSetting[], removedIds: string[]) {
  if (removedIds.length) {
    const removed = await client.from("asset_meter_date_setting").delete().in("asset_meter_date_setting_id", removedIds).eq("asset_id", assetId);
    fail("複数検針日の設定を削除できませんでした", removed.error);
  }
  if (!settings.length) return [];
  const { data, error } = await client.from("asset_meter_date_setting").upsert(settings.map((setting) => ({ ...setting, asset_id: assetId })))
    .select("asset_meter_date_setting_id, date_number, setting_name").order("date_number");
  fail("複数検針日の設定を保存できませんでした", error);
  return (data ?? []) as MeterDateSetting[];
}

export async function loadAdditionalMeterReadingDates(client: SupabaseClient, assetId: string, billingMonth: string) {
  const monthAtOffset = (offset: number) => new Date(Date.UTC(
    Number(billingMonth.slice(0, 4)),
    Number(billingMonth.slice(5, 7)) - 1 + offset,
    1,
  )).toISOString().slice(0, 10);
  const currentMonth = monthAtOffset(0);
  const previousMonth = monthAtOffset(-1);
  const twoMonthsAgo = monthAtOffset(-2);
  const { data, error } = await client.from("meter_reading_month_date")
    .select("billing_month, asset_meter_date_setting_id, meter_date").eq("asset_id", assetId)
    .in("billing_month", [currentMonth, previousMonth, twoMonthsAgo]);
  if (error && (["42P01", "PGRST205"].includes((error as { code?: string }).code ?? "") || error.message.includes("meter_reading_month_date"))) return { current: {}, previous: {}, byMonth: {} };
  fail("複数検針日を読み込めませんでした", error);
  const byMonth: Record<string, Record<string, string>> = {};
  for (const row of data ?? []) {
    const month = String(row.billing_month).slice(0, 7);
    byMonth[month] ??= {};
    byMonth[month][row.asset_meter_date_setting_id] = row.meter_date ?? "";
  }
  return {
    current: byMonth[billingMonth] ?? {},
    previous: byMonth[previousMonth.slice(0, 7)] ?? {},
    byMonth,
  };
}

export async function saveAdditionalMeterReadingDate(client: SupabaseClient, assetId: string, billingMonth: string, settingId: string, meterDate: string) {
  const { error } = await client.from("meter_reading_month_date").upsert({ asset_id: assetId, billing_month: `${billingMonth}-01`, asset_meter_date_setting_id: settingId, meter_date: meterDate || null }, { onConflict: "asset_id,billing_month,asset_meter_date_setting_id" });
  fail("検針日を保存できませんでした", error);
}

export async function loadContractUnits(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
): Promise<ContractUnit[]> {
  const [contracts, billingUnits, order, rentRoll, initialMeterBilling, terminationBilling] = await Promise.all([
    client
      .from("lease_contract_unit")
      .select(
        `lease_contract_unit_id, lease_start_date, lease_end_date, unit:unit_master!inner(unit_id, unit_code, unit_name, floor_label, unit_type, property_id), contract:lease_contract!inner(lease_contract_id, tenant_id, contract_status, contract_start_date, contract_end_date, actual_end_date, tenant:tenant_master(tenant_name)), prices:lease_contract_unit_utility_price(asset_billing_line_item_id, unit_price, tax_mode, billing_month_prices, item:asset_billing_line_item(line_item_name)), categoryPrices:lease_contract_unit_category_price(category, unit_price, tax_mode, billing_month_prices), basics:lease_contract_unit_basic_charge(category, amount, tax_mode), meterTerms:lease_contract_unit_meter_term(asset_meter_sub_item_id, price_mode, tax_mode, show_unit_price_on_invoice, show_usage_on_invoice)`,
      )
      .eq("unit.property_id", assetId)
      .order("lease_contract_unit_id"),
    client
      .from("lease_contract_billing_unit")
      .select(`lease_contract_billing_unit_id, billing_unit_name, contract:lease_contract!inner(lease_contract_id, tenant_id, contract_status, contract_start_date, contract_end_date, actual_end_date, tenant:tenant_master(tenant_name)), members:lease_contract_billing_unit_member!inner(contractUnit:lease_contract_unit!inner(lease_contract_unit_id, lease_start_date, lease_end_date, unit:unit_master!inner(unit_id, unit_code, unit_name, floor_label, property_id))), prices:lease_contract_billing_unit_utility_price(asset_billing_line_item_id, unit_price, tax_mode, billing_month_prices, item:asset_billing_line_item(line_item_name)), categoryPrices:lease_contract_billing_unit_category_price(category, unit_price, tax_mode, billing_month_prices), basics:lease_contract_billing_unit_basic_charge(category, amount, tax_mode), meterTerms:lease_contract_billing_unit_meter_term(asset_meter_sub_item_id, price_mode, tax_mode, show_unit_price_on_invoice, show_usage_on_invoice)`)
      .eq("members.contractUnit.unit.property_id", assetId)
      .order("sort_order"),
    client
      .from("asset_billing_tenant_order")
      .select("tenant_id, sort_order")
      .eq("asset_id", assetId),
    client.rpc("rent_roll_list_with_terms_at_date", { p_property_id: assetId, p_as_of_date: `${billingMonth.slice(0, 7)}-01` }),
    client
      .from("meter_reading_contract")
      .select("meter_reading_contract_id, tenant_id, row_no, invoice_number, split_label, split_items, surcharge_excluded, electric_billable, water_billable, gas_billable, electric_sum_mode, water_sum_mode, gas_sum_mode, units:meter_reading_contract_unit(unit_id), billingUnits:meter_reading_contract_billing_unit(lease_contract_billing_unit_id), items:meter_reading_contract_item(asset_meter_sub_item_id, is_billable, fixed_amount)")
      .eq("asset_id", assetId),
    client.from("lease_contract_unit_termination_billing")
      .select("lease_contract_unit_id,billing_method,settlement_start_month,contractUnit:lease_contract_unit!inner(unit:unit_master!inner(property_id))")
      .eq("contractUnit.unit.property_id", assetId),
  ]);
  let meterBilling: { data: Array<Record<string, unknown>> | null; error: { message: string } | null } = initialMeterBilling;
  // DBマイグレーションの反映前でも、既存の検針画面を止めないよう従来の列だけで読み直す。
  if (meterBilling.error?.message.includes("surcharge_excluded")) {
    meterBilling = await client
      .from("meter_reading_contract")
      .select("meter_reading_contract_id, tenant_id, row_no, invoice_number, split_label, split_items, electric_billable, water_billable, gas_billable, electric_sum_mode, water_sum_mode, gas_sum_mode, units:meter_reading_contract_unit(unit_id), billingUnits:meter_reading_contract_billing_unit(lease_contract_billing_unit_id), items:meter_reading_contract_item(asset_meter_sub_item_id, is_billable, fixed_amount)")
      .eq("asset_id", assetId);
  }
  fail("契約ごとの公共料金設定を読み込めませんでした", contracts.error);
  fail("請求区画ごとの公共料金設定を読み込めませんでした", billingUnits.error);
  fail("テナントの並び順を読み込めませんでした", order.error);
  fail("KANAMEのテナント並び順を読み込めませんでした", rentRoll.error);
  fail("テナントの請求設定を読み込めませんでした", meterBilling.error);
  fail("退去後費用の設定を読み込めませんでした", terminationBilling.error);
  const settlementUnitIds = new Set((terminationBilling.data ?? [])
    .filter((row) => row.billing_method === "deposit_settlement" && row.settlement_start_month && String(row.settlement_start_month).slice(0, 7) <= billingMonth)
    .map((row) => row.lease_contract_unit_id));
  const rank = new Map(orderTenants(
    (rentRoll.data ?? []) as TenantOrderUnit[],
    (order.data ?? []) as SavedTenantOrder[],
  ).map((tenantId, index) => [tenantId, index]));
  type BillingPhysicalUnit = { unit_id: string; unit_code: string; unit_name: string | null; floor_label: string | null };
  type BillingMemberUnit = { lease_contract_unit_id: string; lease_start_date: string | null; lease_end_date: string | null; unit: BillingPhysicalUnit | BillingPhysicalUnit[] };
  const asArray = <T>(value: T | T[] | null | undefined): T[] => value == null ? [] : Array.isArray(value) ? value : [value];
  const billingRows = ((billingUnits.data ?? []) as unknown as Array<{ lease_contract_billing_unit_id: string; billing_unit_name: string; contract: ContractUnit["contract"] | ContractUnit["contract"][]; members: Array<{ contractUnit: BillingMemberUnit | BillingMemberUnit[] }>; prices: ContractUnit["prices"]; categoryPrices: ContractUnit["categoryPrices"]; basics: ContractUnit["basics"]; meterTerms: ContractUnit["meterTerms"] }>).filter((row) => row.members.length > 0);
  type MeterBillingSetting = ContractUnit["meterBilling"][number] & { tenant_id: string };
  const storedMeterBilling = (meterBilling.data ?? []) as unknown as MeterBillingSetting[];
  const groupedContractUnitIds = new Set(billingRows.flatMap((row) => row.members.flatMap((member) => asArray(member.contractUnit).map((unit) => unit.lease_contract_unit_id))));
  const rows: ContractUnit[] = ((contracts.data ?? []) as unknown as ContractUnit[]).filter((row) => !groupedContractUnitIds.has(row.lease_contract_unit_id)).map((row) => ({ ...row, settlement_lease_contract_unit_id: settlementUnitIds.has(row.lease_contract_unit_id) ? row.lease_contract_unit_id : null, settlement_unit_label: row.unit?.unit_name || row.unit?.unit_code || null }));
  for (const billing of billingRows) {
    const members = billing.members.flatMap((member) => asArray(member.contractUnit));
    const contract = Array.isArray(billing.contract) ? billing.contract[0] : billing.contract;
    if (members.some((member) => settlementUnitIds.has(member.lease_contract_unit_id))) {
      for (const member of members) {
        const unit = asArray(member.unit)[0];
        rows.push({
          lease_contract_unit_id: member.lease_contract_unit_id,
          lease_contract_billing_unit_id: billing.lease_contract_billing_unit_id,
          settlement_lease_contract_unit_id: settlementUnitIds.has(member.lease_contract_unit_id) ? member.lease_contract_unit_id : null,
          settlement_unit_label: unit?.unit_name || unit?.unit_code || null,
          lease_start_date: member.lease_start_date,
          lease_end_date: member.lease_end_date,
          member_unit_ids: unit ? [unit.unit_id] : [],
          member_units: unit ? [{ unit_id: unit.unit_id, unit_code: unit.unit_code, unit_name: unit.unit_name }] : [],
          member_periods: [{ start: member.lease_start_date ?? contract?.contract_start_date ?? null, end: member.lease_end_date ?? contract?.actual_end_date ?? contract?.contract_end_date ?? null }],
          unit: unit ? { ...unit, unit_type: "office" } : null,
          contract: contract ?? null,
          prices: billing.prices ?? [], categoryPrices: billing.categoryPrices ?? [], basics: billing.basics ?? [], meterTerms: billing.meterTerms ?? [], meterBilling: [],
        });
      }
      continue;
    }
    rows.push({
      lease_contract_unit_id: billing.lease_contract_billing_unit_id,
      lease_contract_billing_unit_id: billing.lease_contract_billing_unit_id,
      member_unit_ids: members.flatMap((member) => asArray(member.unit).map((unit) => unit.unit_id)),
      member_units: members.flatMap((member) => asArray(member.unit).map((unit) => ({ unit_id: unit.unit_id, unit_code: unit.unit_code, unit_name: unit.unit_name }))),
      member_periods: members.map((member) => ({
        start: member.lease_start_date ?? contract?.contract_start_date ?? null,
        end: member.lease_end_date ?? contract?.actual_end_date ?? contract?.contract_end_date ?? null,
      })),
      unit: { unit_id: billingUnitValue(billing.lease_contract_billing_unit_id), unit_code: billing.billing_unit_name, unit_name: billing.billing_unit_name, floor_label: asArray(members[0]?.unit)[0]?.floor_label ?? null, unit_type: "office" },
      contract: contract ?? null,
      prices: billing.prices ?? [], categoryPrices: billing.categoryPrices ?? [], basics: billing.basics ?? [], meterTerms: billing.meterTerms ?? [], meterBilling: [],
    });
  }
  const splitRows: ContractUnit[] = [];
  for (const row of rows) {
    const tenantSettings = storedMeterBilling.map((setting) => ({ ...setting, surcharge_excluded: Boolean(setting.surcharge_excluded) }))
      .filter((setting) => setting.tenant_id === row.contract?.tenant_id)
      .sort((left, right) => left.row_no - right.row_no);
    // データ分割された請求行は、分割対象の請求項目にかかわらず検針計算でも
    // 区画の所属先として扱う。split_items に variable がない行も合算しない。
    const billingUnitSettings = tenantSettings.filter((setting) =>
      Boolean(row.lease_contract_billing_unit_id && setting.billingUnits?.some((billingUnit) =>
        billingUnit.lease_contract_billing_unit_id === row.lease_contract_billing_unit_id
      )),
    );
    const physicalUnitSettings = tenantSettings.filter((setting) => {
      const settingUnitIds = new Set(setting.units?.map((unit) => unit.unit_id) ?? []);
      return (row.member_unit_ids ?? [row.unit?.unit_id]).some((unitId) => unitId && settingUnitIds.has(unitId));
    });
    // 請求区画IDは、同じ物理区画を共有する複数の請求区画を区別するための主キー。
    // 明示的な請求区画割当がある場合、物理区画一致を混ぜると再び1行に統合される。
    const matchingSettings = tenantSettings.length > 1
      ? billingUnitSettings.length ? billingUnitSettings : physicalUnitSettings
      : [];
    if (!matchingSettings.length) {
      splitRows.push({ ...row, meterBilling: tenantSettings.slice(0, 1) });
      continue;
    }
    for (const setting of matchingSettings) {
      const settingUnitIds = new Set(setting.units?.map((unit) => unit.unit_id) ?? []);
      const selectedMembers = row.member_units?.filter((unit) => settingUnitIds.has(unit.unit_id)) ?? [];
      const memberUnitIds = selectedMembers.length ? selectedMembers.map((unit) => unit.unit_id) : row.member_unit_ids;
      splitRows.push({
        ...row,
        lease_contract_unit_id: `${row.lease_contract_unit_id}:${setting.meter_reading_contract_id}`,
        member_unit_ids: memberUnitIds,
        member_units: selectedMembers.length ? selectedMembers : row.member_units,
        unit: row.unit && selectedMembers.length && !row.lease_contract_billing_unit_id ? {
          ...row.unit,
          unit_code: selectedMembers.map((unit) => unit.unit_code).join("・"),
          unit_name: selectedMembers.map((unit) => unit.unit_name || unit.unit_code).join("・"),
        } : row.unit,
        meterBilling: [setting],
      });
    }
  }
  return splitRows.sort(
    (left, right) =>
      (rank.get(left.contract?.tenant_id ?? "") ?? Number.MAX_SAFE_INTEGER) -
        (rank.get(right.contract?.tenant_id ?? "") ?? Number.MAX_SAFE_INTEGER) ||
      (left.unit?.floor_label ?? "").localeCompare(
        right.unit?.floor_label ?? "",
        "ja-JP",
        { numeric: true },
      ) ||
      (left.unit?.unit_code ?? "").localeCompare(
        right.unit?.unit_code ?? "",
        "ja-JP",
        { numeric: true },
      ),
  );
}

export function previousReadingBillingMonth(billingMonth: string, monthOffset: number) {
  const year = Number(billingMonth.slice(0, 4));
  const monthIndex = Number(billingMonth.slice(5, 7)) - 1;
  return new Date(Date.UTC(year, monthIndex - monthOffset, 1)).toISOString().slice(0, 10);
}

export function latestPreviousReadings(
  entries: Array<{ asset_meter_id: string; billing_month: string; current_reading: number | null }>,
) {
  const readings = new Map<string, number>();
  for (const entry of [...entries].sort((left, right) => right.billing_month.localeCompare(left.billing_month))) {
    if (entry.current_reading == null || readings.has(entry.asset_meter_id)) continue;
    readings.set(entry.asset_meter_id, entry.current_reading);
  }
  return readings;
}

export function billingServiceMonths(billingMonth: string, startOffset: number): [string, string] {
  const year = Number(billingMonth.slice(0, 4));
  const monthIndex = Number(billingMonth.slice(5, 7)) - 1;
  const monthAt = (offset: number) => new Date(Date.UTC(year, monthIndex + offset, 1)).toISOString().slice(0, 7);
  return [monthAt(startOffset), monthAt(startOffset + 1)];
}

export async function loadMeterReadings(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  category: UtilityCategory,
  _comparisonMonthOffset = 1,
): Promise<{ rows: MeterReadingRow[]; status: "draft" | "confirmed" | null }> {
  const month = `${billingMonth}-01`;
  const [metersResult, entriesResult, periodEntriesResult, previousEntriesResult, monthResult, allocationSourcesResult, commonSourcesResult, specialCalculationsResult, fixedValuesResult, breaksResult, exchangesResult, advancesResult, priorBreaksResult, priorAdvanceEntriesResult] = await Promise.all([
    client
      .from("asset_meter")
      .select(
        `asset_meter_id, is_allocation_reference, surcharge_exclusion_mode, use_reading_input, use_tag_billing_line_item, parent_asset_meter_id, childMeters:asset_meter_child_meter!parent_asset_meter_id(child_asset_meter_id), is_rate_source, sort_order, meter_code, meter_label, reading_decimal_digits, usage_input_decimal_digits, billing_adjustment_enabled, billing_adjustment_method, billing_adjustment_percent, billing_adjustment_numerator, billing_adjustment_denominator, billing_adjustment_note, billing_adjustment_order, billing_adjustment_rounding_digits, billing_adjustment_rounding_mode, allocation_rounding_digits, allocation_rounding_mode, tag:asset_meter_tag(asset_meter_tag_id, asset_id, asset_meter_sub_item_id, tag_name, color, asset_billing_line_item_id), subItem:asset_meter_sub_item!inner(asset_meter_sub_item_id, category, sub_item_name, input_mode, input_decimal_digits, aggregation_decimal_digits, usage_rounding_mode, invoice_display_unit, monthly_period_start_offset), assignments:asset_meter_unit_assignment!asset_meter_unit_assignment_asset_meter_id_fkey(asset_meter_unit_assignment_id, unit_id, tenant_id, tenant:tenant_master(tenant_name), lease_contract_billing_unit_id, effective_from, effective_to, allocation_method, allocation_weight, area_sqm_snapshot, allocation_source_meter_id, use_tag_billing_line_item, unit:unit_master(unit_id, unit_code, unit_name, floor_label, rentable_area_sqm), billingUnit:lease_contract_billing_unit(billing_unit_name, members:lease_contract_billing_unit_member(contractUnit:lease_contract_unit(unit:unit_master(floor_label)))))`,
      )
      .eq("asset_id", assetId)
      .eq("is_active", true)
      .eq("subItem.category", category)
      .order("sort_order"),
    client
      .from("meter_reading_entry")
      .select("asset_meter_id, usage_amount, previous_reading, current_reading, exchange_removed_reading, exchange_installed_reading")
      .eq("asset_id", assetId)
      .eq("billing_month", month),
    client
      .from("meter_reading_period_entry")
      .select("asset_meter_id, service_month, usage_amount, previous_reading, current_reading")
      .eq("asset_id", assetId)
      .eq("billing_month", month)
      .order("service_month"),
    client
      .from("meter_reading_entry")
      .select("asset_meter_id, billing_month, usage_amount, previous_reading, current_reading")
      .eq("asset_id", assetId)
      .lt("billing_month", month)
      .not("current_reading", "is", null)
      .order("billing_month", { ascending: false }),
    client
      .from("meter_reading_month")
      .select("status")
      .eq("asset_id", assetId)
      .eq("billing_month", month)
      .maybeSingle(),
    client
      .from("asset_meter_unit_assignment")
      .select("allocation_source_meter_id")
      .not("allocation_source_meter_id", "is", null),
    client.from("asset_meter_allocation_common_source").select("asset_meter_id, source_asset_meter_id"),
    client.from("asset_meter_special_calculation").select("id,name,amount_mode,output_asset_meter_id,result:meter_reading_month_special_calculation(billed_amount)").eq("asset_id", assetId).eq("result.billing_month", month),
    client.from("asset_meter").select("asset_meter_id,fixed_value_mode,fixed_usage_amount,fixed_billed_amount").eq("asset_id", assetId).not("fixed_value_mode", "is", null),
    client.from("meter_reading_break").select("asset_meter_id, break_date, reading, usage_amount").eq("asset_id", assetId).eq("billing_month", month).order("break_date"),
    client.from("asset_meter_exchange").select("asset_meter_id, exchange_date, old_meter_name, new_meter_name").eq("asset_id", assetId).order("exchange_date"),
    client.from("meter_advance_billing").select("asset_meter_id, lease_contract_unit_id, billing_month, regular_period_end, advance_period_end").eq("asset_id", assetId).lte("billing_month", month).order("billing_month", { ascending: false }),
    client.from("meter_reading_break").select("asset_meter_id, billing_month, break_date, reading, usage_amount").eq("asset_id", assetId).lt("billing_month", month),
    client.from("meter_reading_entry").select("asset_meter_id,billing_month,usage_amount,current_reading").eq("asset_id", assetId).lt("billing_month", month).order("billing_month", { ascending: false }),
  ]);
  fail("メーターを読み込めませんでした", metersResult.error);
  fail("保存済みの検針値を読み込めませんでした", entriesResult.error);
  fail("月別の検針値を読み込めませんでした", periodEntriesResult.error);
  fail("前月の検針値を読み込めませんでした", previousEntriesResult.error);
  fail("対象月の状態を読み込めませんでした", monthResult.error);
  fail("按分用メーターを読み込めませんでした", allocationSourcesResult.error);
  fail("共用部の按分用メーターを読み込めませんでした", commonSourcesResult.error);
  fail("特殊計算を読み込めませんでした", specialCalculationsResult.error);
  fail("固定値設定を読み込めませんでした", fixedValuesResult.error);
  fail("中間検針を読み込めませんでした", breaksResult.error);
  if (exchangesResult.error && !["42P01", "PGRST205"].includes(exchangesResult.error.code ?? "")) fail("メーター交換を読み込めませんでした", exchangesResult.error);
  if (advancesResult.error && !["42P01", "PGRST205"].includes(advancesResult.error.code ?? "")) fail("前倒し請求を読み込めませんでした", advancesResult.error);
  fail("前倒し済みの検針を読み込めませんでした", priorBreaksResult.error);
  fail("前倒し済みの使用量を読み込めませんでした", priorAdvanceEntriesResult.error);
  const breaksByMeter = new Map<string, Array<{ date: string; reading: number | null; usage: number | null }>>();
  for (const row of breaksResult.data ?? []) breaksByMeter.set(row.asset_meter_id, [
    ...(breaksByMeter.get(row.asset_meter_id) ?? []),
    { date: row.break_date, reading: row.reading == null ? null : Number(row.reading), usage: row.usage_amount == null ? null : Number(row.usage_amount) },
  ]);
  const fixedValues = new Map((fixedValuesResult.data ?? []).map((row) => [row.asset_meter_id, { mode: row.fixed_value_mode as "usage" | "usage_amount", usage: Number(row.fixed_usage_amount), amount: row.fixed_billed_amount == null ? null : Number(row.fixed_billed_amount) }]));
  const specialCalculations = new Map((specialCalculationsResult.data ?? []).filter((row) => row.output_asset_meter_id).map((row) => {
    const savedResult = Array.isArray(row.result) ? row.result[0] : row.result;
    return [row.output_asset_meter_id, { id: row.id, name: row.name, amountMode: row.amount_mode as "fixed_unit_price" | "special", billedAmount: savedResult?.billed_amount == null ? null : Number(savedResult.billed_amount) }];
  }));
  const allocationSourceIds = new Set([
    ...(allocationSourcesResult.data ?? []).map((row) => row.allocation_source_meter_id),
    ...(commonSourcesResult.data ?? []).map((row) => row.source_asset_meter_id),
  ]);
  const entries = new Map(
    (entriesResult.data ?? []).map((entry) => [entry.asset_meter_id, entry]),
  );
  const periodEntries = new Map<string, Array<{ service_month: string; usage_amount: number | null; previous_reading: number | null; current_reading: number | null }>>();
  for (const entry of periodEntriesResult.data ?? []) {
    periodEntries.set(entry.asset_meter_id, [...(periodEntries.get(entry.asset_meter_id) ?? []), entry]);
  }
  // 対象月より前に保存された同一メーターの最新検針値を引き継ぐ。
  // 隔月設定でも直前月に値が存在する場合、その値を飛ばして2か月前へ戻さない。
  const previousReadings = latestPreviousReadings(previousEntriesResult.data ?? []);
  return {
    rows: (metersResult.data ?? []).map((meter) => {
      const currentEntry = entries.get(meter.asset_meter_id);
      const previousReading = previousReadings.get(meter.asset_meter_id);
      const normalizedAssignments = (meter.assignments ?? []).map(normalizeAssignment);
      const latestEffectiveFrom = normalizedAssignments.reduce(
        (latest: string, assignment: { effective_from: string }) => assignment.effective_from > latest ? assignment.effective_from : latest,
        "",
      );
      // 実装検証中は適用開始日を遡って、常に最新の紐づけ・按分設定で過去月も表示・計算する。
      // 本運用の確定月は、ここを請求月時点の設定を読むスナップショット方式へ戻す。
      const displayAssignments = normalizedAssignments.filter(
        (assignment: { effective_from: string }) => assignment.effective_from === latestEffectiveFrom,
      ).sort(
        (left: { effective_from: string }, right: { effective_from: string }) => right.effective_from.localeCompare(left.effective_from),
      );
      const meterExchanges = (exchangesResult.data ?? []).filter((row) => row.asset_meter_id === meter.asset_meter_id);
      const meterAdvances = (advancesResult.data ?? []).filter((row) => row.asset_meter_id === meter.asset_meter_id);
      const currentAdvance = meterAdvances.find((row) => row.billing_month === month);
      const previousAdvance = meterAdvances.find((row) => row.billing_month < month);
      const priorEntry = previousAdvance && (priorAdvanceEntriesResult.data ?? []).find((row) => row.asset_meter_id === meter.asset_meter_id && row.billing_month === previousAdvance.billing_month);
      const priorBreak = previousAdvance && (priorBreaksResult.data ?? []).find((row) => row.asset_meter_id === meter.asset_meter_id
        && row.billing_month === previousAdvance.billing_month && row.break_date === previousAdvance.regular_period_end);
      const priorAdvanceUsage = priorEntry && priorBreak
        ? priorBreak.reading != null && priorEntry.current_reading != null
          ? Number(priorEntry.current_reading) - Number(priorBreak.reading)
          : priorBreak.usage_amount != null ? Number(priorEntry.usage_amount) - Number(priorBreak.usage_amount) : null
        : null;
      const nextExchange = meterExchanges.find((row) => row.exchange_date > month);
      return withDatabaseMeterParent({
        ...meter,
        meter_code: nextExchange?.old_meter_name ?? meter.meter_code,
        exchanges: meterExchanges.map((row) => ({ date: row.exchange_date, oldName: row.old_meter_name, newName: row.new_meter_name })),
        advanceBilling: currentAdvance ? { billingMonth, contractUnitId: currentAdvance.lease_contract_unit_id, regularEnd: currentAdvance.regular_period_end, advanceEnd: currentAdvance.advance_period_end } : null,
        previousAdvanceEnd: previousAdvance?.advance_period_end ?? null,
        priorAdvanceUsage,
        turnoverBreaks: breaksByMeter.get(meter.asset_meter_id) ?? [],
        specialCalculation: specialCalculations.get(meter.asset_meter_id) ?? null,
        fixedValue: fixedValues.get(meter.asset_meter_id) ?? null,
        is_allocation_source: allocationSourceIds.has(meter.asset_meter_id) && !meter.is_allocation_reference,
        allocation_common_source_meter_ids: (commonSourcesResult.data ?? []).filter((row) => row.asset_meter_id === meter.asset_meter_id).map((row) => row.source_asset_meter_id),
        assignments: displayAssignments,
        periodEntries: periodEntries.get(meter.asset_meter_id) ?? [],
        entry: currentEntry
          ? {
              ...currentEntry,
          previous_reading: previousReading ?? currentEntry.previous_reading ?? null,
            }
          : previousReading == null
            ? null
            : {
                asset_meter_id: meter.asset_meter_id,
                usage_amount: null,
                previous_reading: previousReading,
                current_reading: null,
              },
      });
    }) as unknown as MeterReadingRow[],
    status:
      (monthResult.data?.status as "draft" | "confirmed" | undefined) ?? null,
  };
}

export async function loadMeterUsageHistory(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  comparisonMonthOffset = 1,
): Promise<{
  previous: Record<string, number>;
  previousYear: Record<string, number>;
}> {
  const year = Number(billingMonth.slice(0, 4));
  const monthIndex = Number(billingMonth.slice(5, 7)) - 1;
  const previousMonth = new Date(Date.UTC(year, monthIndex - comparisonMonthOffset, 1))
    .toISOString()
    .slice(0, 10);
  const previousYearMonth = new Date(Date.UTC(year - 1, monthIndex, 1))
    .toISOString()
    .slice(0, 10);
  const { data, error } = await client
    .from("meter_reading_entry")
    .select("asset_meter_id, billing_month, usage_amount")
    .eq("asset_id", assetId)
    .in("billing_month", [previousMonth, previousYearMonth]);
  fail("比較用の検針値を読み込めませんでした", error);

  const previous: Record<string, number> = {};
  const previousYear: Record<string, number> = {};
  for (const row of data ?? []) {
    const target = row.billing_month === previousMonth ? previous : previousYear;
    target[row.asset_meter_id] = Number(row.usage_amount ?? 0);
  }
  return { previous, previousYear };
}

export async function loadMeterManagement(
  client: SupabaseClient,
  assetId: string,
): Promise<{ meters: MeterReadingRow[]; units: MeterUnitOption[]; tags: MeterTag[] }> {
  const [meters, units, billingUnits, tags, allocationSources, commonSources, specialCalculationsResult, fixedValuesResult, exchangesResult] = await Promise.all([
    client
      .from("asset_meter")
      .select(
        `asset_meter_id, is_allocation_reference, surcharge_exclusion_mode, use_reading_input, use_tag_billing_line_item, parent_asset_meter_id, childMeters:asset_meter_child_meter!parent_asset_meter_id(child_asset_meter_id), is_rate_source, sort_order, meter_code, meter_label, reading_decimal_digits, usage_input_decimal_digits, billing_adjustment_enabled, billing_adjustment_method, billing_adjustment_percent, billing_adjustment_numerator, billing_adjustment_denominator, billing_adjustment_note, billing_adjustment_order, billing_adjustment_rounding_digits, billing_adjustment_rounding_mode, allocation_rounding_digits, allocation_rounding_mode, tag:asset_meter_tag(asset_meter_tag_id, asset_id, asset_meter_sub_item_id, tag_name, color, asset_billing_line_item_id), subItem:asset_meter_sub_item!inner(asset_meter_sub_item_id, category, sub_item_name, input_mode, input_decimal_digits, aggregation_decimal_digits, usage_rounding_mode), assignments:asset_meter_unit_assignment!asset_meter_unit_assignment_asset_meter_id_fkey(asset_meter_unit_assignment_id, unit_id, tenant_id, tenant:tenant_master(tenant_name), lease_contract_billing_unit_id, effective_from, effective_to, allocation_method, allocation_weight, area_sqm_snapshot, allocation_source_meter_id, use_tag_billing_line_item, unit:unit_master(unit_id, unit_code, unit_name, floor_label, rentable_area_sqm), billingUnit:lease_contract_billing_unit(billing_unit_name, members:lease_contract_billing_unit_member(contractUnit:lease_contract_unit(unit:unit_master(floor_label)))))`,
      )
      .eq("asset_id", assetId)
      .eq("is_active", true)
      .order("sort_order"),
    client
      .from("unit_master")
      .select("unit_id, unit_code, unit_name, floor_label, unit_type, rentable_area_sqm")
      .eq("property_id", assetId)
      .eq("is_active", true)
      .in("unit_type", ["office", "warehouse", "storage", "signage", "equipment", "other"])
      .order("floor_label")
      .order("unit_code"),
    client.from("lease_contract_billing_unit").select("lease_contract_billing_unit_id, billing_unit_name, sort_order, contract:lease_contract!inner(tenant:tenant_master(tenant_name)), members:lease_contract_billing_unit_member!inner(contractUnit:lease_contract_unit!inner(unit_id, unit:unit_master!inner(unit_id, unit_code, unit_name, floor_label, rentable_area_sqm, property_id)))").eq("members.contractUnit.unit.property_id", assetId).order("sort_order"),
    client.from("asset_meter_tag").select("asset_meter_tag_id, asset_id, asset_meter_sub_item_id, tag_name, color, asset_billing_line_item_id, created_at").eq("asset_id", assetId).order("created_at").order("asset_meter_tag_id"),
    client.from("asset_meter_unit_assignment").select("allocation_source_meter_id").not("allocation_source_meter_id", "is", null),
    client.from("asset_meter_allocation_common_source").select("asset_meter_id, source_asset_meter_id"),
    client.from("asset_meter_special_calculation").select("id,name,amount_mode,output_asset_meter_id").eq("asset_id", assetId),
    client.from("asset_meter").select("asset_meter_id,fixed_value_mode,fixed_usage_amount,fixed_billed_amount").eq("asset_id", assetId).not("fixed_value_mode", "is", null),
    client.from("asset_meter_exchange").select("asset_meter_id, exchange_date, old_meter_name, new_meter_name").eq("asset_id", assetId).order("exchange_date"),
  ]);
  fail("メーター設定を読み込めませんでした", meters.error);
  fail("区画を読み込めませんでした", units.error);
  fail("請求区画を読み込めませんでした", billingUnits.error);
  fail("メータータグを読み込めませんでした", tags.error);
  fail("按分用メーターを読み込めませんでした", allocationSources.error);
  fail("共用部の按分用メーターを読み込めませんでした", commonSources.error);
  fail("特殊計算を読み込めませんでした", specialCalculationsResult.error);
  fail("固定値設定を読み込めませんでした", fixedValuesResult.error);
  fail("メーター交換履歴を読み込めませんでした", exchangesResult.error);
  const specialCalculations = new Map((specialCalculationsResult.data ?? []).filter((row) => row.output_asset_meter_id).map((row) => [row.output_asset_meter_id, { id: row.id, name: row.name, amountMode: row.amount_mode as "fixed_unit_price" | "special", billedAmount: null }]));
  const fixedValues = new Map((fixedValuesResult.data ?? []).map((row) => [row.asset_meter_id, { mode: row.fixed_value_mode as "usage" | "usage_amount", usage: Number(row.fixed_usage_amount), amount: row.fixed_billed_amount == null ? null : Number(row.fixed_billed_amount) }]));
  const allocationSourceIds = new Set([
    ...(allocationSources.data ?? []).map((row) => row.allocation_source_meter_id),
    ...(commonSources.data ?? []).map((row) => row.source_asset_meter_id),
  ]);
  type BillingPhysicalUnit = { unit_id: string; unit: { unit_id: string; unit_code: string; unit_name: string | null; floor_label: string | null; rentable_area_sqm: number | null } | Array<{ unit_id: string; unit_code: string; unit_name: string | null; floor_label: string | null; rentable_area_sqm: number | null }> };
  const billingRows = ((billingUnits.data ?? []) as unknown as Array<{ lease_contract_billing_unit_id: string; billing_unit_name: string; sort_order: number; contract: { tenant: { tenant_name: string } | Array<{ tenant_name: string }> | null } | Array<{ tenant: { tenant_name: string } | Array<{ tenant_name: string }> | null }>; members: Array<{ contractUnit: BillingPhysicalUnit | BillingPhysicalUnit[] }> }>).filter((row) => row.members.length > 0);
  const asArray = <T>(value: T | T[] | null | undefined): T[] => value == null ? [] : Array.isArray(value) ? value : [value];
  const physicalUnits = (units.data ?? []) as MeterUnitOption[];
  const groupedPhysicalUnitIds = new Set(billingRows.flatMap((row) => row.members.flatMap((member) => asArray(member.contractUnit).map((unit) => unit.unit_id))));
  const billingOptions = billingRows.map((row) => {
    const memberUnits = row.members.flatMap((member) => asArray(member.contractUnit)).flatMap((contractUnit) => asArray(contractUnit.unit));
    const firstUnit = memberUnits.slice().sort((left, right) => physicalUnits.findIndex((unit) => unit.unit_id === left.unit_id) - physicalUnits.findIndex((unit) => unit.unit_id === right.unit_id))[0];
    const contract = asArray(row.contract)[0];
    const tenant = asArray(contract?.tenant)[0];
    const baseOrder = Math.max(0, physicalUnits.findIndex((unit) => unit.unit_id === firstUnit?.unit_id));
    const area = memberUnits.every((unit) => Number(unit.rentable_area_sqm) > 0) ? memberUnits.reduce((sum, unit) => sum + Number(unit.rentable_area_sqm), 0) : null;
    return { unit_id: billingUnitValue(row.lease_contract_billing_unit_id), billing_unit_id: row.lease_contract_billing_unit_id, unit_code: firstUnit?.unit_code ?? row.billing_unit_name, unit_name: row.billing_unit_name, floor_label: firstUnit?.floor_label ?? null, rentable_area_sqm: area, unit_type: "office" as const, tenant_name: tenant?.tenant_name ?? null, source_sort_order: baseOrder * 1000 + row.sort_order };
  });
  return {
    meters: (meters.data ?? []).map((meter) => withDatabaseMeterParent({ ...meter, exchanges: (exchangesResult.data ?? []).filter((row) => row.asset_meter_id === meter.asset_meter_id).map((row) => ({ date: row.exchange_date, oldName: row.old_meter_name, newName: row.new_meter_name })), specialCalculation: specialCalculations.get(meter.asset_meter_id) ?? null, fixedValue: fixedValues.get(meter.asset_meter_id) ?? null, is_allocation_source: allocationSourceIds.has(meter.asset_meter_id) && !meter.is_allocation_reference, allocation_common_source_meter_ids: (commonSources.data ?? []).filter((row) => row.asset_meter_id === meter.asset_meter_id).map((row) => row.source_asset_meter_id), assignments: (meter.assignments ?? []).map(normalizeAssignment).sort((left, right) => right.effective_from.localeCompare(left.effective_from)) })) as unknown as MeterReadingRow[],
    units: [
      ...physicalUnits.map((row, index) => ({ ...row, source_sort_order: index * 1000 })).filter((row) => !groupedPhysicalUnitIds.has(row.unit_id)),
      ...billingOptions,
    ],
    tags: (tags.data ?? []) as MeterTag[],
  };
}

export async function createMeter(
  client: SupabaseClient,
  assetId: string,
  subItemId: string,
  meterCode: string,
  unitId: string | null,
) {
  const billingUnitId = unitId ? billingUnitIdOf(unitId) : null;
  const tenantId = unitId ? tenantIdOf(unitId) : null;
  const { data, error } = tenantId
    ? await client.rpc("create_kanameter_meter_for_tenant", { p_asset_id: assetId, p_asset_meter_sub_item_id: subItemId, p_meter_code: meterCode, p_tenant_id: tenantId })
    : billingUnitId
    ? await client.rpc("create_kanameter_meter_for_billing_unit", { p_asset_id: assetId, p_asset_meter_sub_item_id: subItemId, p_meter_code: meterCode, p_lease_contract_billing_unit_id: billingUnitId })
    : await client.rpc("create_kanameter_meter", { p_asset_id: assetId, p_asset_meter_sub_item_id: subItemId, p_meter_code: meterCode, p_unit_id: unitId });
  fail("メーターを追加できませんでした", error);
  return data as string;
}

export async function exchangeMeter(
  client: SupabaseClient,
  meterId: string,
  exchangeDate: string,
  newName: string,
) {
  const { error } = await client.rpc("exchange_kanameter_meter", {
    p_asset_meter_id: meterId,
    p_exchange_date: exchangeDate,
    p_new_meter_name: newName.trim(),
  });
  fail("メーター交換を登録できませんでした", error);
}

export async function setMeterAdvanceBilling(
  client: SupabaseClient, assetId: string, meterId: string, contractUnitId: string,
  billingMonth: string, regularEnd: string, advanceEnd: string, enabled: boolean,
) {
  const month = `${billingMonth}-01`;
  const state = await client.from("meter_reading_month").select("status").eq("asset_id", assetId).eq("billing_month", month).maybeSingle();
  fail("検針月を確認できませんでした", state.error);
  if (state.data?.status === "confirmed") throw new Error("確定済みの月は前倒し設定を変更できません。");
  if (enabled) {
    const { error } = await client.from("meter_advance_billing").upsert({ asset_id: assetId, asset_meter_id: meterId,
      lease_contract_unit_id: contractUnitId, billing_month: month, regular_period_end: regularEnd, advance_period_end: advanceEnd },
    { onConflict: "asset_meter_id,billing_month" });
    fail("前倒し請求を設定できませんでした", error);
  } else {
    const breakRow = await client.from("meter_reading_break").select("break_date").eq("asset_id", assetId)
      .eq("billing_month", month).eq("asset_meter_id", meterId).eq("break_date", regularEnd).maybeSingle();
    fail("前倒し分の検針を確認できませんでした", breakRow.error);
    const cleared = await client.from("meter_reading_entry").delete().eq("asset_id", assetId).eq("billing_month", month).eq("asset_meter_id", meterId);
    fail("前倒し分の検針値を解除できませんでした", cleared.error);
    if (breakRow.data) {
      const removed = await client.from("meter_reading_break").delete().eq("asset_id", assetId).eq("billing_month", month)
        .eq("asset_meter_id", meterId).eq("break_date", regularEnd);
      fail("前倒し分の中間検針を解除できませんでした", removed.error);
    }
    const { error } = await client.from("meter_advance_billing").delete().eq("asset_meter_id", meterId).eq("billing_month", month);
    fail("前倒し請求を解除できませんでした", error);
  }
}

export async function loadTenantAdvanceBilling(client: SupabaseClient, assetId: string, billingMonth: string): Promise<TenantAdvanceBilling[]> {
  const { data, error } = await client.from("tenant_advance_billing").select("tenant_id,billing_month,termination_date,surcharge_inclusion,recovery_inclusion,surcharge_price_mode")
    .eq("asset_id", assetId).lte("billing_month", `${billingMonth}-01`).order("billing_month", { ascending: false });
  if (error && ["42P01", "PGRST205"].includes(error.code ?? "")) return [];
  fail("テナントの前倒し設定を読み込めませんでした", error);
  return (data ?? []).map((row) => ({ tenantId: row.tenant_id, billingMonth: row.billing_month.slice(0, 7), terminationDate: row.termination_date,
    surchargeInclusion: row.surcharge_inclusion ?? "next", recoveryInclusion: row.recovery_inclusion ?? row.surcharge_inclusion ?? "next", surchargePriceMode: row.surcharge_price_mode ?? "current" }));
}

export async function setTenantAdvanceBilling(
  client: SupabaseClient, assetId: string, tenantId: string, billingMonth: string, terminationDate: string,
  meters: Array<{ meter_id: string; contract_unit_id: string; regular_end: string }>, enabled: boolean,
  surchargeInclusion: TenantAdvanceBilling["surchargeInclusion"] = "next",
  recoveryInclusion: TenantAdvanceBilling["recoveryInclusion"] = "next",
  surchargePriceMode: TenantAdvanceBilling["surchargePriceMode"] = "current",
) {
  const { error } = await client.rpc("set_kanameter_tenant_advance_options_v2", {
    p_asset_id: assetId, p_tenant_id: tenantId, p_billing_month: `${billingMonth}-01`,
    p_termination_date: terminationDate, p_meters: meters, p_enabled: enabled,
    p_surcharge_inclusion: surchargeInclusion, p_recovery_inclusion: recoveryInclusion, p_surcharge_price_mode: surchargePriceMode,
  });
  fail("テナントの前倒し請求を設定できませんでした", error);
}

export async function saveExchangeReadings(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  meterId: string,
  previous: number | null,
  removed: number | null,
  installed: number | null,
  current: number | null,
) {
  const values = [previous, removed, installed, current].filter((value): value is number => value != null);
  if (values.some((value) => !Number.isFinite(value) || value < 0)) throw new Error("検針値は0以上で入力してください。");
  if (removed != null && previous != null && removed < previous) throw new Error("撤去時指針は前月指針以上で入力してください。");
  if (current != null && installed != null && current < installed) throw new Error("当月指針は設置時指針以上で入力してください。");
  const month = `${billingMonth}-01`;
  const state = await client.from("meter_reading_month").select("status").eq("asset_id", assetId).eq("billing_month", month).maybeSingle();
  fail("検針月を確認できませんでした", state.error);
  if (state.data?.status === "confirmed") throw new Error("確定済みの検針値は変更できません。");
  if (!state.data) {
    const created = await client.from("meter_reading_month").insert({ asset_id: assetId, billing_month: month, status: "draft" });
    if (created.error && created.error.code !== "23505") fail("検針月を作成できませんでした", created.error);
  }
  const usage = previous != null && removed != null && installed != null && current != null
    ? exchangeUsage(previous, removed, installed, current).totalUsage : 0;
  const { error } = await client.from("meter_reading_entry").upsert({
    asset_id: assetId, billing_month: month, asset_meter_id: meterId,
    previous_reading: previous, current_reading: current, usage_amount: usage,
    exchange_removed_reading: removed, exchange_installed_reading: installed,
    previous_reading_manual: previous != null, updated_at: new Date().toISOString(),
  }, { onConflict: "asset_id,billing_month,asset_meter_id" });
  fail("交換前後の検針値を保存できませんでした", error);
}

export async function createOrReuseMeter(
  client: SupabaseClient,
  assetId: string,
  subItemId: string,
  meterCode: string,
  unitId: string,
  effectiveFrom: string,
) {
  const normalizedCode = meterCode.trim();
  const { data: existing, error: loadError } = await client
    .from("asset_meter")
    .select("asset_meter_id, asset_meter_sub_item_id")
    .eq("asset_id", assetId)
    .eq("meter_code", normalizedCode)
    .maybeSingle();
  fail("同名メーターを確認できませんでした", loadError);
  if (!existing) return createMeter(client, assetId, subItemId, normalizedCode, unitId);
  if (existing.asset_meter_sub_item_id !== subItemId) {
    throw new Error(`メーター名「${normalizedCode}」は別の小分類で使用されています。`);
  }
  const { error: restoreError } = await client
    .from("asset_meter")
    .update({ is_active: true, meter_label: null })
    .eq("asset_meter_id", existing.asset_meter_id);
  fail("同名メーターを再利用できませんでした", restoreError);
  await assignMeterUnit(client, existing.asset_meter_id, unitId, effectiveFrom);
  return existing.asset_meter_id as string;
}

export async function assignMeterUnit(
  client: SupabaseClient,
  meterId: string,
  unitId: string | null,
  effectiveFrom: string,
) {
  const tenantId = tenantIdOf(unitId);
  if (tenantId) {
    const { error } = await client.rpc("assign_kanameter_meter_tenant_from", { p_asset_meter_id: meterId, p_tenant_id: tenantId, p_effective_from: effectiveFrom });
    fail("テナントへの紐づけを変更できませんでした", error);
    return;
  }
  const billingUnitId = unitId ? billingUnitIdOf(unitId) : null;
  if (billingUnitId) {
    const { error } = await client.rpc("assign_kanameter_meter_billing_unit_from", { p_asset_meter_id: meterId, p_lease_contract_billing_unit_id: billingUnitId, p_effective_from: effectiveFrom });
    fail("請求区画を変更できませんでした", error);
    return;
  }
  const { error } = await client.rpc("assign_kanameter_meter_unit_from", {
    p_asset_meter_id: meterId,
    p_unit_id: unitId,
    p_effective_from: effectiveFrom,
  });
  fail("区画を変更できませんでした", error);
}

export async function assignMeterUnits(
  client: SupabaseClient,
  meterId: string,
  method: "area" | "ratio" | "meter_usage",
  allocations: Array<{ unitId: string; weight: number; sourceMeterId?: string | null; sourceMeterName?: string | null; sourceMeterLabel?: string | null; sourceMeterTagId?: string | null; existingSource?: boolean; useTagBillingLineItem?: boolean }>,
  effectiveFrom: string,
) {
  const { error } = await client.rpc("assign_kanameter_meter_units_with_sources_from", {
    p_asset_meter_id: meterId,
    p_method: method,
    p_allocations: allocations.map((row) => ({ unit_id: billingUnitIdOf(row.unitId) || row.unitId === "__common__" ? null : row.unitId, billing_unit_id: billingUnitIdOf(row.unitId), common_area: row.unitId === "__common__", weight: row.weight, source_meter_id: row.sourceMeterId ?? null, source_meter_name: row.sourceMeterName?.trim() || null, source_meter_label: row.sourceMeterLabel?.trim() || null, source_meter_tag_id: row.sourceMeterTagId ?? null, existing_source: Boolean(row.existingSource), use_tag_billing_line_item: Boolean(row.useTagBillingLineItem) })),
    p_effective_from: effectiveFrom,
  });
  fail("複数区画の按分設定を保存できませんでした", error);
}

export async function saveMeterAllocationRounding(
  client: SupabaseClient,
  meterId: string,
  digits: number,
  mode: "floor" | "round" | "ceil",
) {
  const { error } = await client.from("asset_meter").update({
    allocation_rounding_digits: digits,
    allocation_rounding_mode: mode,
  }).eq("asset_meter_id", meterId);
  fail("按分結果の小数点処理を保存できませんでした", error);
}

export async function deleteMeter(client: SupabaseClient, meterId: string) {
  const { error } = await client.rpc("delete_kanameter_meter", {
    p_asset_meter_id: meterId,
  });
  fail("メーターを削除できませんでした", error);
}

export async function reorderMeters(
  client: SupabaseClient,
  assetId: string,
  subItemId: string,
  meterIds: string[],
) {
  const { error } = await client.rpc("reorder_kanameter_meters", {
    p_asset_id: assetId,
    p_asset_meter_sub_item_id: subItemId,
    p_asset_meter_ids: meterIds,
  });
  fail("メーターの並び順を保存できませんでした", error);
}

export async function loadAllocationSourceMeterIds(
  client: SupabaseClient,
  meterId: string,
) {
  const [assignments, commonSources] = await Promise.all([
    client
      .from("asset_meter_unit_assignment")
      .select("allocation_source_meter_id")
      .eq("asset_meter_id", meterId)
      .not("allocation_source_meter_id", "is", null),
    client
      .from("asset_meter_allocation_common_source")
      .select("source_asset_meter_id")
      .eq("asset_meter_id", meterId),
  ]);
  fail("按分用メーターを読み込めませんでした", assignments.error ?? commonSources.error);
  return [
    ...(assignments.data ?? []).flatMap((row) => row.allocation_source_meter_id ? [row.allocation_source_meter_id] : []),
    ...(commonSources.data ?? []).map((row) => row.source_asset_meter_id),
  ];
}

export async function saveCombinedAllocationSourceMeters(
  client: SupabaseClient,
  meterId: string,
  sourceMeterIds: string[],
) {
  const { error: deleteError } = await client
    .from("asset_meter_allocation_common_source")
    .delete()
    .eq("asset_meter_id", meterId);
  fail("合算メーター設定を保存できませんでした", deleteError);
  if (!sourceMeterIds.length) return;
  const { error } = await client.from("asset_meter_allocation_common_source").insert(
    sourceMeterIds.map((sourceMeterId) => ({
      asset_meter_id: meterId,
      source_asset_meter_id: sourceMeterId,
    })),
  );
  fail("合算メーター設定を保存できませんでした", error);
}

export async function saveMeterLabel(
  client: SupabaseClient,
  meterId: string,
  label: string | null,
) {
  const { error } = await client
    .from("asset_meter")
    .update({ meter_label: label?.trim() || null })
    .eq("asset_meter_id", meterId);
  fail("合算名を保存できませんでした", error);
}

export async function updateMeterSubItemDisplaySettings(
  client: SupabaseClient,
  subItemId: string,
  settings: {
    inputMode: "usage" | "reading" | "mixed";
    inputDecimalDigits: number;
    aggregationDecimalDigits: number;
    usageRoundingMode: "floor" | "round" | "ceil";
    variablePriceForUnpricedOnly: boolean;
  },
) {
  const { error } = await client
    .from("asset_meter_sub_item")
    .update({
      input_mode: settings.inputMode,
      input_decimal_digits: settings.inputDecimalDigits,
      aggregation_decimal_digits: settings.aggregationDecimalDigits,
      usage_rounding_mode: settings.usageRoundingMode,
      updated_at: new Date().toISOString(),
    })
    .eq("asset_meter_sub_item_id", subItemId);
  fail("メーターの桁数設定を保存できませんでした", error);
  const variablePriceResult = await client
    .from("asset_meter_sub_item")
    .update({ variable_price_for_unpriced_only: settings.variablePriceForUnpricedOnly })
    .eq("asset_meter_sub_item_id", subItemId);
  if (variablePriceResult.error && !isMissingVariablePriceForUnpricedOnlyColumn(variablePriceResult.error)) {
    fail("変動単価の適用設定を保存できませんでした", variablePriceResult.error);
  }
}

export async function loadMeterReadingPeriod(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
): Promise<{ meterDates: Record<UtilityCategory, string | null>; previousMeterDates: Record<UtilityCategory, string | null> }> {
  const month = `${billingMonth}-01`;
  const previousMonth = new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)) - 2, 1))
    .toISOString()
    .slice(0, 10);
  const [current, previous] = await Promise.all([
    client.from("meter_reading_month").select("meter_date, meter_date_electric, meter_date_water, meter_date_gas").eq("asset_id", assetId).eq("billing_month", month).maybeSingle(),
    client.from("meter_reading_month").select("meter_date, meter_date_electric, meter_date_water, meter_date_gas").eq("asset_id", assetId).eq("billing_month", previousMonth).maybeSingle(),
  ]);
  fail("検針日を読み込めませんでした", current.error);
  fail("前月の検針日を読み込めませんでした", previous.error);
  const dates = (row: typeof current.data) => ({
    electric: row?.meter_date_electric ?? row?.meter_date ?? null,
    water: row?.meter_date_water ?? row?.meter_date ?? null,
    gas: row?.meter_date_gas ?? row?.meter_date ?? null,
  });
  return { meterDates: dates(current.data), previousMeterDates: dates(previous.data) };
}

export async function loadAvailableMeterReadingMonths(
  client: SupabaseClient,
  assetId: string,
): Promise<Array<{ billingMonth: string; meterDates: Record<UtilityCategory, string | null> }>> {
  const { data, error } = await client
    .from("meter_reading_month")
    .select("billing_month, meter_date, meter_date_electric, meter_date_water, meter_date_gas")
    .eq("asset_id", assetId)
    .order("billing_month", { ascending: false });
  fail("KANAMEの対象期間を読み込めませんでした", error);
  return (data ?? []).map((row) => ({
    billingMonth: String(row.billing_month).slice(0, 7),
    meterDates: { electric: row.meter_date_electric ?? row.meter_date ?? null, water: row.meter_date_water ?? row.meter_date ?? null, gas: row.meter_date_gas ?? row.meter_date ?? null },
  }));
}

export async function saveMeterReadingDate(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  category: UtilityCategory,
  meterDate: string,
) {
  const column = `meter_date_${category}`;
  const { error } = await client.from("meter_reading_month").upsert(
    { asset_id: assetId, billing_month: `${billingMonth}-01`, [column]: meterDate || null },
    { onConflict: "asset_id,billing_month" },
  );
  fail("検針日を保存できませんでした", error);
}

export async function saveSharedMeterReadingDate(client: SupabaseClient, assetId: string, billingMonth: string, meterDate: string) {
  const value = meterDate || null;
  const { error } = await client.from("meter_reading_month").upsert({ asset_id: assetId, billing_month: `${billingMonth}-01`, meter_date: value, meter_date_electric: value, meter_date_water: value, meter_date_gas: value }, { onConflict: "asset_id,billing_month" });
  fail("共通検針日を保存できませんでした", error);
}

export async function saveMeterInputOverride(client: SupabaseClient, meterId: string, useReadingInput: boolean) {
  const { error } = await client.from("asset_meter").update({ use_reading_input: useReadingInput, updated_at: new Date().toISOString() }).eq("asset_meter_id", meterId);
  fail("メーターの入力方法を保存できませんでした", error);
}

export async function loadMonthlyFixedCharges(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
): Promise<Array<{ meter_reading_contract_id: string; lease_contract_unit_id: string; asset_meter_sub_item_id: string; amount: number; annual_billing_month: number | null }>> {
  const { data, error } = await client
    .from("meter_reading_month_fixed_charge")
    .select("billing_month, meter_reading_contract_id, lease_contract_unit_id, asset_meter_sub_item_id, amount, annual_billing_month")
    .eq("asset_id", assetId)
    .lte("billing_month", `${billingMonth}-01`)
    .order("billing_month", { ascending: false });
  fail("月額定額を読み込めませんでした", error);
  const latest = new Map<string, { meter_reading_contract_id: string; lease_contract_unit_id: string; asset_meter_sub_item_id: string; amount: number; annual_billing_month: number | null }>();
  for (const row of data ?? []) {
    const key = `${row.lease_contract_unit_id}|${row.asset_meter_sub_item_id}`;
    if (!latest.has(key)) latest.set(key, {
      meter_reading_contract_id: row.meter_reading_contract_id,
      lease_contract_unit_id: row.lease_contract_unit_id,
      asset_meter_sub_item_id: row.asset_meter_sub_item_id,
      amount: Number(row.amount),
      annual_billing_month: row.annual_billing_month == null ? null : Number(row.annual_billing_month),
    });
  }
  return Array.from(latest.values());
}

export async function saveMonthlyFixedCharge(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  contractId: string | null,
  tenantId: string,
  leaseContractUnitId: string,
  subItemId: string,
  amount: number,
  annualBillingMonth: number | null = null,
): Promise<string> {
  let effectiveContractId = contractId;
  if (!effectiveContractId) {
    const existing = await client
      .from("meter_reading_contract")
      .select("meter_reading_contract_id")
      .eq("asset_id", assetId)
      .eq("tenant_id", tenantId)
      .order("row_no")
      .limit(1)
      .maybeSingle();
    fail("請求グループを確認できませんでした", existing.error);
    effectiveContractId = existing.data?.meter_reading_contract_id ?? null;
    if (!effectiveContractId) {
      const created = await client
        .from("meter_reading_contract")
        .insert({ asset_id: assetId, tenant_id: tenantId, row_no: 1 })
        .select("meter_reading_contract_id")
        .single();
      fail("請求グループを準備できませんでした", created.error);
      effectiveContractId = created.data!.meter_reading_contract_id;
    }
  }
  const month = `${billingMonth}-01`;
  const monthResult = await client.from("meter_reading_month").upsert(
    { asset_id: assetId, billing_month: month },
    { onConflict: "asset_id,billing_month" },
  );
  fail("月次検針データを準備できませんでした", monthResult.error);
  const { error } = await client.from("meter_reading_month_fixed_charge").upsert({
    asset_id: assetId,
    billing_month: month,
    meter_reading_contract_id: effectiveContractId,
    lease_contract_unit_id: leaseContractUnitId,
    asset_meter_sub_item_id: subItemId,
    amount,
    annual_billing_month: annualBillingMonth,
  }, { onConflict: "asset_id,billing_month,lease_contract_unit_id,asset_meter_sub_item_id" });
  fail("月額定額を保存できませんでした", error);
  return effectiveContractId as string;
}

export async function saveSurchargeExclusion(
  client: SupabaseClient,
  assetId: string,
  tenantId: string,
  contractId: string | null,
  excluded: boolean,
): Promise<string> {
  let effectiveContractId = contractId;
  if (!effectiveContractId) {
    const existing = await client.from("meter_reading_contract")
      .select("meter_reading_contract_id").eq("asset_id", assetId).eq("tenant_id", tenantId)
      .order("row_no").limit(1).maybeSingle();
    fail("請求グループを確認できませんでした", existing.error);
    effectiveContractId = existing.data?.meter_reading_contract_id ?? null;
    if (!effectiveContractId) {
      let created = await client.from("meter_reading_contract")
        .insert({ asset_id: assetId, tenant_id: tenantId, row_no: 1, surcharge_excluded: excluded })
        .select("meter_reading_contract_id").single();
      if (created.error?.message.includes("surcharge_excluded")) {
        created = await client.from("meter_reading_contract")
          .insert({ asset_id: assetId, tenant_id: tenantId, row_no: 1 })
          .select("meter_reading_contract_id").single();
      }
      fail("請求グループを準備できませんでした", created.error);
      return created.data!.meter_reading_contract_id;
    }
  }
  const { error } = await client.from("meter_reading_contract")
    .update({ surcharge_excluded: excluded }).eq("meter_reading_contract_id", effectiveContractId);
  // 旧スキーマでは画面側のローカル互換保存を使う。列追加後は通常どおりDBに保存される。
  if (error?.message.includes("surcharge_excluded")) return effectiveContractId;
  fail("増額分の除外設定を保存できませんでした", error);
  return effectiveContractId;
}

export async function loadSurchargeEvidence(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  surchargeId: string,
) {
  const currentMonth = `${billingMonth}-01`;
  const [{ data, error }, previous] = await Promise.all([client
    .from("meter_reading_month_surcharge")
    .select("unit_price, purchase_period_start, purchase_period_end, purchase_usage, purchase_amount_inclusive, adjusted_unit_price, carry_shortfall_forward, shortfall_amount_exclusive, carried_shortfall_exclusive")
    .eq("asset_id", assetId)
    .eq("billing_month", currentMonth)
    .eq("asset_meter_surcharge_id", surchargeId)
    .maybeSingle(), client
      .from("meter_reading_month_surcharge")
      .select("carry_shortfall_forward, shortfall_amount_exclusive, carried_shortfall_exclusive")
      .eq("asset_id", assetId)
      .eq("asset_meter_surcharge_id", surchargeId)
      .lt("billing_month", currentMonth)
      .order("billing_month", { ascending: true })]);
  fail("増額分の仕入データを読み込めませんでした", error);
  fail("前月の回収不足額を読み込めませんでした", previous.error);
  const previousCarryover = Math.max(0, (previous.data ?? []).reduce((sum, row) =>
    sum + (row.carry_shortfall_forward ? Number(row.shortfall_amount_exclusive ?? 0) : 0)
      - Number(row.carried_shortfall_exclusive ?? 0), 0));
  const source = await loadPurchaseSource(client, surchargeId);
  const reference = source.input_method === 'detail' ? await loadPurchaseDetail(client, assetId, billingMonth, source) : null;
  return {
    ...(data ?? { unit_price: null, purchase_period_start: null, purchase_period_end: null, purchase_usage: null, purchase_amount_inclusive: null, adjusted_unit_price: null, carry_shortfall_forward: false, shortfall_amount_exclusive: 0, carried_shortfall_exclusive: null }),
    manual_purchase_period_start: data?.purchase_period_start ?? null,
    manual_purchase_period_end: data?.purchase_period_end ?? null,
    manual_purchase_usage: data?.purchase_usage ?? null,
    manual_purchase_amount_inclusive: data?.purchase_amount_inclusive ?? null,
    purchase_source: source,
    purchase_reference_found: Boolean(reference),
    ...(reference ? {
      purchase_period_start: reference.purchase_period_start,
      purchase_period_end: reference.purchase_period_end,
      purchase_usage: reference.purchase_usage,
      purchase_amount_inclusive: reference.purchase_amount_inclusive,
    } : {}),
    carryover_amount_exclusive: Number(data?.carried_shortfall_exclusive ?? 0),
    pending_carryover_amount_exclusive: previousCarryover,
  } as { unit_price: number | null; purchase_period_start: string | null; purchase_period_end: string | null; purchase_usage: number | null; purchase_amount_inclusive: number | null; adjusted_unit_price: number | null; carry_shortfall_forward: boolean; shortfall_amount_exclusive: number; carried_shortfall_exclusive: number; carryover_amount_exclusive: number; pending_carryover_amount_exclusive: number; manual_purchase_period_start: string | null; manual_purchase_period_end: string | null; manual_purchase_usage: number | null; manual_purchase_amount_inclusive: number | null; purchase_reference_found: boolean; purchase_source: Awaited<ReturnType<typeof loadPurchaseSource>> };
}

export async function saveSurchargeEvidence(
  client: SupabaseClient,
  values: {
    assetId: string;
    billingMonth: string;
    surchargeId: string;
    unitPrice: number;
    periodStart: string | null;
    periodEnd: string | null;
    purchaseUsage: number;
    purchaseAmountInclusive: number;
    adjustedUnitPrice: number | null;
    carryShortfallForward: boolean;
    shortfallAmountExclusive: number;
    carriedShortfallExclusive: number;
  },
) {
  const { error } = await client.from("meter_reading_month_surcharge").upsert({
    asset_id: values.assetId,
    billing_month: `${values.billingMonth}-01`,
    asset_meter_surcharge_id: values.surchargeId,
    unit_price: values.unitPrice,
    purchase_period_start: values.periodStart,
    purchase_period_end: values.periodEnd,
    purchase_usage: values.purchaseUsage,
    purchase_amount_inclusive: values.purchaseAmountInclusive,
    adjusted_unit_price: values.adjustedUnitPrice,
    carry_shortfall_forward: values.carryShortfallForward,
    shortfall_amount_exclusive: values.shortfallAmountExclusive,
    carried_shortfall_exclusive: values.carriedShortfallExclusive,
  }, { onConflict: "asset_id,billing_month,asset_meter_surcharge_id" });
  fail("増額分の仕入データを保存できませんでした", error);
}

export async function saveSurchargeCalculationSettings(
  client: SupabaseClient,
  surchargeId: string,
  calculationScope: "tenant" | "unit",
  recoveryInclusiveMode: "from_exclusive" | "use_calculated_inclusive",
) {
  const { error } = await client.from("asset_meter_surcharge").update({ calculation_scope: calculationScope }).eq("asset_meter_surcharge_id", surchargeId);
  fail("増額分の計算設定を保存できませんでした", error);
  const recoveryModeResult = await client.from("asset_meter_surcharge").update({
    recovery_inclusive_mode: recoveryInclusiveMode,
  }).eq("asset_meter_surcharge_id", surchargeId);
  // DBマイグレーション適用前はブラウザー保存を利用する。列追加後は自動的にDB保存へ切り替わる。
  if (recoveryModeResult.error && !isMissingRecoveryInclusiveModeColumn(recoveryModeResult.error)) {
    fail("回収税込金額の算出方法を保存できませんでした", recoveryModeResult.error);
  }
}

export async function loadMeteringConfiguration(
  client: SupabaseClient,
  assetId: string,
): Promise<{
  categories: MeterCategorySetting[];
  subItems: MeterSubItem[];
  surcharges: MeterSurcharge[];
  periodPatterns: BillingPeriodPattern[];
}> {
  const defaultCategories: MeterCategorySetting[] = [
    { category: "electric", usage_unit: "kWh", is_billable: true, is_basic_billable: false, basic_charge_method: "fixed", basic_charge_fixed_amount: null, basic_charge_area_unit_price: null, separate_invoice_lines: false },
    { category: "water", usage_unit: "m³", is_billable: true, is_basic_billable: false, basic_charge_method: "fixed", basic_charge_fixed_amount: null, basic_charge_area_unit_price: null, separate_invoice_lines: false },
    { category: "gas", usage_unit: "m³", is_billable: true, is_basic_billable: false, basic_charge_method: "fixed", basic_charge_fixed_amount: null, basic_charge_area_unit_price: null, separate_invoice_lines: false },
  ];
  const defaultPeriods = [
    { pattern_name: "前々月分", start_month_offset: -2, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: -2, end_day_type: "last", end_meter_day_offset: 0, sort_order: 0 },
    { pattern_name: "前月分", start_month_offset: -1, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: -1, end_day_type: "last", end_meter_day_offset: 0, sort_order: 1 },
    { pattern_name: "当月分", start_month_offset: 0, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: 0, end_day_type: "last", end_meter_day_offset: 0, sort_order: 2 },
    { pattern_name: "翌月分", start_month_offset: 1, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: 1, end_day_type: "last", end_meter_day_offset: 0, sort_order: 3 },
    { pattern_name: "検針期間（前月検針日を含める）", start_month_offset: -1, start_day_type: "meter", start_meter_day_offset: 0, end_month_offset: 0, end_day_type: "meter", end_meter_day_offset: 0, sort_order: 4 },
    { pattern_name: "検針期間（前月検針日を含めない）", start_month_offset: -1, start_day_type: "meter", start_meter_day_offset: 1, end_month_offset: 0, end_day_type: "meter", end_meter_day_offset: 0, sort_order: 5 },
    { pattern_name: "前々月から2か月分", start_month_offset: -2, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: -1, end_day_type: "last", end_meter_day_offset: 0, sort_order: 6 },
    { pattern_name: "前月から2か月分", start_month_offset: -1, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: 0, end_day_type: "last", end_meter_day_offset: 0, sort_order: 7 },
    { pattern_name: "当月から2か月分", start_month_offset: 0, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: 1, end_day_type: "last", end_meter_day_offset: 0, sort_order: 8 },
    { pattern_name: "検針期間（前々月検針日を含める）", start_month_offset: -2, start_day_type: "meter", start_meter_day_offset: 0, end_month_offset: 0, end_day_type: "meter", end_meter_day_offset: 0, sort_order: 9 },
    { pattern_name: "検針期間（前々月検針日を含めない）", start_month_offset: -2, start_day_type: "meter", start_meter_day_offset: 1, end_month_offset: 0, end_day_type: "meter", end_meter_day_offset: 0, sort_order: 10 },
    { pattern_name: "当月から1年分", start_month_offset: 0, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: 11, end_day_type: "last", end_meter_day_offset: 0, sort_order: 11 },
    { pattern_name: "翌月から1年分", start_month_offset: 1, start_day_type: "first", start_meter_day_offset: 0, end_month_offset: 12, end_day_type: "last", end_meter_day_offset: 0, sort_order: 12 },
  ];
  const currentPeriods = await client
    .from("asset_billing_period_pattern")
    .select("pattern_name, start_month_offset, start_day_type, start_meter_day_offset, end_month_offset, end_day_type, end_meter_day_offset")
    .eq("asset_id", assetId);
  fail("請求期間パターンを確認できませんでした", currentPeriods.error);
  const currentPeriodNames = new Set((currentPeriods.data ?? []).map((row) => row.pattern_name));
  const missingPeriods = defaultPeriods.filter((row) => !currentPeriodNames.has(row.pattern_name));
  if (missingPeriods.length) {
    const created = await client.from("asset_billing_period_pattern").insert(missingPeriods.map((row) => ({ ...row, asset_id: assetId })));
    fail("既定の請求期間パターンを作成できませんでした", created.error);
  }
  const currentCategories = await client
    .from("asset_meter_category_setting")
    .select("category")
    .eq("asset_id", assetId);
  fail("請求対象の分類設定を確認できませんでした", currentCategories.error);
  const configuredCategories = new Set(
    (currentCategories.data ?? []).map((row) => row.category),
  );
  const missingCategories = defaultCategories.filter(
    (row) => !configuredCategories.has(row.category),
  );
  if (missingCategories.length) {
    const created = await client.from("asset_meter_category_setting").insert(
      missingCategories.map((row) => ({ ...row, asset_id: assetId })),
    );
    fail("既定の分類設定を作成できませんでした", created.error);
  }
  const currentSurcharges = await client
    .from("asset_meter_surcharge")
    .select("asset_meter_surcharge_id")
    .eq("asset_id", assetId)
    .eq("category", "electric")
    .eq("surcharge_name", "増額分")
    .limit(1);
  fail("増額分設定を確認できませんでした", currentSurcharges.error);
  if (!currentSurcharges.data?.length) {
    const created = await client.from("asset_meter_surcharge").insert({
      asset_id: assetId,
      category: "electric",
      surcharge_name: "増額分",
      is_billable: false,
    });
    fail("既定の増額分設定を作成できませんでした", created.error);
  }
  const [categories, subItems, surcharges, periodPatterns] = await Promise.all([
    client
      .from("asset_meter_category_setting")
      .select("category, usage_unit, is_billable, is_basic_billable, basic_charge_method, basic_charge_fixed_amount, basic_charge_area_unit_price, separate_invoice_lines")
      .eq("asset_id", assetId)
      .order("category"),
    client
      .from("asset_meter_sub_item")
      .select(
        "asset_meter_sub_item_id, category, sub_item_name, sub_item_kind, asset_billing_line_item_id, sort_order, input_mode, input_decimal_digits, aggregation_decimal_digits, usage_rounding_mode, billing_period_pattern_id, invoice_display_unit, monthly_period_start_offset, price_mode, default_unit_price, tax_mode, tax_rounding_mode, show_unit_price_on_invoice, show_usage_on_invoice, invoice_by_meter_tag, is_monthly_fixed, calculation_mode, amount_calculation_scope, surcharge_calculation_excluded",
      )
      .eq("asset_id", assetId)
      .order("sort_order"),
    client
      .from("asset_meter_surcharge")
      .select("asset_meter_surcharge_id, category, surcharge_name, asset_billing_line_item_id, is_billable, billing_period_pattern_id, calculation_scope")
      .eq("asset_id", assetId)
      .order("created_at"),
    client
      .from("asset_billing_period_pattern")
      .select("billing_period_pattern_id, pattern_name, start_month_offset, start_day_type, start_meter_day_offset, end_month_offset, end_day_type, end_meter_day_offset")
      .eq("asset_id", assetId),
  ]);
  fail("請求対象の分類設定を読み込めませんでした", categories.error);
  fail("小分類を読み込めませんでした", subItems.error);
  fail("増額分設定を読み込めませんでした", surcharges.error);
  fail("請求期間パターンを読み込めませんでした", periodPatterns.error);
  const recoveryModes = await client
    .from("asset_meter_surcharge")
    .select("asset_meter_surcharge_id, recovery_inclusive_mode")
    .eq("asset_id", assetId);
  if (recoveryModes.error && !isMissingRecoveryInclusiveModeColumn(recoveryModes.error)) {
    fail("回収税込金額の算出方法を読み込めませんでした", recoveryModes.error);
  }
  const variablePriceModes = await client
    .from("asset_meter_sub_item")
    .select("asset_meter_sub_item_id, variable_price_for_unpriced_only")
    .eq("asset_id", assetId);
  const missingVariablePriceColumn = isMissingVariablePriceForUnpricedOnlyColumn(variablePriceModes.error);
  if (variablePriceModes.error && !missingVariablePriceColumn) {
    fail("変動単価の適用設定を読み込めませんでした", variablePriceModes.error);
  }
  const [subItemDateSettings, surchargeDateSettings] = await Promise.all([
    client.from("asset_meter_sub_item").select("asset_meter_sub_item_id, asset_meter_date_setting_id").eq("asset_id", assetId),
    client.from("asset_meter_surcharge").select("asset_meter_surcharge_id, asset_meter_date_setting_id").eq("asset_id", assetId),
  ]);
  const subItemDateById = new Map((subItemDateSettings.error ? [] : subItemDateSettings.data ?? []).map((row) => [row.asset_meter_sub_item_id, row.asset_meter_date_setting_id]));
  const surchargeDateById = new Map((surchargeDateSettings.error ? [] : surchargeDateSettings.data ?? []).map((row) => [row.asset_meter_surcharge_id, row.asset_meter_date_setting_id]));
  const recoveryModeById = new Map((recoveryModes.data ?? []).map((row) => [row.asset_meter_surcharge_id, row.recovery_inclusive_mode]));
  const variablePriceModeById = new Map((variablePriceModes.data ?? []).map((row) => [row.asset_meter_sub_item_id, Boolean(row.variable_price_for_unpriced_only)]));
  // 旧名「電気増額分」と現行名「増額分」、または同時初期化で重複した行は画面上で1件にまとめる。
  type SurchargeRow = NonNullable<typeof surcharges.data>[number];
  const surchargeByName = new Map<string, SurchargeRow>();
  for (const row of surcharges.data ?? []) {
    const normalizedName = row.surcharge_name === "電気増額分" ? "増額分" : row.surcharge_name;
    const key = `${row.category}\u0000${normalizedName}`;
    const current = surchargeByName.get(key);
    // 請求明細に紐づいた既存設定を優先し、未設定の重複行は表示しない。
    if (!current || (!current.asset_billing_line_item_id && row.asset_billing_line_item_id)) surchargeByName.set(key, row);
  }
  const uniqueSurcharges = Array.from(surchargeByName.values());
  return {
    categories: (categories.data ?? []) as MeterCategorySetting[],
    subItems: (subItems.data ?? []).map((row) => ({
      ...row,
      asset_meter_date_setting_id: subItemDateById.get(row.asset_meter_sub_item_id) ?? null,
      variable_price_for_unpriced_only: variablePriceModeById.get(row.asset_meter_sub_item_id) ?? false,
    })) as MeterSubItem[],
    surcharges: uniqueSurcharges.map((row) => {
      const recoveryInclusiveMode = recoveryModeById.get(row.asset_meter_surcharge_id);
      return { ...row, asset_meter_date_setting_id: surchargeDateById.get(row.asset_meter_surcharge_id) ?? null, ...(recoveryInclusiveMode ? { recovery_inclusive_mode: recoveryInclusiveMode } : {}) };
    }) as MeterSurcharge[],
    periodPatterns: (periodPatterns.data ?? []) as BillingPeriodPattern[],
  };
}

export async function loadBillingLineItems(client: SupabaseClient, assetId: string): Promise<BillingLineItem[]> {
  const { data, error } = await client
    .from("asset_billing_line_item")
    .select("asset_billing_line_item_id, line_item_name, display_name, charge:billing_charge_type!inner(charge_type_name, utility_kind)")
    .eq("asset_id", assetId)
    .eq("is_active", true)
    .order("sort_order");
  fail("請求明細項目を読み込めませんでした", error);
  return (data ?? []).map((row) => {
    const charge = Array.isArray(row.charge) ? row.charge[0] : row.charge;
    const utilityKind = charge?.utility_kind;
    const isSurcharge = charge?.charge_type_name === "電気代増額分";
    const utilityCategory = isSurcharge || utilityKind === "electricity" || charge?.charge_type_name === "電気代"
      ? "electric"
      : utilityKind === "water" || charge?.charge_type_name === "水道代"
        ? "water"
        : utilityKind === "gas" || charge?.charge_type_name === "ガス代"
          ? "gas"
          : null;
    return {
      asset_billing_line_item_id: row.asset_billing_line_item_id,
      line_item_name: row.line_item_name,
      display_name: row.display_name,
      utility_category: utilityCategory,
      charge_type_name: charge?.charge_type_name ?? "",
      is_surcharge: Boolean(isSurcharge),
    } as BillingLineItem;
  });
}

export async function saveMeteringSettings(
  client: SupabaseClient,
  assetId: string,
  categories: MeterCategorySetting[],
  subItems: MeterSubItem[],
  surcharges: MeterSurcharge[],
  removedSubItemIds: string[] = [],
) {
  const categoryResult = await client.from("asset_meter_category_setting").upsert(
    categories.map((row) => ({
      asset_id: assetId,
      category: row.category,
      usage_unit: row.usage_unit,
      is_billable: row.is_billable,
      is_basic_billable: row.is_basic_billable,
      separate_invoice_lines: row.separate_invoice_lines,
      basic_charge_method: row.basic_charge_method,
      basic_charge_fixed_amount: null,
      basic_charge_area_unit_price: row.basic_charge_method === "sqm" || row.basic_charge_method === "tsubo" ? row.basic_charge_area_unit_price : null,
    })),
    { onConflict: "asset_id,category" },
  );
  fail("分類設定を保存できませんでした", categoryResult.error);
  if (removedSubItemIds.length) {
    const removed = await client.from("asset_meter_sub_item").delete().in("asset_meter_sub_item_id", removedSubItemIds);
    fail("削除した小分類を保存できませんでした", removed.error);
  }
  const existingSubItems = await client
    .from("asset_meter_sub_item")
    .select("asset_meter_sub_item_id, category, sub_item_name, sub_item_kind")
    .eq("asset_id", assetId);
  fail("既存の小分類を確認できませんでした", existingSubItems.error);
  const submittedIds = new Set(subItems.map((row) => row.asset_meter_sub_item_id));
  const existingByName = new Map((existingSubItems.data ?? []).map((row) => [
    `${row.category}\u0000${row.sub_item_kind}\u0000${row.sub_item_name.trim().toLocaleLowerCase("ja-JP")}`,
    row.asset_meter_sub_item_id,
  ]));
  const normalizedSubItems = subItems.map((row) => {
    const existingId = existingByName.get(`${row.category}\u0000${row.sub_item_kind}\u0000${row.sub_item_name.trim().toLocaleLowerCase("ja-JP")}`);
    return existingId && existingId !== row.asset_meter_sub_item_id && !submittedIds.has(existingId)
      ? { ...row, asset_meter_sub_item_id: existingId }
      : row;
  });
  const subItemRows = normalizedSubItems.map((row) => ({
      asset_meter_sub_item_id: row.asset_meter_sub_item_id,
      asset_id: assetId,
      category: row.category,
      sub_item_name: row.sub_item_name,
      sub_item_kind: row.sub_item_kind,
      asset_billing_line_item_id: row.asset_billing_line_item_id,
      sort_order: row.sort_order,
      input_mode: row.input_mode,
      input_decimal_digits: row.input_decimal_digits,
      aggregation_decimal_digits: row.aggregation_decimal_digits,
      usage_rounding_mode: row.usage_rounding_mode,
      billing_period_pattern_id: row.billing_period_pattern_id,
      invoice_display_unit: row.invoice_display_unit,
      monthly_period_start_offset: row.monthly_period_start_offset,
      asset_meter_date_setting_id: row.asset_meter_date_setting_id,
      price_mode: row.sub_item_kind === "basic" ? "fixed" : row.price_mode,
      default_unit_price: row.sub_item_kind === "basic" ? null : row.default_unit_price,
      tax_mode: row.sub_item_kind === "custom" && (row.calculation_mode === "fixed" || row.calculation_mode === "annual_fixed") ? "exclusive" : row.tax_mode,
      tax_rounding_mode: row.tax_rounding_mode,
      show_unit_price_on_invoice: row.show_unit_price_on_invoice,
      show_usage_on_invoice: row.show_usage_on_invoice,
      invoice_by_meter_tag: row.invoice_by_meter_tag,
      is_monthly_fixed: row.sub_item_kind === "custom" && row.calculation_mode !== "meter",
      calculation_mode: row.calculation_mode,
      amount_calculation_scope: row.amount_calculation_scope,
      surcharge_calculation_excluded: row.surcharge_calculation_excluded,
    }));
  let subItemResult = await client.from("asset_meter_sub_item").upsert(subItemRows)
    .select("asset_meter_sub_item_id, category, sub_item_name, sub_item_kind, asset_billing_line_item_id, sort_order, input_mode, input_decimal_digits, aggregation_decimal_digits, usage_rounding_mode, billing_period_pattern_id, invoice_display_unit, monthly_period_start_offset, asset_meter_date_setting_id, price_mode, default_unit_price, tax_mode, tax_rounding_mode, show_unit_price_on_invoice, show_usage_on_invoice, invoice_by_meter_tag, is_monthly_fixed, calculation_mode, amount_calculation_scope, surcharge_calculation_excluded");
  if (isMissingMeterDateSettingSchema(subItemResult.error)) {
    subItemResult = await client.from("asset_meter_sub_item").upsert(subItemRows.map(({ asset_meter_date_setting_id: _dateSettingId, ...row }) => row))
      .select("asset_meter_sub_item_id, category, sub_item_name, sub_item_kind, asset_billing_line_item_id, sort_order, input_mode, input_decimal_digits, aggregation_decimal_digits, usage_rounding_mode, billing_period_pattern_id, invoice_display_unit, monthly_period_start_offset, price_mode, default_unit_price, tax_mode, tax_rounding_mode, show_unit_price_on_invoice, show_usage_on_invoice, invoice_by_meter_tag, is_monthly_fixed, calculation_mode, amount_calculation_scope, surcharge_calculation_excluded");
  }
  fail("小分類設定を保存できませんでした", subItemResult.error);
  const surchargeRows = surcharges.map((row) => ({
      asset_meter_surcharge_id: row.asset_meter_surcharge_id,
      asset_id: assetId,
      category: row.category,
      surcharge_name: row.surcharge_name,
      asset_billing_line_item_id: row.asset_billing_line_item_id,
      is_billable: row.is_billable,
      billing_period_pattern_id: row.billing_period_pattern_id,
      asset_meter_date_setting_id: row.asset_meter_date_setting_id,
      calculation_scope: row.calculation_scope,
      recovery_inclusive_mode: row.recovery_inclusive_mode,
    }));
  let surchargeResult = await client.from("asset_meter_surcharge").upsert(surchargeRows);
  if (isMissingMeterDateSettingSchema(surchargeResult.error)) {
    surchargeResult = await client.from("asset_meter_surcharge").upsert(surchargeRows.map(({ asset_meter_date_setting_id: _dateSettingId, ...row }) => row));
  }
  if (isMissingRecoveryInclusiveModeColumn(surchargeResult.error)) {
    surchargeResult = await client.from("asset_meter_surcharge").upsert(
      surchargeRows.map(({ recovery_inclusive_mode: _recoveryInclusiveMode, ...row }) => row),
    );
  }
  fail("増額分設定を保存できませんでした", surchargeResult.error);
  return (subItemResult.data ?? []).map((row) => ({
    ...row,
    variable_price_for_unpriced_only: normalizedSubItems.find((item) => item.asset_meter_sub_item_id === row.asset_meter_sub_item_id)?.variable_price_for_unpriced_only ?? false,
  })).sort((left, right) => left.category.localeCompare(right.category) || left.sort_order - right.sort_order) as MeterSubItem[];
}

export async function saveMeterReading(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  meterId: string,
  value: number,
  usageOverride?: number,
  rolloverValue?: number,
) {
  const rolloverDigits = rolloverValue == null ? undefined : Math.round(Math.log10(rolloverValue));
  let { data, error } = rolloverDigits === undefined
    ? await client.rpc("save_kanameter_reading", {
    p_asset_id: assetId,
    p_billing_month: `${billingMonth}-01`,
    p_asset_meter_id: meterId,
    p_value: value,
    })
    : await client.rpc("save_kanameter_reading_rollover", {
      p_asset_id: assetId,
      p_billing_month: `${billingMonth}-01`,
      p_asset_meter_id: meterId,
      p_value: value,
      p_rollover_digits: rolloverDigits,
    });
  // DB migrationの反映前でも一周保存を止めない。論理上の累積値で既存RPCを通し、
  // 保存後に画面で入力した物理メーター値へ戻す。
  if (rolloverDigits !== undefined && error && (error.code === "PGRST202" || error.message.includes("save_kanameter_reading_rollover"))) {
    ({ data, error } = await client.rpc("save_kanameter_reading", {
      p_asset_id: assetId,
      p_billing_month: `${billingMonth}-01`,
      p_asset_meter_id: meterId,
      p_value: value + (rolloverValue ?? 0),
    }));
  }
  fail("検針値を保存できませんでした", error);
  const saved = data?.[0] as {
    usage_amount: number;
    previous_reading: number | null;
    current_reading: number | null;
    month_status: "draft";
    saved_at: string;
  };
  if (usageOverride !== undefined && (rolloverDigits === undefined || Number(saved.current_reading) !== value)) {
    const { error: overrideError } = await client
      .from("meter_reading_entry")
      .update({ usage_amount: usageOverride, current_reading: value })
      .eq("asset_id", assetId)
      .eq("billing_month", `${billingMonth}-01`)
      .eq("asset_meter_id", meterId);
    fail("一周補正後の使用量を保存できませんでした", overrideError);
    saved.usage_amount = usageOverride;
    saved.current_reading = value;
  }
  return saved;
}

export async function clearMeterReading(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  meterId: string,
) {
  const { error } = await client
    .from("meter_reading_entry")
    .delete()
    .eq("asset_id", assetId)
    .eq("billing_month", `${billingMonth}-01`)
    .eq("asset_meter_id", meterId);
  fail("検針値を未入力に戻せませんでした", error);
}

export async function saveTurnoverMeterBreak(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  meterId: string,
  date: string,
  mode: "reading" | "usage",
  value: number,
) {
  if (!Number.isFinite(value) || value < 0) throw new Error("中間検針値・使用量は0以上で入力してください。");
  const monthState = await client.from("meter_reading_month").select("status")
    .eq("asset_id", assetId).eq("billing_month", `${billingMonth}-01`).maybeSingle();
  fail("検針月の状態を確認できませんでした", monthState.error);
  if (monthState.data?.status === "confirmed") throw new Error("確定済みの検針データは変更できません。");
  if (!monthState.data) {
    const { error: createError } = await client.from("meter_reading_month").insert({
      asset_id: assetId,
      billing_month: `${billingMonth}-01`,
      status: "draft",
    });
    // 同時入力で別の処理が先に親レコードを作った場合は、状態を読み直す。
    if (createError && createError.code !== "23505") fail("検針月を作成できませんでした", createError);
    if (createError?.code === "23505") {
      const latest = await client.from("meter_reading_month").select("status")
        .eq("asset_id", assetId).eq("billing_month", `${billingMonth}-01`).maybeSingle();
      fail("検針月の状態を確認できませんでした", latest.error);
      if (latest.data?.status === "confirmed") throw new Error("確定済みの検針データは変更できません。");
    }
  }
  const { error } = await client.from("meter_reading_break").upsert({
    asset_id: assetId,
    billing_month: `${billingMonth}-01`,
    asset_meter_id: meterId,
    break_date: date,
    reading: mode === "reading" ? value : null,
    usage_amount: mode === "usage" ? value : null,
  }, { onConflict: "asset_id,billing_month,asset_meter_id,break_date" });
  fail("中間検針を保存できませんでした", error);
}

export async function saveMeterPeriodReading(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  serviceMonth: string,
  meterId: string,
  inputMode: "usage" | "reading",
  value: number,
  previousReading: number | null,
) {
  if (inputMode === "reading" && previousReading == null) throw new Error("前月検針値がないため当月検針値を保存できません。");
  const usage = inputMode === "reading" ? value - (previousReading ?? 0) : value;
  if (usage < 0) throw new Error("当月検針値は前月検針値以上で入力してください。");
  const { error } = await client.from("meter_reading_period_entry").upsert({
    asset_id: assetId,
    billing_month: `${billingMonth}-01`,
    service_month: `${serviceMonth}-01`,
    asset_meter_id: meterId,
    usage_amount: usage,
    previous_reading: inputMode === "reading" ? previousReading : null,
    current_reading: inputMode === "reading" ? value : null,
    updated_at: new Date().toISOString(),
  }, { onConflict: "asset_id,billing_month,service_month,asset_meter_id" });
  fail("月別の検針値を保存できませんでした", error);
  await syncMeterPeriodTotal(client, assetId, billingMonth, meterId);
  return { usage_amount: usage, previous_reading: inputMode === "reading" ? previousReading : null, current_reading: inputMode === "reading" ? value : null };
}

export async function clearMeterPeriodReading(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  serviceMonth: string,
  meterId: string,
  preservePreviousReading = false,
) {
  if (preservePreviousReading) {
    const existing = await client.from("meter_reading_period_entry")
      .select("previous_reading, current_reading")
      .eq("asset_id", assetId).eq("billing_month", `${billingMonth}-01`)
      .eq("service_month", `${serviceMonth}-01`).eq("asset_meter_id", meterId)
      .maybeSingle();
    fail("月別の前月検針値を確認できませんでした", existing.error);
    if (existing.data?.previous_reading != null) {
      if (existing.data.current_reading == null) return;
      const cleared = await client.from("meter_reading_period_entry")
        .update({ current_reading: null, usage_amount: null, updated_at: new Date().toISOString() })
        .eq("asset_id", assetId).eq("billing_month", `${billingMonth}-01`)
        .eq("service_month", `${serviceMonth}-01`).eq("asset_meter_id", meterId);
      fail("月別の検針値を未入力に戻せませんでした", cleared.error);
      await syncMeterPeriodTotal(client, assetId, billingMonth, meterId);
      return;
    }
  }
  const { error } = await client.from("meter_reading_period_entry").delete()
    .eq("asset_id", assetId).eq("billing_month", `${billingMonth}-01`)
    .eq("service_month", `${serviceMonth}-01`).eq("asset_meter_id", meterId);
  fail("月別の検針値を未入力に戻せませんでした", error);
  await syncMeterPeriodTotal(client, assetId, billingMonth, meterId);
}

async function syncMeterPeriodTotal(client: SupabaseClient, assetId: string, billingMonth: string, meterId: string) {
  const result = await client.from("meter_reading_period_entry")
    .select("service_month, usage_amount, previous_reading, current_reading")
    .eq("asset_id", assetId).eq("billing_month", `${billingMonth}-01`).eq("asset_meter_id", meterId)
    .order("service_month");
  fail("月別の検針値を集計できませんでした", result.error);
  const rows = result.data ?? [];
  if (!rows.length) {
    const removed = await client.from("meter_reading_entry").delete()
      .eq("asset_id", assetId).eq("billing_month", `${billingMonth}-01`).eq("asset_meter_id", meterId);
    fail("月別の検針集計を削除できませんでした", removed.error);
    return;
  }
  const total = rows.reduce((sum, row) => sum + Number(row.usage_amount ?? 0), 0);
  const saved = await client.from("meter_reading_entry").upsert({
    asset_id: assetId,
    billing_month: `${billingMonth}-01`,
    asset_meter_id: meterId,
    usage_amount: total,
    previous_reading: rows[0].previous_reading,
    current_reading: rows[rows.length - 1]?.current_reading ?? null,
    previous_reading_manual: false,
    updated_at: new Date().toISOString(),
  }, { onConflict: "asset_id,billing_month,asset_meter_id" });
  fail("月別の検針集計を保存できませんでした", saved.error);
  const month = await client.from("meter_reading_month").upsert({ asset_id: assetId, billing_month: `${billingMonth}-01`, status: "draft" }, { onConflict: "asset_id,billing_month" });
  fail("検針月を保存できませんでした", month.error);
}

export async function saveMeterName(
  client: SupabaseClient,
  meterId: string,
  meterName: string,
) {
  const { data, error } = await client
    .from("asset_meter")
    .update({ meter_code: meterName.trim() })
    .eq("asset_meter_id", meterId)
    .select("asset_meter_id, meter_code")
    .single();
  fail("メーター名を保存できませんでした", error);
  if (data?.meter_code !== meterName.trim()) throw new Error("メーター名の保存結果を確認できませんでした");
}

export async function confirmMeterReadingMonth(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
  amounts: ConfirmedMeterAmount[],
) {
  const { data, error } = await client.rpc("confirm_kanameter_month_with_amounts", {
    p_asset_id: assetId,
    p_billing_month: `${billingMonth}-01`,
    p_amounts: amounts,
  });
  fail("検針データを確定できませんでした", error);
  return data as string;
}

export async function releaseMeterReadingMonth(
  client: SupabaseClient,
  assetId: string,
  billingMonth: string,
) {
  const { error } = await client.rpc("release_kanameter_month", {
    p_asset_id: assetId,
    p_billing_month: `${billingMonth}-01`,
  });
  fail("検針データの確定を解除できませんでした", error);
}
