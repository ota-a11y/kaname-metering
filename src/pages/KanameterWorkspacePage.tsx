import { Component, Fragment, useEffect, useLayoutEffect, useRef, useState, type ErrorInfo, type KeyboardEvent, type PointerEvent, type ReactNode, type ThHTMLAttributes } from "react";
import { allocationShareForTarget } from "../lib/allocationShare";
import { placeAllocationSourcesAfterParent } from "../lib/allocationMeterOrder";
import {
  assignMeterUnit,
  assignMeterUnits,
  billingServiceMonths,
  clearMeterPeriodReading,
  clearMeterReading,
  confirmMeterReadingMonth,
  createMeterTag,
  createMeter,
  createOrReuseMeter,
  exchangeMeter,
  deleteMeter,
  deleteMeterTag,
  loadAssetUtilitySettings,
  loadAssetMeterBuildingSetting,
  loadMeterDateSettings,
  loadAdditionalMeterReadingDates,
  loadBillingAssets,
  loadBillingLineItems,
  loadContractUnits,
  loadMeteringConfiguration,
  loadMeterManagement,
  loadMeterReadings,
  loadTenantAdvanceBilling,
  loadMonthlyFixedCharges,
  loadMeterUnitPriceCalculations,
  loadPreviousMeterUnitPriceAdjustments,
  loadUtilityTariff,
  loadSurchargeEvidence,
  loadMeterUsageHistory,
  loadMeterReadingPeriod,
  loadAvailableMeterReadingMonths,
  loadAllocationSourceMeterIds,
  reorderMeters,
  releaseMeterReadingMonth,
  saveMeterChildren,
  saveMeterBillingAdjustment,
  saveMeterAllocationRounding,
  saveMeterName,
  saveMeterTag,
  saveMeterTagBillingLineItemUse,
  saveMeterReading,
  saveExchangeReadings,
  setTenantAdvanceBilling,
  saveTurnoverMeterBreak,
  saveMeterPeriodReading,
  saveMeterReadingDate,
  saveSharedMeterReadingDate,
  saveAdditionalMeterReadingDate,
  saveMeterInputOverride,
  saveMeterInputDigitOverrides,
  saveCombinedAllocationSourceMeters,
  saveMeterLabel,
  saveMonthlyFixedCharge,
  saveMeterUnitPriceCalculation,
  saveNextUtilityTariffVersion,
  saveSurchargeEvidence,
  saveSurchargeCalculationSettings,
  saveAssetUtilitySettings,
  saveAssetMeterBuildingSetting,
  saveMeterDateSettings,
  saveMeteringSettings,
  updateMeterSubItemDisplaySettings,
  updateMeterTag,
} from "../lib/meteringRepository";
import { supabase } from "../lib/supabase";
import { loadElectricContracts, loadPurchaseDetail, manualPurchaseSource, processingMonth, savePurchaseSource, type PurchaseDetail, type PurchaseSource } from "../lib/surchargePurchaseSource";
import { loadHotelAllocationDraft, loadHotelAllocationSettings, waitForHotelAllocationWrites, type SavedHotelAllocationSettings } from '../lib/hotelAllocationRepository';
import { SpecialCalculations } from './SpecialCalculations';
import { HotelUtilityAllocation } from './HotelUtilityAllocation';
import { calculateHotelAllocation, calculateOsakaElectricPercentageAllocation, osakaElectricMeterValues, type HotelAllocationBuilding, type HotelAllocationMeterGroup, type HotelAllocationSpecialResult, type OsakaElectricAllocationItem } from '../lib/hotelAllocation';
import { includesSurchargeBilling, includesSurchargeDenominator, type SurchargeExclusionMode } from '../lib/surchargeExclusion';
import { allocationRatioValue, calculateMonthAllocation, calculateMonthAllocationUsage, evaluateAllocationAmountExpression, formatAllocationAmountInput, ratioForAllocationMode, type MonthAllocationMode, type MonthAllocationRatio } from "../lib/monthAllocation";
import { contractBasicChargeAmount, isBasicChargeBillable, prorateUtilityFixedAmount } from "../lib/basicCharge";
import { isUtilityChargeContract, showsConfiguredFixedCharge, type FixedChargeFocus } from "../lib/fixedChargeContracts";
import { annualFixedChargeActive } from "../lib/annualFixedCharge";
import { surchargeAdjustmentShortfallExclusive } from "../lib/surchargeAdjustment";
import { splitMeterReading, turnoverBoundary, validateReadingBreaksAcrossExchange } from "../lib/turnoverMeterSplit";
import { advanceEligible, effectiveMeterPeriod as resolveMeterPeriod, isAdvanceDisplayMeter, splitAdvanceMeter, subtractMeterValues } from "../lib/meterLifecycle";
import { withPreviousTenantAdvanceEnds } from "../lib/tenantAdvancePeriod";
import { surchargeConfirmedUsage, surchargeIncludedSubItemRows } from "../lib/surchargeConfirmedUsage";
import { contractsForBillingPeriod } from "../lib/billingPeriodContracts";
import { contractOccupancyDates, contractOccupiesUnitAt, turnoverOwnerForDate } from "../lib/turnoverContract";
import { confirmedTenantGroups, settlementBillingGroupKey, settlementConfirmedGroupKey, surchargeConfirmedForGroup, surchargeConfirmedTotalUsageForGroup, surchargeConfirmedUsageForGroups } from '../lib/settlementBilling';
import { groupUsageByRoundingPolicy, roundAllocationResult, roundToDigits } from '../lib/usageAggregation';
import { roundUtilityAmount } from '../lib/utilityAmount';
import { confirmedLineGroupKey } from '../lib/confirmedLineGrouping';
import type { UnitPriceAdjustment } from "../lib/unitPriceAdjustment";
import type {
  Asset,
  AssetUtilitySetting,
  AssetMeterBuildingSetting,
  BillingLineItem,
  ConfirmedMeterAmount,
  BillingPeriodPattern,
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
  TaxMode,
  UserProfile,
  UtilityCategory,
  UtilityTariffTier,
  UtilityTariffVersion,
} from "../types";
import {
  calculateOsakaGeneralWaterTariff,
  OSAKA_GENERAL_WATER_TARIFF_CODE,
  osakaGeneralSewerTiers,
  osakaGeneralWaterTiers,
  type OsakaWaterTariffTier,
} from "../lib/osakaWaterTariff";

const categories: UtilityCategory[] = ["electric", "water", "gas"];
const rateSourceUnitValue = "__rate_source__";
const combinedPositionLabelPrefix = "__kanameter_combined_position__:";
const meterTermFor = (contract: ContractUnit, item: Pick<MeterSubItem, "asset_meter_sub_item_id">) =>
  contract.meterTerms?.find((term) => term.asset_meter_sub_item_id === item.asset_meter_sub_item_id);
const usesVariablePrice = (
  contract: ContractUnit,
  item: Pick<MeterSubItem, "asset_meter_sub_item_id" | "price_mode">,
) =>
  (meterTermFor(contract, item)?.price_mode ?? item.price_mode) !== "fixed";
const resolvedUnitPrice = (
  contract: ContractUnit,
  item: Pick<MeterSubItem, "asset_meter_sub_item_id" | "price_mode" | "variable_price_for_unpriced_only">,
  contractPrice: number | null,
  defaultPrice: number | null,
  calculatedPrice: number | null,
) => {
  const contractMode = meterTermFor(contract, item)?.price_mode;
  if (contractMode) return contractMode === "fixed" ? contractPrice ?? defaultPrice : calculatedPrice;
  if (item.variable_price_for_unpriced_only) return contractPrice ?? calculatedPrice ?? defaultPrice;
  return item.price_mode === "fixed"
    ? contractPrice ?? defaultPrice
    : calculatedPrice ?? contractPrice ?? defaultPrice;
};
// KANAMEに適用税率設定を追加するまでは標準税率10%を使用する。
// 将来は契約・請求設定から取得した税率をexclusiveAmountFromInclusiveへ渡す。
const DEFAULT_CONSUMPTION_TAX_RATE = 0.1;
const BILLING_UNIT_PRICE_DIGITS = 2;
const BILLING_AMOUNT_ROUNDING_MODE = "ceil" as const;
const labels: Record<UtilityCategory, string> = {
  electric: "電気",
  water: "水道",
  gas: "ガス",
};
const emptyCategoryDates = (): Record<UtilityCategory, string> => ({ electric: "", water: "", gas: "" });
const effectiveInputMode = (meter: MeterReadingRow): "usage" | "reading" => meter.specialCalculation || meter.fixedValue ? "usage" : meter.use_reading_input || meter.subItem.input_mode === "reading"
  ? "reading" : "usage";
function readableTextColor(color: string) {
  const hex = color.replace("#", "");
  const red = Number.parseInt(hex.slice(0, 2), 16);
  const green = Number.parseInt(hex.slice(2, 4), 16);
  const blue = Number.parseInt(hex.slice(4, 6), 16);
  return red * 0.299 + green * 0.587 + blue * 0.114 > 160 ? "#17221f" : "#ffffff";
}
const meterTagPalette = [
  "#e7e6e6", "#f4cccc", "#fce4d6", "#fff2cc", "#d9ead3", "#d0e0e3", "#d9e2f3", "#e4dfec",
  "#a5a5a5", "#e06666", "#f4b183", "#ffd966", "#a9d18e", "#9cc2e5", "#8eaadb", "#c9b2d9",
  "#595959", "#990000", "#c65911", "#bf9000", "#548235", "#1f4e78", "#2f5597", "#7030a0",
];
const currentMonth = new Date().toISOString().slice(0, 7);
const allocationRatiosOnlyMarker = "__ratios_only__";
type MainTab = "summary" | UtilityCategory | "buildingSettings" | "hotelAllocation";
type SaveState = "idle" | "saving" | "saved" | "error";
type AmountCalculationScope = MeterSubItem["amount_calculation_scope"];

const billingGroupKey = settlementBillingGroupKey;

function billingGroupTenantName(contract: ContractUnit | undefined) {
  const name = contract?.contract?.tenant?.tenant_name ?? "—";
  const splitLabel = contract?.meterBilling[0]?.split_label?.trim();
  const label = splitLabel ? `${name}（${splitLabel}）` : name;
  return contract?.settlement_lease_contract_unit_id ? `${label}・敷金精算（${contract.settlement_unit_label || '区画'}）` : label;
}

function isUtilityBillingMonth(setting: AssetUtilitySetting | undefined, billingMonth: string) {
  const month = Number(billingMonth.slice(5, 7));
  return setting?.billing_frequency === "odd" ? month % 2 === 1
    : setting?.billing_frequency === "even" ? month % 2 === 0
      : true;
}

function contractUnitPriceForBillingMonth(
  price: { unit_price: number; billing_month_prices: Array<{ start_month: number; end_month: number; unit_price: number }> } | undefined,
  billingMonth: string,
) {
  if (!price) return null;
  const month = Number(billingMonth.slice(5, 7));
  const period = price.billing_month_prices?.find((row) => row.start_month <= row.end_month
    ? row.start_month <= month && month <= row.end_month
    : month >= row.start_month || month <= row.end_month);
  return Number(period?.unit_price ?? price.unit_price);
}

function calculateUsageCharge(
  rows: Array<{ meterId: string; unitId?: string; chargeGroupId?: string; usageDigits?: number; roundingDigits?: number | null; roundingMode?: "floor" | "round" | "ceil" | null; usage: number; price: number | null; taxMode?: TaxMode }>,
  digits: number,
  usageRoundingMode: "floor" | "round" | "ceil",
  scope: AmountCalculationScope,
) {
  // 使用量は計算単位で合算してから一度だけ丸める。メーター行の表示用丸め値は使わない。
  const groupingKey = (row: (typeof rows)[number]) => scope === "meter" ? row.meterId : scope === "unit" ? row.unitId ?? row.meterId : row.chargeGroupId ?? "tenant";
  const amountGroups = groupUsageByRoundingPolicy(rows, (row) => `${groupingKey(row)}:${String(row.price)}:${row.taxMode ?? ""}`, digits, usageRoundingMode);
  const usageGroups = groupUsageByRoundingPolicy(rows, groupingKey, digits, usageRoundingMode);
  const groups = amountGroups.map(({ rows: group, usage }) => {
    const price = group[0]?.price;
    if (price == null) return { amount: 0, inclusiveAmount: null, taxMode: group[0]?.taxMode };
    const taxMode = group[0]?.taxMode;
    const exclusiveUnitPrice = taxMode === "inclusive" ? exclusiveUnitPriceFromInclusive(price) : price;
    return {
      amount: roundUtilityAmount(usage * exclusiveUnitPrice),
      inclusiveAmount: taxMode === "inclusive" ? roundUtilityAmount(usage * price) : null,
      taxMode,
    };
  });
  const amount = groups.reduce((sum, group) => sum + group.amount, 0);
  return {
    usage: usageGroups.reduce((sum, group) => sum + group.usage, 0),
    amount,
    groups,
  };
}

function summaryExclusiveUnitPrice(price: number | null, taxMode: TaxMode) {
  if (price == null) return null;
  return taxMode === "inclusive" ? exclusiveUnitPriceFromInclusive(price) : price;
}

function calculateSurchargeCharge(usage: number, unitPrice: number | null, excluded: boolean) {
  return excluded || unitPrice == null ? 0 : roundUtilityAmount(usage * unitPrice);
}

function contractIsSurchargeExcluded(contract: ContractUnit) {
  return contract.meterBilling.some((setting) => setting.surcharge_excluded === true);
}

function buildConfirmedMeterAmounts({
  contracts,
  meters,
  categorySettings,
  utilitySettings,
  subItems,
  surcharges,
  surchargePrices,
  unitPriceCalculations,
  billingLineItems,
  monthlyFixedCharges,
  allocatedUsages = {},
  allocatedUsageSettings = {},
  annualFixedMonths = {},
  billingMonth,
  turnoverPeriod,
  chargePeriods,
  enforceSettlementAttribution = false,
  draftWarnings,
}: {
  contracts: ContractUnit[];
  meters: MeterReadingRow[];
  categorySettings: MeterCategorySetting[];
  utilitySettings: AssetUtilitySetting[];
  subItems: MeterSubItem[];
  surcharges: MeterSurcharge[];
  surchargePrices: Record<string, number>;
  unitPriceCalculations: Record<string, MeterUnitPriceCalculation>;
  billingLineItems: BillingLineItem[];
  monthlyFixedCharges: Record<string, number>;
  allocatedUsages?: Record<string, number>;
  allocatedUsageSettings?: Record<string, { digits: number; mode: "floor" | "round" | "ceil" }>;
  annualFixedMonths?: Record<string, number>;
  billingMonth: string;
  turnoverPeriod?: { start: string; end: string };
  chargePeriods?: Record<string, { start: string; end: string }>;
  enforceSettlementAttribution?: boolean;
  draftWarnings?: string[];
}): ConfirmedMeterAmount[] {
  const splitPeriod = turnoverPeriod ?? {
    start: `${billingMonth}-01`,
    end: new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)), 0)).toISOString().slice(0, 10),
  };
  const eligibleContracts = contracts.filter((row) => isUtilityChargeContract(row, monthlyFixedCharges, meters));
  const settlementTenants = new Set(eligibleContracts.filter((contract) => contract.settlement_lease_contract_unit_id)
    .map((contract) => contract.contract?.tenant_id).filter((id): id is string => Boolean(id))
    .filter((id) => new Set(eligibleContracts.filter((contract) => contract.contract?.tenant_id === id).map(billingGroupKey)).size > 1));
  const splitBillingUnits = new Set(eligibleContracts.filter((contract) => contract.lease_contract_billing_unit_id)
    .map((contract) => contract.lease_contract_billing_unit_id!)
    .filter((id) => new Set(eligibleContracts.filter((contract) => contract.lease_contract_billing_unit_id === id).map(billingGroupKey)).size > 1));
  if (enforceSettlementAttribution && meters.some((meter) => meter.assignments.some((assignment) =>
    (assignment.tenant_id && settlementTenants.has(assignment.tenant_id))
    || (assignment.unit_id.startsWith('billing:') && splitBillingUnits.has(assignment.unit_id.slice(8)))))) {
    throw new Error('通常請求と敷金精算にまたがるメーターがあります。区画ごとの使用量・配分を設定してください。');
  }
  const lineItemName = (id: string | null) => id
    ? billingLineItems.find((item) => item.asset_billing_line_item_id === id)?.line_item_name ?? null
    : null;
  const priceFor = (contract: ContractUnit, item: MeterSubItem) => {
    const itemPrice = contract.prices.find((row) => row.asset_billing_line_item_id === item.asset_billing_line_item_id);
    const categoryPrice = contract.categoryPrices.find((row) => row.category === item.category);
    const utilitySetting = utilitySettings.find((setting) => setting.category === item.category);
    const calculatedPrice = unitPriceCalculations[item.asset_meter_sub_item_id]?.unit_price;
    const contractPrice = contractUnitPriceForBillingMonth(itemPrice, billingMonth)
      ?? contractUnitPriceForBillingMonth(categoryPrice, billingMonth);
    const defaultPrice = utilitySetting?.price_scope === "category" ? utilitySetting.default_unit_price : item.default_unit_price;
    const price = resolvedUnitPrice(contract, item, contractPrice, defaultPrice, calculatedPrice ?? null);
    const taxMode = meterTermFor(contract, item)?.tax_mode
      ?? itemPrice?.tax_mode
      ?? categoryPrice?.tax_mode
      ?? (utilitySetting?.price_scope === "category" ? utilitySetting.default_tax_mode : item.tax_mode);
    // 集計・確定明細・請求連携へ渡す単価は常に税抜へ正規化する。
    // 税込単価を保持する契約や変動単価でも、後段が税込単価を参照できない形にしておく。
    const exclusivePrice = summaryExclusiveUnitPrice(price == null ? null : Number(price), taxMode);
    return {
      price: exclusivePrice,
      taxMode: "exclusive" as const,
    };
  };
  const invoiceDisplayFor = (item: MeterSubItem, itemContracts: ContractUnit[]) => ({
    // 複数区画を1行に集約する場合、一部でも非表示指定の区画があれば
    // その区画の値を請求書へ露出しないよう集約行全体を非表示にする。
    show_unit_price_on_invoice: itemContracts.every((contract) =>
      meterTermFor(contract, item)?.show_unit_price_on_invoice ?? item.show_unit_price_on_invoice),
    show_usage_on_invoice: itemContracts.every((contract) =>
      meterTermFor(contract, item)?.show_usage_on_invoice ?? item.show_usage_on_invoice),
  });
  const rows: ConfirmedMeterAmount[] = [];
  const billingGroupIds = Array.from(new Set(eligibleContracts.map((contract) => billingGroupKey(contract))));
  for (const groupId of billingGroupIds) {
    const tenantContracts = eligibleContracts.filter((contract) => billingGroupKey(contract) === groupId);
    const representative = tenantContracts[0];
    const tenantId = representative?.contract?.tenant_id;
    if (!representative || !tenantId) continue;
    const billingSetting = representative.meterBilling[0];
    const shared = {
      meter_reading_contract_id: billingSetting?.meter_reading_contract_id ?? null,
      settlement_lease_contract_unit_id: representative.settlement_lease_contract_unit_id ?? null,
      tenant_id: tenantId,
      tenant_name: billingGroupTenantName(representative),
      row_no: billingSetting?.row_no ?? 1,
      invoice_number: billingSetting?.invoice_number ?? 1,
      amount_rounding_mode: BILLING_AMOUNT_ROUNDING_MODE,
      tax_rate: null,
    } as const;
    for (const category of categories) {
      const categorySetting = categorySettings.find((setting) => setting.category === category);
      if (!categorySetting?.is_billable) continue;
      if (!isUtilityBillingMonth(utilitySettings.find((setting) => setting.category === category), billingMonth)) continue;
      const billableContracts = tenantContracts.filter((contract) => isContractCategoryBillable(contract, category));
      if (!billableContracts.length) continue;
      const basic = categorySetting.is_basic_billable
        ? subItems.find((item) => item.category === category && item.sub_item_kind === "basic")
        : undefined;
      // 行設定は採否だけに使い、金額は常に契約区画・請求区画の基本料を正とする。
      const basicContracts = basic && isBasicChargeBillable(billingSetting?.items, basic.asset_meter_sub_item_id)
        ? billableContracts
        : [];
      if (basic && basicContracts.length > 0) {
        // 契約基本料は契約側の税区分を区画ごとに適用し、常に税抜額で受け取る。
        const amount = contractBasicChargeAmount(basicContracts, category, chargePeriods?.[basic.asset_meter_sub_item_id] ?? splitPeriod);
        rows.push({
          ...shared,
          category,
          source_kind: "subItem",
          source_id: basic.asset_meter_sub_item_id,
          source_name: basic.sub_item_name,
          asset_billing_line_item_id: basic.asset_billing_line_item_id,
          line_item_name: lineItemName(basic.asset_billing_line_item_id),
          usage_amount: 0,
          usage_unit: categorySetting.usage_unit,
          unit_price: null,
          ...invoiceDisplayFor(basic, basicContracts),
          amount,
          usage_rounding_digits: basic.aggregation_decimal_digits,
          usage_rounding_mode: basic.usage_rounding_mode,
          tax_mode: "exclusive",
        });
      }
      let surchargeBillableUsage = 0;
      const surchargeBillableUsageByUnit = new Map<string, number>();
      for (const item of subItems.filter((candidate) => candidate.category === category && candidate.sub_item_kind === "custom")) {
        const itemPeriod = chargePeriods?.[item.asset_meter_sub_item_id] ?? splitPeriod;
        if (item.is_monthly_fixed) {
          const unitAmounts = billableContracts.flatMap((contract) => {
            const key = `${contract.lease_contract_unit_id}|${item.asset_meter_sub_item_id}`;
            const unitAmount = monthlyFixedCharges[key];
            if (item.calculation_mode === "annual_fixed" && !annualFixedChargeActive(billingMonth, annualFixedMonths[key])) return [];
            return unitAmount == null ? [] : [prorateUtilityFixedAmount(unitAmount, contract, chargePeriods?.[item.asset_meter_sub_item_id] ?? splitPeriod)];
          });
          if (!unitAmounts.length) continue;
          const amount = unitAmounts.reduce((sum, unitAmount) => sum + unitAmount, 0);
          const usage = billableContracts.reduce((sum, contract) => sum + (allocatedUsages[`${contract.lease_contract_unit_id}|${item.asset_meter_sub_item_id}`] ?? 0), 0);
          rows.push({
            ...shared,
            category,
            source_kind: "subItem",
            source_id: item.asset_meter_sub_item_id,
            source_name: item.sub_item_name,
            asset_billing_line_item_id: item.asset_billing_line_item_id,
            line_item_name: lineItemName(item.asset_billing_line_item_id),
            usage_amount: usage,
            usage_unit: categorySetting.usage_unit,
            unit_price: null,
            ...invoiceDisplayFor(item, billableContracts),
            amount,
            usage_rounding_digits: allocatedUsageSettings[item.asset_meter_sub_item_id]?.digits ?? item.aggregation_decimal_digits,
            usage_rounding_mode: allocatedUsageSettings[item.asset_meter_sub_item_id]?.mode ?? item.usage_rounding_mode,
            tax_mode: "exclusive",
          });
          continue;
        }
        const contractByUnitId = new Map(
          billableContracts.flatMap((contract) => contract.unit?.unit_id ? [[contract.unit.unit_id, contract] as const] : []),
        );
        const categoryFrequency = utilitySettings.find((setting) => setting.category === category)?.billing_frequency ?? "monthly";
        const splitMonthly = categoryFrequency !== "monthly" && item.invoice_display_unit === "monthly_lines";
        const targetMonths: Array<string | null> = splitMonthly ? billingServiceMonths(billingMonth, item.monthly_period_start_offset) : [null];
        targetMonths.forEach((serviceMonth, monthIndex) => {
          const calculationMeters: MeterReadingRow[] = serviceMonth == null ? meters : meters.map((meter) => {
            const periodEntry = meter.periodEntries?.find((entry) => entry.service_month.slice(0, 7) === serviceMonth);
            return { ...meter, entry: periodEntry ? { usage_amount: periodEntry.usage_amount, previous_reading: periodEntry.previous_reading, current_reading: periodEntry.current_reading } : null };
          });
          for (const parent of calculationMeters.filter((meter) => meter.subItem.asset_meter_sub_item_id === item.asset_meter_sub_item_id && isAllocationDisplayParent(meter))) {
            const taggedTargets = new Set(parent.assignments.filter((assignment) => assignment.use_tag_billing_line_item).map((assignment) => assignment.unit_id));
            for (const unitId of taggedTargets) {
              const targetTags = parent.assignments.filter((assignment) => assignment.unit_id === unitId)
                .map((assignment) => calculationMeters.find((meter) => meter.asset_meter_id === assignment.allocation_source_meter_id)?.tag ?? parent.tag);
              if (targetTags.some((tag) => !tag?.asset_billing_line_item_id) || new Set(targetTags.map((tag) => tag?.asset_meter_tag_id)).size !== 1) {
                throw new Error(`${parent.meter_label ?? parent.meter_code}: 同じ按分先でタグ明細を採用する按分用メーターには、請求明細項目を設定した同じタグを指定してください。`);
              }
            }
          }
          const chargeRows = calculationMeters.flatMap((meter) => {
            if (meter.subItem.asset_meter_sub_item_id !== item.asset_meter_sub_item_id) return [];
            if (meter.is_allocation_source || isCombinedAllocationSource(meter, calculationMeters)) return [];
            const totalUsage = unroundedMeterUsage(meter, calculationMeters, storedMeterUsage);
          return meter.assignments.filter((assignment, index, assignments) => assignments.findIndex((candidate) => candidate.unit_id === assignment.unit_id) === index).flatMap((assignment) => {
              const meterPeriod = effectiveMeterPeriod(meter, itemPeriod);
              const turnoverDates = new Set(turnoverDatesForMeter(meter, eligibleContracts, itemPeriod));
              const hasTurnoverBreak = (meter.turnoverBreaks ?? []).some((row) => turnoverDates.has(row.date));
              const contract = hasTurnoverBreak
                ? contractByUnitId.get(assignment.unit_id)
                : assignment.tenant_id
                  ? billableContracts.find((candidate) => candidate.contract?.tenant_id === assignment.tenant_id)
                  : (meter.previousAdvanceEnd && meterPeriod.start !== itemPeriod.start ? turnoverOwnerForDate(billableContracts, assignment.unit_id, meterPeriod.start) : contractByUnitId.get(assignment.unit_id));
              if (!contract) return [];
              const price = priceFor(contract, item);
              const allocationTag = assignment.allocation_source_meter_id
                ? calculationMeters.find((candidate) => candidate.asset_meter_id === assignment.allocation_source_meter_id)?.tag
                : meter.tag;
              const splitByTag = item.invoice_by_meter_tag || (isAllocationDisplayParent(meter)
                ? assignment.use_tag_billing_line_item : meter.use_tag_billing_line_item);
              const invoiceTag = isAllocationDisplayParent(meter) && assignment.use_tag_billing_line_item
                ? allocationTag : meter.tag;
              const usage = isAllocationDisplayParent(meter)
                ? allocatedMeterUsage(meter, assignment.unit_id, calculationMeters, totalUsage)
                : totalUsage * meterAllocationShare(meter, assignment.unit_id, calculationMeters);
              const breaks = (meter.turnoverBreaks ?? []).filter((row) => row.date >= meterPeriod.start && row.date < meterPeriod.end);
              const mode = effectiveInputMode(meter);
              const finalValue = mode === "reading"
                ? meter.entry?.current_reading ?? null
                : meter.entry?.usage_amount == null ? null : Number(meter.entry.usage_amount) - breaks.reduce((sum, row) => sum + Number(row.usage ?? 0), 0);
              const exchange = (meter.exchanges ?? []).find((row) => row.date > itemPeriod.start && row.date <= itemPeriod.end);
              let segments: ReturnType<typeof splitMeterReading> = [];
              if (breaks.length && !exchange) {
                try {
                  segments = splitMeterReading(mode, meterPeriod, meter.entry?.previous_reading ?? null, finalValue, breaks);
                } catch (reason) {
                  if (!draftWarnings) throw reason;
                  draftWarnings.push(`${meter.meter_label || meter.meter_code}: ${reason instanceof Error ? reason.message : String(reason)}`);
                  return [];
                }
              }
              const ownedSegments = segments.map((segment, index) => ({ segment, index })).filter(({ segment }) => {
                const owner = turnoverOwnerForDate(eligibleContracts, assignment.unit_id, segment.start);
                return owner?.lease_contract_unit_id === contract.lease_contract_unit_id;
              });
              const usageBreak = exchange ? meter.turnoverBreaks?.find((row) => row.date === exchange.date) : null;
              const oldUsage = mode === "usage" ? usageBreak?.usage ?? null
                : meter.entry?.exchange_removed_reading != null && meter.entry.previous_reading != null
                  ? Number(meter.entry.exchange_removed_reading) - Number(meter.entry.previous_reading) : null;
              const newUsage = mode === "usage" ? oldUsage == null || meter.entry?.usage_amount == null ? null : Number(meter.entry.usage_amount) - oldUsage
                : meter.entry?.current_reading != null && meter.entry.exchange_installed_reading != null
                  ? Number(meter.entry.current_reading) - Number(meter.entry.exchange_installed_reading) : null;
              const values = exchange && oldUsage != null && newUsage != null
                ? [{ usage: totalUsage ? usage * oldUsage / totalUsage : 0, segmentLabel: `${exchange.oldName} ～${exchange.date}`, segmentIndex: 1 },
                  { usage: totalUsage ? usage * newUsage / totalUsage : 0, segmentLabel: `${exchange.newName} ${exchange.date}～`, segmentIndex: 2 }]
                : segments.length
                ? ownedSegments.map(({ segment, index }) => ({ usage: totalUsage ? usage * segment.usage / totalUsage : 0, segmentLabel: segment.label, segmentIndex: index + 1 }))
                : [{ usage, segmentLabel: "", segmentIndex: 1 }];
              return values.map((part) => ({
                meterId: `${meter.asset_meter_id}:${assignment.unit_id}`,
                sourceMeterId: meter.asset_meter_id,
                sourceMeterName: meter.meter_label || meter.meter_code,
                invoiceTagId: invoiceTag?.asset_meter_tag_id ?? null,
                invoiceTagName: invoiceTag?.tag_name ?? "タグなし",
                splitByTag,
                effectiveLineItemId: isAllocationDisplayParent(meter)
                  ? assignment.use_tag_billing_line_item && allocationTag?.asset_billing_line_item_id
                    ? allocationTag.asset_billing_line_item_id : item.asset_billing_line_item_id
                  : meter.use_tag_billing_line_item && meter.tag?.asset_billing_line_item_id
                    ? meter.tag.asset_billing_line_item_id : item.asset_billing_line_item_id,
                unitId: assignment.unit_id,
                usage: part.usage,
                segmentLabel: part.segmentLabel,
                segmentIndex: part.segmentIndex,
                surchargeExclusionMode: meter.surcharge_exclusion_mode,
                usageDigits: meter.fixedValue ? Math.max(item.aggregation_decimal_digits, fractionDigits(meter.fixedValue.usage)) : undefined,
                roundingDigits: isAllocationDisplayParent(meter) ? meter.allocation_rounding_digits : null,
                roundingMode: isAllocationDisplayParent(meter) ? meter.allocation_rounding_mode : null,
                directAmount: meter.specialCalculation?.amountMode === "special"
                  ? meter.specialCalculation.billedAmount
                  : meter.fixedValue?.mode === "usage_amount" ? meter.fixedValue.amount : null,
                ...price,
              }));
            });
          });
          const ordinaryGroups = splitMonthly
            ? Array.from(new Set(chargeRows.map((row) => row.sourceMeterId))).map((meterId) => chargeRows.filter((row) => row.sourceMeterId === meterId))
            : chargeRows.some((row) => row.segmentLabel)
              ? [chargeRows.filter((row) => !row.segmentLabel), ...chargeRows.filter((row) => row.segmentLabel).map((row) => [row])]
              : [chargeRows];
          const meterGroups = ordinaryGroups.flatMap((ordinaryGroup) =>
            Array.from(new Set(ordinaryGroup.map(confirmedLineGroupKey)))
              .map((key) => ordinaryGroup.filter((row) => confirmedLineGroupKey(row) === key)));
          meterGroups.filter((group) => group.length).forEach((group) => {
            const directRows = group.filter((row) => row.directAmount != null);
            const calculatedRows = group.filter((row) => row.directAmount == null);
            const calculated = calculateUsageCharge(calculatedRows, item.aggregation_decimal_digits, item.usage_rounding_mode, item.amount_calculation_scope);
            const calculation = {
              usage: calculated.usage + directRows.reduce((sum, row) => sum + roundToDigits(row.usage, row.roundingDigits ?? row.usageDigits ?? item.aggregation_decimal_digits, row.roundingMode ?? item.usage_rounding_mode), 0),
              groups: calculated.groups,
              amount: calculated.amount + directRows.reduce((sum, row) => sum + Number(row.directAmount), 0),
            };
            for (const row of group) {
              if (!item.surcharge_calculation_excluded && includesSurchargeBilling(row.surchargeExclusionMode)) {
                const roundedUsage = roundToDigits(row.usage, row.roundingDigits ?? row.usageDigits ?? item.aggregation_decimal_digits, row.roundingMode ?? item.usage_rounding_mode);
                surchargeBillableUsage += roundedUsage;
                surchargeBillableUsageByUnit.set(row.unitId, (surchargeBillableUsageByUnit.get(row.unitId) ?? 0) + roundedUsage);
              }
            }
            const prices = Array.from(new Set(calculatedRows.map((row) => row.price).filter((price): price is number => price != null)));
            const taxModes = Array.from(new Set(group.map((row) => row.taxMode)));
            const confirmedTaxMode = taxModes.length === 1 ? taxModes[0] : item.tax_mode;
            rows.push({
              ...shared,
              category,
              source_kind: "subItem",
              source_id: item.asset_meter_sub_item_id,
              invoice_tag_id: group[0].splitByTag ? group[0].invoiceTagId : null,
              invoice_tag_name: group[0].splitByTag ? group[0].invoiceTagName : null,
              source_name: group[0].segmentLabel ? `${group[0].sourceMeterName} ${group[0].segmentLabel}` : serviceMonth == null ? item.sub_item_name : `${group[0].sourceMeterName}（${Number(serviceMonth.slice(5, 7))}月分）`,
              asset_billing_line_item_id: group[0].effectiveLineItemId,
              line_item_name: lineItemName(group[0].effectiveLineItemId),
              usage_amount: calculation.usage,
              usage_unit: categorySetting.usage_unit,
              unit_price: prices.length === 1 ? prices[0] : null,
              ...invoiceDisplayFor(item, billableContracts),
              amount: calculation.amount,
              usage_rounding_digits: item.aggregation_decimal_digits,
              usage_rounding_mode: item.usage_rounding_mode,
              tax_mode: confirmedTaxMode,
              service_month: serviceMonth == null ? null : `${serviceMonth}-01`,
              source_meter_id: serviceMonth == null && !group[0].segmentLabel ? null : group[0].sourceMeterId,
              line_sequence: group[0].segmentLabel ? group[0].segmentIndex : monthIndex + 1,
            });
          });
        });
      }
      const surcharge = category === "electric"
        ? surcharges.find((item) => item.category === category && item.is_billable)
        : undefined;
      const surchargePrice = surcharge ? surchargePrices[surcharge.asset_meter_surcharge_id] : null;
      const excludedUnitIds = new Set(billableContracts.flatMap((contract) =>
        contractIsSurchargeExcluded(contract) && contract.unit?.unit_id ? [contract.unit.unit_id] : [],
      ));
      // 増額分の契約単位使用量は、先に確定した各小分類行の合計を唯一の正とする。
      // メーターごとの丸め値を足すと、小分類確定値 574.2 + 36.4 = 610.6 が 610.7 になり得る。
      const confirmedSubItemUsage = surchargeConfirmedTotalUsageForGroup(rows, category, groupId,
        new Set(subItems.filter((item) => item.surcharge_calculation_excluded).map((item) => item.asset_meter_sub_item_id)));
      const hasMeterSurchargeExclusions = meters.some((meter) => meter.subItem.category === category
        && !includesSurchargeBilling(meter.surcharge_exclusion_mode));
      const tenantSurchargeUsage = hasMeterSurchargeExclusions ? surchargeBillableUsage : confirmedSubItemUsage;
      const surchargeUsage = !surcharge
        ? 0
        : surcharge.calculation_scope === "unit"
          ? Array.from(surchargeBillableUsageByUnit.entries()).reduce((sum, [unitId, usage]) => sum + (excludedUnitIds.has(unitId) ? 0 : usage), 0)
          : billableContracts.some(contractIsSurchargeExcluded) ? 0 : tenantSurchargeUsage;
      const surchargeAmount = !surcharge
        ? 0
        : surcharge.calculation_scope === "unit"
          ? Array.from(surchargeBillableUsageByUnit.entries()).reduce(
              (sum, [unitId, usage]) => sum + calculateSurchargeCharge(usage, surchargePrice ?? null, excludedUnitIds.has(unitId)),
              0,
            )
          : calculateSurchargeCharge(tenantSurchargeUsage, surchargePrice ?? null, billableContracts.some(contractIsSurchargeExcluded));
      if (surcharge) rows.push({
        ...shared,
        category,
        source_kind: "surcharge",
        source_id: surcharge.asset_meter_surcharge_id,
        source_name: surcharge.surcharge_name,
        asset_billing_line_item_id: surcharge.asset_billing_line_item_id,
        line_item_name: lineItemName(surcharge.asset_billing_line_item_id),
        usage_amount: surchargeUsage,
        usage_unit: categorySetting.usage_unit,
        unit_price: surchargePrice,
        show_unit_price_on_invoice: true,
        show_usage_on_invoice: true,
        amount: surchargeAmount,
        usage_rounding_digits: null,
        usage_rounding_mode: null,
        tax_mode: null,
      });
    }
  }
  return rows;
}

function buildMeterAmountSections(
  args: Parameters<typeof buildConfirmedMeterAmounts>[0],
  advances: TenantAdvanceBilling[],
  nextSurchargePrices: Record<string, number> = {},
): { regular: ConfirmedMeterAmount[]; advance: ConfirmedMeterAmount[] } {
  const splits = args.meters.map((meter) => splitAdvanceMeter(meter, args.chargePeriods?.[meter.subItem.asset_meter_sub_item_id]));
  const regular = buildConfirmedMeterAmounts({ ...args, meters: splits.map((part) => part.regular) });
  const advance: ConfirmedMeterAmount[] = [];
  const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const fallbackEnd = new Date(Date.UTC(Number(args.billingMonth.slice(0, 4)), Number(args.billingMonth.slice(5, 7)), 0)).toISOString().slice(0, 10);
  for (const flag of advances.filter((row) => row.billingMonth === args.billingMonth)) {
    const tenantContracts = args.contracts.filter((contract) => contract.contract?.tenant_id === flag.tenantId);
    if (!tenantContracts.length) continue;
    const eligibleItems = args.subItems.filter((item) => (args.chargePeriods?.[item.asset_meter_sub_item_id]?.end ?? fallbackEnd) < flag.terminationDate);
    if (!eligibleItems.length) continue;
    const itemPeriods = Object.fromEntries(eligibleItems.map((item) => {
      const regularEnd = args.chargePeriods?.[item.asset_meter_sub_item_id]?.end ?? fallbackEnd;
      return [item.asset_meter_sub_item_id, { start: nextDay(regularEnd), end: flag.terminationDate }];
    }));
    const tenantUnitIds = new Set(tenantContracts.map((contract) => contract.lease_contract_unit_id));
    // splitAdvanceMeter clears the current flag; use the original meter's contract unit to select the tenant.
    const selectedMeters = splits.flatMap((part, index) => args.meters[index].advanceBilling?.contractUnitId
      && tenantUnitIds.has(args.meters[index].advanceBilling!.contractUnitId) && part.advance ? [part.advance] : []);
    const rows = buildConfirmedMeterAmounts({ ...args, contracts: tenantContracts, meters: selectedMeters,
      surcharges: flag.surchargePriceMode === "none" ? [] : args.surcharges,
      surchargePrices: flag.surchargePriceMode === "next" ? nextSurchargePrices : args.surchargePrices,
      subItems: eligibleItems, chargePeriods: itemPeriods,
      utilitySettings: args.utilitySettings.map((setting) => ({ ...setting, billing_frequency: "monthly" })),
      categorySettings: args.categorySettings.map((setting) => ({ ...setting,
        is_basic_billable: setting.is_basic_billable && eligibleItems.some((item) => item.category === setting.category && item.sub_item_kind === "basic") })) });
    advance.push(...rows.map((row) => ({ ...row, is_advance: true,
      source_name: `【前倒し】${row.source_name}`.slice(0, 100), line_sequence: (row.line_sequence ?? 1) + 20 })));
  }
  return { regular, advance };
}

function allocationDeductionAmount(
  rows: ConfirmedMeterAmount[],
  deductionSubItemId: string | null,
  targetTaxMode: TaxMode,
) {
  if (!deductionSubItemId) return 0;
  const exclusiveAmount = rows
    .filter((row) => row.source_kind === "subItem" && row.source_id === deductionSubItemId)
    .reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
  // 按分元金額が税込なら、控除元の確定税抜額も同じ税区分へ揃えてから控除する。
  return targetTaxMode === "inclusive"
    ? Math.floor(exclusiveAmount * (1 + DEFAULT_CONSUMPTION_TAX_RATE))
    : exclusiveAmount;
}

function netAllocationSourceAmount(billedAmount: number, deductionAmount: number) {
  return Math.max(0, billedAmount - deductionAmount);
}

function ensureBasicSubItems(categoriesToCheck: MeterCategorySetting[], current: MeterSubItem[]) {
  let next = current;
  for (const setting of categoriesToCheck) {
    if (!setting.is_basic_billable || next.some((item) => item.category === setting.category && item.sub_item_kind === "basic")) continue;
    const basic: MeterSubItem = {
      asset_meter_sub_item_id: crypto.randomUUID(),
      category: setting.category,
      sub_item_name: "基本料",
      sub_item_kind: "basic",
      asset_billing_line_item_id: null,
      sort_order: 0,
      input_mode: "usage",
      input_decimal_digits: 0,
      aggregation_decimal_digits: 0,
      usage_rounding_mode: "round",
      billing_period_pattern_id: null,
      invoice_display_unit: "period_total",
      monthly_period_start_offset: -1,
      asset_meter_date_setting_id: null,
      price_mode: "fixed",
      default_unit_price: null,
      tax_mode: "exclusive",
      tax_rounding_mode: "none",
      show_unit_price_on_invoice: false,
      show_usage_on_invoice: true,
      invoice_by_meter_tag: false,
      is_monthly_fixed: false,
      calculation_mode: "meter",
      amount_calculation_scope: "tenant",
      surcharge_calculation_excluded: false,
    };
    const firstCategoryIndex = next.findIndex((item) => item.category === setting.category);
    next = firstCategoryIndex < 0
      ? [...next, basic]
      : [...next.slice(0, firstCategoryIndex), basic, ...next.slice(firstCategoryIndex)];
  }
  return next;
}

function adjustedMeterUsage(
  meter: MeterReadingRow,
  meters: MeterReadingRow[],
  usageFor: (row: MeterReadingRow) => number,
) {
  const ownUsage = usageFor(meter);
  const childIds = meter.child_meter_ids?.length
    ? meter.child_meter_ids
    : meter.parent_meter_id ? [meter.parent_meter_id] : [];
  // 親メーターの実測使用量から、設定したすべての子メーター使用量を差し引く。
  // 例: 親A=1,500、子B=300、子C=200の場合、Aの処理後使用量は1,000。
  const childUsage = childIds.reduce((sum, childId) => {
    const child = meters.find((row) => row.asset_meter_id === childId);
    return sum + (child ? usageFor(child) : 0);
  }, 0);
  const adjustedOwnUsage = ownUsage - childUsage;
  if (!meter.allocation_common_source_meter_ids.length || meter.assignments.some((row) => row.allocation_method === "meter_usage")) {
    return adjustedOwnUsage;
  }
  return adjustedOwnUsage + meter.allocation_common_source_meter_ids.reduce((sum, sourceId) => {
    const source = meters.find((row) => row.asset_meter_id === sourceId);
    return sum + (source && !isCombinedPositionSource(source) ? usageFor(source) : 0);
  }, 0);
}

function isCombinedPositionSource(meter: MeterReadingRow) {
  return meter.meter_label?.startsWith(combinedPositionLabelPrefix) ?? false;
}

function combinedPositionName(meter: MeterReadingRow) {
  return isCombinedPositionSource(meter)
    ? meter.meter_label!.slice(combinedPositionLabelPrefix.length)
    : meter.meter_code;
}

function isCombinedAllocationSource(meter: MeterReadingRow, meters: MeterReadingRow[]) {
  return meters.some((candidate) =>
    candidate.assignments.some((assignment) => assignment.allocation_method === "area" || assignment.allocation_method === "ratio") &&
    candidate.allocation_common_source_meter_ids.includes(meter.asset_meter_id),
  );
}

function billingAdjustedUsage(meter: MeterReadingRow, usage: number) {
  if (!meter.billing_adjustment_enabled) return usage;
  let adjustedUsage = usage;
  if (meter.billing_adjustment_method === "percent") {
    const percent = Number(meter.billing_adjustment_percent);
    adjustedUsage = Number.isFinite(percent) && percent >= 0 ? usage * percent / 100 : usage;
  }
  else if (meter.billing_adjustment_method === "ratio") {
    const numerator = Number(meter.billing_adjustment_numerator);
    const denominator = Number(meter.billing_adjustment_denominator);
    adjustedUsage = Number.isFinite(numerator) && numerator >= 0 && Number.isFinite(denominator) && denominator > 0
      ? usage * numerator / denominator
      : usage;
  }
  return meter.billing_adjustment_rounding_digits == null || meter.billing_adjustment_rounding_mode == null
    ? adjustedUsage
    : roundToDigits(adjustedUsage, meter.billing_adjustment_rounding_digits, meter.billing_adjustment_rounding_mode);
}

function roundedMeterUsage(meter: MeterReadingRow, usage: number) {
  const digits = Math.max(meter.subItem.aggregation_decimal_digits, meter.fixedValue ? fractionDigits(meter.fixedValue.usage) : 0);
  return roundToDigits(usage, digits, meter.subItem.usage_rounding_mode);
}

function unroundedMeterUsage(
  meter: MeterReadingRow,
  meters: MeterReadingRow[],
  usageFor: (row: MeterReadingRow) => number,
) {
  let usage: number;
  if (meter.billing_adjustment_order === "before_children") {
    usage = adjustedMeterUsage(meter, meters, (row) =>
      row.asset_meter_id === meter.asset_meter_id ? billingAdjustedUsage(meter, usageFor(row)) : usageFor(row),
    );
  } else {
    usage = billingAdjustedUsage(meter, adjustedMeterUsage(meter, meters, usageFor));
  }
  return usage;
}

function calculatedMeterUsage(
  meter: MeterReadingRow,
  meters: MeterReadingRow[],
  usageFor: (row: MeterReadingRow) => number,
) {
  return roundedMeterUsage(meter, unroundedMeterUsage(meter, meters, usageFor));
}

function storedMeterUsage(meter: MeterReadingRow) {
  if (meter.fixedValue) return meter.fixedValue.usage;
  const savedUsage = Number(meter.entry?.usage_amount ?? 0);
  if (effectiveInputMode(meter) !== "reading") return savedUsage;
  if (meter.entry?.previous_reading == null || meter.entry.current_reading == null) return savedUsage;
  const previous = Number(meter.entry.previous_reading);
  const current = Number(meter.entry.current_reading);
  if (!Number.isFinite(previous) || !Number.isFinite(current)) return savedUsage;
  // 一周処理時は補正済み使用量を使い、通常時は検針画面と同じ差分を算出する。
  return current < previous ? savedUsage : current - previous;
}

function meterAllocationShare(meter: MeterReadingRow, unitId: string, meters: MeterReadingRow[]) {
  const weightFor = (assignment: MeterReadingRow["assignments"][number]) => {
    if (assignment.allocation_method !== "meter_usage") return Number(assignment.allocation_weight ?? 1);
    const source = meters.find((candidate) => candidate.asset_meter_id === assignment.allocation_source_meter_id);
    return source ? Math.max(0, unroundedMeterUsage(source, meters, storedMeterUsage)) : 0;
  };
  const commonWeight = meter.assignments.some((row) => row.allocation_method === "meter_usage")
    ? meter.allocation_common_source_meter_ids.reduce((sum, sourceId) => {
    const source = meters.find((candidate) => candidate.asset_meter_id === sourceId);
    return sum + (source ? Math.max(0, unroundedMeterUsage(source, meters, storedMeterUsage)) : 0);
    }, 0)
    : 0;
  return allocationShareForTarget(meter.assignments, unitId, (row) => row.unit_id, weightFor, commonWeight);
}

function allocatedMeterUsage(meter: MeterReadingRow, unitId: string, meters: MeterReadingRow[], totalUsage: number) {
  const share = meterAllocationShare(meter, unitId, meters);
  const usage = totalUsage * share;
  if (!isAllocationDisplayParent(meter)) return usage;
  return roundAllocationResult(
    totalUsage,
    share,
    meter.allocation_rounding_digits ?? meter.subItem.aggregation_decimal_digits,
    meter.allocation_rounding_mode ?? meter.subItem.usage_rounding_mode,
  );
}

function isMeterUsageAllocationParent(meter: MeterReadingRow) {
  return meter.assignments.length > 1 && meter.assignments.some((row) => row.allocation_method === "meter_usage");
}

function isCombinedAllocationParent(meter: MeterReadingRow) {
  return meter.allocation_common_source_meter_ids.length > 0 &&
    meter.assignments.length > 1 &&
    meter.assignments.some((row) => row.allocation_method === "area" || row.allocation_method === "ratio");
}

function isDirectMultiUnitAllocationParent(meter: MeterReadingRow) {
  return meter.assignments.length > 1 &&
    meter.assignments.some((row) => row.allocation_method === "area" || row.allocation_method === "ratio");
}

function isAllocationDisplayParent(meter: MeterReadingRow) {
  return isMeterUsageAllocationParent(meter) || isDirectMultiUnitAllocationParent(meter);
}

function orderAllocationMeterBlocks(meters: MeterReadingRow[]) {
  const byId = new Map(meters.map((meter) => [meter.asset_meter_id, meter]));
  const sourceIds = new Set(meters.flatMap((meter) => [
    ...meter.assignments.flatMap((row) => row.allocation_source_meter_id ? [row.allocation_source_meter_id] : []),
    ...meter.allocation_common_source_meter_ids,
  ]).filter((id) => !byId.get(id)?.is_allocation_reference && (!byId.get(id) || !isCombinedPositionSource(byId.get(id)!))));
  const parents = meters.filter(isAllocationDisplayParent).sort((left, right) => left.sort_order - right.sort_order);
  const regularMeters = meters.filter((meter) => !sourceIds.has(meter.asset_meter_id) && !isAllocationDisplayParent(meter));
  const result = [...regularMeters];
  for (const meter of parents) {
    const parentSourceIds = [
      ...meter.assignments.flatMap((assignment) => assignment.allocation_source_meter_id ? [assignment.allocation_source_meter_id] : []),
      ...meter.allocation_common_source_meter_ids,
    ];
    const block = [meter, ...parentSourceIds
      .map((sourceId) => byId.get(sourceId))
      .filter((source): source is MeterReadingRow => Boolean(source) && !source?.is_allocation_reference && !isCombinedPositionSource(source!))
      .sort((left, right) => left.sort_order - right.sort_order)];
    // The parent and its source meters are calculation inputs, not tenant meters.
    // Keep their block outside all tenant rows so it cannot split a tenant's rowspan.
    result.push(...block);
  }
  return result;
}

function currentMeterUsage(
  meter: MeterReadingRow,
  values: Record<string, string>,
  rolloverValues: Record<string, number>,
) {
  const raw = values[meter.asset_meter_id];
  if (raw !== undefined && raw.trim() === "") return 0;
  const entered = raw !== undefined && raw !== "" ? Number(raw) : null;
  if (effectiveInputMode(meter) === "usage") {
    const usage = entered ?? storedMeterUsage(meter);
    return Number.isFinite(usage) ? roundedMeterUsage(meter, usage) : 0;
  }
  if (entered == null) return roundedMeterUsage(meter, storedMeterUsage(meter));
  if (meter.entry?.previous_reading == null) return roundedMeterUsage(meter, storedMeterUsage(meter));
  const previous = Number(meter.entry.previous_reading);
  const rollover = rolloverValues[meter.asset_meter_id];
  const usage = entered < previous && rollover
    ? rollover - previous + entered
    : entered - previous;
  return Number.isFinite(usage) ? roundedMeterUsage(meter, usage) : 0;
}

function rolloverValueForMeter(meter: MeterReadingRow, previous: number, current: number) {
  const storedDigits = Number(localStorage.getItem(`kanameter-rollover-digits:${meter.asset_meter_id}`));
  const configuredDigits = meter.rollover_digits ?? (Number.isInteger(storedDigits) && storedDigits > 0 ? storedDigits : null);
  if (configuredDigits != null && configuredDigits > 0) return 10 ** configuredDigits;
  // 既存メーターは一周を初めて処理した時点で桁数を学習する。累積値に既に一周分が
  // 含まれる場合は、補正後の前月値が当月値以下になる最大の桁を採用する。
  // 例: 11,233 と 1,342 なら 10,000 で補正して前月値を1,233にする。
  for (let digits = 12; digits >= 1; digits -= 1) {
    const rollover = 10 ** digits;
    if (rollover > current && previous >= rollover && previous % rollover <= current) return rollover;
  }
  return 10 ** Math.max(1, String(Math.abs(Math.trunc(previous))).length);
}

function billingPeriodRange(
  billingMonth: string,
  pattern: BillingPeriodPattern | undefined,
  currentMeterDate: string | null | undefined,
  previousMeterDate: string | null | undefined,
) {
  if (!pattern) return null;
  const [year, month] = billingMonth.split("-").map(Number);
  const edge = (monthOffset: number, dayType: string, meterOffset: number) => {
    if (dayType === "meter") {
      const raw = monthOffset < 0 ? previousMeterDate : currentMeterDate;
      if (!raw) return null;
      const date = new Date(`${raw}T00:00:00`);
      date.setDate(date.getDate() + meterOffset);
      return date;
    }
    const date = new Date(year, month - 1 + monthOffset, 1);
    const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
    const day = dayType === "first"
      ? 1
      : dayType === "last"
        ? lastDay
        : Math.min(Number(dayType.replace("day_", "")) || 1, lastDay);
    date.setDate(day);
    return date;
  };
  const start = edge(pattern.start_month_offset, pattern.start_day_type, pattern.start_meter_day_offset ?? 0);
  const end = edge(pattern.end_month_offset, pattern.end_day_type, pattern.end_meter_day_offset ?? 0);
  return start && end ? { start, end } : null;
}

function billingPeriodText(
  billingMonth: string,
  pattern: BillingPeriodPattern | undefined,
  currentMeterDate: string | null | undefined,
  previousMeterDate: string | null | undefined,
) {
  if (!pattern) return "期間未設定";
  const range = billingPeriodRange(billingMonth, pattern, currentMeterDate, previousMeterDate);
  const format = (date: Date) => `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
  return range ? `${format(range.start)}～${format(range.end)}` : "期間未確定";
}

export function KanameterWorkspacePage({
  profile,
  onSignOut,
}: {
  profile: UserProfile;
  onSignOut: () => Promise<unknown>;
}) {
  const workspaceStateKey = `kanameter-workspace-state:${profile.user_id}`;
  const savedWorkspaceState = (() => {
    try {
      return JSON.parse(localStorage.getItem(workspaceStateKey) ?? "{}") as {
        assetId?: string;
        billingMonth?: string;
        mainTab?: MainTab;
        selectedItemId?: string;
      };
    } catch {
      return {};
    }
  })();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [assetId, setAssetId] = useState(savedWorkspaceState.assetId ?? "");
  const [billingMonth, setBillingMonth] = useState(savedWorkspaceState.billingMonth ?? currentMonth);
  const [mainTab, setMainTab] = useState<MainTab>(savedWorkspaceState.mainTab ?? "summary");
  const [meterDates, setMeterDates] = useState<Record<UtilityCategory, string>>(emptyCategoryDates);
  const [previousMeterDates, setPreviousMeterDates] = useState<Record<UtilityCategory, string>>(emptyCategoryDates);
  const [additionalMeterDates, setAdditionalMeterDates] = useState<Record<string, string>>({});
  const [previousAdditionalMeterDates, setPreviousAdditionalMeterDates] = useState<Record<string, string>>({});
  const [availableBillingMonths, setAvailableBillingMonths] = useState<Array<{ billingMonth: string; meterDates: Record<UtilityCategory, string | null> }>>([]);
  const [selectedItemId, setSelectedItemId] = useState(savedWorkspaceState.selectedItemId ?? "");
  const [utilitySettings, setUtilitySettings] = useState<AssetUtilitySetting[]>(
    [],
  );
  const [buildingMeterSetting, setBuildingMeterSetting] = useState<AssetMeterBuildingSetting>({ meter_date_mode: "shared" });
  const [meterDateSettings, setMeterDateSettings] = useState<MeterDateSetting[]>([]);
  const [additionalMeterDatesByMonth, setAdditionalMeterDatesByMonth] = useState<Record<string, Record<string, string>>>({});
  const [categorySettings, setCategorySettings] = useState<
    MeterCategorySetting[]
  >([]);
  const [subItems, setSubItems] = useState<MeterSubItem[]>([]);
  const [surcharges, setSurcharges] = useState<MeterSurcharge[]>([]);
  const [periodPatterns, setPeriodPatterns] = useState<BillingPeriodPattern[]>([]);
  const [billingLineItems, setBillingLineItems] = useState<BillingLineItem[]>([]);
  const [contracts, setContracts] = useState<ContractUnit[]>([]);
  const [meters, setMeters] = useState<MeterReadingRow[]>([]);
  const [summaryMeters, setSummaryMeters] = useState<MeterReadingRow[]>([]);
  const [tenantAdvances, setTenantAdvances] = useState<TenantAdvanceBilling[]>([]);
  const [advanceDialog, setAdvanceDialog] = useState<{ contract: ContractUnit; surchargeInclusion: TenantAdvanceBilling["surchargeInclusion"]; recoveryInclusion: TenantAdvanceBilling["recoveryInclusion"]; surchargePriceMode: TenantAdvanceBilling["surchargePriceMode"] } | null>(null);
  const [advanceSaving, setAdvanceSaving] = useState(false);
  const [summarySurchargePrices, setSummarySurchargePrices] = useState<Record<string, number>>({});
  const [nextSummarySurchargePrices, setNextSummarySurchargePrices] = useState<Record<string, number>>({});
  const [managedMeters, setManagedMeters] = useState<MeterReadingRow[]>([]);
  const [meterTags, setMeterTags] = useState<MeterTag[]>([]);
  const [meterTagFilters, setMeterTagFilters] = useState<string[]>([]);
  const [meterViewMode, setMeterViewMode] = useState<'reference' | 'input'>('reference');
  const [usageOnly, setUsageOnly] = useState(false);
  const [units, setUnits] = useState<MeterUnitOption[]>([]);
  const [meterSettingsItemId, setMeterSettingsItemId] = useState<string | null>(null);
  const [unitPriceCalculatorOpen, setUnitPriceCalculatorOpen] = useState(false);
  const [calculatedUnitPrices, setCalculatedUnitPrices] = useState<Record<string, number>>({});
  const [unitPriceCalculations, setUnitPriceCalculations] = useState<Record<string, MeterUnitPriceCalculation>>({});
  const [previousUnitPriceAdjustments, setPreviousUnitPriceAdjustments] = useState<Record<string, UnitPriceAdjustment>>({});
  const [utilityTariff, setUtilityTariff] = useState<UtilityTariffVersion | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [turnoverDrafts, setTurnoverDrafts] = useState<Record<string, Record<string, string>>>({});
  const [exchangeReadingDrafts, setExchangeReadingDrafts] = useState<Record<string, Record<string, string>>>({});
  const [monthlyFixedCharges, setMonthlyFixedCharges] = useState<Record<string, number>>({});
  const [annualFixedMonths, setAnnualFixedMonths] = useState<Record<string, number>>({});
  const [calculatedAllocationCharges, setCalculatedAllocationCharges] = useState<Record<string, number>>({});
  const [calculatedAllocationUsages, setCalculatedAllocationUsages] = useState<Record<string, number>>({});
  const [allocationUsageSettings, setAllocationUsageSettings] = useState<Record<string, { digits: number; mode: "floor" | "round" | "ceil" }>>({});
  const [allocationDraft, setAllocationDraft] = useState<{ subItemId: string; amount: string; usage: string; allocateUsage: boolean; usageDigits: number; usageRoundingMode: "floor" | "round" | "ceil"; amountSource: "manual" | "import"; sourceReference: string | null; deductionSubItemId: string | null; mode: MonthAllocationMode; ratios: Record<string, MonthAllocationRatio> } | null>(null);
  const [allocationModalOpen, setAllocationModalOpen] = useState(false);
  const [allocationSaving, setAllocationSaving] = useState(false);
  const [rolloverValues, setRolloverValues] = useState<Record<string, number>>({});
  const [validatedLowReadings, setValidatedLowReadings] = useState<Set<string>>(() => new Set());
  const [rolloverConfirmationOpen, setRolloverConfirmationOpen] = useState(false);
  const [usageHistory, setUsageHistory] = useState<{
    previous: Record<string, number>;
    previousYear: Record<string, number>;
  }>({ previous: {}, previousYear: {} });
  const [saveStates, setSaveStates] = useState<Record<string, SaveState>>({});
  const [status, setStatus] = useState<"draft" | "confirmed" | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const turnoverDemoMode = import.meta.env.DEV ? new URLSearchParams(window.location.search).get("turnover-demo") : null;
  const turnoverDemo = (turnoverDemoMode === "nihonbashi" || turnoverDemoMode === "nihonbashi-3")
    && assets.find((asset) => asset.asset_id === assetId)?.asset_code === 14
    && billingMonth === "2026-11";
  const turnoverDemoContracts = turnoverDemo ? nihonbashiTurnoverContracts(contracts, turnoverDemoMode === "nihonbashi-3") : contracts;
  const [sidebarPinned, setSidebarPinned] = useState(() => localStorage.getItem("kanameter-sidebar-pinned") !== "false");
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const allocationAmountTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void loadBillingAssets(supabase!)
      .then((rows) => {
        setAssets(rows);
        setAssetId((current) => rows.some((row) => row.asset_id === current) ? current : rows[0]?.asset_id ?? "");
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
    return () => Object.values(timers.current).forEach(clearTimeout);
  }, []);

  useEffect(() => {
    localStorage.setItem(workspaceStateKey, JSON.stringify({ assetId, billingMonth, mainTab, selectedItemId }));
  }, [workspaceStateKey, assetId, billingMonth, mainTab, selectedItemId]);

  useEffect(() => {
    setMeterTagFilters([]);
  }, [assetId]);

  useEffect(() => {
    setExchangeReadingDrafts({});
  }, [assetId, billingMonth]);

  useEffect(() => {
    if (!assetId) return;
    void loadTenantAdvanceBilling(supabase!, assetId, billingMonth).then(setTenantAdvances).catch((reason: Error) => setError(reason.message));
  }, [assetId, billingMonth]);

  useEffect(() => {
    if (!assetId) return;
    setLoading(true);
    setError("");
    setNotice("");
    void Promise.all([
      loadAssetUtilitySettings(supabase!, assetId),
      loadAssetMeterBuildingSetting(supabase!, assetId),
      loadMeteringConfiguration(supabase!, assetId),
      loadContractUnits(supabase!, assetId, billingMonth),
      loadMeterManagement(supabase!, assetId),
      loadBillingLineItems(supabase!, assetId),
      loadMeterDateSettings(supabase!, assetId),
    ])
      .then(([prices, meterBuildingSetting, config, contractRows, management, lineItems, dateSettings]) => {
        const enabledCategories = new Set(lineItems.map((item) => item.utility_category).filter(Boolean));
        setUtilitySettings(prices);
        setBuildingMeterSetting(meterBuildingSetting);
        const effectiveCategories = config.categories.map((setting) => ({
          ...setting,
          is_billable: enabledCategories.has(setting.category),
        }));
        setCategorySettings(effectiveCategories);
        setSubItems(ensureBasicSubItems(effectiveCategories, config.subItems).map((item) => ({
          ...item,
          variable_price_for_unpriced_only: item.variable_price_for_unpriced_only
            || localStorage.getItem(variablePriceStorageKey(item.asset_meter_sub_item_id)) === "true",
        })));
        const hasSurcharge = lineItems.some((item) => item.is_surcharge);
        setSurcharges(config.surcharges.map((item) => ({
          ...item,
          is_billable: item.category === "electric" && hasSurcharge,
        })));
        setPeriodPatterns(config.periodPatterns);
        setContracts(contractRows);
        setManagedMeters(management.meters);
        setUnits(management.units);
        setMeterTags(management.tags);
        setBillingLineItems(lineItems);
        setMeterDateSettings(dateSettings);
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [assetId]);

  useEffect(() => {
    if (!assetId || !billingMonth) return;
    void loadMeterReadingPeriod(supabase!, assetId, billingMonth)
      .then((period) => {
        setMeterDates(Object.fromEntries(categories.map((category) => [category, period.meterDates[category] ?? ""])) as Record<UtilityCategory, string>);
        setPreviousMeterDates(Object.fromEntries(categories.map((category) => [category, period.previousMeterDates[category] ?? ""])) as Record<UtilityCategory, string>);
      })
      .catch((reason: Error) => setError(reason.message));
  }, [assetId, billingMonth]);

  useEffect(() => {
    if (!assetId || !billingMonth) return;
    void loadAdditionalMeterReadingDates(supabase!, assetId, billingMonth)
      .then(({ current, previous, byMonth }) => {
        setAdditionalMeterDates(current);
        setPreviousAdditionalMeterDates(previous);
        setAdditionalMeterDatesByMonth(byMonth);
      })
      .catch((reason: Error) => setError(reason.message));
  }, [assetId, billingMonth]);

  useEffect(() => {
    if (!assetId || !billingMonth) return;
    void loadMonthlyFixedCharges(supabase!, assetId, billingMonth)
      .then((rows) => {
        setMonthlyFixedCharges(Object.fromEntries(rows.map((row) => [`${row.lease_contract_unit_id}|${row.asset_meter_sub_item_id}`, row.amount])));
        setAnnualFixedMonths(Object.fromEntries(rows.flatMap((row) => row.annual_billing_month == null ? [] : [[`${row.lease_contract_unit_id}|${row.asset_meter_sub_item_id}`, row.annual_billing_month]])));
      })
      .catch((reason: Error) => setError(reason.message));
  }, [assetId, billingMonth]);

  useEffect(() => {
    if (!assetId || !billingMonth) return;
    void loadUtilityTariff(supabase!, assetId, billingMonth)
      .then(setUtilityTariff)
      .catch((reason: Error) => setError(reason.message));
  }, [assetId, billingMonth]);

  useEffect(() => {
    if (!assetId || !billingMonth) return;
    void Promise.all([
      loadMeterUnitPriceCalculations(supabase!, assetId, billingMonth),
      loadPreviousMeterUnitPriceAdjustments(supabase!, assetId, billingMonth),
    ])
      .then(([rows, previousAdjustments]) => {
        setUnitPriceCalculations(Object.fromEntries(rows.map((row) => [row.asset_meter_sub_item_id, row])));
        setPreviousUnitPriceAdjustments(Object.fromEntries(previousAdjustments.map((row) => [row.asset_meter_sub_item_id, row])));
        setCalculatedUnitPrices(Object.fromEntries(rows.flatMap((row) =>
          row.unit_price == null ? [] : [[row.asset_meter_sub_item_id, Number(row.unit_price)]],
        )));
      })
      .catch((reason: Error) => setError(reason.message));
  }, [assetId, billingMonth]);

  useEffect(() => {
    if (!assetId) return;
    void loadAvailableMeterReadingMonths(supabase!, assetId)
      .then(setAvailableBillingMonths)
      .catch((reason: Error) => setError(reason.message));
  }, [assetId]);

  const activeCategory = categories.includes(mainTab as UtilityCategory)
    ? (mainTab as UtilityCategory)
    : null;
  const activeDateCategory = activeCategory ?? "electric";
  const selectedDateSettingId = selectedItemId
    ? subItems.find((item) => item.asset_meter_sub_item_id === selectedItemId)?.asset_meter_date_setting_id
      ?? surcharges.find((item) => item.asset_meter_surcharge_id === selectedItemId)?.asset_meter_date_setting_id
      ?? null
    : null;
  const standardMeterDateSetting = meterDateSettings.find((setting) => setting.date_number === 1);
  const additionalMeterDateSettings = meterDateSettings.filter((setting) => setting.date_number >= 2);
  const meterDate = selectedDateSettingId ? additionalMeterDates[selectedDateSettingId] ?? "" : meterDates[activeDateCategory];
  const previousMeterDate = selectedDateSettingId ? previousAdditionalMeterDates[selectedDateSettingId] ?? "" : previousMeterDates[activeDateCategory];
  const comparisonMonthOffsetFor = (category: UtilityCategory) => {
    const frequency = utilitySettings.find((setting) => setting.category === category)?.billing_frequency ?? "monthly";
    return frequency === "monthly" ? 1 : 2;
  };
  const refreshMeterData = async () => {
    const management = await loadMeterManagement(supabase!, assetId);
    setManagedMeters(management.meters);
    setUnits(management.units);
    setMeterTags(management.tags);
    if (activeCategory) {
      const readings = await loadMeterReadings(
        supabase!,
        assetId,
        billingMonth,
        activeCategory,
        comparisonMonthOffsetFor(activeCategory),
      );
      setMeters(readings.rows);
    }
  };
  useEffect(() => {
    if (!assetId || !activeCategory) {
      setMeters([]);
      return;
    }
    setLoading(true);
    setError("");
    void Promise.all([
      loadMeterReadings(supabase!, assetId, billingMonth, activeCategory, comparisonMonthOffsetFor(activeCategory)),
      loadMeterUsageHistory(supabase!, assetId, billingMonth, comparisonMonthOffsetFor(activeCategory)),
    ])
      .then(([result, history]) => {
        setMeters(result.rows);
        setUsageHistory(history);
        setStatus(result.status);
        setValues(
          Object.fromEntries(
            result.rows.map((meter) => [
              meter.asset_meter_id,
              effectiveInputMode(meter) === "reading"
                ? formatInputValue(meter.entry?.current_reading, meterReadingDecimalDigits(meter))
                : formatInputValue(meter.entry?.usage_amount, meterUsageInputDecimalDigits(meter)),
            ]),
          ),
        );
        setRolloverValues(Object.fromEntries(result.rows.flatMap((meter) => {
          if (meter.entry?.previous_reading == null || meter.entry.current_reading == null) return [];
          const previous = Number(meter.entry?.previous_reading);
          const current = Number(meter.entry?.current_reading);
          const usage = Number(meter.entry?.usage_amount);
          if (effectiveInputMode(meter) !== "reading" || !Number.isFinite(previous) || !Number.isFinite(current) || !Number.isFinite(usage) || current >= previous || usage < 0) return [];
          const rolloverValue = usage + previous - current;
          return rolloverValue > previous ? [[meter.asset_meter_id, rolloverValue]] : [];
        })));
        setSaveStates({});
        const basicEnabled =
          categorySettings.find((setting) => setting.category === activeCategory)
            ?.is_basic_billable ?? false;
        const eligibleSubItems = subItems.filter(
          (item) =>
            item.category === activeCategory &&
            !item.is_monthly_fixed &&
            (item.sub_item_kind !== "basic" || basicEnabled),
        );
        const eligibleSurcharges =
          activeCategory === "electric"
            ? surcharges.filter((item) => item.category === activeCategory)
            : [];
        const firstItem: MeterSubItem | MeterSurcharge | undefined =
          eligibleSubItems.find(() => true) ??
          eligibleSurcharges.find(() => true);
        setSelectedItemId((current) =>
          current &&
          [...eligibleSubItems, ...eligibleSurcharges].some(
            (item) =>
              ("asset_meter_sub_item_id" in item
                ? item.asset_meter_sub_item_id
                : item.asset_meter_surcharge_id) === current,
          )
            ? current
            : firstItem
              ? "asset_meter_sub_item_id" in firstItem
                ? firstItem.asset_meter_sub_item_id
                : firstItem.asset_meter_surcharge_id
              : "",
        );
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [assetId, billingMonth, activeCategory, subItems, surcharges, categorySettings, utilitySettings]);

  useEffect(() => {
    if (!assetId || mainTab !== "summary") return;
    setLoading(true);
    void Promise.all([
      Promise.all(categories.map((category) => loadMeterReadings(supabase!, assetId, billingMonth, category, comparisonMonthOffsetFor(category)))),
      Promise.all(surcharges.map(async (surcharge) => ({
        surchargeId: surcharge.asset_meter_surcharge_id,
        evidence: await loadSurchargeEvidence(supabase!, assetId, billingMonth, surcharge.asset_meter_surcharge_id),
      }))),
      Promise.all(surcharges.map(async (surcharge) => {
        const nextMonth = new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)), 1)).toISOString().slice(0, 7);
        return { surchargeId: surcharge.asset_meter_surcharge_id, nextMonth,
          evidence: await loadSurchargeEvidence(supabase!, assetId, nextMonth, surcharge.asset_meter_surcharge_id) };
      })),
    ])
      .then(([results, surchargeRows, nextSurchargeRows]) => {
        setSummaryMeters(results.flatMap((result) => result.rows));
        setSummarySurchargePrices(Object.fromEntries(surchargeRows.flatMap(({ surchargeId, evidence }) => {
          const storedPrice = loadStoredSurchargeUnitPrice(assetId, billingMonth, surchargeId);
          const savedPrice = storedPrice ?? (evidence?.unit_price == null ? null : Number(evidence.unit_price));
          const price = savedPrice == null || !Number.isFinite(savedPrice) ? null : Math.max(0, savedPrice);
          return price == null ? [] : [[surchargeId, price]];
        })));
        setNextSummarySurchargePrices(Object.fromEntries(nextSurchargeRows.map(({ surchargeId, nextMonth, evidence }) => {
          const price = loadStoredSurchargeUnitPrice(assetId, nextMonth, surchargeId) ?? Number(evidence?.unit_price ?? 0);
          return [surchargeId, Number.isFinite(price) ? Math.max(0, price) : 0];
        })));
      })
      .catch((reason: Error) => setError(reason.message))
      .finally(() => setLoading(false));
  }, [assetId, billingMonth, mainTab, surcharges, utilitySettings]);

  useEffect(() => {
    if (!assetId || activeCategory) return;
    void loadMeterReadings(supabase!, assetId, billingMonth, "electric", comparisonMonthOffsetFor("electric"))
      .then((result) => setStatus(result.status))
      .catch(() => setStatus(null));
  }, [assetId, billingMonth, activeCategory, utilitySettings]);

  const queueSave = (meter: MeterReadingRow, raw: string, rolloverValue?: number | null) => {
    const activeRolloverValue = rolloverValue === undefined ? rolloverValues[meter.asset_meter_id] : rolloverValue ?? undefined;
    setValues((current) => ({ ...current, [meter.asset_meter_id]: raw }));
    setValidatedLowReadings((current) => {
      if (!current.has(meter.asset_meter_id)) return current;
      const next = new Set(current);
      next.delete(meter.asset_meter_id);
      return next;
    });
    setNotice("");
    if (timers.current[meter.asset_meter_id])
      clearTimeout(timers.current[meter.asset_meter_id]);
    if (raw.trim() === "") {
      setRolloverValues((current) => {
        const next = { ...current };
        delete next[meter.asset_meter_id];
        return next;
      });
      setSaveStates((current) => ({ ...current, [meter.asset_meter_id]: "saving" }));
      timers.current[meter.asset_meter_id] = setTimeout(async () => {
        try {
          await clearMeterReading(supabase!, assetId, billingMonth, meter.asset_meter_id);
          setMeters((current) => current.map((row) => row.asset_meter_id === meter.asset_meter_id
            ? {
                ...row,
                entry: row.entry?.previous_reading == null ? null : {
                  previous_reading: row.entry.previous_reading,
                  current_reading: null,
                  usage_amount: null,
                },
              }
            : row));
          setStatus("draft");
          setSaveStates((current) => ({ ...current, [meter.asset_meter_id]: "saved" }));
        } catch (reason) {
          setSaveStates((current) => ({ ...current, [meter.asset_meter_id]: "error" }));
          setError((reason as Error).message);
        }
      }, 500);
      return;
    }
    if (!Number.isFinite(Number(raw)) || Number(raw) < 0)
      return;
    const entered = Number(raw);
    const previous = Number(meter.entry?.previous_reading);
    if (effectiveInputMode(meter) === "reading" && Number.isFinite(previous) && entered < previous && !activeRolloverValue) {
      setError("");
      setSaveStates((current) => ({ ...current, [meter.asset_meter_id]: "idle" }));
      return;
    }
    setSaveStates((current) => ({
      ...current,
      [meter.asset_meter_id]: "saving",
    }));
    timers.current[meter.asset_meter_id] = setTimeout(async () => {
      try {
        const usageOverride = effectiveInputMode(meter) === "reading" && Number.isFinite(previous)
          ? entered < previous
            ? activeRolloverValue
              ? activeRolloverValue - previous + entered
              : undefined
            : entered - previous
          : undefined;
        const saved = await saveMeterReading(
          supabase!,
          assetId,
          billingMonth,
          meter.asset_meter_id,
          entered,
          usageOverride,
          activeRolloverValue,
        );
        setMeters((current) =>
          current.map((row) =>
            row.asset_meter_id === meter.asset_meter_id
              ? {
                  ...row,
                  entry: {
                    usage_amount: Number(saved.usage_amount),
                    previous_reading: meter.entry?.previous_reading ??
                      (saved.previous_reading === null
                        ? null
                        : Number(saved.previous_reading)),
                    current_reading:
                      saved.current_reading === null
                        ? null
                        : Number(saved.current_reading),
                  },
                }
              : row,
          ),
        );
        setStatus("draft");
        setSaveStates((current) => ({
          ...current,
          [meter.asset_meter_id]: "saved",
        }));
      } catch (reason) {
        setSaveStates((current) => ({
          ...current,
          [meter.asset_meter_id]: "error",
        }));
        setError((reason as Error).message);
      }
    }, 500);
  };

  const validateReadingAfterInput = (meter: MeterReadingRow) => {
    const raw = values[meter.asset_meter_id] ?? "";
    const current = Number(raw);
    const previous = Number(meter.entry?.previous_reading);
    const isLow = effectiveInputMode(meter) === "reading" && raw.trim() !== "" &&
      Number.isFinite(current) && Number.isFinite(previous) && current < previous && !rolloverValues[meter.asset_meter_id];
    setValidatedLowReadings((validated) => {
      const next = new Set(validated);
      if (isLow) next.add(meter.asset_meter_id);
      else next.delete(meter.asset_meter_id);
      return next;
    });
  };

  const setMeterRollover = (meter: MeterReadingRow, rolloverValue: number | null) => {
    setRolloverValues((current) => {
      const next = { ...current };
      if (rolloverValue == null) delete next[meter.asset_meter_id];
      else next[meter.asset_meter_id] = rolloverValue;
      return next;
    });
    if (rolloverValue != null) localStorage.setItem(`kanameter-rollover-digits:${meter.asset_meter_id}`, String(Math.round(Math.log10(rolloverValue))));
    const raw = values[meter.asset_meter_id];
    if (raw != null && raw !== "") queueSave(meter, raw, rolloverValue);
  };
  const confirm = async () => {
    if (
      !assetId ||
      status === "confirmed" ||
      Object.values(saveStates).includes("saving")
    )
      return;
    setConfirming(true);
    setError("");
    setNotice("");
    try {
      const [readingResults, surchargeRows, calculationRows, freshContracts] = await Promise.all([
        Promise.all(categories.map((category) => loadMeterReadings(supabase!, assetId, billingMonth, category, comparisonMonthOffsetFor(category)))),
        Promise.all(surcharges.map(async (surcharge) => ({
          surchargeId: surcharge.asset_meter_surcharge_id,
          evidence: await loadSurchargeEvidence(supabase!, assetId, billingMonth, surcharge.asset_meter_surcharge_id),
        }))),
        loadMeterUnitPriceCalculations(supabase!, assetId, billingMonth),
        loadContractUnits(supabase!, assetId, billingMonth),
      ]);
      const freshMeters = withPreviousTenantAdvanceEnds(readingResults.flatMap((result) => result.rows), freshContracts, tenantAdvances, billingMonth);
      const monthStart = `${billingMonth}-01`;
      const monthEnd = new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)), 0)).toISOString().slice(0, 10);
      const chargePeriods = allChargePeriods;
      for (const meter of freshMeters) {
        const period = effectiveMeterPeriod(meter, chargePeriods[meter.subItem.asset_meter_sub_item_id] ?? { start: monthStart, end: monthEnd });
        const exchanges = (meter.exchanges ?? []).filter((row) => row.date > period.start && row.date <= period.end);
        if (!exchanges.length) continue;
        const otherTurnoverDates = turnoverDatesForMeter(meter, freshContracts, period)
          .filter((date) => date !== meter.advanceBilling?.regularEnd);
        if (exchanges.length > 1 || meter.parent_meter_id || meter.child_meter_ids.length || meter.assignments.length !== 1 || otherTurnoverDates.length) {
          throw new Error(`${meter.meter_code}のメーター交換は同じ期間の複数交換・入退去分割・親子メーター・複数区画に対応していません。`);
        }
        if (effectiveInputMode(meter) === "usage" ? meter.turnoverBreaks?.find((row) => row.date === exchanges[0].date)?.usage == null || meter.entry?.usage_amount == null
          : meter.entry?.previous_reading == null || meter.entry.exchange_removed_reading == null || meter.entry.exchange_installed_reading == null || meter.entry.current_reading == null) {
          throw new Error(`${meter.meter_code}の交換前後の指針をすべて入力してください。`);
        }
      }
      for (const meter of freshMeters) {
        const period = chargePeriods[meter.subItem.asset_meter_sub_item_id] ?? { start: monthStart, end: monthEnd };
        const meterPeriod = effectiveMeterPeriod(meter, period);
        const boundaries = turnoverDatesForMeter(meter, freshContracts, period);
        if (!boundaries.length) continue;
        const item = subItems.find((candidate) => candidate.asset_meter_sub_item_id === meter.subItem.asset_meter_sub_item_id);
        const frequency = utilitySettings.find((setting) => setting.category === meter.subItem.category)?.billing_frequency ?? "monthly";
        if (frequency !== "monthly" && item?.invoice_display_unit === "monthly_lines") {
          throw new Error(`${meter.meter_label || meter.meter_code}の入退去分割は月別2行表示に対応していません。個別確認してください。`);
        }
        if (meter.parent_meter_id || meter.child_meter_ids.length || meter.assignments.length !== 1) {
          throw new Error(`${meter.meter_label || meter.meter_code}の入退去分割は親子メーター・複数区画に対応していません。個別確認してください。`);
        }
        const breaks = (meter.turnoverBreaks ?? []).filter((row) => boundaries.includes(row.date));
        if (breaks.length !== boundaries.length) throw new Error(`${meter.meter_label || meter.meter_code}の入退去時の中間検針を入力してください。`);
        const mode = effectiveInputMode(meter);
        const finalValue = mode === "reading" ? meter.entry?.current_reading ?? null
          : meter.entry?.usage_amount == null ? null : Number(meter.entry.usage_amount) - breaks.reduce((sum, row) => sum + Number(row.usage ?? 0), 0);
        if (mode === "reading") {
          const exchange = (meter.exchanges ?? []).find((row) => row.date > meterPeriod.start && row.date <= meterPeriod.end);
          validateReadingBreaksAcrossExchange(meterPeriod, meter.entry?.previous_reading ?? null, finalValue, breaks,
            exchange ? { date: exchange.date, removed: meter.entry?.exchange_removed_reading ?? null, installed: meter.entry?.exchange_installed_reading ?? null } : null);
        } else splitMeterReading(mode, meterPeriod, meter.entry?.previous_reading ?? null, finalValue, breaks);
      }
      for (const item of subItems.filter((candidate) => {
        const frequency = utilitySettings.find((setting) => setting.category === candidate.category)?.billing_frequency ?? "monthly";
        return frequency !== "monthly" && candidate.invoice_display_unit === "monthly_lines" && candidate.calculation_mode === "meter";
      })) {
        const serviceMonths = billingServiceMonths(billingMonth, item.monthly_period_start_offset);
        for (const meter of freshMeters.filter((candidate) => candidate.subItem.asset_meter_sub_item_id === item.asset_meter_sub_item_id && !candidate.is_allocation_source)) {
          const entries = serviceMonths.map((month) => meter.periodEntries?.find((entry) => entry.service_month.slice(0, 7) === month));
          if (entries.some((entry) => entry?.usage_amount == null)) throw new Error(`${meter.meter_label || meter.meter_code}の2カ月分の検針値を入力してください。`);
          if (effectiveInputMode(meter) === "reading" && entries[0]?.current_reading !== entries[1]?.previous_reading) {
            throw new Error(`${meter.meter_label || meter.meter_code}の月別検針値が連続していません。1カ月目から入力し直してください。`);
          }
        }
      }
      const freshSurchargePrices = Object.fromEntries(surchargeRows.flatMap(({ surchargeId, evidence }) => {
        const storedPrice = loadStoredSurchargeUnitPrice(assetId, billingMonth, surchargeId);
        const savedPrice = storedPrice ?? (evidence?.unit_price == null ? null : Number(evidence.unit_price));
        return savedPrice == null || !Number.isFinite(savedPrice) ? [] : [[surchargeId, Math.max(0, savedPrice)]];
      }));
      const nextBillingMonth = new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)), 1)).toISOString().slice(0, 7);
      const nextSurchargeRows = await Promise.all(surcharges.map(async (surcharge) => ({
        surchargeId: surcharge.asset_meter_surcharge_id,
        evidence: await loadSurchargeEvidence(supabase!, assetId, nextBillingMonth, surcharge.asset_meter_surcharge_id),
      })));
      const nextSurchargePrices = Object.fromEntries(nextSurchargeRows.map(({ surchargeId, evidence }) => {
        const storedPrice = loadStoredSurchargeUnitPrice(assetId, nextBillingMonth, surchargeId);
        const savedPrice = storedPrice ?? Number(evidence?.unit_price ?? 0);
        return [surchargeId, Number.isFinite(savedPrice) ? Math.max(0, savedPrice) : 0];
      }));
      const freshCalculations = Object.fromEntries(
        calculationRows.map((row) => [row.asset_meter_sub_item_id, row]),
      );
      const freshPeriodContracts = contractsForBillingPeriod(freshContracts,
        Object.values(chargePeriods).length ? Object.values(chargePeriods) : [{ start: contractPeriodStartDate, end: contractReferenceDate }],
        tenantAdvances.filter((advance) => advance.billingMonth === billingMonth));
      const { data: savedAllocations, error: allocationLoadError } = await supabase!
        .from("meter_reading_month_allocation")
        .select("asset_meter_sub_item_id, billed_amount, source_reference, allocation_ratios")
        .eq("asset_id", assetId)
        .eq("billing_month", `${billingMonth}-01`);
      if (allocationLoadError) throw allocationLoadError;
      const calculatedAllocationAmounts: Record<string, number> = {};
      const calculatedAllocationUsageAmounts: Record<string, number> = {};
      const usageSettings: Record<string, { digits: number; mode: "floor" | "round" | "ceil" }> = {};
      const fixedChargesWithoutAllocations = Object.fromEntries(Object.entries(monthlyFixedCharges).filter(([key]) =>
        !subItems.some((item) => item.calculation_mode === "allocated_amount" && key.endsWith(`|${item.asset_meter_sub_item_id}`)),
      ));
      const allocationDeductionRows = buildConfirmedMeterAmounts({
        contracts: freshPeriodContracts,
        meters: freshMeters.map((meter) => splitAdvanceMeter(meter).regular),
        categorySettings,
        utilitySettings,
        subItems,
        surcharges,
        surchargePrices: freshSurchargePrices,
        unitPriceCalculations: freshCalculations,
        billingLineItems: [],
        monthlyFixedCharges: fixedChargesWithoutAllocations,
        annualFixedMonths,
        billingMonth,
        turnoverPeriod: { start: monthStart, end: monthEnd },
        chargePeriods,
      });
      for (const item of subItems.filter((candidate) => candidate.calculation_mode === "allocated_amount")) {
        const saved = savedAllocations?.find((row) => row.asset_meter_sub_item_id === item.asset_meter_sub_item_id);
        if (!saved) continue;
        const savedRatios = (saved.allocation_ratios ?? {}) as Record<string, unknown>;
        const mode: MonthAllocationMode = savedRatios._mode === "fraction" ? "fraction" : "multiplier";
        const deductionSubItemId = typeof savedRatios._deduct_sub_item_id === "string" ? savedRatios._deduct_sub_item_id : null;
        const targetContracts = billableContractsForSubItem(
          freshPeriodContracts.filter((contract) => isContractCategoryBillable(contract, item.category)),
          item.asset_meter_sub_item_id,
        ).filter((contract) => contract.contract?.tenant_id && contract.unit?.unit_id);
        const deduction = allocationDeductionAmount(allocationDeductionRows, deductionSubItemId, item.tax_mode);
        if (saved.source_reference !== allocationRatiosOnlyMarker) {
          const sourceAmount = netAllocationSourceAmount(Number(saved.billed_amount), deduction);
          const calculated = calculateMonthAllocation(String(sourceAmount), targetContracts.map((contract) => ({
            id: contract.lease_contract_unit_id,
            ratio: ratioForAllocationMode(savedRatios[contract.lease_contract_unit_id], mode),
          })), item.tax_mode);
          calculated.rows.forEach((row) => { calculatedAllocationAmounts[`${row.id}|${item.asset_meter_sub_item_id}`] = row.amount; });
        }
        if (savedRatios._allocate_usage === true && savedRatios._source_usage != null) {
          usageSettings[item.asset_meter_sub_item_id] = { digits: typeof savedRatios._usage_digits === "number" ? savedRatios._usage_digits : item.aggregation_decimal_digits, mode: savedRatios._usage_rounding_mode === "floor" || savedRatios._usage_rounding_mode === "ceil" ? savedRatios._usage_rounding_mode : "round" };
          calculateMonthAllocationUsage(String(savedRatios._source_usage), targetContracts.map((contract) => ({
            id: contract.lease_contract_unit_id,
            ratio: ratioForAllocationMode(savedRatios[contract.lease_contract_unit_id], mode),
          })), typeof savedRatios._usage_digits === "number" ? savedRatios._usage_digits : item.aggregation_decimal_digits, savedRatios._usage_rounding_mode === "floor" || savedRatios._usage_rounding_mode === "ceil" ? savedRatios._usage_rounding_mode : "round").forEach((row) => { calculatedAllocationUsageAmounts[`${row.id}|${item.asset_meter_sub_item_id}`] = row.usage; });
        }
      }
      const amountSections = buildMeterAmountSections({
        contracts: freshPeriodContracts,
        meters: freshMeters,
        categorySettings,
        utilitySettings,
        subItems,
        surcharges,
        surchargePrices: freshSurchargePrices,
        unitPriceCalculations: freshCalculations,
        billingLineItems,
        monthlyFixedCharges: {
          ...Object.fromEntries(Object.entries(monthlyFixedCharges).filter(([key]) =>
            !subItems.some((item) => item.calculation_mode === "allocated_amount" && key.endsWith(`|${item.asset_meter_sub_item_id}`)),
          )),
          ...calculatedAllocationAmounts,
        },
        allocatedUsages: calculatedAllocationUsageAmounts,
        allocatedUsageSettings: usageSettings,
        annualFixedMonths,
        billingMonth,
        turnoverPeriod: { start: monthStart, end: monthEnd },
        chargePeriods,
        enforceSettlementAttribution: true,
      }, tenantAdvances, nextSurchargePrices);
      const amounts = [...amountSections.regular, ...amountSections.advance];
      await confirmMeterReadingMonth(supabase!, assetId, billingMonth, amounts);
      setSummaryMeters(freshMeters);
      setContracts(freshContracts);
      setSummarySurchargePrices(freshSurchargePrices);
      setUnitPriceCalculations(freshCalculations);
      setStatus("confirmed");
      setNotice(`${amounts.length}件の確定明細をKANAME連携用に保存しました。`);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setConfirming(false);
    }
  };
  const releaseConfirmation = async () => {
    if (!assetId || status !== "confirmed" || confirming) return;
    if (!window.confirm(`${billingMonth}請求分の確定を解除しますか？\nKANAME連携用の確定明細も削除され、再編集できる状態に戻ります。`)) return;
    setConfirming(true);
    setError("");
    setNotice("");
    try {
      await releaseMeterReadingMonth(supabase!, assetId, billingMonth);
      setStatus("draft");
      setNotice("確定を解除しました。再編集後、改めて確定してください。");
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      setConfirming(false);
    }
  };

  const billable = (category: UtilityCategory) =>
    categorySettings.find((row) => row.category === category)?.is_billable ??
    false;
  const billableThisMonth = (category: UtilityCategory) =>
    billable(category) && isUtilityBillingMonth(
      utilitySettings.find((row) => row.category === category),
      billingMonth,
    );
  const categorySubItems = activeCategory
    ? subItems.filter(
        (item) =>
          item.category === activeCategory &&
          (item.sub_item_kind !== "basic" ||
            categorySettings.find((setting) => setting.category === activeCategory)
              ?.is_basic_billable),
      )
    : [];
  const categorySurcharges = activeCategory === "electric"
    ? surcharges.filter((item) => item.category === activeCategory)
    : [];
  const categoryBasicEnabled = activeCategory
    ? categorySettings.find((setting) => setting.category === activeCategory)?.is_basic_billable ?? false
    : false;
  const monthlyFixedItems = categorySubItems.filter((item) => item.is_monthly_fixed);
  const groupedFixedItems = monthlyFixedItems.filter((item) => item.calculation_mode !== "allocated_amount");
  // 通常の定額小分類は基本料画面へまとめるが、「請求額から計算」は小分類ごとに
  // 按分元金額・控除設定が異なるため、それぞれ独立したタブにする。
  // 基本料が無効な分類では、最初の定額小分類をまとめ画面への入口として残す。
  const categoryTabItems = categorySubItems.filter((item) => !item.is_monthly_fixed || item.calculation_mode === "allocated_amount" || (
    !categoryBasicEnabled && item.asset_meter_sub_item_id === groupedFixedItems[0]?.asset_meter_sub_item_id
  ));
  const selectedSubItem = categoryTabItems.find(
    (item) => item.asset_meter_sub_item_id === selectedItemId,
  );
  useEffect(() => setMeterTagFilters([]), [selectedSubItem?.asset_meter_sub_item_id]);
  const hasVariablePriceContract = Boolean(selectedSubItem && contracts.some((contract) => usesVariablePrice(contract, selectedSubItem)));
  const selectedSurcharge = categorySurcharges.find(
    (item) => item.asset_meter_surcharge_id === selectedItemId,
  );
  useEffect(() => {
    if (!selectedSubItem || selectedSubItem.is_monthly_fixed || !hasVariablePriceContract) setUnitPriceCalculatorOpen(false);
  }, [selectedSubItem?.asset_meter_sub_item_id, selectedSubItem?.is_monthly_fixed, hasVariablePriceContract]);
  const selectedPeriodPatternId = selectedSubItem?.billing_period_pattern_id ?? selectedSurcharge?.billing_period_pattern_id;
  const selectedPeriodPattern = periodPatterns.find((pattern) => pattern.billing_period_pattern_id === selectedPeriodPatternId);
  const billingPeriods = Array.from(
    new Map([{ billingMonth, meterDates }, ...availableBillingMonths].map((period) => [period.billingMonth, period])).values(),
  );
  const meterDateForMonth = (month: string, category: UtilityCategory, dateSettingId: string | null) => {
    if (dateSettingId) {
      if (month === billingMonth) return additionalMeterDates[dateSettingId] ?? "";
      return additionalMeterDatesByMonth[month]?.[dateSettingId] ?? "";
    }
    if (month === billingMonth) return meterDates[category];
    return billingPeriods.find((period) => period.billingMonth === month)?.meterDates[category] ?? "";
  };
  const periodLabelFor = (month: string, currentDate: string | null, category: UtilityCategory) => {
    const [year, monthNumber] = month.split("-").map(Number);
    const comparisonOffset = comparisonMonthOffsetFor(category);
    const previousMonth = new Date(Date.UTC(year, monthNumber - 1 - comparisonOffset, 1)).toISOString().slice(0, 7);
    const previousDate = meterDateForMonth(previousMonth, category, selectedDateSettingId);
    return billingPeriodText(month, selectedPeriodPattern, currentDate, previousDate);
  };
  const [billingYear, billingMonthNumber] = billingMonth.split("-").map(Number);
  const comparisonMonth = new Date(Date.UTC(
    billingYear,
    billingMonthNumber - 1 - comparisonMonthOffsetFor(activeDateCategory),
    1,
  )).toISOString().slice(0, 7);
  const comparisonMeterDate = meterDateForMonth(comparisonMonth, activeDateCategory, selectedDateSettingId);
  const selectedBillingPeriod = billingPeriodRange(billingMonth, selectedPeriodPattern, meterDate, comparisonMeterDate);
  const fallbackPeriodStart = new Date(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)) - 1, 1);
  const fallbackPeriodEnd = new Date(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)), 0);
  const contractPeriodStart = selectedBillingPeriod?.start ?? fallbackPeriodStart;
  const contractDate = mainTab === "summary" ? fallbackPeriodEnd : selectedBillingPeriod?.end ?? fallbackPeriodEnd;
  const contractPeriodStartDate = `${contractPeriodStart.getFullYear()}-${String(contractPeriodStart.getMonth() + 1).padStart(2, "0")}-${String(contractPeriodStart.getDate()).padStart(2, "0")}`;
  const contractReferenceDate = `${contractDate.getFullYear()}-${String(contractDate.getMonth() + 1).padStart(2, "0")}-${String(contractDate.getDate()).padStart(2, "0")}`;
  const turnoverPeriod = { start: contractPeriodStartDate, end: contractReferenceDate };
  const allChargePeriods = Object.fromEntries(subItems.flatMap((item) => {
    const pattern = periodPatterns.find((candidate) => candidate.billing_period_pattern_id === item.billing_period_pattern_id);
    if (!pattern) return [];
    const previousMonth = new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)) - 1 - comparisonMonthOffsetFor(item.category), 1)).toISOString().slice(0, 7);
    const range = billingPeriodRange(billingMonth, pattern,
      meterDateForMonth(billingMonth, item.category, item.asset_meter_date_setting_id),
      meterDateForMonth(previousMonth, item.category, item.asset_meter_date_setting_id));
    if (!range) return [];
    const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    return [[item.asset_meter_sub_item_id, { start: iso(range.start), end: iso(range.end) }]];
  })) as Record<string, { start: string; end: string }>;
  const toggleTenantAdvance = async (contract: ContractUnit, enabled: boolean, options?: Pick<TenantAdvanceBilling, "surchargeInclusion" | "recoveryInclusion" | "surchargePriceMode">) => {
    const tenantId = contract.contract?.tenant_id;
    const terminationDate = contractOccupancyDates(contract).end;
    if (!tenantId || !terminationDate) return;
    try {
      const readings = await Promise.all(categories.map((category) => loadMeterReadings(supabase!, assetId, billingMonth, category, comparisonMonthOffsetFor(category))));
      const allMeters = readings.flatMap((result) => result.rows);
      const periodFor = (meter: MeterReadingRow) => {
        const item = subItems.find((candidate) => candidate.asset_meter_sub_item_id === meter.subItem.asset_meter_sub_item_id);
        const pattern = periodPatterns.find((candidate) => candidate.billing_period_pattern_id === item?.billing_period_pattern_id);
        if (!pattern) return null;
        const offset = comparisonMonthOffsetFor(meter.subItem.category);
        const previousMonth = new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)) - 1 - offset, 1)).toISOString().slice(0, 7);
        const range = billingPeriodRange(billingMonth, pattern,
          meterDateForMonth(billingMonth, meter.subItem.category, item?.asset_meter_date_setting_id ?? null),
          meterDateForMonth(previousMonth, meter.subItem.category, item?.asset_meter_date_setting_id ?? null));
        const iso = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        return range ? { start: iso(range.start), end: iso(range.end) } : null;
      };
      const meterPeriods = allMeters.flatMap((meter) => {
        if (meter.is_rate_source || meter.is_allocation_source) return [];
        const assignedContract = contracts.find((candidate) => candidate.contract?.tenant_id === tenantId && meter.assignments.some((assignment) =>
          assignment.tenant_id === tenantId || assignment.unit_id === candidate.unit?.unit_id
          || assignment.unit_id === `billing:${candidate.lease_contract_billing_unit_id}`));
        if (!assignedContract) return [];
        const period = periodFor(meter);
        if (!period || period.end >= terminationDate) return [];
        if (meter.specialCalculation) throw new Error(`${meter.meter_code}は特殊計算メーターのため前倒しを自動計算できません。`);
        if (meter.assignments.length !== 1 || meter.parent_meter_id || meter.child_meter_ids.length) {
          throw new Error(`${meter.meter_code}は複数区画・親子メーターのため前倒しを一括設定できません。`);
        }
        return [{ meter_id: meter.asset_meter_id, contract_unit_id: assignedContract.lease_contract_unit_id, regular_end: period.end }];
      });
      if (!enabled && !window.confirm("このテナントの前倒し請求を解除します。前倒し対象メーターの当月検針値は未入力に戻ります。続けますか？")) return;
      await setTenantAdvanceBilling(supabase!, assetId, tenantId, billingMonth, terminationDate, meterPeriods, enabled,
        options?.surchargeInclusion ?? "next", options?.recoveryInclusion ?? "next", options?.surchargePriceMode ?? "current");
      setTenantAdvances(await loadTenantAdvanceBilling(supabase!, assetId, billingMonth));
      await refreshMeterData();
      if (enabled) setAdvanceDialog(null);
      setNotice(enabled ? "テナントの請求を解約日まで前倒しにしました。対象メーターの通常末と解約日の値を入力してください。" : "テナントの前倒し請求を解除しました。");
    } catch (reason) { setError((reason as Error).message); }
  };
  const requestTenantAdvance = (contract: ContractUnit, enabled: boolean) => {
    if (enabled) {
      const existing = tenantAdvances.find((row) => row.tenantId === contract.contract?.tenant_id && row.billingMonth === billingMonth);
      setAdvanceDialog({ contract, surchargeInclusion: existing?.surchargeInclusion ?? "next", recoveryInclusion: existing?.recoveryInclusion ?? "next", surchargePriceMode: existing?.surchargePriceMode ?? "current" });
    } else void toggleTenantAdvance(contract, false);
  };
  const periodContracts = contractsForBillingPeriod(turnoverDemoContracts,
    Object.values(allChargePeriods).length ? Object.values(allChargePeriods) : [turnoverPeriod],
    tenantAdvances.filter((advance) => advance.billingMonth === billingMonth));
  const displayMeterRows = expandExchangeMeterRows(expandTurnoverMeterRows(withPreviousTenantAdvanceEnds(meters, turnoverDemoContracts, tenantAdvances, billingMonth), turnoverDemoContracts, turnoverPeriod, turnoverDrafts, turnoverDemo), turnoverPeriod, exchangeReadingDrafts);
  const displayValues = { ...values, ...Object.fromEntries(displayMeterRows.flatMap((meter) => meter.exchangePart
    ? [[meter.asset_meter_id, (meter.exchangePart.side === "new" && meter.turnoverPart?.boundary
      ? turnoverDrafts[meter.turnoverPart.originalMeterId]?.[meter.turnoverPart.boundary]
      : exchangeReadingDrafts[meter.exchangePart.originalMeterId]?.[meter.exchangePart.side === "old" ? "removed" : "current"])
      ?? String((effectiveInputMode(meter) === "reading" ? meter.entry?.current_reading : meter.entry?.usage_amount) ?? "")]] : meter.turnoverPart
    ? [[meter.asset_meter_id, turnoverDrafts[meter.turnoverPart.originalMeterId]?.[meter.turnoverPart.boundary ?? "final"]
      ?? String((effectiveInputMode(meter) === "reading" ? meter.entry?.current_reading : meter.entry?.usage_amount) ?? "")]] : [])) };
  const billableCategoryContracts = activeCategory
    ? periodContracts.filter((contract) => isContractCategoryBillable(contract, activeCategory))
    : periodContracts;
  const billableSubItemContracts = selectedSubItem
    ? billableContractsForSubItem(billableCategoryContracts, selectedSubItem.asset_meter_sub_item_id)
    : billableCategoryContracts;
  const selectedSubItemLinkedUnitIds = new Set(selectedSubItem
    ? displayMeterRows
        .filter((meter) => meter.subItem.asset_meter_sub_item_id === selectedSubItem.asset_meter_sub_item_id)
        .flatMap((meter) => meter.assignments.map((assignment) => assignment.unit_id))
    : []);
  // 請求フラグは集計・請求対象の判定に使う。検針画面では、請求対象外でも
  // メーターが紐づいている契約を残し、入力済みの検針値を確認できるようにする。
  const readingSubItemContracts = selectedSubItem
    ? periodContracts.filter((contract) => (
        Boolean(contract.unit?.unit_id && selectedSubItemLinkedUnitIds.has(contract.unit.unit_id))
        || (isContractCategoryBillable(contract, selectedSubItem.category)
          && isContractSubItemBillable(contract, selectedSubItem.asset_meter_sub_item_id))
      ))
    : billableSubItemContracts;
  const allocationContracts = selectedSubItem
    ? billableSubItemContracts.filter((contract) => contract.contract?.tenant_id && contract.unit?.unit_id)
    : [];
  // 小分類画面では現在表示中の最新メーターデータを使う。summaryMeters は集計タブを
  // 開いた時だけ更新されるため、こちらを固定参照すると控除元金額が0円になり得る。
  const currentCalculationMeters = withPreviousTenantAdvanceEnds(activeCategory ? meters : summaryMeters, contracts, tenantAdvances, billingMonth);
  useEffect(() => {
    if (!assetId || !subItems.some((item) => item.calculation_mode === "allocated_amount")) {
      setCalculatedAllocationCharges({});
      setCalculatedAllocationUsages({});
      setAllocationUsageSettings({});
      return;
    }
    let cancelled = false;
    void supabase!.from("meter_reading_month_allocation")
      .select("asset_meter_sub_item_id, billed_amount, source_reference, allocation_ratios")
      .eq("asset_id", assetId)
      .eq("billing_month", `${billingMonth}-01`)
      .then(({ data, error: loadError }) => {
        if (cancelled) return;
        if (loadError) { setError(loadError.message); return; }
        const calculated: Record<string, number> = {};
        const calculatedUsages: Record<string, number> = {};
        const usageSettings: Record<string, { digits: number; mode: "floor" | "round" | "ceil" }> = {};
        const fixedChargesWithoutAllocations = Object.fromEntries(Object.entries(monthlyFixedCharges).filter(([key]) =>
          !subItems.some((item) => item.calculation_mode === "allocated_amount" && key.endsWith(`|${item.asset_meter_sub_item_id}`)),
        ));
        const deductionRows = buildConfirmedMeterAmounts({
          contracts: periodContracts,
          meters: currentCalculationMeters,
          categorySettings,
          utilitySettings,
          subItems,
          surcharges,
          surchargePrices: summarySurchargePrices,
          unitPriceCalculations,
          billingLineItems: [],
          monthlyFixedCharges: fixedChargesWithoutAllocations,
          annualFixedMonths,
          billingMonth,
        });
        for (const item of subItems.filter((candidate) => candidate.calculation_mode === "allocated_amount")) {
          const saved = data?.find((row) => row.asset_meter_sub_item_id === item.asset_meter_sub_item_id);
          if (!saved) continue;
          const savedRatios = (saved.allocation_ratios ?? {}) as Record<string, unknown>;
          const mode: MonthAllocationMode = savedRatios._mode === "fraction" ? "fraction" : "multiplier";
          const deductionSubItemId = typeof savedRatios._deduct_sub_item_id === "string" ? savedRatios._deduct_sub_item_id : null;
          const targetContracts = billableContractsForSubItem(
            periodContracts.filter((contract) => isContractCategoryBillable(contract, item.category)),
            item.asset_meter_sub_item_id,
          ).filter((contract) => contract.contract?.tenant_id && contract.unit?.unit_id);
          const deduction = allocationDeductionAmount(deductionRows, deductionSubItemId, item.tax_mode);
          if (saved.source_reference !== allocationRatiosOnlyMarker) {
            const sourceAmount = netAllocationSourceAmount(Number(saved.billed_amount), deduction);
            const allocation = calculateMonthAllocation(String(sourceAmount), targetContracts.map((contract) => ({
              id: contract.lease_contract_unit_id,
              ratio: ratioForAllocationMode(savedRatios[contract.lease_contract_unit_id], mode),
            })), item.tax_mode);
            allocation.rows.forEach((row) => { calculated[`${row.id}|${item.asset_meter_sub_item_id}`] = row.amount; });
          }
          if (savedRatios._allocate_usage === true && savedRatios._source_usage != null) {
            usageSettings[item.asset_meter_sub_item_id] = { digits: typeof savedRatios._usage_digits === "number" ? savedRatios._usage_digits : item.aggregation_decimal_digits, mode: savedRatios._usage_rounding_mode === "floor" || savedRatios._usage_rounding_mode === "ceil" ? savedRatios._usage_rounding_mode : "round" };
            calculateMonthAllocationUsage(String(savedRatios._source_usage), targetContracts.map((contract) => ({
              id: contract.lease_contract_unit_id,
              ratio: ratioForAllocationMode(savedRatios[contract.lease_contract_unit_id], mode),
            })), typeof savedRatios._usage_digits === "number" ? savedRatios._usage_digits : item.aggregation_decimal_digits, savedRatios._usage_rounding_mode === "floor" || savedRatios._usage_rounding_mode === "ceil" ? savedRatios._usage_rounding_mode : "round").forEach((row) => { calculatedUsages[`${row.id}|${item.asset_meter_sub_item_id}`] = row.usage; });
          }
        }
        setCalculatedAllocationCharges(calculated);
        setCalculatedAllocationUsages(calculatedUsages);
        setAllocationUsageSettings(usageSettings);
      });
    return () => { cancelled = true; };
  }, [assetId, billingMonth, subItems, contracts, contractPeriodStartDate, contractReferenceDate, monthlyFixedCharges, currentCalculationMeters, categorySettings, utilitySettings, surcharges, summarySurchargePrices, unitPriceCalculations]);
  useEffect(() => {
    setAllocationModalOpen(false);
    if (selectedSubItem?.calculation_mode !== "allocated_amount" || !supabase) { setAllocationDraft(null); return; }
    let cancelled = false;
    setAllocationDraft(null);
    void (async () => {
      const currentResult = await supabase.from("meter_reading_month_allocation")
        .select("billed_amount, amount_source, source_reference, allocation_ratios")
        .eq("asset_id", assetId).eq("billing_month", `${billingMonth}-01`)
        .eq("asset_meter_sub_item_id", selectedSubItem.asset_meter_sub_item_id).maybeSingle();
      if (currentResult.error) throw currentResult.error;
      const previousResult = currentResult.data ? null : await supabase.from("meter_reading_month_allocation")
        .select("allocation_ratios")
        .eq("asset_id", assetId)
        .eq("asset_meter_sub_item_id", selectedSubItem.asset_meter_sub_item_id)
        .lt("billing_month", `${billingMonth}-01`)
        .order("billing_month", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (previousResult?.error) throw previousResult.error;
      return { data: currentResult.data, carriedRatios: previousResult?.data?.allocation_ratios };
    })().then(({ data, carriedRatios }) => {
        if (cancelled) return;
        const savedRatios = (data?.allocation_ratios ?? carriedRatios ?? {}) as Record<string, unknown>;
        const savedMode = savedRatios._mode === "fraction" ? "fraction" : "multiplier";
        const ratiosOnly = data?.source_reference === allocationRatiosOnlyMarker;
        setAllocationDraft({ subItemId: selectedSubItem.asset_meter_sub_item_id, amount: data && !ratiosOnly ? String(data.billed_amount) : "", usage: savedRatios._source_usage == null ? "" : String(savedRatios._source_usage), allocateUsage: savedRatios._allocate_usage === true, usageDigits: typeof savedRatios._usage_digits === "number" && Number.isInteger(savedRatios._usage_digits) && savedRatios._usage_digits >= 0 && savedRatios._usage_digits <= 4 ? savedRatios._usage_digits : selectedSubItem.aggregation_decimal_digits, usageRoundingMode: savedRatios._usage_rounding_mode === "floor" || savedRatios._usage_rounding_mode === "ceil" ? savedRatios._usage_rounding_mode : "round", amountSource: data?.amount_source === "import" ? "import" : "manual", sourceReference: ratiosOnly ? null : data?.source_reference ?? null, deductionSubItemId: typeof savedRatios._deduct_sub_item_id === "string" ? savedRatios._deduct_sub_item_id : null, mode: savedMode, ratios: Object.fromEntries(Object.entries(savedRatios).filter(([id]) => !id.startsWith("_")).map(([id, value]) => [id, ratioForAllocationMode(value, savedMode)])) });
      }).catch((reason: Error) => { if (!cancelled) setError(reason.message); });
    return () => { cancelled = true; };
  }, [assetId, billingMonth, selectedSubItem?.asset_meter_sub_item_id, selectedSubItem?.calculation_mode]);
  const persistAllocationSourceAmount = async (
    draft: NonNullable<typeof allocationDraft>,
    item: MeterSubItem,
    reportInvalid = false,
  ) => {
    const amount = draft.amount.trim() ? evaluateAllocationAmountExpression(draft.amount) : null;
    if (draft.amount.trim() && amount == null) {
      if (reportInvalid) setError("按分元金額の数式を確認してください。");
      return;
    }
    if (draft.allocateUsage && draft.usage.trim() && evaluateAllocationAmountExpression(draft.usage) == null) {
      if (reportInvalid) setError("按分元使用量の数式を確認してください。");
      return;
    }
    const { error: saveError } = await supabase!.from("meter_reading_month_allocation").upsert({
      asset_id: assetId,
      billing_month: `${billingMonth}-01`,
      asset_meter_sub_item_id: item.asset_meter_sub_item_id,
      billed_amount: amount ?? 0,
      amount_source: "manual",
      source_reference: amount == null ? allocationRatiosOnlyMarker : null,
      allocation_ratios: {
        _mode: draft.mode,
        _deduct_sub_item_id: draft.deductionSubItemId,
        _allocate_usage: draft.allocateUsage,
        _source_usage: draft.usage.trim() ? evaluateAllocationAmountExpression(draft.usage) : null,
        _usage_digits: draft.usageDigits,
        _usage_rounding_mode: draft.usageRoundingMode,
        ...Object.fromEntries(allocationContracts.map((contract) => [
          contract.lease_contract_unit_id,
          draft.ratios[contract.lease_contract_unit_id] ?? ratioForAllocationMode(null, draft.mode),
        ])),
      },
    }, { onConflict: "asset_id,billing_month,asset_meter_sub_item_id" });
    if (saveError) { setError(`按分元金額を保存できませんでした: ${saveError.message}`); return; }
    setStatus((current) => current ?? "draft");
    setError("");
    setNotice(amount == null ? "按分元金額を未入力に戻しました。" : "按分元金額を保存しました。");
  };
  const updateAllocationSourceAmount = (raw: string) => {
    if (!allocationDraft || !selectedSubItem) return;
    const next = { ...allocationDraft, amount: raw.replace(/[,，]/g, ""), amountSource: "manual" as const, sourceReference: null };
    setAllocationDraft(next);
    const enteredAmount = evaluateAllocationAmountExpression(next.amount);
    if (enteredAmount != null) {
      try {
        const deduction = allocationDeductionAmount(allocationDeductionRows, next.deductionSubItemId, selectedSubItem.tax_mode);
        const allocation = calculateMonthAllocation(String(netAllocationSourceAmount(enteredAmount, deduction)), allocationContracts.map((contract) => ({ id: contract.lease_contract_unit_id, ratio: next.ratios[contract.lease_contract_unit_id] ?? ratioForAllocationMode(null, next.mode) })), selectedSubItem.tax_mode);
        setCalculatedAllocationCharges((current) => ({ ...Object.fromEntries(Object.entries(current).filter(([key]) => !key.endsWith(`|${selectedSubItem.asset_meter_sub_item_id}`))), ...Object.fromEntries(allocation.rows.map((row) => [`${row.id}|${selectedSubItem.asset_meter_sub_item_id}`, row.amount])) }));
      } catch { /* Keep the last valid preview while an expression is being typed. */ }
    } else if (!next.amount.trim()) {
      setCalculatedAllocationCharges((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !key.endsWith(`|${selectedSubItem.asset_meter_sub_item_id}`))));
    }
    if (allocationAmountTimer.current) clearTimeout(allocationAmountTimer.current);
    allocationAmountTimer.current = setTimeout(() => void persistAllocationSourceAmount(next, selectedSubItem), 500);
  };
  const updateAllocationSourceUsage = (raw: string) => {
    if (!allocationDraft || !selectedSubItem) return;
    const next = { ...allocationDraft, usage: raw.replace(/[,，]/g, "") };
    setAllocationDraft(next);
    try {
      const rows = next.allocateUsage && next.usage.trim() ? calculateMonthAllocationUsage(next.usage, allocationContracts.map((contract) => ({ id: contract.lease_contract_unit_id, ratio: next.ratios[contract.lease_contract_unit_id] ?? ratioForAllocationMode(null, next.mode) })), next.usageDigits, next.usageRoundingMode) : [];
      setCalculatedAllocationUsages((current) => ({ ...Object.fromEntries(Object.entries(current).filter(([key]) => !key.endsWith(`|${selectedSubItem.asset_meter_sub_item_id}`))), ...Object.fromEntries(rows.map((row) => [`${row.id}|${selectedSubItem.asset_meter_sub_item_id}`, row.usage])) }));
    } catch { /* Keep the last valid preview while an expression is being typed. */ }
    if (allocationAmountTimer.current) clearTimeout(allocationAmountTimer.current);
    allocationAmountTimer.current = setTimeout(() => void persistAllocationSourceAmount(next, selectedSubItem), 500);
  };
  const flushAllocationSourceAmount = () => {
    if (!allocationDraft || !selectedSubItem) return;
    if (allocationAmountTimer.current) clearTimeout(allocationAmountTimer.current);
    allocationAmountTimer.current = null;
    void persistAllocationSourceAmount(allocationDraft, selectedSubItem, true);
  };
  const saveAmountAllocation = async () => {
    if (!selectedSubItem || !allocationDraft || allocationDraft.subItemId !== selectedSubItem.asset_meter_sub_item_id) return;
    let allocation: ReturnType<typeof calculateMonthAllocation> | null = null;
    try {
      const targets = allocationContracts.map((contract) => ({
        id: contract.lease_contract_unit_id,
        ratio: allocationDraft.ratios[contract.lease_contract_unit_id] ?? ratioForAllocationMode(null, allocationDraft.mode),
      }));
      targets.forEach((target) => allocationRatioValue(target.ratio));
      if (allocationDraft.allocateUsage && allocationDraft.usage.trim()) calculateMonthAllocationUsage(allocationDraft.usage, targets, allocationDraft.usageDigits, allocationDraft.usageRoundingMode);
      if (allocationDraft.amount.trim()) {
        const billedAmount = evaluateAllocationAmountExpression(allocationDraft.amount);
        if (billedAmount == null) throw new Error("按分元金額の数式を確認してください。");
        const deduction = allocationDeductionAmount(allocationDeductionRows, allocationDraft.deductionSubItemId, selectedSubItem.tax_mode);
        allocation = calculateMonthAllocation(String(netAllocationSourceAmount(billedAmount, deduction)), targets, selectedSubItem.tax_mode);
      }
    } catch (reason) { setError((reason as Error).message); return; }
    setAllocationSaving(true); setError("");
    try {
      const enteredAmount = allocationDraft.amount.trim() ? evaluateAllocationAmountExpression(allocationDraft.amount) : null;
      const { error: saveError } = await supabase!.from("meter_reading_month_allocation").upsert({ asset_id: assetId, billing_month: `${billingMonth}-01`, asset_meter_sub_item_id: selectedSubItem.asset_meter_sub_item_id, billed_amount: enteredAmount ?? 0, amount_source: allocationDraft.amountSource, source_reference: enteredAmount == null ? allocationRatiosOnlyMarker : allocationDraft.sourceReference, allocation_ratios: { _mode: allocationDraft.mode, _deduct_sub_item_id: allocationDraft.deductionSubItemId, _allocate_usage: allocationDraft.allocateUsage, _source_usage: allocationDraft.usage.trim() ? evaluateAllocationAmountExpression(allocationDraft.usage) : null, _usage_digits: allocationDraft.usageDigits, _usage_rounding_mode: allocationDraft.usageRoundingMode, ...Object.fromEntries(allocationContracts.map((contract) => [contract.lease_contract_unit_id, allocationDraft.ratios[contract.lease_contract_unit_id] ?? ratioForAllocationMode(null, allocationDraft.mode)])) } }, { onConflict: "asset_id,billing_month,asset_meter_sub_item_id" });
      if (saveError) throw saveError;
      setCalculatedAllocationCharges((current) => ({
        ...Object.fromEntries(Object.entries(current).filter(([key]) => !key.endsWith(`|${selectedSubItem.asset_meter_sub_item_id}`))),
        ...(allocation ? Object.fromEntries(allocation.rows.map((row) => [`${row.id}|${selectedSubItem.asset_meter_sub_item_id}`, row.amount])) : {}),
      }));
      setCalculatedAllocationUsages((current) => ({
        ...Object.fromEntries(Object.entries(current).filter(([key]) => !key.endsWith(`|${selectedSubItem.asset_meter_sub_item_id}`))),
        ...(allocationDraft.allocateUsage && allocationDraft.usage.trim() ? Object.fromEntries(calculateMonthAllocationUsage(allocationDraft.usage, allocationContracts.map((contract) => ({ id: contract.lease_contract_unit_id, ratio: allocationDraft.ratios[contract.lease_contract_unit_id] ?? ratioForAllocationMode(null, allocationDraft.mode) })), allocationDraft.usageDigits, allocationDraft.usageRoundingMode).map((row) => [`${row.id}|${selectedSubItem.asset_meter_sub_item_id}`, row.usage])) : {}),
      }));
      setAllocationUsageSettings((current) => ({ ...current, [selectedSubItem.asset_meter_sub_item_id]: { digits: allocationDraft.usageDigits, mode: allocationDraft.usageRoundingMode } }));
      if (allocationAmountTimer.current) clearTimeout(allocationAmountTimer.current);
      setAllocationModalOpen(false); setStatus((current) => current ?? "draft"); setNotice("乗率を保存しました。按分額は按分元金額から自動計算されます。");
    } catch (reason) { setError((reason as Error).message); }
    finally { setAllocationSaving(false); }
  };
  const allocationDeductionCandidates = categorySubItems.filter((item) =>
    item.asset_meter_sub_item_id !== selectedSubItem?.asset_meter_sub_item_id && item.calculation_mode !== "allocated_amount",
  );
  const allocationDeductionRows = buildConfirmedMeterAmounts({
    contracts: periodContracts,
    meters: currentCalculationMeters,
    categorySettings,
    utilitySettings,
    subItems,
    surcharges,
    surchargePrices: summarySurchargePrices,
    unitPriceCalculations,
    billingLineItems: [],
    monthlyFixedCharges: Object.fromEntries(Object.entries(monthlyFixedCharges).filter(([key]) =>
      !subItems.some((item) => item.calculation_mode === "allocated_amount" && key.endsWith(`|${item.asset_meter_sub_item_id}`)),
    )),
    annualFixedMonths,
    billingMonth,
  });
  const selectedAllocationDeductionAmount = selectedSubItem && allocationDraft
    ? allocationDeductionAmount(allocationDeductionRows, allocationDraft.deductionSubItemId, selectedSubItem.tax_mode)
    : 0;
  const allocationPreview = (() => {
    if (!selectedSubItem || !allocationDraft || allocationDraft.subItemId !== selectedSubItem.asset_meter_sub_item_id) return null;
    try {
      const billedAmount = evaluateAllocationAmountExpression(allocationDraft.amount);
      if (billedAmount == null) return null;
      return calculateMonthAllocation(String(netAllocationSourceAmount(billedAmount, selectedAllocationDeductionAmount)), allocationContracts.map((contract) => ({
      id: contract.lease_contract_unit_id,
      ratio: allocationDraft.ratios[contract.lease_contract_unit_id] ?? ratioForAllocationMode(null, allocationDraft.mode),
      })), selectedSubItem.tax_mode);
    } catch { return null; }
  })();
  const allocationUsagePreview = (() => {
    if (!selectedSubItem || !allocationDraft?.allocateUsage || !allocationDraft.usage.trim()) return null;
    try { return calculateMonthAllocationUsage(allocationDraft.usage, allocationContracts.map((contract) => ({ id: contract.lease_contract_unit_id, ratio: allocationDraft.ratios[contract.lease_contract_unit_id] ?? ratioForAllocationMode(null, allocationDraft.mode) })), allocationDraft.usageDigits, allocationDraft.usageRoundingMode); }
    catch { return null; }
  })();
  const displayedAllocationUsages = selectedSubItem?.calculation_mode === "allocated_amount"
    ? { ...Object.fromEntries(Object.entries(calculatedAllocationUsages).filter(([key]) => !key.endsWith(`|${selectedSubItem.asset_meter_sub_item_id}`))), ...(allocationUsagePreview ? Object.fromEntries(allocationUsagePreview.map((row) => [`${row.id}|${selectedSubItem.asset_meter_sub_item_id}`, row.usage])) : {}) }
    : calculatedAllocationUsages;
  const effectiveMonthlyFixedCharges = {
    ...Object.fromEntries(Object.entries(monthlyFixedCharges).filter(([key]) =>
      !subItems.some((item) => item.calculation_mode === "allocated_amount" && key.endsWith(`|${item.asset_meter_sub_item_id}`)),
    )),
    ...calculatedAllocationCharges,
  };
  const billableMonthlyFixedCharges = Object.fromEntries(Object.entries(effectiveMonthlyFixedCharges).filter(([key]) => {
    const annualItem = subItems.find((item) => item.calculation_mode === "annual_fixed" && key.endsWith(`|${item.asset_meter_sub_item_id}`));
    return !annualItem || annualFixedChargeActive(billingMonth, annualFixedMonths[key]);
  }));
  const displayedMonthlyFixedCharges = selectedSubItem?.calculation_mode === "allocated_amount"
    ? {
        ...Object.fromEntries(Object.entries(effectiveMonthlyFixedCharges).filter(([key]) => !key.endsWith(`|${selectedSubItem.asset_meter_sub_item_id}`))),
        ...(allocationPreview ? Object.fromEntries(allocationPreview.rows.map((row) => [`${row.id}|${selectedSubItem.asset_meter_sub_item_id}`, row.amount])) : {}),
      }
    : effectiveMonthlyFixedCharges;
  const previewAllocationAmount = (ratio: MonthAllocationRatio) => {
    if (!allocationPreview) return "—";
    try { return formatYen(Math.ceil(allocationPreview.billedAmount * allocationRatioValue(ratio) / (selectedSubItem?.tax_mode === "inclusive" ? 1.1 : 1))); }
    catch { return "—"; }
  };
  const selectedUtilitySetting = selectedSubItem
    ? utilitySettings.find((setting) => setting.category === selectedSubItem.category)
    : undefined;
  const selectedMonthlyServiceMonths = selectedSubItem && selectedUtilitySetting?.billing_frequency !== "monthly" && selectedSubItem.invoice_display_unit === "monthly_lines"
    ? billingServiceMonths(billingMonth, selectedSubItem.monthly_period_start_offset)
    : null;
  const selectedUnitPriceTaxMode: TaxMode = selectedSubItem
    ? readingSubItemContracts.some((contract) => usesVariablePrice(contract, selectedSubItem) && meterTermFor(contract, selectedSubItem)?.tax_mode === "inclusive")
      ? "inclusive"
      : selectedUtilitySetting?.price_scope === "category"
      ? selectedUtilitySetting.default_tax_mode
      : readingSubItemContracts.flatMap((contract) => contract.prices.filter(
          (price) => price.asset_billing_line_item_id === selectedSubItem.asset_billing_line_item_id,
        ))[0]?.tax_mode ?? selectedSubItem.tax_mode
    : "exclusive";
  const selectedTableTaxMode: TaxMode = selectedSubItem && readingSubItemContracts.some((contract) => {
    if (usesVariablePrice(contract, selectedSubItem)) return false;
    const itemPrice = contract.prices.find((price) => price.asset_billing_line_item_id === selectedSubItem.asset_billing_line_item_id);
    const categoryPrice = contract.categoryPrices.find((price) => price.category === selectedSubItem.category);
    const fixedTaxMode = meterTermFor(contract, selectedSubItem)?.tax_mode
      ?? itemPrice?.tax_mode
      ?? categoryPrice?.tax_mode
      ?? (selectedUtilitySetting?.price_scope === "category" ? selectedUtilitySetting.default_tax_mode : selectedSubItem.tax_mode);
    return fixedTaxMode === "inclusive";
  }) ? "inclusive" : "exclusive";
  const displayedCategoryUnitIds = new Set(readingSubItemContracts.map((contract) => contract.unit?.unit_id).filter(Boolean));
  const occupiedUnitIds = new Set(periodContracts.map((contract) => contract.unit?.unit_id).filter(Boolean));
  const displayedReadingMeters = selectedSubItem
    ? displayMeterRows.filter(
        (meter) => {
          const unitIds = meter.assignments.map((assignment) => assignment.unit_id);
          return meter.subItem.asset_meter_sub_item_id === selectedSubItem.asset_meter_sub_item_id &&
            (!meterTagFilters.length || meterTagFilters.includes(meter.tag?.asset_meter_tag_id ?? "__untagged__") || meterViewMode === "reference" && (isAllocationDisplayParent(meter) || meter.is_allocation_source || isCombinedAllocationSource(meter, displayMeterRows))) &&
            (Boolean(meter.specialCalculation) || meter.is_rate_source || meter.is_allocation_source || unitIds.some((unitId) => !occupiedUnitIds.has(unitId) || displayedCategoryUnitIds.has(unitId)));
        },
      )
    : [];
  const hasUntaggedSelectedMeters = Boolean(selectedSubItem && displayMeterRows.some((meter) =>
    meter.subItem.asset_meter_sub_item_id === selectedSubItem.asset_meter_sub_item_id && !meter.tag));
  useEffect(() => {
    if (!hasUntaggedSelectedMeters) setMeterTagFilters((current) => current.filter((tagId) => tagId !== "__untagged__"));
  }, [hasUntaggedSelectedMeters]);
  const rolloverCandidates = displayedReadingMeters.flatMap((meter) => {
    const raw = values[meter.asset_meter_id];
    const current = Number(raw);
    const previous = Number(meter.entry?.previous_reading);
    if (
      effectiveInputMode(meter) !== "reading" ||
      raw?.trim() === "" ||
      !Number.isFinite(current) ||
      !Number.isFinite(previous) ||
      current >= previous ||
      rolloverValues[meter.asset_meter_id] ||
      !validatedLowReadings.has(meter.asset_meter_id)
    ) return [];
    const rollover = rolloverValueForMeter(meter, previous, current);
    const normalizedPrevious = previous % rollover;
    const usage = current >= normalizedPrevious
      ? current - normalizedPrevious
      : rollover - normalizedPrevious + current;
    return [{ meter, previous, normalizedPrevious, current, rollover, usage }];
  });
  const selectCategory = (category: UtilityCategory) => {
    if (!billableThisMonth(category)) return;
    setMainTab(category);
    setMeterSettingsItemId(null);
    const setting = categorySettings.find((row) => row.category === category);
    const firstSubItem = subItems.find(
      (item) => item.category === category && !item.is_monthly_fixed && (item.sub_item_kind !== "basic" || setting?.is_basic_billable),
    ) ?? subItems.find((item) => item.category === category && item.is_monthly_fixed);
    const firstSurcharge = category === "electric"
      ? surcharges.find((item) => item.category === category && item.is_billable)
      : undefined;
    setSelectedItemId(firstSubItem?.asset_meter_sub_item_id ?? firstSurcharge?.asset_meter_surcharge_id ?? "");
  };
  const selectBillingItem = (itemId: string) => {
    setSelectedItemId(itemId);
    setMeterSettingsItemId(null);
  };
  const moveBillingMonth = (offset: number) => {
    const [year, month] = billingMonth.split("-").map(Number);
    const next = new Date(Date.UTC(year, month - 1 + offset, 1));
    setBillingMonth(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, "0")}`);
  };
  const utilityClass = activeCategory ? `utility-${activeCategory}` : "";
  const selectedAssetName = assets.find((row) => row.asset_id === assetId)?.asset_name ?? "";
  const hotelAllocationBuilding = /神戸.*ツイン|ツイン.*神戸/.test(selectedAssetName) ? "kobe" as const
    : /福島/.test(selectedAssetName) ? "fukushima" as const
    : /リバーサイド|大阪RH/.test(selectedAssetName) ? "osaka" as const : null;
  useEffect(() => {
    setRolloverConfirmationOpen(false);
  }, [assetId, billingMonth, selectedItemId]);
  useEffect(() => {
    if (!activeCategory || meterSettingsItemId) return;
    const selectableIds = [
      ...categoryTabItems.map((item) => item.asset_meter_sub_item_id),
      ...categorySurcharges
        .filter((item) => item.is_billable)
        .map((item) => item.asset_meter_surcharge_id),
    ];
    const switchSubItem = (event: globalThis.KeyboardEvent) => {
      if (document.querySelector('.calculator-modal-backdrop, .rollover-modal-backdrop')) return;
      if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey || selectableIds.length < 2) return;
      event.preventDefault();
      const currentIndex = Math.max(0, selectableIds.indexOf(selectedItemId));
      const direction = event.shiftKey ? -1 : 1;
      const nextIndex = (currentIndex + direction + selectableIds.length) % selectableIds.length;
      selectBillingItem(selectableIds[nextIndex]);
    };
    window.addEventListener("keydown", switchSubItem);
    return () => window.removeEventListener("keydown", switchSubItem);
  }, [activeCategory, meterSettingsItemId, selectedItemId, categoryTabItems, categorySurcharges]);

  useEffect(() => {
    if (mainTab === "buildingSettings" || meterSettingsItemId) return;
    let shiftOnly = false;
    const availableCategories = categories.filter((category) => {
      const setting = categorySettings.find((row) => row.category === category);
      if (!setting?.is_billable || !isUtilityBillingMonth(utilitySettings.find((row) => row.category === category), billingMonth)) return false;
      const hasSubItem = subItems.some(
        (item) => item.category === category && (item.sub_item_kind !== "basic" || setting.is_basic_billable),
      );
      const hasSurcharge = category === "electric" && surcharges.some((item) => item.category === category && item.is_billable);
      return hasSubItem || hasSurcharge;
    });
    const availableViews: MainTab[] = ["summary", ...availableCategories];
    const trackShift = (event: globalThis.KeyboardEvent) => {
      if (document.querySelector('.calculator-modal-backdrop, .rollover-modal-backdrop')) { shiftOnly = false; return; }
      if (event.key === "Shift" && !event.repeat) shiftOnly = true;
      else if (event.shiftKey) shiftOnly = false;
    };
    const switchCategory = (event: globalThis.KeyboardEvent) => {
      if (document.querySelector('.calculator-modal-backdrop, .rollover-modal-backdrop')) { shiftOnly = false; return; }
      if (event.key !== "Shift" || !shiftOnly || availableViews.length < 2) return;
      const currentIndex = Math.max(0, availableViews.indexOf(mainTab));
      setMainTab(availableViews[(currentIndex + 1) % availableViews.length]);
      setMeterSettingsItemId(null);
      shiftOnly = false;
    };
    window.addEventListener("keydown", trackShift);
    window.addEventListener("keyup", switchCategory);
    return () => {
      window.removeEventListener("keydown", trackShift);
      window.removeEventListener("keyup", switchCategory);
    };
  }, [mainTab, meterSettingsItemId, categorySettings, utilitySettings, billingMonth, subItems, surcharges]);

  useEffect(() => {
    if (activeCategory && !billableThisMonth(activeCategory)) {
      setMainTab("summary");
      setSelectedItemId("");
    }
  }, [activeCategory, billingMonth, categorySettings, utilitySettings]);

  // 集計と増額分の表示は同じ確定明細を参照する。各画面で別々に作り直さない。
  const sharedDraftWarnings: string[] = [];
  let sharedConfirmedSections: ReturnType<typeof buildMeterAmountSections> | null = null;
  let sharedConfirmedError: Error | null = null;
  if (!loading && (mainTab === 'summary' || selectedSurcharge)) {
    try {
      sharedConfirmedSections = buildMeterAmountSections({
        contracts: periodContracts,
        meters: currentCalculationMeters,
        categorySettings, utilitySettings, subItems, surcharges,
        surchargePrices: summarySurchargePrices, unitPriceCalculations,
        billingLineItems: [], monthlyFixedCharges: billableMonthlyFixedCharges,
        allocatedUsages: displayedAllocationUsages, allocatedUsageSettings: allocationUsageSettings,
        annualFixedMonths, billingMonth, chargePeriods: allChargePeriods,
        draftWarnings: sharedDraftWarnings,
      }, tenantAdvances, nextSummarySurchargePrices);
    } catch (reason) {
      sharedConfirmedError = reason instanceof Error ? reason : new Error(String(reason));
    }
  }

  return (
    <div className={`workspace-shell ${utilityClass} ${sidebarPinned ? "sidebar-pinned" : "sidebar-unpinned"}`}>
      <aside className="building-sidebar">
        <div className="sidebar-brand">
          <span>K</span>
          <div>
            <strong>KANAMETER</strong>
            <small>METER READING</small>
          </div>
          <button
            type="button"
            className={`sidebar-pin ${sidebarPinned ? "active" : ""}`}
            aria-label={sidebarPinned ? "サイドバーのピン留めを解除" : "サイドバーをピン留め"}
            title={sidebarPinned ? "ピン留めを解除" : "ピン留めする"}
            onClick={() => {
              const next = !sidebarPinned;
              setSidebarPinned(next);
              localStorage.setItem("kanameter-sidebar-pinned", String(next));
            }}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24">
              <path d="M14.5 3.5 20.5 9.5 17.7 10.4 14.1 14 14.5 18.5 12.8 20.2 9.7 15.2 5.8 11.3.5 8.2 2.2 6.5 6.7 6.9 10.3 3.3Z" />
            </svg>
          </button>
        </div>
        <p className="sidebar-heading">メニュー</p>
        <nav className="workspace-navigation" aria-label="画面メニュー">
          <button
            type="button"
            className={`sidebar-main-link ${mainTab === "summary" ? "active" : ""}`}
            onClick={() => setMainTab("summary")}
          >
            集計
          </button>
          {categories.map((category) => {
            const categoryAvailable = billableThisMonth(category);
            const basicEnabled = categorySettings.find((setting) => setting.category === category)?.is_basic_billable ?? false;
            const items = subItems.filter((item) => item.category === category && !item.is_monthly_fixed && (item.sub_item_kind !== "basic" || basicEnabled));
            const hasMonthlyFixedItems = subItems.some((item) => item.category === category && item.is_monthly_fixed);
            const categorySurchargeItems = category === "electric"
              ? surcharges.filter((item) => item.category === category && item.is_billable)
              : [];
            if (!billable(category) || (!items.length && !hasMonthlyFixedItems && !categorySurchargeItems.length)) return null;
            return (
              <div className={`sidebar-category utility-${category}`} key={category}>
                <button
                  type="button"
                  className={`sidebar-category-button ${mainTab === category ? "active" : ""}`}
                  disabled={!categoryAvailable}
                  onClick={() => {
                    selectCategory(category);
                  }}
                >
                  <span aria-hidden="true" />
                  {labels[category]}
                </button>
                <div className="sidebar-subitems">
                  {items.map((item) => (
                    <button
                      key={item.asset_meter_sub_item_id}
                      type="button"
                      className={mainTab === category && selectedItemId === item.asset_meter_sub_item_id ? "active" : ""}
                      disabled={!categoryAvailable}
                      onClick={() => {
                        setMainTab(category);
                        selectBillingItem(item.asset_meter_sub_item_id);
                      }}
                    >
                      {item.sub_item_name}
                    </button>
                  ))}
                  {categorySurchargeItems.map((item) => (
                    <button
                      key={item.asset_meter_surcharge_id}
                      type="button"
                      className={mainTab === category && selectedItemId === item.asset_meter_surcharge_id ? "active" : ""}
                      disabled={!categoryAvailable}
                      onClick={() => {
                        setMainTab(category);
                        selectBillingItem(item.asset_meter_surcharge_id);
                      }}
                    >
                      {displaySurchargeName(item.surcharge_name)}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <button type="button" className={`sidebar-main-link ${mainTab === "hotelAllocation" ? "active" : ""}`} onClick={() => setMainTab("hotelAllocation")}>公共料金按分</button>
          <div className="sidebar-user">
            <strong>{profile.employee?.employee_name ?? profile.email}</strong>
            <button type="button" onClick={() => void onSignOut()}>
              ログアウト
            </button>
          </div>
        </div>
      </aside>
      <main className="workspace-main">
        {mainTab !== "hotelAllocation" && <header className="workspace-top">
          <div className="workspace-selectors">
            <label className="building-picker">
              ビル
              <select value={assetId} onChange={(event) => setAssetId(event.target.value)}>
                {assets.map((asset) => (
                  <option key={asset.asset_id} value={asset.asset_id}>
                    {asset.asset_code} / {asset.short_name || asset.asset_name}
                  </option>
                ))}
              </select>
            </label>
            {!meterSettingsItemId && <label className="month-picker">
              請求月
              <span className="month-control">
                <button type="button" className="month-arrow" aria-label="前月へ" onClick={() => moveBillingMonth(-1)}>◀</button>
                <input
                  type="month"
                  value={billingMonth}
                  onChange={(event) => setBillingMonth(event.target.value)}
                />
                <button type="button" className="month-arrow" aria-label="翌月へ" onClick={() => moveBillingMonth(1)}>▶</button>
              </span>
            </label>}
            {!meterSettingsItemId && categories.some((category) => billableThisMonth(category)) && <div className="meter-date-pickers">
              <label className="meter-date-picker">
                {additionalMeterDateSettings.length ? `1. ${standardMeterDateSetting?.setting_name || "標準"}` : "検針日"}
                <input type="date" value={meterDates.electric} disabled={status === "confirmed"} onChange={(event) => {
                  const next = event.target.value;
                  setMeterDates({ electric: next, water: next, gas: next });
                  void saveSharedMeterReadingDate(supabase!, assetId, billingMonth, next)
                    .then(() => setStatus((current) => current ?? "draft"))
                    .catch((reason: Error) => setError(reason.message));
                }} />
              </label>
              {additionalMeterDateSettings.map((setting) => <label className="meter-date-picker" key={setting.asset_meter_date_setting_id}>
                {setting.date_number}. {setting.setting_name}
                <input type="date" value={additionalMeterDates[setting.asset_meter_date_setting_id] ?? ""} disabled={status === "confirmed"} onChange={(event) => {
                  const next = event.target.value;
                  setAdditionalMeterDates((current) => ({ ...current, [setting.asset_meter_date_setting_id]: next }));
                  setAdditionalMeterDatesByMonth((current) => ({
                    ...current,
                    [billingMonth]: { ...(current[billingMonth] ?? {}), [setting.asset_meter_date_setting_id]: next },
                  }));
                  void saveAdditionalMeterReadingDate(supabase!, assetId, billingMonth, setting.asset_meter_date_setting_id, next)
                    .then(() => setStatus((current) => current ?? "draft"))
                    .catch((reason: Error) => setError(reason.message));
                }} />
              </label>)}
            </div>}
          </div>
          <div className="confirm-area">
            {hotelAllocationBuilding && <button type="button" className="hotel-allocation-open-metering" onClick={() => { setMainTab("hotelAllocation"); setMeterSettingsItemId(null); }}>按分画面へ移動</button>}
            <span className={`month-status ${status ?? "empty"}`}>
              {turnoverDemo ? "ローカル検証（DB保存なし）" : status === "confirmed"
                ? "KANAME連携済み"
                : status === "draft"
                  ? "保存済み・未確定"
                  : "未入力"}
            </span>
            {!turnoverDemo && <button
              type="button"
              className={status === "confirmed" ? "secondary compact" : "primary compact"}
              disabled={confirming}
              onClick={() => void (status === "confirmed" ? releaseConfirmation() : confirm())}
            >
              {confirming
                ? status === "confirmed" ? "解除中…" : "確定中…"
                : status === "confirmed"
                  ? "確定を解除"
                  : "確定"}
            </button>}
          </div>
        </header>}
        {error && <div className="alert workspace-alert">{error}</div>}
        {notice && (
          <div className="success-notice workspace-alert">{notice}</div>
        )}
        {mainTab !== "hotelAllocation" && <div className="workspace-view-tabs" aria-label="検針画面">
            <button type="button" className={mainTab === "summary" ? "active" : ""} onClick={() => { setMainTab("summary"); setMeterSettingsItemId(null); }}>集計</button>
            {categories.map((category) => (
              <button
                key={category}
                type="button"
                className={`utility-${category} ${activeCategory === category ? "active" : ""}`}
                disabled={!billableThisMonth(category)}
                onClick={() => selectCategory(category)}
              >
                {labels[category]}
              </button>
            ))}
          <button type="button" className={mainTab === "buildingSettings" ? "active" : ""} onClick={() => { setMainTab("buildingSettings"); setMeterSettingsItemId(null); }}>ビル設定</button>
        </div>}
        {loading ? (
          <div className="loading">共通DBから読み込んでいます…</div>
        ) : mainTab === "hotelAllocation" ? (
          <HotelUtilityAllocation assets={assets} initialMonth={billingMonth} initialBuilding={hotelAllocationBuilding ?? 'kobe'} initialUtility={hotelAllocationBuilding === 'osaka' ? activeCategory ?? 'electric' : activeCategory === 'water' && hotelAllocationBuilding === 'fukushima' ? 'water' : 'electric'} onMonthChange={setBillingMonth} onOpenMetering={(targetAssetId, targetMonth, category) => {
            setAssetId(targetAssetId);
            setBillingMonth(targetMonth);
            setMainTab(category);
            setMeterSettingsItemId(null);
            setSelectedItemId('');
          }} />
        ) : mainTab === "summary" ? sharedConfirmedError ? (
          <div className="alert warning" role="alert">集計を表示できませんでした: {sharedConfirmedError.message}</div>
        ) : (
          <SummaryErrorBoundary billingMonth={billingMonth}>
          <SummaryView
            amountSections={sharedConfirmedSections!}
            draftWarnings={sharedDraftWarnings}
            assetId={assetId}
            billingMonth={billingMonth}
            categorySettings={categorySettings}
            utilitySettings={utilitySettings}
            meters={withPreviousTenantAdvanceEnds(summaryMeters, contracts, tenantAdvances, billingMonth)}
            contracts={periodContracts}
            tenantAdvances={tenantAdvances}
            chargePeriods={allChargePeriods}
            subItems={subItems}
            surcharges={surcharges}
            surchargePrices={summarySurchargePrices}
            nextSurchargePrices={nextSummarySurchargePrices}
            unitPriceCalculations={unitPriceCalculations}
            // 基本料画面と同じ按分計算済みの税抜金額を集計にも渡す。
            // 保存済みの旧按分額を直接参照すると、税込6,612円などが再表示されてしまう。
            monthlyFixedCharges={billableMonthlyFixedCharges}
            allocatedUsages={displayedAllocationUsages}
            allocatedUsageSettings={allocationUsageSettings}
            columnStorageUserId={profile.user_id}
          />
          </SummaryErrorBoundary>
        ) : mainTab === "buildingSettings" ? (
          <BuildingSettingsView
            assetId={assetId}
            contracts={contracts}
            categorySettings={categorySettings}
            utilitySettings={utilitySettings}
            buildingMeterSetting={buildingMeterSetting}
            meterDateSettings={meterDateSettings}
            subItems={subItems}
            surcharges={surcharges}
            periodPatterns={periodPatterns}
            billingLineItems={billingLineItems}
            columnStorageUserId={profile.user_id}
            onSaved={(nextCategories, nextUtilitySettings, nextBuildingMeterSetting, nextSubItems, nextSurcharges) => {
              setCategorySettings(nextCategories);
              setUtilitySettings(nextUtilitySettings);
              setBuildingMeterSetting(nextBuildingMeterSetting);
              setSubItems(nextSubItems);
              setSurcharges(nextSurcharges);
            }}
            onMeterDateSettingsSaved={setMeterDateSettings}
            onNotice={setNotice}
            onError={setError}
          />
        ) : (
          <>
            <div className="sub-navigation">
              <div className="inspection-navigation">
                <div className="sub-tabs" aria-label="小分類">
                  {categoryTabItems.map((item) => (
                    <button
                      key={item.asset_meter_sub_item_id}
                      type="button"
                      className={selectedItemId === item.asset_meter_sub_item_id ? "active" : ""}
                      onClick={() => selectBillingItem(item.asset_meter_sub_item_id)}
                    >
                      {item.sub_item_name}
                    </button>
                  ))}
                  {categorySurcharges.filter((item) => item.is_billable).map((item) => (
                    <button
                      key={item.asset_meter_surcharge_id}
                      type="button"
                      className={selectedItemId === item.asset_meter_surcharge_id ? "active" : ""}
                      onClick={() => selectBillingItem(item.asset_meter_surcharge_id)}
                    >
                      {displaySurchargeName(item.surcharge_name)}
                    </button>
                  ))}
                </div>
                {(selectedSubItem || selectedSurcharge) && (
                  <div className="subitem-period-display">
                    <span>対象期間</span>
                    <strong>{selectedMonthlyServiceMonths
                      ? selectedMonthlyServiceMonths.map((month) => `${Number(month.slice(0, 4))}年${Number(month.slice(5, 7))}月分`).join("・")
                      : periodLabelFor(billingMonth, meterDate, activeDateCategory)}</strong>
                  </div>
                )}
                {selectedSubItem?.sub_item_kind === "custom" && !selectedSubItem.is_monthly_fixed && (
                  <div className="inspection-view-options">
                    <div className="meter-view-switch" role="group" aria-label="検針画面の表示方法">
                      <button type="button" className={meterViewMode === 'input' ? 'active' : ''} aria-pressed={meterViewMode === 'input'} onClick={() => setMeterViewMode('input')}>入力用</button>
                      <button type="button" className={meterViewMode === 'reference' ? 'active' : ''} aria-pressed={meterViewMode === 'reference'} onClick={() => setMeterViewMode('reference')}>参照用</button>
                    </div>
                    <div className="inspection-tag-filter"><span>タグ</span><details className="inspection-tag-menu"><summary>{meterTagFilters.length ? `${meterTagFilters.length}件選択` : "すべて"}</summary><div className="inspection-tag-options">
                      <label><input type="checkbox" checked={!meterTagFilters.length} onChange={() => setMeterTagFilters([])} />すべて</label>
                      {hasUntaggedSelectedMeters && <label><input type="checkbox" checked={meterTagFilters.includes("__untagged__")} onChange={(event) => setMeterTagFilters((current) => event.target.checked ? [...current, "__untagged__"] : current.filter((id) => id !== "__untagged__"))} />—</label>}
                      {meterTags.filter((tag) => tag.asset_meter_sub_item_id === selectedSubItem.asset_meter_sub_item_id).map((tag) => <label key={tag.asset_meter_tag_id}><input type="checkbox" checked={meterTagFilters.includes(tag.asset_meter_tag_id)} onChange={(event) => setMeterTagFilters((current) => event.target.checked ? [...current, tag.asset_meter_tag_id] : current.filter((id) => id !== tag.asset_meter_tag_id))} />{tag.tag_name}</label>)}
                    </div></details></div>
                    {selectedSubItem.amount_calculation_scope === "unit" && <label className="checkbox-label usage-only-toggle"><input type="checkbox" checked={usageOnly} onChange={(event) => setUsageOnly(event.target.checked)} />使用量だけを表示</label>}
                  </div>
                )}
                {rolloverCandidates.length > 0 && (
                  <div className="header-rollover-alert">
                    <span>当月値が前月値を下回っているメーターがあります。</span>
                    <button type="button" disabled={status === "confirmed"} onClick={() => setRolloverConfirmationOpen(true)}>一周として処理</button>
                  </div>
                )}
              </div>
              {selectedSubItem?.sub_item_kind === "custom" && (
                <div className="sub-navigation-actions">
                  {selectedSubItem.calculation_mode === "allocated_amount" && <><label className="allocation-source-amount">按分元金額（{selectedSubItem.tax_mode === "inclusive" ? "税込" : "税抜"}）<input type="text" inputMode="decimal" value={formatAllocationAmountInput(allocationDraft?.amount ?? "")} disabled={!allocationDraft || status === "confirmed"} placeholder="例：100,000＋25,000" onChange={(event) => updateAllocationSourceAmount(event.target.value)} onBlur={flushAllocationSourceAmount} onKeyDown={(event) => { if (event.key !== "Enter") return; event.preventDefault(); const amount = evaluateAllocationAmountExpression(allocationDraft?.amount ?? ""); if (amount == null) { setError("按分元金額の数式を確認してください。"); return; } updateAllocationSourceAmount(String(amount)); event.currentTarget.blur(); }} /></label>{allocationDraft?.allocateUsage && <label className="allocation-source-amount">按分元使用量（{categorySettings.find((row) => row.category === selectedSubItem.category)?.usage_unit ?? "使用量"}）<input type="text" inputMode="decimal" value={formatAllocationAmountInput(allocationDraft.usage)} disabled={status === "confirmed"} placeholder="例：10,000" onChange={(event) => updateAllocationSourceUsage(event.target.value)} onBlur={flushAllocationSourceAmount} /></label>}<button type="button" className="unit-price-calculator-link" disabled={!allocationDraft} onClick={() => setAllocationModalOpen(true)}>按分額計算</button></>}
                  {!meterSettingsItemId && !selectedSubItem.is_monthly_fixed && hasVariablePriceContract && (
                    <button type="button" className="unit-price-calculator-link" onClick={() => setUnitPriceCalculatorOpen(true)}>
                      単価計算
                    </button>
                  )}
                  {!meterSettingsItemId && <SpecialCalculations key={`${assetId}-${selectedSubItem.asset_meter_sub_item_id}-${billingMonth}`} assetId={assetId} subItemId={selectedSubItem.asset_meter_sub_item_id} month={billingMonth} settings={false} confirmed={status === 'confirmed'} onNotice={setNotice} onSaved={refreshMeterData} />}
                  {selectedSubItem.is_monthly_fixed && selectedSubItem.calculation_mode !== "allocated_amount" && <button type="button" className="meter-settings-link" onClick={() => window.dispatchEvent(new Event("kanameter:open-fixed-charge-settings"))}>定額設定</button>}
                  {!selectedSubItem.is_monthly_fixed && <button
                    type="button"
                    className="meter-settings-link"
                    onClick={() => setMeterSettingsItemId((current) => current ? null : selectedSubItem.asset_meter_sub_item_id)}
                  >
                    {meterSettingsItemId ? "検針画面へ戻る" : "メーター設定"}
                  </button>}
                </div>
              )}
              {selectedSubItem?.sub_item_kind === "basic" && groupedFixedItems.some((item) => item.calculation_mode === "fixed" || item.calculation_mode === "annual_fixed") && <div className="sub-navigation-actions"><button type="button" className="meter-settings-link" onClick={() => window.dispatchEvent(new Event("kanameter:open-fixed-charge-settings"))}>定額設定</button></div>}
            </div>
            {meterSettingsItemId && selectedSubItem ? (
              <SettingsView
                assetId={assetId}
                subItems={[selectedSubItem]}
                billingLineItems={billingLineItems}
                meters={managedMeters.filter((meter) => meter.subItem.asset_meter_sub_item_id === meterSettingsItemId)}
                tags={meterTags}
                units={units}
                contracts={contracts}
                billingMonth={billingMonth}
                lockedSubItemId={meterSettingsItemId}
                specialCalculationControls={<SpecialCalculations assetId={assetId} subItemId={selectedSubItem.asset_meter_sub_item_id} month={billingMonth} settings confirmed={status === 'confirmed'} fukushimaUtility={/福島/.test(selectedAssetName) && (selectedSubItem.category === 'electric' || selectedSubItem.category === 'water') ? selectedSubItem.category : undefined} onNotice={setNotice} onSaved={refreshMeterData} />}
                onChanged={refreshMeterData}
                onSubItemSettingsChanged={(updated) => {
                  setSubItems((current) => current.map((item) => item.asset_meter_sub_item_id === updated.asset_meter_sub_item_id ? updated : item));
                }}
                onNotice={setNotice}
                onError={setError}
              />
            ) : (
            <section
              className={`workspace-body ${selectedSurcharge ? "with-evidence" : ""}`}
            >
              {selectedSurcharge ? sharedConfirmedError ? (
                <div className="alert warning" role="alert">増額分を表示できませんでした: {sharedConfirmedError.message}</div>
              ) : (
                <SurchargeWorkspace
                  confirmedSurchargeSections={sharedConfirmedSections!}
                  key={`${assetId}-${billingMonth}-${selectedSurcharge.asset_meter_surcharge_id}`}
                  surcharge={selectedSurcharge}
                  assetId={assetId}
                  hotelBuilding={hotelAllocationBuilding}
                  billingMonth={billingMonth}
                  unit={categorySettings.find((row) => row.category === activeCategory)?.usage_unit ?? ""}
                  // 増額分は請求フラグとは別に対象・除外を確認する画面なので、
                  // 請求対象外のテナントも検針期間内であれば一覧に残す。
                  contracts={periodContracts}
                  meters={withPreviousTenantAdvanceEnds(meters, contracts, tenantAdvances, billingMonth)}
                  tenantAdvances={tenantAdvances}
                  chargePeriods={allChargePeriods}
                  subItems={categorySubItems}
                  categorySettings={categorySettings}
                  utilitySettings={utilitySettings}
                  unitPriceCalculations={unitPriceCalculations}
                  monthlyFixedCharges={billableMonthlyFixedCharges}
                  allocatedUsages={displayedAllocationUsages}
                  allocatedUsageSettings={allocationUsageSettings}
                  annualFixedMonths={annualFixedMonths}
                  onPriceChange={(price) => setSummarySurchargePrices((current) => current[selectedSurcharge.asset_meter_surcharge_id] === price
                    ? current : { ...current, [selectedSurcharge.asset_meter_surcharge_id]: price })}
                  onSettingsSaved={(settings) => {
                    setSurcharges((current) => current.map((item) => item.asset_meter_surcharge_id === selectedSurcharge.asset_meter_surcharge_id
                      ? { ...item, ...settings }
                      : item));
                  }}
                />
              ) : <div className="workspace-table-card">
                {selectedSubItem?.sub_item_kind === "basic" || selectedSubItem?.is_monthly_fixed ? (
                  <BasicChargeTable
                    contracts={billableCategoryContracts}
                    billingMonth={billingMonth}
                    tenantAdvances={tenantAdvances}
                    chargePeriods={allChargePeriods}
                    category={mainTab as UtilityCategory}
                    showBasicCharge={categoryBasicEnabled}
                    basicSubItemId={categorySubItems.find((item) => item.sub_item_kind === "basic")?.asset_meter_sub_item_id ?? null}
                    monthlyFixedItems={selectedSubItem.calculation_mode === "allocated_amount" ? [selectedSubItem] : groupedFixedItems}
                    focusSubItemId={selectedSubItem.sub_item_kind === "basic" || selectedSubItem.calculation_mode === "allocated_amount" ? null : selectedSubItem.asset_meter_sub_item_id}
                    focusMode={selectedSubItem.sub_item_kind === "basic" ? "basic" : selectedSubItem.calculation_mode === "allocated_amount" ? "all" : "fixed"}
                    monthlyFixedCharges={displayedMonthlyFixedCharges}
                    displayedFixedCharges={billableMonthlyFixedCharges}
                    allocatedUsages={displayedAllocationUsages}
                    showAllocatedUsage={allocationDraft?.allocateUsage ?? false}
                    allocatedUsageDigits={allocationDraft?.usageDigits ?? selectedSubItem.aggregation_decimal_digits}
                    annualFixedMonths={annualFixedMonths}
                    confirmed={status === "confirmed"}
                    onMonthlyFixedChange={(contractId, tenantId, leaseContractUnitId, subItemId, amount, annualBillingMonth) => {
                      const key = `${leaseContractUnitId}|${subItemId}`;
                      const previousAmount = monthlyFixedCharges[key];
                      const previousAnnualMonth = annualFixedMonths[key];
                      setMonthlyFixedCharges((current) => ({ ...current, [key]: amount }));
                      setAnnualFixedMonths((current) => annualBillingMonth == null ? Object.fromEntries(Object.entries(current).filter(([monthKey]) => monthKey !== key)) : { ...current, [key]: annualBillingMonth });
                      void saveMonthlyFixedCharge(supabase!, assetId, billingMonth, contractId, tenantId, leaseContractUnitId, subItemId, amount, annualBillingMonth)
                        .then((savedContractId) => {
                          setContracts((current) => current.map((row) => row.contract?.tenant_id === tenantId && !row.meterBilling.length
                            ? { ...row, meterBilling: [{ meter_reading_contract_id: savedContractId, row_no: 1, invoice_number: 1, electric_billable: true, water_billable: true, gas_billable: true, electric_sum_mode: "aggregate", water_sum_mode: "aggregate", gas_sum_mode: "aggregate", amount_rounding_mode: "floor", split_label: null, split_items: ["rent", "common", "storage", "variable"], surcharge_excluded: false, units: [], billingUnits: [], items: [] }] }
                            : row));
                          setStatus((current) => current ?? "draft");
                          setNotice(amount === 0 ? "定額設定を削除しました。" : annualBillingMonth == null ? "月額定額を保存しました。" : "毎年定額と請求月を保存しました。");
                        })
                        .catch((reason: Error) => {
                          setMonthlyFixedCharges((current) => previousAmount == null ? Object.fromEntries(Object.entries(current).filter(([currentKey]) => currentKey !== key)) : { ...current, [key]: previousAmount });
                          setAnnualFixedMonths((current) => previousAnnualMonth == null ? Object.fromEntries(Object.entries(current).filter(([currentKey]) => currentKey !== key)) : { ...current, [key]: previousAnnualMonth });
                          setError(reason.message);
                        });
                    }}
                  />
                ) : selectedSubItem && selectedUtilitySetting?.billing_frequency !== "monthly" && selectedSubItem.invoice_display_unit === "monthly_lines" ? (
                  <MonthlyMeterReadingTable
                    viewMode={meterViewMode}
                    assetId={assetId}
                    billingMonth={billingMonth}
                    startOffset={selectedSubItem.monthly_period_start_offset}
                    meters={displayedReadingMeters}
                    contracts={readingSubItemContracts}
                    category={mainTab as UtilityCategory}
                    lineItemId={selectedSubItem.asset_billing_line_item_id}
                    unitPriceOverride={calculatedUnitPrices[selectedSubItem.asset_meter_sub_item_id]}
                    defaultUnitPrice={selectedUtilitySetting?.price_scope === "category" ? selectedUtilitySetting.default_unit_price : selectedSubItem.default_unit_price}
                    defaultPriceMode={selectedSubItem.price_mode}
                    variablePriceForUnpricedOnly={selectedSubItem.variable_price_for_unpriced_only ?? false}
                    taxMode={selectedTableTaxMode}
                    amountCalculationScope={selectedSubItem.amount_calculation_scope}
                    invoiceByMeterTag={selectedSubItem.invoice_by_meter_tag}
                    taxRoundingMode={selectedSubItem.tax_rounding_mode}
                    columnStorageUserId={profile.user_id}
                    confirmed={status === "confirmed"}
                    onSaved={refreshMeterData}
                    onStatusChanged={() => setStatus((current) => current ?? "draft")}
                    onError={setError}
                  />
                ) : selectedSubItem ? (<>
                  <CustomItemTable
                    viewMode={meterViewMode}
                    tagFilter={meterTagFilters.length > 0}
                    selectedTagIds={meterTagFilters}
                    billingMonth={billingMonth}
                    meters={displayedReadingMeters}
                    contracts={readingSubItemContracts}
                    turnoverContracts={turnoverDemoContracts}
                    turnoverPeriod={{ start: contractPeriodStartDate, end: contractReferenceDate }}
                    category={mainTab as UtilityCategory}
                    billingFrequency={selectedUtilitySetting?.billing_frequency ?? "monthly"}
                    lineItemId={selectedSubItem.asset_billing_line_item_id}
                    unitPriceOverride={calculatedUnitPrices[selectedSubItem.asset_meter_sub_item_id]}
                    defaultUnitPrice={selectedUtilitySetting?.price_scope === "category"
                      ? selectedUtilitySetting.default_unit_price
                      : selectedSubItem.default_unit_price}
                    defaultPriceMode={selectedSubItem.price_mode}
                    variablePriceForUnpricedOnly={selectedSubItem.variable_price_for_unpriced_only ?? false}
                    taxMode={selectedTableTaxMode}
                    amountCalculationScope={selectedSubItem.amount_calculation_scope}
                    invoiceByMeterTag={selectedSubItem.invoice_by_meter_tag}
                    taxRoundingMode={selectedSubItem.tax_rounding_mode}
                    values={displayValues}
                    exchangeReadingDrafts={exchangeReadingDrafts}
                    advancedTenantIds={new Set(tenantAdvances.filter((row) => row.billingMonth === billingMonth).map((row) => row.tenantId))}
                    saveStates={saveStates}
                    confirmed={status === "confirmed"}
                    turnoverDemo={turnoverDemo}
                    usageHistory={usageHistory}
                    rolloverValues={rolloverValues}
                    columnStorageUserId={profile.user_id}
                    usageOnly={usageOnly && selectedSubItem.amount_calculation_scope === "unit"}
                    onChange={(meter, value) => {
                      if (meter.exchangePart?.side === "new" && meter.turnoverPart?.boundary) { const { originalMeterId, boundary } = meter.turnoverPart; setTurnoverDrafts((current) => ({ ...current, [originalMeterId]: { ...current[originalMeterId], [boundary]: value } })); return; }
                      if (meter.exchangePart) { const { originalMeterId, side } = meter.exchangePart; setExchangeReadingDrafts((current) => ({ ...current, [originalMeterId]: { ...current[originalMeterId], [side === "old" ? "removed" : "current"]: value } })); return; }
                      if (!meter.turnoverPart) { queueSave(meter, value); return; }
                      const { originalMeterId, boundary } = meter.turnoverPart;
                      setTurnoverDrafts((current) => ({ ...current, [originalMeterId]: { ...current[originalMeterId], [boundary ?? "final"]: value } }));
                    }}
                    onBlur={(meter) => {
                      if (meter.exchangePart?.side === "new" && meter.turnoverPart?.boundary) {
                        const { originalMeterId, boundary } = meter.turnoverPart;
                        const value = turnoverDrafts[originalMeterId]?.[boundary];
                        if (value != null && value.trim() !== "") void saveTurnoverMeterBreak(supabase!, assetId, billingMonth, originalMeterId, boundary, effectiveInputMode(meter), Number(value))
                          .then(refreshMeterData).catch((reason: Error) => setError(reason.message));
                        return;
                      }
                      if (meter.exchangePart) {
                        const original = meters.find((row) => row.asset_meter_id === meter.exchangePart!.originalMeterId);
                        if (!original) return;
                        const draft = exchangeReadingDrafts[original.asset_meter_id] ?? {};
                        const numberOrNull = (raw: string | undefined, fallback: number | null | undefined) => raw === undefined ? fallback ?? null : raw.trim() === "" ? null : Number(raw);
                        if (effectiveInputMode(original) === "usage") {
                          const oldStored = original.turnoverBreaks?.find((row) => row.date === meter.exchangePart!.date)?.usage ?? null;
                          const newStored = original.entry?.usage_amount == null || oldStored == null ? null : Number(original.entry.usage_amount) - Number(oldStored);
                          const oldUsage = numberOrNull(draft.removed, oldStored);
                          const newUsage = numberOrNull(draft.current, newStored);
                          void (async () => {
                            if (oldUsage != null) await saveTurnoverMeterBreak(supabase!, assetId, billingMonth, original.asset_meter_id, meter.exchangePart!.date, "usage", oldUsage);
                            if (newUsage != null) await saveMeterReading(supabase!, assetId, billingMonth, original.asset_meter_id, (oldUsage ?? 0) + newUsage);
                            await refreshMeterData();
                          })().catch((reason: Error) => setError(reason.message));
                          return;
                        }
                        void saveExchangeReadings(supabase!, assetId, billingMonth, original.asset_meter_id,
                          original.entry?.previous_reading ?? null,
                          numberOrNull(draft.removed, original.entry?.exchange_removed_reading),
                          numberOrNull(draft.installed, original.entry?.exchange_installed_reading),
                          numberOrNull(draft.current, original.entry?.current_reading),
                        ).then(refreshMeterData).catch((reason: Error) => setError(reason.message));
                        return;
                      }
                      if (!meter.turnoverPart) { validateReadingAfterInput(meter); return; }
                      if (turnoverDemo) return;
                      const { originalMeterId, boundary } = meter.turnoverPart;
                      const original = meters.find((row) => row.asset_meter_id === originalMeterId);
                      if (!original) return;
                      const mode = effectiveInputMode(original);
                      const value = turnoverDrafts[originalMeterId]?.[boundary ?? "final"];
                      if (value == null || value.trim() === "") return;
                      try {
                        if (!Number.isFinite(Number(value)) || Number(value) < 0) throw new Error("中間検針値・使用量は0以上で入力してください。");
                        void (async () => {
                          try {
                            if (boundary) {
                              await saveTurnoverMeterBreak(supabase!, assetId, billingMonth, originalMeterId, boundary, mode, Number(value));
                            } else {
                              const dates = turnoverDatesForMeter(original, turnoverDemoContracts, turnoverPeriod);
                              const breakValues = dates.map((date) => {
                                const saved = original.turnoverBreaks?.find((row) => row.date === date);
                                const input = turnoverDrafts[originalMeterId]?.[date];
                                return { date, reading: mode === "reading" ? input == null ? saved?.reading ?? null : Number(input) : null,
                                  usage: mode === "usage" ? input == null ? saved?.usage ?? null : Number(input) : null };
                              });
                              if (mode === "usage" && breakValues.some((row) => row.usage == null)) {
                                throw new Error("各区間の使用量を入力してください。");
                              }
                              if (breakValues.every((row) => (mode === "reading" ? row.reading : row.usage) != null)) {
                                if (mode === "reading") {
                                  const period = effectiveMeterPeriod(original, turnoverPeriod);
                                  const exchange = (original.exchanges ?? []).find((row) => row.date > period.start && row.date <= period.end);
                                  const draft = exchangeReadingDrafts[originalMeterId] ?? {};
                                  const reading = (input: string | undefined, saved: number | null | undefined) =>
                                    input === undefined ? saved ?? null : input.trim() === "" ? null : Number(input);
                                  validateReadingBreaksAcrossExchange(period, original.entry?.previous_reading ?? null, Number(value), breakValues,
                                    exchange ? { date: exchange.date, removed: reading(draft.removed, original.entry?.exchange_removed_reading), installed: reading(draft.installed, original.entry?.exchange_installed_reading) } : null);
                                } else splitMeterReading(mode, effectiveMeterPeriod(original, turnoverPeriod), original.entry?.previous_reading ?? null, Number(value), breakValues);
                              }
                              for (const row of breakValues) {
                                const input = turnoverDrafts[originalMeterId]?.[row.date];
                                if (input != null && input.trim() !== "") {
                                  await saveTurnoverMeterBreak(supabase!, assetId, billingMonth, originalMeterId, row.date, mode, Number(input));
                                }
                              }
                              const total = mode === "reading" ? Number(value) : Number(value) + breakValues.reduce((sum, row) => sum + Number(row.usage ?? 0), 0);
                              const period = effectiveMeterPeriod(original, turnoverPeriod);
                              const exchange = mode === "reading" ? (original.exchanges ?? []).find((row) => row.date > period.start && row.date <= period.end) : null;
                              if (exchange) {
                                const draft = exchangeReadingDrafts[originalMeterId] ?? {};
                                const reading = (input: string | undefined, saved: number | null | undefined) =>
                                  input === undefined ? saved ?? null : input.trim() === "" ? null : Number(input);
                                await saveExchangeReadings(supabase!, assetId, billingMonth, originalMeterId,
                                  original.entry?.previous_reading ?? null,
                                  reading(draft.removed, original.entry?.exchange_removed_reading),
                                  reading(draft.installed, original.entry?.exchange_installed_reading), total);
                              } else await saveMeterReading(supabase!, assetId, billingMonth, originalMeterId, total);
                            }
                            await refreshMeterData();
                          } catch (reason) { setError((reason as Error).message); }
                        })();
                      } catch (reason) { setError((reason as Error).message); }
                    }}
                    onExchangeInstalledChange={(meter, value) => { const id = meter.exchangePart!.originalMeterId; setExchangeReadingDrafts((current) => ({ ...current, [id]: { ...current[id], installed: value } })); }}
                    onExchangeInstalledBlur={(meter) => {
                      const original = meters.find((row) => row.asset_meter_id === meter.exchangePart?.originalMeterId);
                      if (!original) return;
                      const draft = exchangeReadingDrafts[original.asset_meter_id] ?? {};
                      const numberOrNull = (raw: string | undefined, fallback: number | null | undefined) => raw === undefined ? fallback ?? null : raw.trim() === "" ? null : Number(raw);
                      void saveExchangeReadings(supabase!, assetId, billingMonth, original.asset_meter_id,
                        original.entry?.previous_reading ?? null,
                        numberOrNull(draft.removed, original.entry?.exchange_removed_reading),
                        numberOrNull(draft.installed, original.entry?.exchange_installed_reading),
                        numberOrNull(draft.current, original.entry?.current_reading),
                      ).then(refreshMeterData).catch((reason: Error) => setError(reason.message));
                    }}
                    onToggleTenantAdvance={requestTenantAdvance}
                  />
                  </>
                ) : (
                  <div className="empty-cell">小分類が設定されていません。</div>
                )}
              </div>}
            </section>
            )}
          </>
        )}
      </main>
      {advanceDialog && <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !advanceSaving && setAdvanceDialog(null)}>
        <section className="rollover-modal advance-settings-modal" role="dialog" aria-modal="true" aria-labelledby="advance-settings-title" onMouseDown={(event) => event.stopPropagation()}>
          <header><div><span>前倒し請求</span><h2 id="advance-settings-title">{advanceDialog.contract.contract?.tenant?.tenant_name}の前倒し設定</h2></div><button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={advanceSaving} onClick={() => setAdvanceDialog(null)}>×</button></header>
          <p>解約日までの公共料金を当月に前倒し請求します。増額分の扱いを選択してください。</p>
          <div className="advance-settings-form">
            <label>回収不足額の計算に含める月<select value={advanceDialog.recoveryInclusion} onChange={(event) => setAdvanceDialog((current) => current && { ...current, recoveryInclusion: event.target.value as TenantAdvanceBilling["recoveryInclusion"] })}><option value="current">当月</option><option value="next">次月</option><option value="none">含めない</option></select></label>
            <label>増額分単価の計算用使用量に含める月<select value={advanceDialog.surchargeInclusion} onChange={(event) => setAdvanceDialog((current) => current && { ...current, surchargeInclusion: event.target.value as TenantAdvanceBilling["surchargeInclusion"] })}><option value="current">当月</option><option value="next">次月</option><option value="none">含めない</option></select></label>
            <label>前倒し分の増額分請求<select value={advanceDialog.surchargePriceMode} onChange={(event) => setAdvanceDialog((current) => current && { ...current, surchargePriceMode: event.target.value as TenantAdvanceBilling["surchargePriceMode"] })}><option value="current">当月の増額分単価で計算</option><option value="next">次月の単価で計算（未設定なら0円）</option><option value="none">請求しない</option></select></label>
          </div>
          <footer><button type="button" className="primary" disabled={advanceSaving} onClick={() => { setAdvanceSaving(true); void toggleTenantAdvance(advanceDialog.contract, true, advanceDialog).finally(() => setAdvanceSaving(false)); }}>{advanceSaving ? "保存中…" : "前倒しを設定"}</button></footer>
        </section>
      </div>}
      {rolloverConfirmationOpen && rolloverCandidates.length > 0 && (
        <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => setRolloverConfirmationOpen(false)}>
          <section className="rollover-modal" role="dialog" aria-modal="true" aria-labelledby="rollover-modal-title" onMouseDown={(event) => event.stopPropagation()}>
            <header>
              <div>
                <span>検針値の確認</span>
                <h2 id="rollover-modal-title">一周として処理しますか？</h2>
              </div>
              <button type="button" className="rollover-modal-close" aria-label="閉じる" onClick={() => setRolloverConfirmationOpen(false)}>×</button>
            </header>
            <p>以下のメーターを一周として処理し、表示されている使用量で保存します。</p>
            <div className="rollover-confirmation-table-wrap">
              <table className="rollover-confirmation-table">
                <thead><tr><th>メーター番号</th><th>前月値</th><th>当月値</th><th>一周値</th><th>処理後の使用量</th></tr></thead>
                <tbody>
                  {rolloverCandidates.map(({ meter, previous, normalizedPrevious, current, rollover, usage }) => (
                    <tr key={meter.asset_meter_id}>
                      <td>{meter.meter_code}</td>
                      <td title={`保存値: ${formatUsage(previous, meterReadingDecimalDigits(meter))}`}>{formatUsage(normalizedPrevious, meterReadingDecimalDigits(meter))}</td>
                      <td>{formatUsage(current, meterReadingDecimalDigits(meter))}</td>
                      <td>{formatUsage(rollover, meterReadingDecimalDigits(meter))}</td>
                      <td><strong>{formatUsage(usage, meterReadingDecimalDigits(meter))}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <footer>
              <button type="button" className="primary" onClick={() => {
                rolloverCandidates.forEach(({ meter, rollover }) => setMeterRollover(meter, rollover));
                setRolloverConfirmationOpen(false);
              }}>一周として処理する</button>
            </footer>
          </section>
        </div>
      )}
      {unitPriceCalculatorOpen && selectedSubItem && !selectedSubItem.is_monthly_fixed && hasVariablePriceContract && (
        <VariableUnitPriceCalculator
          itemName={selectedSubItem.sub_item_name}
          category={selectedSubItem.category}
          taxMode={selectedUnitPriceTaxMode}
          priceMode={billableCategoryContracts.some((contract) => meterTermFor(contract, selectedSubItem)?.price_mode === "master_meter") || selectedSubItem.price_mode === "master_meter" ? "master_meter" : "amount"}
          initialCalculation={unitPriceCalculations[selectedSubItem.asset_meter_sub_item_id]}
          previousAdjustment={previousUnitPriceAdjustments[selectedSubItem.asset_meter_sub_item_id]}
          tariffDefinition={utilityTariff}
          billingMonth={billingMonth}
          rateSourceMeters={meters
            .filter((meter) => meter.is_rate_source && meter.subItem.asset_meter_sub_item_id === selectedSubItem.asset_meter_sub_item_id)
            .map((meter) => ({
              id: meter.asset_meter_id,
              label: meter.meter_code,
              usage: currentMeterUsage(meter, values, rolloverValues),
            }))}
          onSave={async (calculation) => {
            const saved = { ...calculation, asset_meter_sub_item_id: selectedSubItem.asset_meter_sub_item_id };
            await saveMeterUnitPriceCalculation(supabase!, assetId, billingMonth, saved);
            setUnitPriceCalculations((current) => ({ ...current, [selectedSubItem.asset_meter_sub_item_id]: saved }));
            setCalculatedUnitPrices((current) => ({ ...current, [selectedSubItem.asset_meter_sub_item_id]: Number(saved.unit_price) }));
            setNotice("単価計算を共通DBに保存しました。");
          }}
          onSaveTariff={async (name, taxRate, tiers) => {
            await saveNextUtilityTariffVersion(supabase!, assetId, billingMonth, name, taxRate, tiers);
            setNotice(`${billingMonth}請求分から適用する料金表を保存しました。`);
            setUtilityTariff(await loadUtilityTariff(supabase!, assetId, billingMonth));
          }}
          onClose={() => setUnitPriceCalculatorOpen(false)}
        />
      )}
      {allocationModalOpen && allocationDraft && selectedSubItem?.calculation_mode === "allocated_amount" && <div className="calculator-modal-backdrop" role="presentation" onMouseDown={() => setAllocationModalOpen(false)}>
        <section className="calculator-modal" role="dialog" aria-modal="true" aria-label="按分額計算" onMouseDown={(event) => event.stopPropagation()}>
          <header><h2>{selectedSubItem.sub_item_name}の按分額計算</h2><button type="button" className="calculator-modal-close" aria-label="閉じる" onClick={() => setAllocationModalOpen(false)}>×</button></header>
          <div className="allocation-source-breakdown">
            <p>請求額（{selectedSubItem.tax_mode === "inclusive" ? "税込" : "税抜"}）：{allocationDraft.amount.trim() ? formatYen(evaluateAllocationAmountExpression(allocationDraft.amount)) : "未入力"}</p>
            <label>控除する小分類
              <select value={allocationDraft.deductionSubItemId ?? ""} onChange={(event) => setAllocationDraft((current) => current && { ...current, deductionSubItemId: event.target.value || null })}>
                <option value="">控除なし</option>
                {allocationDeductionCandidates.map((item) => <option key={item.asset_meter_sub_item_id} value={item.asset_meter_sub_item_id}>{item.sub_item_name}</option>)}
              </select>
            </label>
            <p>控除額（{selectedSubItem.tax_mode === "inclusive" ? "税込換算" : "税抜"}）：{formatYen(selectedAllocationDeductionAmount)}</p>
            <p><strong>差引後の按分元金額：{allocationPreview ? formatYen(allocationPreview.billedAmount) : "未入力"}</strong></p>
          </div>
          <label className="allocation-global-mode">配賦方法 <select value={allocationDraft.mode} onChange={(event) => setAllocationDraft((current) => current && { ...current, mode: event.target.value as MonthAllocationMode, ratios: Object.fromEntries(Object.entries(current.ratios).map(([id, ratio]) => [id, ratioForAllocationMode(ratio, event.target.value as MonthAllocationMode)])) })}><option value="multiplier">乗率</option><option value="fraction">割合</option></select></label>
          <label className="allocation-global-mode"><input type="checkbox" checked={allocationDraft.allocateUsage} onChange={(event) => setAllocationDraft((current) => current && { ...current, allocateUsage: event.target.checked })} />使用量も按分して計算</label>
          {allocationDraft.allocateUsage && <label className="allocation-source-amount">按分元使用量（{categorySettings.find((row) => row.category === selectedSubItem.category)?.usage_unit ?? "使用量"}）<input type="text" inputMode="decimal" value={formatAllocationAmountInput(allocationDraft.usage)} placeholder="例：10,000" onChange={(event) => setAllocationDraft((current) => current && { ...current, usage: event.target.value.replace(/[,，]/g, "") })} /></label>}
          {allocationDraft.allocateUsage && <div className="calculator-rounding-settings"><label>使用量の小数桁数<select value={allocationDraft.usageDigits} onChange={(event) => setAllocationDraft((current) => current && { ...current, usageDigits: Number(event.target.value) })}>{[0, 1, 2, 3, 4].map((digits) => <option key={digits} value={digits}>小数第{digits}位まで</option>)}</select></label><label>端数処理<select value={allocationDraft.usageRoundingMode} onChange={(event) => setAllocationDraft((current) => current && { ...current, usageRoundingMode: event.target.value as "floor" | "round" | "ceil" })}><option value="ceil">切り上げ</option><option value="round">四捨五入</option><option value="floor">切り捨て</option></select></label></div>}
          <table className="workspace-data-table"><thead><tr><th>テナント・区画</th><th>{allocationDraft.mode === "fraction" ? "割合（分子／分母）" : "乗率"}</th>{allocationDraft.allocateUsage && <th>使用量</th>}<th>按分額</th></tr></thead><tbody>{allocationContracts.map((contract) => {
            const id = contract.lease_contract_unit_id;
            const ratio = allocationDraft.ratios[id] ?? ratioForAllocationMode(null, allocationDraft.mode);
            const update = (next: MonthAllocationRatio) => setAllocationDraft((current) => current && { ...current, ratios: { ...current.ratios, [id]: next } });
            return <tr key={id}><td>{contract.contract?.tenant?.tenant_name} / {contract.unit?.unit_name || contract.unit?.unit_code}</td><td>{ratio.mode === "multiplier" ? <input aria-label={`${contract.unit?.unit_name || contract.unit?.unit_code}の乗率`} type="number" min="0" step="any" value={ratio.value} onChange={(event) => update({ ...ratio, value: event.target.value })} /> : <span className="allocation-fraction"><input aria-label={`${contract.unit?.unit_name || contract.unit?.unit_code}の分子`} type="number" min="0" step="any" value={ratio.numerator} onChange={(event) => update({ ...ratio, numerator: event.target.value })} /> / <input aria-label={`${contract.unit?.unit_name || contract.unit?.unit_code}の分母`} type="number" min="0" step="any" value={ratio.denominator} onChange={(event) => update({ ...ratio, denominator: event.target.value })} /></span>}</td>{allocationDraft.allocateUsage && <td>{allocationUsagePreview ? formatUsage(allocationUsagePreview.find((row) => row.id === id)?.usage ?? 0, allocationDraft.usageDigits) : "—"}</td>}<td>{previewAllocationAmount(ratio)}</td></tr>;
          })}</tbody></table>
          <p>{selectedSubItem.tax_mode === "inclusive" ? "税込の按分元金額に乗率または割合を掛け、1.1で割り戻した税抜金額を1円未満切り上げで計算します。" : "乗率は「按分元金額 × 数値」、割合は「按分元金額 × 分子 ÷ 分母」で計算し、1円未満を切り上げます。"}合計に制限はありません。</p>
          <footer><button type="button" className="primary" disabled={allocationSaving || status === "confirmed"} onClick={() => void saveAmountAllocation()}>{allocationSaving ? "保存中…" : "乗率を保存"}</button></footer>
        </section>
      </div>}
    </div>
  );
}

function evaluateAdditionExpression(expression: string) {
  const normalized = expression.replace(/[,，]/g, "").trim();
  if (!normalized) return null;
  const terms = normalized.split(/[+＋]/).map((term) => term.trim());
  if (terms.some((term) => term === "" || !/^\d+(?:\.\d+)?$/.test(term))) return null;
  const total = terms.reduce((sum, term) => sum + Number(term), 0);
  return Number.isFinite(total) ? total : null;
}

function formatAdditionExpression(expression: string) {
  return expression.split(/([+＋])/).map((part) => {
    if (part === "+" || part === "＋") return part;
    const compact = part.replace(/[,，\s]/g, "");
    if (!/^\d+(?:\.\d*)?$/.test(compact)) return part;
    const [integer, decimal] = compact.split(".");
    const formattedInteger = Number(integer || 0).toLocaleString("ja-JP");
    return decimal === undefined ? formattedInteger : `${formattedInteger}.${decimal}`;
  }).join("");
}

function loadStoredSurchargeUnitPrice(assetId: string, billingMonth: string, surchargeId: string) {
  try {
    const stored = JSON.parse(
      localStorage.getItem(`kanameter-surcharge-evidence:${assetId}:${billingMonth}:${surchargeId}`) ?? "{}",
    ) as { unitPrice?: number };
    return stored.unitPrice == null || !Number.isFinite(Number(stored.unitPrice)) ? null : Math.max(0, Number(stored.unitPrice));
  } catch {
    return null;
  }
}

function VariableUnitPriceCalculator({
  itemName,
  category,
  taxMode,
  priceMode,
  initialCalculation,
  previousAdjustment,
  tariffDefinition,
  billingMonth,
  rateSourceMeters,
  onSave,
  onSaveTariff,
  onClose,
}: {
  itemName: string;
  category: UtilityCategory;
  taxMode: TaxMode;
  priceMode: "amount" | "master_meter";
  initialCalculation?: MeterUnitPriceCalculation;
  previousAdjustment?: UnitPriceAdjustment;
  tariffDefinition: UtilityTariffVersion | null;
  billingMonth: string;
  rateSourceMeters: Array<{ id: string; label: string; usage: number }>;
  onSave: (calculation: MeterUnitPriceCalculation) => Promise<void>;
  onSaveTariff: (name: string, taxRate: number, tiers: UtilityTariffTier[]) => Promise<void>;
  onClose: () => void;
}) {
  const [grossExpression, setGrossExpression] = useState(formatAdditionExpression(String(initialCalculation?.billed_inclusive ?? "")));
  const [basicChargeExpression, setBasicChargeExpression] = useState(formatAdditionExpression(String(initialCalculation?.billed_basic_charge ?? "")));
  const [taxExpression, setTaxExpression] = useState(formatAdditionExpression(String(initialCalculation?.billed_tax ?? "")));
  const [usageExpression, setUsageExpression] = useState(formatAdditionExpression(String(initialCalculation?.billed_usage ?? "")));
  const [adjustmentEnabled, setAdjustmentEnabled] = useState(initialCalculation?.unit_price_adjustment_enabled ?? previousAdjustment?.unit_price_adjustment_enabled ?? false);
  const [adjustmentFactorExpression, setAdjustmentFactorExpression] = useState(
    String(initialCalculation?.unit_price_adjustment_factor ?? previousAdjustment?.unit_price_adjustment_factor ?? 1),
  );
  const [rateSourceMeterId, setRateSourceMeterId] = useState(
    initialCalculation?.rate_source_meter_id && rateSourceMeters.some((meter) => meter.id === initialCalculation.rate_source_meter_id)
      ? initialCalculation.rate_source_meter_id
      : rateSourceMeters[0]?.id ?? "",
  );
  const [unitPriceDigits, setUnitPriceDigits] = useState(initialCalculation?.unit_price_rounding_digits ?? BILLING_UNIT_PRICE_DIGITS);
  const [unitPriceRoundingMode, setUnitPriceRoundingMode] = useState<"floor" | "round" | "ceil">(initialCalculation?.unit_price_rounding_mode ?? BILLING_AMOUNT_ROUNDING_MODE);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [editingTariff, setEditingTariff] = useState(false);
  const [tariffSaving, setTariffSaving] = useState(false);
  const databaseWaterTiers = tariffDefinition?.tiers.filter((tier) => tier.component === "water").map((tier) => ({ min: tier.min_usage, max: tier.max_usage ?? Number.POSITIVE_INFINITY, rate: tier.rate, deduction: tier.deduction }));
  const databaseSewerTiers = tariffDefinition?.tiers.filter((tier) => tier.component === "sewer").map((tier) => ({ min: tier.min_usage, max: tier.max_usage ?? Number.POSITIVE_INFINITY, rate: tier.rate, deduction: tier.deduction }));
  const waterTiers = databaseWaterTiers?.length ? databaseWaterTiers : osakaGeneralWaterTiers;
  const sewerTiers = databaseSewerTiers?.length ? databaseSewerTiers : osakaGeneralSewerTiers;
  const [draftTariffTiers, setDraftTariffTiers] = useState<UtilityTariffTier[]>(tariffDefinition?.tiers ?? []);
  const grossAmount = evaluateAdditionExpression(grossExpression);
  const basicChargeAmount = basicChargeExpression.trim() === "" ? 0 : evaluateAdditionExpression(basicChargeExpression);
  const automaticTaxAmount = taxMode === "inclusive" || grossAmount == null ? null : Math.floor(grossAmount * 10 / 110);
  const enteredTaxAmount = taxMode === "inclusive" ? null : evaluateAdditionExpression(taxExpression);
  const selectedRateSource = rateSourceMeters.find((meter) => meter.id === rateSourceMeterId);
  const tariff = priceMode === "master_meter" && selectedRateSource
    ? calculateOsakaGeneralWaterTariff(selectedRateSource.usage, waterTiers, sewerTiers, tariffDefinition?.tax_rate ?? 0.1)
    : null;
  const effectiveGrossAmount = priceMode === "master_meter" ? tariff?.totalGross ?? null : grossAmount;
  const taxAmount = priceMode === "master_meter" ? tariff?.tax ?? null : taxMode === "inclusive" ? null : enteredTaxAmount ?? automaticTaxAmount;
  const netAmount = (priceMode === "amount" && taxMode === "inclusive") || effectiveGrossAmount == null || taxAmount == null
    ? null : effectiveGrossAmount - taxAmount;
  const usage = priceMode === "master_meter" ? tariff?.billedUsage ?? null : evaluateAdditionExpression(usageExpression);
  const inclusiveAmountAfterBasic = priceMode === "amount" && effectiveGrossAmount != null && basicChargeAmount != null
    ? effectiveGrossAmount - basicChargeAmount : null;
  const calculationAmount = taxMode === "inclusive"
    ? priceMode === "amount" ? inclusiveAmountAfterBasic != null && inclusiveAmountAfterBasic >= 0 ? inclusiveAmountAfterBasic : null : effectiveGrossAmount
    : netAmount;
  const adjustmentFactor = evaluateAdditionExpression(adjustmentFactorExpression);
  const effectiveAdjustmentFactor = adjustmentEnabled ? adjustmentFactor : 1;
  const rawUnitPrice = calculationAmount != null && usage != null && usage !== 0
    && effectiveAdjustmentFactor != null && effectiveAdjustmentFactor > 0
    ? (calculationAmount / usage) * effectiveAdjustmentFactor
    : null;
  const calculatedInclusiveUnitPrice = taxMode === "inclusive" ? rawUnitPrice : null;
  const calculatedUnitPrice = rawUnitPrice == null
    ? null
    : roundToDigits(
        taxMode === "inclusive" ? rawUnitPrice / (1 + DEFAULT_CONSUMPTION_TAX_RATE) : rawUnitPrice,
        unitPriceDigits,
        unitPriceRoundingMode,
      );
  const billingCompanyLabel = category === "electric"
    ? "電力会社からの請求金額（税込）"
    : category === "gas"
      ? "ガス会社からの請求金額（税込）"
      : "水道局からの請求金額（税込）";

  const save = async () => {
    if (calculatedUnitPrice == null) {
      if (priceMode === "amount" && taxMode === "inclusive" && grossExpression.trim() !== "" &&
          (basicChargeAmount == null || (grossAmount != null && basicChargeAmount > grossAmount))) {
        setSaveError("税込基本料は0以上で、請求金額（税込）以下の金額を入力してください。");
        return;
      }
      onClose();
      return;
    }
    setSaving(true);
    setSaveError("");
    try {
      await onSave({
        asset_meter_sub_item_id: initialCalculation?.asset_meter_sub_item_id ?? "",
        // 税込契約は未丸めの税込単価を保持し、画面・請求計算で税抜へ割り戻す。
        // 税抜契約は指定の桁・端数処理後の単価を保持する。
        unit_price: taxMode === "inclusive" ? calculatedInclusiveUnitPrice : calculatedUnitPrice,
        billed_inclusive: effectiveGrossAmount,
        billed_basic_charge: priceMode === "amount" && taxMode === "inclusive" && basicChargeExpression.trim() ? basicChargeAmount : null,
        billed_tax: taxAmount,
        billed_exclusive: netAmount,
        billed_usage: usage,
        rate_source_meter_id: priceMode === "master_meter" ? rateSourceMeterId || null : null,
        tariff_code: priceMode === "master_meter" ? tariffDefinition?.utility_tariff_version_id ?? OSAKA_GENERAL_WATER_TARIFF_CODE : null,
        water_inclusive: priceMode === "master_meter" ? tariff?.waterGross ?? null : null,
        sewer_inclusive: priceMode === "master_meter" ? tariff?.sewerGross ?? null : null,
        unit_price_rounding_digits: unitPriceDigits,
        unit_price_rounding_mode: unitPriceRoundingMode,
        unit_price_adjustment_enabled: priceMode === "amount" && adjustmentEnabled,
        unit_price_adjustment_factor: priceMode === "amount" && adjustmentEnabled ? effectiveAdjustmentFactor ?? 1 : 1,
      });
      onClose();
    } catch (reason) {
      setSaveError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const beginTariffEdit = () => {
    setDraftTariffTiers(tariffDefinition?.tiers ?? [
      ...osakaGeneralWaterTiers.map((tier, index) => ({ component: "water" as const, min_usage: tier.min, max_usage: Number.isFinite(tier.max) ? tier.max : null, rate: tier.rate, deduction: tier.deduction, sort_order: index + 1 })),
      ...osakaGeneralSewerTiers.map((tier, index) => ({ component: "sewer" as const, min_usage: tier.min, max_usage: Number.isFinite(tier.max) ? tier.max : null, rate: tier.rate, deduction: tier.deduction, sort_order: index + 1 })),
    ]);
    setEditingTariff(true);
  };
  const saveTariff = async () => {
    setTariffSaving(true);
    setSaveError("");
    try {
      await onSaveTariff(tariffDefinition?.tariff_name ?? "大阪市・一般用・1か月", tariffDefinition?.tax_rate ?? 0.1, draftTariffTiers);
      setEditingTariff(false);
      onClose();
    } catch (reason) {
      setSaveError((reason as Error).message);
    } finally {
      setTariffSaving(false);
    }
  };

  const moveToNextInput = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    const inputs = Array.from(event.currentTarget.querySelectorAll("input"));
    const currentIndex = inputs.indexOf(event.target as HTMLInputElement);
    if (currentIndex < 0 || currentIndex >= inputs.length - 1) return;
    event.preventDefault();
    inputs[currentIndex + 1].focus();
  };

  return (
    <div className="calculator-modal-backdrop" role="presentation" onMouseDown={() => { if (!editingTariff) void save(); }}>
      <section className="calculator-modal" role="dialog" aria-modal="true" aria-labelledby="unit-price-calculator-title" onMouseDown={(event) => event.stopPropagation()}>
        <header>
          <div>
            <p className="eyebrow">UNIT PRICE</p>
            <h2 id="unit-price-calculator-title">{itemName}の単価計算</h2>
          </div>
          <button type="button" className="calculator-modal-close" aria-label="閉じる" onClick={() => { if (editingTariff) onClose(); else void save(); }}>×</button>
        </header>
        <div className="calculator-tax-mode">
          適用する税区分：<strong>{taxMode === "inclusive" ? "税込" : "税抜"}</strong>
        </div>
        {priceMode === "master_meter" ? (
          <div className="calculator-master-meter-fields">
            <div className="calculator-master-overview">
              <label>
                <span>大元メーター</span>
                <select value={rateSourceMeterId} onChange={(event) => setRateSourceMeterId(event.target.value)}>
                  {rateSourceMeters.length === 0 && <option value="">メーター設定で大元メーターを登録してください</option>}
                  {rateSourceMeters.map((meter) => <option key={meter.id} value={meter.id}>{meter.label}</option>)}
                </select>
              </label>
              <div className="calculator-result-field"><span>料金表</span><strong>{tariffDefinition?.tariff_name ?? "大阪市・一般用・1か月"}</strong></div>
            </div>
            <div className="calculator-result-field calculator-usage-field"><span>計算使用量</span><strong>{tariff ? `${tariff.billedUsage.toLocaleString("ja-JP")} m³` : "—"}</strong></div>
            <table className="calculator-amount-breakdown">
              <thead><tr><th>料金区分</th><th>税込</th><th>消費税</th><th>税抜</th></tr></thead>
              <tbody>
                <tr><th>上水道料金</th><td>{tariff ? formatYen(tariff.waterGross) : "—"}</td><td>{tariff ? formatYen(tariff.waterGross - tariff.waterNet) : "—"}</td><td>{tariff ? formatYen(tariff.waterNet) : "—"}</td></tr>
                <tr><th>下水道料金</th><td>{tariff ? formatYen(tariff.sewerGross) : "—"}</td><td>{tariff ? formatYen(tariff.sewerGross - tariff.sewerNet) : "—"}</td><td>{tariff ? formatYen(tariff.sewerNet) : "—"}</td></tr>
                <tr className="total"><th>合計料金</th><td>{tariff ? formatYen(tariff.totalGross) : "—"}</td><td>{tariff ? formatYen(tariff.tax) : "—"}</td><td>{tariff ? formatYen(tariff.totalNet) : "—"}</td></tr>
              </tbody>
            </table>
            <details className="tariff-details">
              <summary>段階料金表と計算方法を確認</summary>
              <div className="tariff-details-header">
                <p>使用量は小数点以下を切り捨てます。該当段階の「単価 × 使用量 − 控除額」で税抜額を求め、上水道・下水道をそれぞれ{((tariffDefinition?.tax_rate ?? 0.1) * 100).toLocaleString("ja-JP")}%税込にして合算します。</p>
                {!editingTariff && <button type="button" onClick={beginTariffEdit}>編集</button>}
              </div>
              <div className="tariff-tables">
                {editingTariff ? <>
                  <TariffEditorTable title="上水道料金" component="water" tiers={draftTariffTiers} onChange={setDraftTariffTiers} />
                  <TariffEditorTable title="下水道使用料" component="sewer" tiers={draftTariffTiers} onChange={setDraftTariffTiers} />
                </> : <>
                  <TariffTable title="上水道料金" tiers={waterTiers} />
                  <TariffTable title="下水道使用料" tiers={sewerTiers} />
                </>}
              </div>
              {editingTariff ? <div className="tariff-edit-actions">
                <span>{billingMonth}請求分から適用されます。</span>
                <button type="button" onClick={() => setEditingTariff(false)}>キャンセル</button>
              </div> : <small>適用期間：{tariffDefinition?.effective_from ?? "2019-11-01"} ～ {tariffDefinition?.effective_to ?? "現在"}</small>}
            </details>
          </div>
        ) : <div className="calculator-fields" onKeyDown={moveToNextInput}>
          <label>
            <span>{billingCompanyLabel}</span>
            <input value={grossExpression} onChange={(event) => setGrossExpression(formatAdditionExpression(event.target.value))} inputMode="decimal" placeholder="例：100,000＋25,000" autoFocus />
          </label>
          {taxMode === "inclusive" && <label>
            <span>差し引く基本料（税込）</span>
            <input value={basicChargeExpression} onChange={(event) => setBasicChargeExpression(formatAdditionExpression(event.target.value))} inputMode="decimal" placeholder="基本料がなければ空欄" />
          </label>}
          {taxMode === "exclusive" && <>
            <label>
              <span>消費税額</span>
              <input value={taxExpression || (automaticTaxAmount?.toLocaleString("ja-JP") ?? "")} onChange={(event) => setTaxExpression(formatAdditionExpression(event.target.value))} inputMode="decimal" placeholder="未入力時は自動計算" />
            </label>
            <div className="calculator-result-field">
              <span>請求金額（税抜）</span>
              <strong>{netAmount == null ? "—" : formatYen(netAmount)}</strong>
            </div>
          </>}
          <label>
            <span>使用量</span>
            <input value={usageExpression} onChange={(event) => setUsageExpression(formatAdditionExpression(event.target.value))} inputMode="decimal" placeholder="例：27,235" />
          </label>
          {taxMode === "inclusive" && <div className="calculator-result-field">
            <span>単価計算対象額（税込）</span>
            <strong>{calculationAmount == null ? "—" : formatYen(calculationAmount)}</strong>
          </div>}
          <div className="calculator-adjustment-field">
            <label className="calculator-adjustment-toggle">
              <input type="checkbox" checked={adjustmentEnabled} onChange={(event) => setAdjustmentEnabled(event.target.checked)} />
              <span>金額補正</span>
            </label>
            {adjustmentEnabled && <label>
              <span>補正係数</span>
              <input value={adjustmentFactorExpression} onChange={(event) => setAdjustmentFactorExpression(event.target.value)} inputMode="decimal" placeholder="例：1.2" />
              <small>{taxMode === "inclusive" ? "（税込請求金額 − 基本料）÷ 使用量 × 補正係数" : "請求金額 ÷ 使用量 × 補正係数"}で単価を計算します。</small>
            </label>}
          </div>
        </div>}
        <div className="calculator-unit-price-result">
          <div className="calculator-rounding-settings">
            <label>単価の小数桁数<select value={unitPriceDigits} onChange={(event) => setUnitPriceDigits(Number(event.target.value))}>{[0, 1, 2, 3, 4].map((digits) => <option key={digits} value={digits}>小数第{digits}位まで</option>)}</select></label>
            <label>端数処理<select value={unitPriceRoundingMode} onChange={(event) => setUnitPriceRoundingMode(event.target.value as "floor" | "round" | "ceil")}><option value="ceil">切り上げ</option><option value="round">四捨五入</option><option value="floor">切り捨て</option></select></label>
          </div>
          {taxMode === "inclusive" && <div className="calculator-price-output">
            <span>計算単価（税込・端数処理前）</span>
            <strong>{calculatedInclusiveUnitPrice == null ? "—" : `${calculatedInclusiveUnitPrice.toLocaleString("ja-JP", { minimumFractionDigits: 4, maximumFractionDigits: 4 })} 円`}</strong>
          </div>}
          <div className="calculator-price-output">
            <span>計算単価（税抜）</span>
            <strong>{calculatedUnitPrice == null ? "—" : `${calculatedUnitPrice.toLocaleString("ja-JP", { minimumFractionDigits: unitPriceDigits, maximumFractionDigits: unitPriceDigits })} 円`}</strong>
          </div>
          <small>{taxMode === "inclusive" ? "税込単価を1.1で割り戻した後、" : ""}小数第{unitPriceDigits + 1}位を{unitPriceRoundingMode === "ceil" ? "切り上げ" : unitPriceRoundingMode === "round" ? "四捨五入" : "切り捨て"}、小数第{unitPriceDigits}位までの税抜単価を使用します。</small>
        </div>
        {saveError && <p className="calculator-save-error">{saveError}</p>}
        {editingTariff && <footer>
          <button type="button" className="primary" disabled={tariffSaving} onClick={() => void saveTariff()}>{tariffSaving ? "保存中…" : "保存して閉じる"}</button>
        </footer>}
      </section>
    </div>
  );
}

function TariffTable({ title, tiers }: { title: string; tiers: OsakaWaterTariffTier[] }) {
  return (
    <table>
      <caption>{title}</caption>
      <thead><tr><th>使用量</th><th>単価</th><th>控除額</th></tr></thead>
      <tbody>{tiers.map((tier) => (
        <tr key={tier.min}>
          <td>{Number.isFinite(tier.max) ? `${tier.min}～${tier.max}m³` : `${tier.min.toLocaleString("ja-JP")}m³以上`}</td>
          <td>{tier.rate.toLocaleString("ja-JP")}円</td>
          <td>{tier.deduction < 0 ? `＋${Math.abs(tier.deduction).toLocaleString("ja-JP")}円` : `${tier.deduction.toLocaleString("ja-JP")}円`}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

function TariffEditorTable({ title, component, tiers, onChange }: {
  title: string;
  component: "water" | "sewer";
  tiers: UtilityTariffTier[];
  onChange: (tiers: UtilityTariffTier[]) => void;
}) {
  const rows = tiers.filter((tier) => tier.component === component).sort((left, right) => left.sort_order - right.sort_order);
  const update = (sortOrder: number, patch: Partial<UtilityTariffTier>) => onChange(tiers.map((tier) =>
    tier.component === component && tier.sort_order === sortOrder ? { ...tier, ...patch } : tier,
  ));
  return (
    <table className="tariff-editor-table">
      <caption>{title}</caption>
      <thead><tr><th>使用量</th><th>単価</th><th>控除額</th></tr></thead>
      <tbody>{rows.map((tier) => (
        <tr key={tier.sort_order}>
          <td>{tier.max_usage == null ? `${tier.min_usage.toLocaleString("ja-JP")}m³以上` : `${tier.min_usage}～${tier.max_usage}m³`}</td>
          <td><input type="number" min="0" step="0.01" value={tier.rate} onChange={(event) => update(tier.sort_order, { rate: Number(event.target.value) })} /></td>
          <td><input type="number" step="1" value={tier.deduction} onChange={(event) => update(tier.sort_order, { deduction: Number(event.target.value) })} /></td>
        </tr>
      ))}</tbody>
    </table>
  );
}

class SummaryErrorBoundary extends Component<{ billingMonth: string; children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) { return { error }; }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("集計画面の描画に失敗しました", error, info.componentStack);
  }

  componentDidUpdate(previous: Readonly<{ billingMonth: string; children: ReactNode }>) {
    if (previous.billingMonth !== this.props.billingMonth && this.state.error) this.setState({ error: null });
  }

  render() {
    return this.state.error
      ? <div className="alert warning" role="alert">集計を表示できませんでした: {this.state.error.message}</div>
      : this.props.children;
  }
}

function SummaryView({
  amountSections,
  draftWarnings,
  assetId,
  billingMonth,
  categorySettings,
  utilitySettings,
  contracts,
  tenantAdvances,
  chargePeriods,
  meters,
  subItems,
  surcharges,
  surchargePrices,
  nextSurchargePrices,
  unitPriceCalculations,
  monthlyFixedCharges,
  allocatedUsages,
  allocatedUsageSettings,
  columnStorageUserId,
}: {
  amountSections: ReturnType<typeof buildMeterAmountSections>;
  draftWarnings: string[];
  assetId: string;
  billingMonth: string;
  categorySettings: MeterCategorySetting[];
  utilitySettings: AssetUtilitySetting[];
  meters: MeterReadingRow[];
  contracts: ContractUnit[];
  tenantAdvances: TenantAdvanceBilling[];
  chargePeriods: Record<string, { start: string; end: string }>;
  subItems: MeterSubItem[];
  surcharges: MeterSurcharge[];
  surchargePrices: Record<string, number>;
  nextSurchargePrices: Record<string, number>;
  unitPriceCalculations: Record<string, MeterUnitPriceCalculation>;
  monthlyFixedCharges: Record<string, number>;
  allocatedUsages: Record<string, number>;
  allocatedUsageSettings: Record<string, { digits: number; mode: "floor" | "round" | "ceil" }>;
  columnStorageUserId: string;
}) {
  const categoryColumns = categories.map((category) => {
    const setting = categorySettings.find((row) => row.category === category);
    const basic = setting?.is_basic_billable ? subItems.find((item) => item.category === category && item.sub_item_kind === "basic") : undefined;
    const custom = subItems.filter((item) => item.category === category && item.sub_item_kind === "custom");
    const surcharge = category === "electric" ? surcharges.find((item) => item.category === category && item.is_billable) : undefined;
    const subItemCount = (basic ? 1 : 0) + custom.length;
    return { category, enabled: !!setting?.is_billable && isUtilityBillingMonth(utilitySettings.find((row) => row.category === category), billingMonth), basic, custom, surcharge, showTotal: subItemCount >= 2 };
  }).filter((group) => group.enabled);
  const summaryCategories = categoryColumns.map((group) => group.category);
  const eligibleContracts = contracts.filter((row) =>
    isUtilityChargeContract(row, monthlyFixedCharges, meters)
    && isContractAnyCategoryBillable(row, summaryCategories),
  );
  // 小分類画面・集計・増額分・請求連携が参照する共通の確定明細。
  // 集計画面ではここで確定した使用量・税抜金額を再計算せず、そのまま表示・加算する。
  const summaryRowsFor = (confirmedRows: ConfirmedMeterAmount[]) => {
    return confirmedTenantGroups(confirmedRows, eligibleContracts.map((contract) => contract.contract?.tenant_id)).map(({ tenantId, rows: billingRows }) => {
    const tenantContracts = eligibleContracts.filter((row) => row.contract?.tenant_id === tenantId);
    const groups = categoryColumns.map((group) => {
      const billableContracts = tenantContracts.filter((contract) => isContractCategoryBillable(contract, group.category));
      const enabled = billableContracts.length > 0;
      const basicRow = group.basic ? billingRows.find((row) => row.source_kind === "subItem" && row.source_id === group.basic?.asset_meter_sub_item_id) : undefined;
      const basicEnabled = !group.basic || Boolean(basicRow);
      const basicAmount = group.basic ? Number(basicRow?.amount ?? 0) : null;
      const custom = group.custom.map((item) => {
        const itemRows = billingRows.filter((candidate) => candidate.source_kind === "subItem" && candidate.source_id === item.asset_meter_sub_item_id);
        return {
          usage: itemRows.reduce((sum, row) => sum + Number(row.usage_amount ?? 0), 0),
          amount: itemRows.reduce((sum, row) => sum + Number(row.amount ?? 0), 0),
          enabled: itemRows.length > 0,
        };
      });
      const totalUsage = custom.reduce((sum, item) => sum + item.usage, 0);
      const surchargeAmount = group.surcharge
        ? billingRows.filter((row) => row.source_kind === 'surcharge' && row.source_id === group.surcharge?.asset_meter_surcharge_id)
          .reduce((sum, row) => sum + Number(row.amount ?? 0), 0)
        : null;
      const total = (basicAmount ?? 0) + custom.reduce((sum, item) => sum + item.amount, 0);
      return { enabled, basicEnabled, basicAmount, custom, surchargeAmount, totalUsage, total };
    });
    return {
      tenantId,
      tenantName: tenantContracts[0]?.contract?.tenant?.tenant_name ?? billingRows[0]?.tenant_name ?? '—',
      tenantContracts,
      floors: Array.from(new Set(tenantContracts.map((row) => formatFloor(row.unit?.floor_label)).filter((value) => value && value !== "—"))).join("・") || "—",
      groups,
      total: groups.reduce((sum, group) => sum + group.total + (group.surchargeAmount ?? 0), 0),
    };
    });
  };
  const summaryRows = summaryRowsFor(amountSections.regular);
  const advanceSummaryRows = summaryRowsFor(amountSections.advance);
  const summaryColumnGroups = [
    "summary-tenant",
    "summary-unit",
    ...categoryColumns.flatMap((group) => [
      ...(group.basic ? ["summary-amount"] : []),
      ...group.custom.flatMap((item) => item.is_monthly_fixed ? ["summary-amount"] : ["summary-usage", "summary-amount"]),
      ...(group.showTotal ? ["summary-usage", "summary-amount"] : []),
      ...(group.surcharge ? ["summary-amount"] : []),
    ]),
    "summary-amount",
  ];
  return (
    <section className="summary-view">
      {[...new Set(draftWarnings)].map((warning) => <p className="alert warning" key={warning}>{warning}</p>)}
      {([{ rows: summaryRows, key: "regular" }, ...(advanceSummaryRows.length ? [{ rows: advanceSummaryRows, key: "advance" }] : [])]).map(({ rows: sectionRows, key }) => <div key={key} className={key === "advance" ? "advance-summary-section" : undefined}>
      {key === "advance" && <h3>前倒し分</h3>}
      <div className="table-wrap summary-billing-table">
        <ResizableTable className="summary-table" storageKey="summary-billing" storageUserId={columnStorageUserId} columnGroups={summaryColumnGroups}>
          <thead>
            <tr>
              <ColumnHeader rowSpan={3} textAlign="tenant" columnGroup="summary-tenant">テナント名</ColumnHeader>
              <ColumnHeader rowSpan={3} columnGroup="summary-unit">階</ColumnHeader>
              {categoryColumns.flatMap((group) => {
                const mainColumns = (group.basic ? 1 : 0) + group.custom.reduce((sum, item) => sum + (item.is_monthly_fixed ? 1 : 2), 0) + (group.showTotal ? 2 : 0);
                return [
                  ...(mainColumns ? [<th className={`summary-category utility-${group.category}`} colSpan={mainColumns} key={group.category}>{labels[group.category]}</th>] : []),
                  ...(group.surcharge ? [<ColumnHeader rowSpan={3} textAlign="amount" columnGroup="summary-amount" className="summary-surcharge" key={`${group.category}-surcharge-top`}>電気代<br />増額分</ColumnHeader>] : []),
                ];
              })}
              <ColumnHeader rowSpan={3} textAlign="amount" columnGroup="summary-amount">合計請求額</ColumnHeader>
            </tr>
            <tr>{categoryColumns.flatMap((group) => [
              ...(group.basic ? [<ColumnHeader className={`summary-subhead utility-${group.category}`} rowSpan={2} textAlign="amount" columnGroup="summary-amount" key={`${group.category}-basic`}>基本料</ColumnHeader>] : []),
              ...group.custom.flatMap((item) => !group.showTotal
                ? item.is_monthly_fixed
                  ? [<ColumnHeader className={`summary-subhead utility-${group.category}`} rowSpan={2} textAlign="amount" columnGroup="summary-amount" key={`${item.asset_meter_sub_item_id}-amount-direct`}>{item.sub_item_name}</ColumnHeader>]
                  : [<ColumnHeader className={`summary-subhead utility-${group.category}`} rowSpan={2} columnGroup="summary-usage" key={`${item.asset_meter_sub_item_id}-usage-direct`}>使用量</ColumnHeader>, <ColumnHeader className={`summary-subhead utility-${group.category}`} rowSpan={2} textAlign="amount" columnGroup="summary-amount" key={`${item.asset_meter_sub_item_id}-amount-direct`}>金額</ColumnHeader>]
                : item.is_monthly_fixed
                  ? [<ColumnHeader className={`summary-subhead utility-${group.category}`} rowSpan={2} textAlign="amount" columnGroup="summary-amount" key={item.asset_meter_sub_item_id}>{item.sub_item_name}</ColumnHeader>]
                  : [<th className={`summary-subhead utility-${group.category}`} colSpan={2} key={item.asset_meter_sub_item_id}>{item.sub_item_name}</th>]),
              ...(group.showTotal ? [<th className={`summary-subhead utility-${group.category}`} colSpan={2} key={`${group.category}-total`}>{labels[group.category]}合計</th>] : []),
            ])}</tr>
            <tr>{categoryColumns.flatMap((group) => group.showTotal ? [
              ...group.custom.flatMap((item) => item.is_monthly_fixed
                ? []
                : [<ColumnHeader className={`summary-subhead utility-${group.category}`} columnGroup="summary-usage" key={`${item.asset_meter_sub_item_id}-usage`}>使用量</ColumnHeader>, <ColumnHeader className={`summary-subhead utility-${group.category}`} textAlign="amount" columnGroup="summary-amount" key={`${item.asset_meter_sub_item_id}-amount`}>金額</ColumnHeader>]),
              <ColumnHeader className={`summary-subhead utility-${group.category}`} columnGroup="summary-usage" key={`${group.category}-total-usage`}>使用量</ColumnHeader>,
              <ColumnHeader className={`summary-subhead utility-${group.category}`} textAlign="amount" columnGroup="summary-amount" key={`${group.category}-total-amount`}>金額</ColumnHeader>,
            ] : [])}</tr>
          </thead>
          <tbody>
            {sectionRows.map((row) => (
              <tr key={row.tenantId}>
                <td><TenantNameWithRounding name={row.tenantName} contracts={row.tenantContracts} /></td>
                <td className="summary-unit-cell">{row.floors}</td>
                {row.groups.flatMap((group, groupIndex) => [
                  ...(group.basicAmount != null ? [<td className={`numeric ${group.enabled && group.basicEnabled ? "" : "summary-disabled-cell"}`} key={`${groupIndex}-basic`}>{group.enabled && group.basicEnabled ? formatYen(group.basicAmount) : null}</td>] : []),
                  ...group.custom.flatMap((item, itemIndex) => categoryColumns[groupIndex].custom[itemIndex].is_monthly_fixed
                    ? [<td className={`numeric ${group.enabled && item.enabled ? "" : "summary-disabled-cell"}`} key={`${groupIndex}-${itemIndex}-amount`}>{group.enabled && item.enabled ? formatYen(item.amount) : null}</td>]
                    : [<td className={`numeric ${group.enabled && item.enabled ? "" : "summary-disabled-cell"}`} key={`${groupIndex}-${itemIndex}-usage`}>{group.enabled && item.enabled ? formatUsagePreservingFraction(item.usage, categoryColumns[groupIndex].custom[itemIndex].aggregation_decimal_digits) : null}</td>, <td className={`numeric ${group.enabled && item.enabled ? "" : "summary-disabled-cell"}`} key={`${groupIndex}-${itemIndex}-amount`}>{group.enabled && item.enabled ? formatYen(item.amount) : null}</td>]),
                  ...(categoryColumns[groupIndex].showTotal ? [
                    <td className={`numeric ${group.enabled ? "" : "summary-disabled-cell"}`} key={`${groupIndex}-total-usage`}>{group.enabled ? <strong>{formatUsagePreservingFraction(group.totalUsage, Math.max(0, ...categoryColumns[groupIndex].custom.map((item) => item.aggregation_decimal_digits)))}</strong> : null}</td>,
                    <td className={`numeric ${group.enabled ? "" : "summary-disabled-cell"}`} key={`${groupIndex}-total-amount`}>{group.enabled ? <strong>{formatYen(group.total)}</strong> : null}</td>,
                  ] : []),
                  ...(group.surchargeAmount != null ? [<td className={`numeric ${group.enabled ? "" : "summary-disabled-cell"}`} key={`${groupIndex}-surcharge`}>{group.enabled ? formatYen(group.surchargeAmount) : null}</td>] : []),
                ])}
                <td className="numeric"><strong>{formatYen(row.total)}</strong></td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={2}>合計</th>
              {categoryColumns.flatMap((group, groupIndex) => [
                ...(group.basic ? [<th className="numeric" key={`${group.category}-basic`}>{formatYen(sectionRows.reduce((sum, row) => sum + (row.groups[groupIndex].basicAmount ?? 0), 0))}</th>] : []),
                ...group.custom.flatMap((item, itemIndex) => item.is_monthly_fixed
                  ? [<th className="numeric" key={`${item.asset_meter_sub_item_id}-amount`}>{formatYen(sectionRows.reduce((sum, row) => sum + row.groups[groupIndex].custom[itemIndex].amount, 0))}</th>]
                  : [<th className="numeric" key={`${item.asset_meter_sub_item_id}-usage`}>{formatUsagePreservingFraction(sectionRows.reduce((sum, row) => sum + row.groups[groupIndex].custom[itemIndex].usage, 0), item.aggregation_decimal_digits)}</th>, <th className="numeric" key={`${item.asset_meter_sub_item_id}-amount`}>{formatYen(sectionRows.reduce((sum, row) => sum + row.groups[groupIndex].custom[itemIndex].amount, 0))}</th>]),
                ...(group.showTotal ? [
                  <th className="numeric" key={`${group.category}-total-usage`}>{formatUsagePreservingFraction(sectionRows.reduce((sum, row) => sum + row.groups[groupIndex].totalUsage, 0), Math.max(0, ...group.custom.map((item) => item.aggregation_decimal_digits)))}</th>,
                  <th className="numeric" key={`${group.category}-total-amount`}>{formatYen(sectionRows.reduce((sum, row) => sum + row.groups[groupIndex].total, 0))}</th>,
                ] : []),
                ...(group.surcharge ? [<th className="numeric" key={`${group.category}-surcharge`}>{formatYen(sectionRows.reduce((sum, row) => sum + (row.groups[groupIndex].surchargeAmount ?? 0), 0))}</th>] : []),
              ])}
              <th className="numeric">{formatYen(sectionRows.reduce((sum, row) => sum + row.total, 0))}</th>
            </tr>
          </tfoot>
        </ResizableTable>
      </div>
      </div>)}
    </section>
  );
}
function SettingsView({
  specialCalculationControls,
  assetId,
  subItems,
  billingLineItems,
  meters,
  tags: allTags,
  units,
  contracts,
  billingMonth,
  onChanged,
  onSubItemSettingsChanged,
  onNotice,
  onError,
  lockedSubItemId,
}: {
  specialCalculationControls?: ReactNode;
  assetId: string;
  subItems: MeterSubItem[];
  billingLineItems: BillingLineItem[];
  meters: MeterReadingRow[];
  tags: MeterTag[];
  units: MeterUnitOption[];
  contracts: ContractUnit[];
  billingMonth: string;
  onChanged: () => Promise<void>;
  onSubItemSettingsChanged: (subItem: MeterSubItem) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
  lockedSubItemId?: string;
}) {
  const [subItemId, setSubItemId] = useState(lockedSubItemId ?? "");
  const [meterCode, setMeterCode] = useState("");
  const [unitId, setUnitId] = useState("");
  const [newMeterTagId, setNewMeterTagId] = useState("");
  const [saving, setSaving] = useState(false);
  const activeSubItem = subItems.find((item) => item.asset_meter_sub_item_id === subItemId) ?? subItems[0];
  const tags = allTags.filter((tag) => tag.asset_meter_sub_item_id === activeSubItem?.asset_meter_sub_item_id);
  const [inputMode, setInputMode] = useState<"usage" | "reading" | "mixed">(activeSubItem?.input_mode ?? "usage");
  const [readingDecimalDigits, setReadingDecimalDigits] = useState(
    activeSubItem ? getReadingDecimalDigits(activeSubItem.asset_meter_sub_item_id, activeSubItem.input_decimal_digits) : 1,
  );
  const [inputDecimalDigits, setInputDecimalDigits] = useState(activeSubItem?.input_decimal_digits ?? 1);
  const [aggregationDecimalDigits, setAggregationDecimalDigits] = useState(activeSubItem?.aggregation_decimal_digits ?? 1);
  const [usageRoundingMode, setUsageRoundingMode] = useState<"floor" | "round" | "ceil">(activeSubItem?.usage_rounding_mode ?? "round");
  const [variablePriceForUnpricedOnly, setVariablePriceForUnpricedOnly] = useState(activeSubItem?.variable_price_for_unpriced_only ?? false);
  const [orderedMeters, setOrderedMeters] = useState(meters);
  const [showExchangedMeters, setShowExchangedMeters] = useState(false);
  const commonAllocationSourceIds = new Set(orderedMeters.flatMap((meter) => meter.allocation_common_source_meter_ids));
  const combinedPositionSourceIds = new Set(orderedMeters.filter(isCombinedPositionSource).map((meter) => meter.asset_meter_id));
  const settingsVisibleMeters = orderedMeters.filter((meter) => !commonAllocationSourceIds.has(meter.asset_meter_id) || combinedPositionSourceIds.has(meter.asset_meter_id));
  const [meterNameDrafts, setMeterNameDrafts] = useState<Record<string, string>>({});
  const [exchangeMeterId, setExchangeMeterId] = useState<string | null>(null);
  const [exchangeDraft, setExchangeDraft] = useState({ name: "", date: "" });
  const [tagMeterId, setTagMeterId] = useState<string | null>(null);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState({ name: "", color: "#8eaadb", lineItemId: "" });
  const allowsRateSource = activeSubItem?.price_mode === "master_meter" || Boolean(activeSubItem && contracts.some((contract) => meterTermFor(contract, activeSubItem)?.price_mode === "master_meter"));
  const [adjustmentMeterId, setAdjustmentMeterId] = useState<string | null>(null);
  const [childMeterId, setChildMeterId] = useState<string | null>(null);
  const [childMeterDraft, setChildMeterDraft] = useState<string[]>([]);
  const [inputDigitsMeterId, setInputDigitsMeterId] = useState<string | null>(null);
  const [tenantSelectionMeterId, setTenantSelectionMeterId] = useState<string | null>(null);
  const [tenantSelectionDraft, setTenantSelectionDraft] = useState("");
  const [fixedValueMeterId, setFixedValueMeterId] = useState<string | null>(null);
  const [fixedValueDraft, setFixedValueDraft] = useState<{ mode: "usage" | "usage_amount"; usage: string; amount: string }>({ mode: "usage", usage: "", amount: "" });
  const [surchargeMeterId, setSurchargeMeterId] = useState<string | null>(null);
  const [surchargeModeDraft, setSurchargeModeDraft] = useState<Exclude<SurchargeExclusionMode, null>>('exclude_all');
  const [inputDigitsDraft, setInputDigitsDraft] = useState({ reading: "", usage: "" });
  const [allocationMeterId, setAllocationMeterId] = useState<string | null>(null);
  const [allocationMethod, setAllocationMethod] = useState<"area" | "ratio" | "meter_usage">("area");
  const [allocationWeights, setAllocationWeights] = useState<Record<string, string>>({});
  const [allocationTagBillingByUnit, setAllocationTagBillingByUnit] = useState<Record<string, boolean>>({});
  const [allocationRoundingDigits, setAllocationRoundingDigits] = useState(activeSubItem?.aggregation_decimal_digits ?? 1);
  const [allocationRoundingMode, setAllocationRoundingMode] = useState<"floor" | "round" | "ceil">(activeSubItem?.usage_rounding_mode ?? "round");
  const emptyAllocationSourceRow = () => ({ key: crypto.randomUUID(), sourceMeterId: "", name: "", tagId: "", unitId: "", existing: false });
  const [allocationSourceRows, setAllocationSourceRows] = useState<Array<{ key: string; sourceMeterId: string; name: string; tagId: string; unitId: string; existing: boolean }>>([]);
  const [allocationSourceAddOpen, setAllocationSourceAddOpen] = useState(false);
  const [allocationSourceAddKind, setAllocationSourceAddKind] = useState<"new" | "existing">("new");
  const [allocationSourceAddMeterId, setAllocationSourceAddMeterId] = useState("");
  const [allocationSourceAddName, setAllocationSourceAddName] = useState("");
  const [allocationSourceAddTagId, setAllocationSourceAddTagId] = useState("");
  const [draggingAllocationSourceKey, setDraggingAllocationSourceKey] = useState<string | null>(null);
  const [removedAllocationSourceMeterIds, setRemovedAllocationSourceMeterIds] = useState<string[]>([]);
  const [combinedAllocationOpen, setCombinedAllocationOpen] = useState(false);
  const [combinedAllocationMeterId, setCombinedAllocationMeterId] = useState<string | null>(null);
  const [combinedAllocationName, setCombinedAllocationName] = useState("");
  const [combinedMeterNames, setCombinedMeterNames] = useState(["", ""]);
  const emptyCombinedPositionRow = () => ({ key: crypto.randomUUID(), sourceMeterId: "", name: "", unitId: "", weight: "1" });
  const [combinedPositionRows, setCombinedPositionRows] = useState<Array<{ key: string; sourceMeterId: string; name: string; unitId: string; weight: string }>>([emptyCombinedPositionRow(), emptyCombinedPositionRow()]);
  const [combinedAllocationMethod, setCombinedAllocationMethod] = useState<"area" | "ratio">("area");
  const [adjustmentDraft, setAdjustmentDraft] = useState({
    method: "ratio" as "ratio" | "percent",
    order: "after_children" as "before_children" | "after_children",
    percent: "",
    numerator: "",
    denominator: "",
    roundingDigits: 1,
    roundingMode: "round" as "floor" | "round" | "ceil",
    note: "",
  });
  const monthStart = `${billingMonth}-01`;
  const monthEnd = new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const activeContracts = contracts.filter((contract) =>
    (!contract.contract?.contract_start_date || contract.contract.contract_start_date <= monthEnd)
    && (!contract.contract?.contract_end_date || contract.contract.contract_end_date >= monthStart),
  );
  const logicalUnitKey = (unit: Pick<MeterUnitOption, "unit_id" | "billing_unit_id" | "floor_label" | "unit_code">) => unit.billing_unit_id ? `billing:${unit.billing_unit_id}` : `${unit.floor_label ?? ""}\u0000${unit.unit_code.trim().toLowerCase()}`;
  const activeContractByUnitKey = new Map<string, ContractUnit>();
  for (const contract of [...activeContracts].sort((left, right) =>
    (right.contract?.contract_start_date ?? "").localeCompare(left.contract?.contract_start_date ?? ""),
  )) {
    if (!contract.unit) continue;
    const key = logicalUnitKey(contract.unit);
    if (!activeContractByUnitKey.has(key)) activeContractByUnitKey.set(key, contract);
  }
  const uniqueUnitsByKey = new Map<string, MeterUnitOption>();
  for (const unit of units) {
    const key = logicalUnitKey(unit);
    const activeUnitId = activeContractByUnitKey.get(key)?.unit?.unit_id;
    if (!uniqueUnitsByKey.has(key) || unit.unit_id === activeUnitId) uniqueUnitsByKey.set(key, unit);
  }
  const sortedUnits = Array.from(uniqueUnitsByKey.values()).sort((left, right) =>
    floorSortOrder(left.floor_label) - floorSortOrder(right.floor_label)
    || (left.source_sort_order ?? Number.MAX_SAFE_INTEGER) - (right.source_sort_order ?? Number.MAX_SAFE_INTEGER)
    || left.unit_code.localeCompare(right.unit_code, "ja-JP", { numeric: true }),
  );
  const tenantOnlyOptions = Array.from(new Map(activeContracts.flatMap((contract) => contract.contract?.tenant_id && contract.contract.tenant
    ? [[contract.contract.tenant_id, contract.contract.tenant.tenant_name] as const]
    : [])).entries()).sort((left, right) => left[1].localeCompare(right[1], "ja-JP"));
  const unitOptionLabel = (unit: MeterUnitOption) => {
    const tenantName = unit.tenant_name ?? activeContractByUnitKey.get(logicalUnitKey(unit))?.contract?.tenant?.tenant_name;
    const occupant = unit.unit_type === "equipment" || unit.unit_type === "other" ? "共用部" : tenantName || "空室";
    return `${formatFloor(unit.floor_label)} / ${unit.unit_name || unit.unit_code} / ${occupant}`;
  };
  const childMeterOptionLabel = (meter: MeterReadingRow) => {
    const assignment = activeAssignment(meter);
    const unitOption = units.find((unit) => unit.unit_id === assignment?.unit_id);
    if (unitOption) return `${meter.meter_code} / ${unitOptionLabel(unitOption)}`;
    const unitName = assignment?.unit?.unit_name || assignment?.unit?.unit_code || "区画未設定";
    const tenantName = contracts.find((contract) => contract.unit?.unit_id === assignment?.unit_id)?.contract?.tenant?.tenant_name;
    return `${meter.meter_code} / ${unitName} / ${tenantName || "空室"}`;
  };
  const [draggingMeterId, setDraggingMeterId] = useState<string | null>(null);
  useEffect(() => {
    setOrderedMeters(meters);
  }, [meters]);
  useEffect(() => {
    if (!activeSubItem) return;
    setInputMode(activeSubItem.input_mode);
    setReadingDecimalDigits(getReadingDecimalDigits(activeSubItem.asset_meter_sub_item_id, activeSubItem.input_decimal_digits));
    setInputDecimalDigits(activeSubItem.input_decimal_digits);
    setAggregationDecimalDigits(activeSubItem.aggregation_decimal_digits);
    setUsageRoundingMode(activeSubItem.usage_rounding_mode);
    setVariablePriceForUnpricedOnly(activeSubItem.variable_price_for_unpriced_only ?? false);
  }, [activeSubItem]);
  useEffect(() => {
    if (lockedSubItemId) setSubItemId(lockedSubItemId);
    else if (!subItems.some((item) => item.asset_meter_sub_item_id === subItemId))
      setSubItemId(subItems[0]?.asset_meter_sub_item_id ?? "");
    if ((unitId === rateSourceUnitValue && !allowsRateSource) || (unitId !== rateSourceUnitValue && unitId !== "__multiple__" && !unitId.startsWith("tenant:") && !units.some((unit) => unit.unit_id === unitId)))
      setUnitId(sortedUnits[0]?.unit_id ?? "");
  }, [subItems, units, subItemId, unitId, lockedSubItemId, allowsRateSource]);

  const add = async () => {
    if (!subItemId || !unitId || !meterCode.trim()) return;
    if (unitId === "__multiple__") {
      setAllocationMeterId("__new_meter__");
      setAllocationMethod("area");
      setAllocationWeights({});
      setAllocationTagBillingByUnit({});
      setAllocationRoundingDigits(activeSubItem?.aggregation_decimal_digits ?? 1);
      setAllocationRoundingMode(activeSubItem?.usage_rounding_mode ?? "round");
      setAllocationSourceRows([]);
      return;
    }
    setSaving(true);
    onError("");
    try {
      const newMeterId = await createMeter(supabase!, assetId, subItemId, meterCode, unitId === rateSourceUnitValue ? null : unitId);
      if (newMeterTagId) await saveMeterTag(supabase!, newMeterId, newMeterTagId);
      const existingMeterIds = orderedMeters
        .filter((meter) => meter.subItem.asset_meter_sub_item_id === subItemId)
        .map((meter) => meter.asset_meter_id);
      await reorderMeters(
        supabase!,
        assetId,
        subItemId,
        unitId === rateSourceUnitValue ? [newMeterId, ...existingMeterIds] : [...existingMeterIds, newMeterId],
      );
      await onChanged();
      setMeterCode("");
      setNewMeterTagId("");
      onNotice("メーターを追加しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const saveDisplaySettings = async () => {
    if (!activeSubItem) return;
    setSaving(true);
    onError("");
    try {
      await updateMeterSubItemDisplaySettings(supabase!, activeSubItem.asset_meter_sub_item_id, {
        inputMode,
        inputDecimalDigits,
        aggregationDecimalDigits,
        usageRoundingMode,
        variablePriceForUnpricedOnly,
      });
      onSubItemSettingsChanged({
        ...activeSubItem,
        input_mode: inputMode,
        input_decimal_digits: inputDecimalDigits,
        aggregation_decimal_digits: aggregationDecimalDigits,
        usage_rounding_mode: usageRoundingMode,
        variable_price_for_unpriced_only: variablePriceForUnpricedOnly,
      });
      localStorage.setItem(readingDigitsStorageKey(activeSubItem.asset_meter_sub_item_id), String(readingDecimalDigits));
      localStorage.setItem(variablePriceStorageKey(activeSubItem.asset_meter_sub_item_id), String(variablePriceForUnpricedOnly));
      await onChanged();
      onNotice("桁数と小数点処理の設定を保存しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const changeInputOverride = async (meter: MeterReadingRow, checked: boolean) => {
    setSaving(true); onError("");
    try {
      await saveMeterInputOverride(supabase!, meter.asset_meter_id, checked);
      setOrderedMeters((current) => current.map((row) => row.asset_meter_id === meter.asset_meter_id ? { ...row, use_reading_input: checked } : row));
      await onChanged();
      onNotice("メーターの入力方法を保存しました。");
    } catch (reason) { onError((reason as Error).message); }
    finally { setSaving(false); }
  };
  const changeUnit = async (meterId: string, nextUnitId: string) => {
    if (nextUnitId === "__multiple__") {
      const meter = orderedMeters.find((row) => row.asset_meter_id === meterId);
      const currentAssignments = meter ? activeAssignments(meter) : [];
      setAllocationMeterId(meterId);
      const method = currentAssignments[0]?.allocation_method;
      setAllocationMethod(method === "ratio" || method === "meter_usage" ? method : "area");
      setAllocationWeights(Object.fromEntries(currentAssignments.map((row) => [row.unit_id, String(row.allocation_weight ?? 1)])));
      setAllocationTagBillingByUnit(Object.fromEntries(currentAssignments.map((row) => [row.unit_id, Boolean(row.use_tag_billing_line_item)])));
      setAllocationRoundingDigits(meter?.allocation_rounding_digits ?? meter?.subItem.aggregation_decimal_digits ?? 1);
      setAllocationRoundingMode(meter?.allocation_rounding_mode ?? meter?.subItem.usage_rounding_mode ?? "round");
      setRemovedAllocationSourceMeterIds([]);
      setAllocationSourceRows(currentAssignments[0]?.allocation_method === "meter_usage"
        ? [...currentAssignments.map((row) => {
            const source = orderedMeters.find((meter) => meter.asset_meter_id === row.allocation_source_meter_id);
            return { key: row.asset_meter_unit_assignment_id, sourceMeterId: row.allocation_source_meter_id ?? "", name: source?.meter_label ?? source?.meter_code ?? "", tagId: source?.tag?.asset_meter_tag_id ?? "", unitId: row.unit_id, existing: Boolean(source?.is_allocation_reference) };
          }), ...(meter?.allocation_common_source_meter_ids.map((sourceId) => {
            const source = orderedMeters.find((candidate) => candidate.asset_meter_id === sourceId);
            return { key: `common:${sourceId}`, sourceMeterId: sourceId, name: source?.meter_label ?? source?.meter_code ?? "", tagId: "", unitId: "__common__", existing: Boolean(source?.is_allocation_reference) };
          }) ?? [])]
        : []);
      return;
    }
    if (nextUnitId === rateSourceUnitValue && !allowsRateSource) return;
    onError("");
    try {
      const assignedUnitId = nextUnitId === rateSourceUnitValue ? null : nextUnitId;
      await assignMeterUnit(supabase!, meterId, assignedUnitId, monthStart);
      await onChanged();
      onNotice("メーターの区画を変更しました。親メーター設定は維持されます。");
    } catch (reason) {
      onError((reason as Error).message);
    }
  };
  const renameMeter = async (meter: MeterReadingRow, draftName: string) => {
    const nextName = draftName.trim();
    if (!nextName) {
      setMeterNameDrafts((current) => ({ ...current, [meter.asset_meter_id]: meter.meter_code }));
      onError("メーター名を入力してください。");
      return;
    }
    if (nextName === meter.meter_code) return;
    setSaving(true);
    onError("");
    try {
      await saveMeterName(supabase!, meter.asset_meter_id, nextName);
      setMeterNameDrafts((current) => ({ ...current, [meter.asset_meter_id]: nextName }));
      setOrderedMeters((current) => current.map((row) => row.asset_meter_id === meter.asset_meter_id
        ? { ...row, meter_code: nextName }
        : row));
      await onChanged();
      onNotice("メーター名を保存しました。");
    } catch (reason) {
      setMeterNameDrafts((current) => ({ ...current, [meter.asset_meter_id]: meter.meter_code }));
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const changeTag = async (meter: MeterReadingRow, value: string) => {
    if (value === "__new__") {
      setTagMeterId(meter.asset_meter_id);
      setTagDraft({ name: "", color: "#8eaadb", lineItemId: "" });
      return;
    }
    setSaving(true);
    onError("");
    try {
      await saveMeterTag(supabase!, meter.asset_meter_id, value || null);
      await onChanged();
      onNotice(value ? "メーターのタグを変更しました。" : "メーターのタグを解除しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const changeTagBillingLineItemUse = async (meter: MeterReadingRow, enabled: boolean) => {
    if (enabled && (!meter.tag || !meter.tag.asset_billing_line_item_id)) {
      onError("先にタグの請求明細項目を設定してください。");
      return;
    }
    setSaving(true);
    onError("");
    try {
      await saveMeterTagBillingLineItemUse(supabase!, meter.asset_meter_id, enabled);
      await onChanged();
      onNotice(enabled ? "タグの請求明細項目を採用しました。" : "小分類の請求明細項目に戻しました。");
    } catch (reason) { onError((reason as Error).message); }
    finally { setSaving(false); }
  };
  const changeNewMeterTag = (value: string) => {
    if (value === "__new__") {
      setTagMeterId("__new_meter__");
      setTagDraft({ name: "", color: "#8eaadb", lineItemId: "" });
      return;
    }
    setNewMeterTagId(value);
  };
  const openTagEditor = (tagId = tags[0]?.asset_meter_tag_id) => {
    const tag = tags.find((candidate) => candidate.asset_meter_tag_id === tagId);
    if (!tag) return;
    setEditingTagId(tagId);
    setTagDraft({ name: tag.tag_name, color: tag.color, lineItemId: tag.asset_billing_line_item_id ?? "" });
  };
  const closeTagModal = () => {
    if (saving) return;
    setTagMeterId(null);
    setEditingTagId(null);
  };
  const saveTagDraft = async () => {
    if ((!tagMeterId && !editingTagId) || !tagDraft.name.trim()) {
      onError("タグ名を入力してください。");
      return;
    }
    setSaving(true);
    onError("");
    try {
      const tag = editingTagId
        ? await updateMeterTag(supabase!, editingTagId, tagDraft.name, tagDraft.color, tagDraft.lineItemId || null)
        : await createMeterTag(supabase!, assetId, activeSubItem!.asset_meter_sub_item_id, tagDraft.name, tagDraft.color, tagDraft.lineItemId || null);
      if (!editingTagId) {
        if (tagMeterId === "__new_meter__") setNewMeterTagId(tag.asset_meter_tag_id);
        else if (tagMeterId) await saveMeterTag(supabase!, tagMeterId, tag.asset_meter_tag_id);
      }
      await onChanged();
      setTagMeterId(null);
      setEditingTagId(null);
      onNotice(editingTagId ? `タグ「${tag.tag_name}」を更新しました。` : `タグ「${tag.tag_name}」を追加しました。`);
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const removeEditingTag = async () => {
    const tag = tags.find((candidate) => candidate.asset_meter_tag_id === editingTagId);
    if (!tag || !window.confirm(`タグ「${tag.tag_name}」を削除しますか？\nこのタグを使用中のメーターからもタグが外れます。`)) return;
    setSaving(true);
    onError("");
    try {
      await deleteMeterTag(supabase!, tag.asset_meter_tag_id);
      if (newMeterTagId === tag.asset_meter_tag_id) setNewMeterTagId("");
      setAllocationSourceRows((current) => current.map((row) => row.tagId === tag.asset_meter_tag_id
        ? { ...row, tagId: "" }
        : row));
      setEditingTagId(null);
      setTagMeterId(null);
      await onChanged();
      onNotice(`タグ「${tag.tag_name}」を削除しました。`);
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const saveChildren = async () => {
    if (!childMeterId) return;
    onError("");
    setSaving(true);
    try {
      await saveMeterChildren(supabase!, childMeterId, childMeterDraft);
      setOrderedMeters((current) => current.map((meter) =>
        meter.asset_meter_id === childMeterId
          ? { ...meter, parent_meter_id: null, child_meter_ids: childMeterDraft }
          : meter,
      ));
      await onChanged();
      setChildMeterId(null);
      onNotice("子メーター設定を保存しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const disableChildren = async (meter: MeterReadingRow) => {
    setSaving(true);
    onError("");
    try {
      await saveMeterChildren(supabase!, meter.asset_meter_id, []);
      await onChanged();
      onNotice("子メーター設定を解除しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const openInputDigits = (meter: MeterReadingRow) => {
    setInputDigitsDraft({
      reading: meter.reading_decimal_digits == null ? "" : String(meter.reading_decimal_digits),
      usage: meter.usage_input_decimal_digits == null ? "" : String(meter.usage_input_decimal_digits),
    });
    setInputDigitsMeterId(meter.asset_meter_id);
  };
  const saveInputDigits = async () => {
    if (!inputDigitsMeterId) return;
    const reading = inputDigitsDraft.reading === "" ? null : Number(inputDigitsDraft.reading);
    const usage = inputDigitsDraft.usage === "" ? null : Number(inputDigitsDraft.usage);
    if ([reading, usage].some((value) => value != null && (!Number.isInteger(value) || value < 0 || value > 3))) {
      onError("入力桁数は0から3の整数で指定してください。");
      return;
    }
    setSaving(true);
    onError("");
    try {
      await saveMeterInputDigitOverrides(supabase!, inputDigitsMeterId, reading, usage);
      await onChanged();
      setInputDigitsMeterId(null);
      onNotice(reading == null && usage == null ? "メーター個別の入力設定を解除しました。" : "メーター個別の入力設定を保存しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const disableInputDigits = async (meter: MeterReadingRow) => {
    setSaving(true);
    onError("");
    try {
      await saveMeterInputDigitOverrides(supabase!, meter.asset_meter_id, null, null);
      await onChanged();
      onNotice("メーター個別の入力設定を解除しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const remove = async (meter: MeterReadingRow) => {
    const isAllocationParent = isMeterUsageAllocationParent(meter);
    const isCombinedAllocationParent = meter.allocation_common_source_meter_ids.length > 0 && meter.assignments.some((row) => row.allocation_method === "area" || row.allocation_method === "ratio");
    if (!window.confirm(`メーター「${meter.meter_code}」${isAllocationParent ? "と紐づく按分用メーター" : isCombinedAllocationParent ? "と合算対象メーター" : ""}を削除しますか？`)) return;
    setSaving(true);
    onError("");
    try {
      const sourceMeterIds = isAllocationParent || isCombinedAllocationParent
        ? await loadAllocationSourceMeterIds(supabase!, meter.asset_meter_id)
        : [];
      await deleteMeter(supabase!, meter.asset_meter_id);
      await Promise.all(sourceMeterIds.map((sourceMeterId) => deleteMeter(supabase!, sourceMeterId)));
      await onChanged();
      onNotice(isAllocationParent ? "メーターと紐づく按分用メーターを削除しました。" : isCombinedAllocationParent ? "合算按分メーターを削除しました。" : "メーターを削除しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const moveMeter = async (targetMeterId: string) => {
    if (!draggingMeterId || draggingMeterId === targetMeterId || !lockedSubItemId) return;
    const draggedMeter = orderedMeters.find((meter) => meter.asset_meter_id === draggingMeterId);
    const targetMeter = orderedMeters.find((meter) => meter.asset_meter_id === targetMeterId);
    const next = [...orderedMeters];
    const sourceIndex = next.findIndex((meter) => meter.asset_meter_id === draggingMeterId);
    const targetIndex = next.findIndex((meter) => meter.asset_meter_id === targetMeterId);
    if (sourceIndex < 0 || targetIndex < 0) return;
    const [moved] = next.splice(sourceIndex, 1);
    next.splice(targetIndex, 0, moved);
    setOrderedMeters(next);
    setDraggingMeterId(null);
    onError("");
    try {
      await reorderMeters(supabase!, assetId, lockedSubItemId, next.map((meter) => meter.asset_meter_id));
      await onChanged();
      onNotice("メーターの並び順を保存しました。");
    } catch (reason) {
      setOrderedMeters(meters);
      onError((reason as Error).message);
    }
  };
  const activeAssignment = (meter: MeterReadingRow) => {
    return activeAssignments(meter)[0];
  };
  const activeAssignments = (meter: MeterReadingRow) => {
    return [...meter.assignments]
      .filter(
        (row) =>
          row.effective_from <= monthEnd &&
          (!row.effective_to || row.effective_to >= monthStart),
      )
      .sort((a, b) => b.effective_from.localeCompare(a.effective_from) || a.unit_id.localeCompare(b.unit_id));
  };
  const saveAllocations = async () => {
    if (!allocationMeterId) return;
    const selected = sortedUnits.filter((unit) => allocationWeights[unit.unit_id] !== undefined);
    const sourceRows = allocationSourceRows.filter((row) => row.name.trim() || row.unitId);
    if (allocationMethod === "meter_usage" && sourceRows.some((row) => row.existing && (!row.sourceMeterId || row.sourceMeterId === allocationMeterId))) {
      onError("按分対象とは別の通常メーターを選択してください。");
      return;
    }
    if (allocationMethod === "meter_usage" && new Set(sourceRows.filter((row) => row.sourceMeterId).map((row) => row.sourceMeterId)).size !== sourceRows.filter((row) => row.sourceMeterId).length) {
      onError("同じメーターを複数の按分先に指定できません。");
      return;
    }
    const allocationCount = allocationMethod === "meter_usage" ? sourceRows.length : selected.length;
    if (allocationCount < 2) {
      onError("複数区画を2区画以上選択してください。");
      return;
    }
    if (allocationMethod === "area" && selected.some((unit) => Number(unit.rentable_area_sqm) <= 0)) {
      onError("面積未登録の区画は面積按分に使用できません。");
      return;
    }
    if (allocationMethod === "ratio" && selected.some((unit) => !/^\d+$/.test(allocationWeights[unit.unit_id]) || Number(allocationWeights[unit.unit_id]) < 1)) {
      onError("比率は1以上の自然数で入力してください。");
      return;
    }
    if (allocationMethod === "meter_usage" && sourceRows.some((row) => !row.name.trim() || !row.unitId)) {
      onError("すべての按分用メーターに按分名・紐づけ先を設定してください。");
      return;
    }
    if (allocationMethod === "meter_usage" && new Set(sourceRows.map((row) => row.name.trim())).size !== sourceRows.length) {
      onError("同じ按分用メーター名を複数の区画には指定できません。");
      return;
    }
    if (allocationMethod === "meter_usage" && new Set(sourceRows.map((row) => row.unitId)).size < 2) {
      onError("按分先を2区画以上選択してください。");
      return;
    }
    if (allocationMethod === "meter_usage" && [...new Set(sourceRows.map((row) => row.unitId))].some((targetId) => {
      if (!allocationTagBillingByUnit[targetId]) return false;
      const tagIds = sourceRows.filter((row) => row.unitId === targetId).map((row) => row.tagId);
      return tagIds.some((tagId) => !tags.find((tag) => tag.asset_meter_tag_id === tagId)?.asset_billing_line_item_id)
        || new Set(tagIds).size !== 1;
    })) {
      onError("タグの明細を採用する按分先では、紐づくすべての按分用メーターに同じタグと請求明細項目を設定してください。");
      return;
    }
    if (allocationMethod !== "meter_usage" && selected.some((unit) => allocationTagBillingByUnit[unit.unit_id]) &&
      !tags.find((tag) => tag.asset_meter_tag_id === (allocationMeterId === "__new_meter__" ? newMeterTagId : orderedMeters.find((meter) => meter.asset_meter_id === allocationMeterId)?.tag?.asset_meter_tag_id))?.asset_billing_line_item_id) {
      onError("タグの明細を採用するには、先にタグ編集で請求明細項目を設定してください。");
      return;
    }
    const allocations = allocationMethod === "meter_usage"
      ? sourceRows.map((row) => ({ unitId: row.unitId, weight: 1, sourceMeterId: row.sourceMeterId || null, sourceMeterName: row.name, sourceMeterLabel: row.name, sourceMeterTagId: row.unitId === "__common__" ? null : row.tagId || null, existingSource: row.existing, useTagBillingLineItem: Boolean(allocationTagBillingByUnit[row.unitId]) }))
      : selected.map((unit) => ({
          unitId: unit.unit_id,
          weight: allocationMethod === "area" ? Number(unit.rentable_area_sqm) : Number(allocationWeights[unit.unit_id]),
          sourceMeterId: null,
          sourceMeterName: null,
          useTagBillingLineItem: Boolean(allocationTagBillingByUnit[unit.unit_id]),
        }));
    setSaving(true);
    onError("");
    try {
      let targetMeterId = allocationMeterId;
      if (allocationMeterId === "__new_meter__") {
        targetMeterId = await createMeter(supabase!, assetId, subItemId, meterCode, allocations[0].unitId);
        if (newMeterTagId) await saveMeterTag(supabase!, targetMeterId, newMeterTagId);
      }
      await assignMeterUnits(supabase!, targetMeterId, allocationMethod, allocations, monthStart);
      await saveMeterAllocationRounding(supabase!, targetMeterId, allocationRoundingDigits, allocationRoundingMode);
      await Promise.all(removedAllocationSourceMeterIds.filter((sourceMeterId) => !orderedMeters.find((meter) => meter.asset_meter_id === sourceMeterId)?.is_allocation_reference).map((sourceMeterId) => deleteMeter(supabase!, sourceMeterId)));
      setRemovedAllocationSourceMeterIds([]);
      if (allocationMethod === "meter_usage") {
        const linkedSourceIds = await loadAllocationSourceMeterIds(supabase!, targetMeterId);
        const { data: linkedSources, error: linkedSourcesError } = await supabase!.from("asset_meter")
          .select("asset_meter_id,meter_code,meter_label")
          .in("asset_meter_id", linkedSourceIds);
        if (linkedSourcesError) throw linkedSourcesError;
        const sourceOrder = sourceRows.map((row) => {
          const source = linkedSources?.find((candidate) => candidate.asset_meter_id === row.sourceMeterId)
            ?? linkedSources?.find((candidate) => candidate.meter_label === row.name || candidate.meter_code === row.name);
          if (!source) throw new Error(`按分用メーター「${row.name}」の保存結果を確認できませんでした。`);
          return source.asset_meter_id;
        }).filter((sourceId) => !sourceRows.some((row) => row.sourceMeterId === sourceId && row.existing));
        const meterIds = orderedMeters
          .filter((meter) => meter.subItem.asset_meter_sub_item_id === subItemId && !removedAllocationSourceMeterIds.includes(meter.asset_meter_id))
          .map((meter) => meter.asset_meter_id);
        await reorderMeters(supabase!, assetId, subItemId,
          placeAllocationSourcesAfterParent(meterIds, targetMeterId, sourceOrder));
      } else if (allocationMeterId === "__new_meter__") {
        const existingMeterIds = orderedMeters
          .filter((meter) => meter.subItem.asset_meter_sub_item_id === subItemId)
          .map((meter) => meter.asset_meter_id);
        await reorderMeters(supabase!, assetId, subItemId, [...existingMeterIds, targetMeterId]);
      }
      if (allocationMeterId === "__new_meter__") {
        setMeterCode("");
        setNewMeterTagId("");
      }
      await onChanged();
      setAllocationMeterId(null);
      onNotice(allocationMeterId === "__new_meter__" ? "複数区画を設定してメーターを追加しました。" : "複数区画と按分方法を保存しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const openNewCombinedAllocation = () => {
    setCombinedAllocationMeterId(null);
    setCombinedAllocationName("");
    setCombinedMeterNames(["", ""]);
    setCombinedPositionRows([emptyCombinedPositionRow(), emptyCombinedPositionRow()]);
    setCombinedAllocationMethod("ratio");
    setAllocationRoundingDigits(activeSubItem?.aggregation_decimal_digits ?? 1);
    setAllocationRoundingMode(activeSubItem?.usage_rounding_mode ?? "round");
    setCombinedAllocationOpen(true);
  };
  const openCombinedAllocation = (meter: MeterReadingRow) => {
    const members = [meter, ...meter.allocation_common_source_meter_ids
      .map((id) => orderedMeters.find((candidate) => candidate.asset_meter_id === id))
      .filter((candidate): candidate is MeterReadingRow => candidate != null && !isCombinedPositionSource(candidate))];
    const positionSources = meter.allocation_common_source_meter_ids
      .map((id) => orderedMeters.find((candidate) => candidate.asset_meter_id === id))
      .filter((candidate): candidate is MeterReadingRow => candidate != null && isCombinedPositionSource(candidate));
    const assignments = activeAssignments(meter);
    const method = assignments[0]?.allocation_method === "ratio" ? "ratio" : "area";
    setCombinedAllocationMeterId(meter.asset_meter_id);
    setCombinedAllocationName(meter.meter_label ?? meter.meter_code);
    setCombinedMeterNames(members.map((member) => member.meter_code));
    setCombinedPositionRows(assignments.map((row, index) => {
      const source = positionSources.find((candidate) => activeAssignment(candidate)?.unit_id === row.unit_id);
      return { key: row.asset_meter_unit_assignment_id, sourceMeterId: source?.asset_meter_id ?? "", name: source ? combinedPositionName(source) : `按分先${index + 1}`, unitId: row.unit_id, weight: String(row.allocation_weight ?? 1) };
    }));
    setCombinedAllocationMethod(method);
    setAllocationRoundingDigits(meter.allocation_rounding_digits ?? meter.subItem.aggregation_decimal_digits);
    setAllocationRoundingMode(meter.allocation_rounding_mode ?? meter.subItem.usage_rounding_mode);
    setCombinedAllocationOpen(true);
  };
  const saveCombinedAllocationMeters = async () => {
    if (!activeSubItem) return;
    const names = combinedMeterNames.map((name) => name.trim()).filter(Boolean);
    const positions = combinedPositionRows.map((row) => ({ ...row, name: row.name.trim() }));
    if (!combinedAllocationName.trim()) {
      onError("合算名を入力してください。");
      return;
    }
    if (names.length < 2) {
      onError("合算用メーター名を2件以上入力してください。");
      return;
    }
    if (positions.length < 2 || positions.some((row) => !row.name || !row.unitId)) {
      onError("表示位置用のメーター名と区画を2行以上設定してください。");
      return;
    }
    if (new Set([...names, ...positions.map((row) => row.name)]).size !== names.length + positions.length) {
      onError("同じメーター名は登録できません。");
      return;
    }
    const editingMeter = combinedAllocationMeterId ? orderedMeters.find((meter) => meter.asset_meter_id === combinedAllocationMeterId) : undefined;
    const editingMeterIds = new Set([
      ...(editingMeter ? [editingMeter.asset_meter_id, ...editingMeter.allocation_common_source_meter_ids] : []),
      ...(editingMeter?.assignments.flatMap((row) => row.allocation_source_meter_id ? [row.allocation_source_meter_id] : []) ?? []),
    ]);
    const requestedNames = new Set([...names, ...positions.map((row) => row.name)]);
    const conflictingMeter = orderedMeters.find((meter) => !editingMeterIds.has(meter.asset_meter_id) && requestedNames.has(meter.meter_code));
    if (conflictingMeter) {
      onError(`メーター名「${conflictingMeter.meter_code}」は既に使用されています。`);
      return;
    }
    if (new Set(positions.map((row) => row.unitId)).size !== positions.length) {
      onError("同じ区画を重複して按分先に設定できません。");
      return;
    }
    if (combinedAllocationMethod === "area" && positions.some((row) => Number(sortedUnits.find((unit) => unit.unit_id === row.unitId)?.rentable_area_sqm) <= 0)) {
      onError("面積未登録の区画は面積按分に使用できません。");
      return;
    }
    if (combinedAllocationMethod === "ratio" && positions.some((row) => !/^\d+$/.test(row.weight) || Number(row.weight) < 1)) {
      onError("比率は1以上の自然数で入力してください。");
      return;
    }
    const allocations = positions.map((row) => ({
      unitId: row.unitId,
      weight: combinedAllocationMethod === "area" ? Number(sortedUnits.find((unit) => unit.unit_id === row.unitId)?.rentable_area_sqm) : Number(row.weight),
      sourceMeterId: null,
      sourceMeterName: null,
    }));
    setSaving(true);
    onError("");
    try {
      const existingRepresentative = combinedAllocationMeterId
        ? orderedMeters.find((meter) => meter.asset_meter_id === combinedAllocationMeterId)
        : undefined;
      const existingCommonSources = existingRepresentative?.allocation_common_source_meter_ids
        .map((id) => orderedMeters.find((meter) => meter.asset_meter_id === id))
        .filter((meter): meter is MeterReadingRow => Boolean(meter)) ?? [];
      const existingMembers = existingRepresentative ? [existingRepresentative.asset_meter_id, ...existingCommonSources.filter((meter) => !isCombinedPositionSource(meter)).map((meter) => meter.asset_meter_id)] : [];
      const existingPositionIds = existingCommonSources.filter(isCombinedPositionSource).map((meter) => meter.asset_meter_id);
      const memberIds: string[] = [];
      for (let index = 0; index < names.length; index += 1) {
        const existingId = existingMembers[index];
        const meterId = existingId ?? await createOrReuseMeter(supabase!, assetId, activeSubItem.asset_meter_sub_item_id, names[index], allocations[0].unitId, monthStart);
        if (existingId) await saveMeterName(supabase!, meterId, names[index]);
        memberIds.push(meterId);
      }
      const representativeId = memberIds[0];
      await assignMeterUnits(supabase!, representativeId, combinedAllocationMethod, allocations, monthStart);
      await saveMeterAllocationRounding(supabase!, representativeId, allocationRoundingDigits, allocationRoundingMode);
      for (const memberId of memberIds.slice(1)) await saveCombinedAllocationSourceMeters(supabase!, memberId, []);
      await saveMeterLabel(supabase!, representativeId, combinedAllocationName);
      const positionIds: string[] = [];
      for (const position of positions) {
        const sourceId = position.sourceMeterId || await createOrReuseMeter(supabase!, assetId, activeSubItem.asset_meter_sub_item_id, position.name, position.unitId, monthStart);
        if (position.sourceMeterId) {
          await saveMeterName(supabase!, sourceId, position.name);
          await assignMeterUnit(supabase!, sourceId, position.unitId, monthStart);
        }
        await saveMeterLabel(supabase!, sourceId, `${combinedPositionLabelPrefix}${position.name}`);
        positionIds.push(sourceId);
      }
      await saveCombinedAllocationSourceMeters(supabase!, representativeId, [...memberIds.slice(1), ...positionIds]);
      for (const removedId of existingMembers.slice(names.length)) await deleteMeter(supabase!, removedId);
      for (const removedId of existingPositionIds.filter((id) => !positionIds.includes(id))) await deleteMeter(supabase!, removedId);
      const existingMeterIds = orderedMeters
        .filter((meter) => meter.subItem.asset_meter_sub_item_id === activeSubItem.asset_meter_sub_item_id)
        .filter((meter) => !existingMembers.includes(meter.asset_meter_id) && !existingPositionIds.includes(meter.asset_meter_id) && !memberIds.includes(meter.asset_meter_id) && !positionIds.includes(meter.asset_meter_id))
        .map((meter) => meter.asset_meter_id);
      await reorderMeters(supabase!, assetId, activeSubItem.asset_meter_sub_item_id, [...existingMeterIds, representativeId, ...memberIds.slice(1), ...positionIds]);
      await onChanged();
      setCombinedAllocationOpen(false);
      setCombinedAllocationMeterId(null);
      setCombinedAllocationName("");
      setCombinedMeterNames(["", ""]);
      setCombinedPositionRows([emptyCombinedPositionRow(), emptyCombinedPositionRow()]);
      onNotice("複数メーターと共通の按分設定を保存しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const wouldCreateChildCycle = (meterId: string, candidateId: string) => {
    const pending = [candidateId];
    const visited = new Set<string>();
    while (pending.length) {
      const currentId = pending.pop()!;
      if (currentId === meterId) return true;
      if (visited.has(currentId)) continue;
      visited.add(currentId);
      const current = orderedMeters.find((row) => row.asset_meter_id === currentId);
      pending.push(...(current?.child_meter_ids ?? (current?.parent_meter_id ? [current.parent_meter_id] : [])));
    }
    return false;
  };
  const openAdjustment = (meter: MeterReadingRow) => {
    setAdjustmentMeterId(meter.asset_meter_id);
    setAdjustmentDraft({
      method: meter.billing_adjustment_method ?? "ratio",
      order: meter.billing_adjustment_order ?? "after_children",
      percent: meter.billing_adjustment_percent == null ? "" : String(meter.billing_adjustment_percent),
      numerator: meter.billing_adjustment_numerator == null ? "" : String(meter.billing_adjustment_numerator),
      denominator: meter.billing_adjustment_denominator == null ? "" : String(meter.billing_adjustment_denominator),
      roundingDigits: meter.billing_adjustment_rounding_digits ?? meter.subItem.aggregation_decimal_digits,
      roundingMode: meter.billing_adjustment_rounding_mode ?? meter.subItem.usage_rounding_mode,
      note: meter.billing_adjustment_note ?? "",
    });
  };
  const saveAdjustment = async () => {
    if (!adjustmentMeterId) return;
    const percent = adjustmentDraft.percent === "" ? null : Number(adjustmentDraft.percent);
    const numerator = adjustmentDraft.numerator === "" ? null : Number(adjustmentDraft.numerator);
    const denominator = adjustmentDraft.denominator === "" ? null : Number(adjustmentDraft.denominator);
    if (adjustmentDraft.method === "percent" && (percent == null || !Number.isFinite(percent) || percent < 0)) {
      onError("0以上の割合（％）を入力してください。");
      return;
    }
    if (adjustmentDraft.method === "ratio" && (
      numerator == null || !Number.isFinite(numerator) || numerator < 0 ||
      denominator == null || !Number.isFinite(denominator) || denominator <= 0
    )) {
      onError("割合計算の分子は0以上、分母は0より大きい値を入力してください。");
      return;
    }
    setSaving(true);
    onError("");
    try {
      await saveMeterBillingAdjustment(supabase!, adjustmentMeterId, {
        enabled: true,
        method: adjustmentDraft.method,
        percent,
        numerator,
        denominator,
        note: adjustmentDraft.note,
        order: adjustmentDraft.order,
        roundingDigits: adjustmentDraft.roundingDigits,
        roundingMode: adjustmentDraft.roundingMode,
      });
      await onChanged();
      setAdjustmentMeterId(null);
      onNotice("メーターの補正設定を保存しました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const openFixedValue = (meter: MeterReadingRow) => {
    setFixedValueMeterId(meter.asset_meter_id);
    setFixedValueDraft({ mode: meter.fixedValue?.mode ?? "usage", usage: meter.fixedValue ? String(meter.fixedValue.usage) : "", amount: meter.fixedValue?.amount == null ? "" : String(meter.fixedValue.amount) });
  };
  const saveFixedValue = async () => {
    if (!fixedValueMeterId) return;
    const usage = Number(fixedValueDraft.usage);
    const amount = Number(fixedValueDraft.amount);
    if (!Number.isFinite(usage) || usage < 0 || (fixedValueDraft.mode === "usage_amount" && (!Number.isFinite(amount) || amount < 0))) { onError("0以上の固定使用量・金額を入力してください。"); return; }
    setSaving(true);
    const { error } = await supabase!.from("asset_meter").update({ fixed_value_mode: fixedValueDraft.mode, fixed_usage_amount: usage, fixed_billed_amount: fixedValueDraft.mode === "usage_amount" ? amount : null }).eq("asset_meter_id", fixedValueMeterId);
    setSaving(false);
    if (error) { onError(error.message); return; }
    setFixedValueMeterId(null); await onChanged(); onNotice("固定値設定を保存しました。");
  };
  const disableFixedValue = async (meter: MeterReadingRow) => {
    setSaving(true);
    const { error } = await supabase!.from("asset_meter").update({ fixed_value_mode: null, fixed_usage_amount: null, fixed_billed_amount: null }).eq("asset_meter_id", meter.asset_meter_id);
    setSaving(false);
    if (error) { onError(error.message); return; }
    await onChanged(); onNotice("固定値設定を解除しました。");
  };
  const openSurchargeMode = (meter: MeterReadingRow) => {
    setSurchargeMeterId(meter.asset_meter_id);
    setSurchargeModeDraft(meter.surcharge_exclusion_mode ?? 'exclude_all');
  };
  const saveSurchargeMode = async () => {
    if (!surchargeMeterId) return;
    setSaving(true);
    const { error } = await supabase!.from('asset_meter').update({ surcharge_exclusion_mode: surchargeModeDraft }).eq('asset_meter_id', surchargeMeterId);
    setSaving(false);
    if (error) { onError(error.message); return; }
    setSurchargeMeterId(null);
    await onChanged();
    onNotice('増額分設定を保存しました。');
  };
  const disableSurchargeMode = async (meter: MeterReadingRow) => {
    setSaving(true);
    const { error } = await supabase!.from('asset_meter').update({ surcharge_exclusion_mode: null }).eq('asset_meter_id', meter.asset_meter_id);
    setSaving(false);
    if (error) { onError(error.message); return; }
    await onChanged();
    onNotice('増額分設定を解除しました。');
  };
  const chooseTenant = async () => {
    if (!tenantSelectionMeterId || !tenantSelectionDraft) return;
    const value = `tenant:${tenantSelectionDraft}`;
    if (tenantSelectionMeterId === "__new__") setUnitId(value);
    else await changeUnit(tenantSelectionMeterId, value);
    setTenantSelectionMeterId(null);
  };
  const disableAdjustment = async (meter: MeterReadingRow) => {
    setSaving(true);
    onError("");
    try {
      await saveMeterBillingAdjustment(supabase!, meter.asset_meter_id, {
        enabled: false,
        method: meter.billing_adjustment_method ?? "ratio",
        percent: meter.billing_adjustment_percent,
        numerator: meter.billing_adjustment_numerator,
        denominator: meter.billing_adjustment_denominator,
        note: meter.billing_adjustment_note ?? "",
        order: meter.billing_adjustment_order ?? "after_children",
        roundingDigits: meter.billing_adjustment_rounding_digits,
        roundingMode: meter.billing_adjustment_rounding_mode,
      });
      await onChanged();
      onNotice("メーターの補正を無効にしました。");
    } catch (reason) {
      onError((reason as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
    <section className="meter-settings">
      <div className="meter-settings-toolbar">
        <strong>メーター設定</strong>
        <div className="meter-settings-actions">
          {specialCalculationControls}
          <button type="button" disabled={saving || tags.length === 0} onClick={() => openTagEditor()}>タグ編集</button>
        </div>
      </div>
      <div className="meter-display-settings">
        <label>データ入力方法<select value={inputMode} onChange={(event) => setInputMode(event.target.value as "usage" | "reading" | "mixed")}><option value="reading">すべて読取値を入力</option><option value="usage">すべて使用量を入力</option><option value="mixed">メーターごとに選択</option></select></label>
        <label className={inputMode === "usage" ? "disabled-setting" : ""}>検針値入力表示桁数<input type="number" min={0} max={3} step={1} value={readingDecimalDigits} disabled={inputMode === "usage"} onChange={(event) => setReadingDecimalDigits(Math.min(3, Math.max(0, Number(event.target.value))))} /></label>
        <label>使用量入力桁数<input type="number" min={0} max={3} step={1} value={inputDecimalDigits} onChange={(event) => setInputDecimalDigits(Math.min(3, Math.max(0, Number(event.target.value))))} /></label>
        <label>使用量集計桁数<input type="number" min={0} max={3} step={1} value={aggregationDecimalDigits} onChange={(event) => setAggregationDecimalDigits(Math.min(3, Math.max(0, Number(event.target.value))))} /></label>
        <label>使用量の小数点処理<select value={usageRoundingMode} onChange={(event) => setUsageRoundingMode(event.target.value as "floor" | "round" | "ceil")}><option value="ceil">切り上げ</option><option value="round">四捨五入</option><option value="floor">切り捨て</option></select></label>
        <div className="meter-display-options">
          <label className="checkbox-label variable-price-checkbox"><input type="checkbox" checked={variablePriceForUnpricedOnly} onChange={(event) => setVariablePriceForUnpricedOnly(event.target.checked)} />単価未設定のテナントのみ変動単価を使用</label>
          <label className="checkbox-label show-exchanged-checkbox"><input type="checkbox" checked={showExchangedMeters} onChange={(event) => setShowExchangedMeters(event.target.checked)} />交換済みメーターを表示</label>
        </div>
        <button type="button" className="primary compact meter-display-save" disabled={saving} onClick={() => void saveDisplaySettings()}>{saving ? "保存中…" : "設定を保存"}</button>
      </div>
      <div className="table-wrap">
        <ResizableTable className="workspace-data-table meter-settings-table" storageKey="meter-settings-common-v8" columnGroups={["drag", "tag", "meter", "unit", "input-method", "input-digits", "parent-meter", "adjustment", "fixed-value", "surcharge-exclusion", "tag-line-item", "action", "exchange-date"]}>
          <thead><tr><ColumnHeader columnGroup="drag" /><ColumnHeader columnGroup="tag">タグ</ColumnHeader><ColumnHeader columnGroup="meter">メーター名</ColumnHeader><ColumnHeader columnGroup="unit">設置区画</ColumnHeader><ColumnHeader columnGroup="input-method">読取値入力</ColumnHeader><ColumnHeader columnGroup="input-digits">個別入力設定</ColumnHeader><ColumnHeader columnGroup="parent-meter">子メーター</ColumnHeader><ColumnHeader columnGroup="adjustment">補正設定</ColumnHeader><ColumnHeader columnGroup="fixed-value">固定値登録</ColumnHeader><ColumnHeader columnGroup="surcharge-exclusion">増額分設定</ColumnHeader><ColumnHeader columnGroup="tag-line-item">タグの明細を採用</ColumnHeader><ColumnHeader columnGroup="action" /><ColumnHeader columnGroup="exchange-date" /></tr></thead>
          <tbody>
            {settingsVisibleMeters.map((meter) => {
              const latestExchange = meter.exchanges?.slice(-1)[0];
              const assignment = activeAssignment(meter);
              const combinedAllocation = meter.allocation_common_source_meter_ids.length > 0 && activeAssignments(meter).some((row) => row.allocation_method === "area" || row.allocation_method === "ratio");
              const allocationSourceSetting = meter.is_allocation_source || isCombinedPositionSource(meter);
              const allocationParentMeter = allocationSourceSetting
                ? orderedMeters.find((candidate) =>
                    candidate.assignments.some((row) => row.allocation_source_meter_id === meter.asset_meter_id) ||
                    candidate.allocation_common_source_meter_ids.includes(meter.asset_meter_id),
                  )
                : undefined;
              return (<Fragment key={meter.asset_meter_id}>
                {showExchangedMeters && meter.exchanges?.map((exchange, exchangeIndex) => <tr className="exchanged-meter-row" key={`${meter.asset_meter_id}:old:${exchange.date}`}>
                  <td className="drag-cell">—</td><td>—</td><td>—</td>
                  <td><input aria-label={`${exchange.oldName}の旧メーター名`} value={exchange.oldName} disabled /></td>
                  <td><select aria-label={`${exchange.oldName}の旧設置区画`} value={assignment?.unit_id ?? ""} disabled><option value={assignment?.unit_id ?? ""}>{assignment?.unit?.unit_name || assignment?.unit?.unit_code || "未割当"}</option></select></td>
                  <td colSpan={6}>交換済み・編集不可</td>
                  <td />
                  <td className="exchange-date-label">{Number(exchange.date.slice(5, 7))}/{Number(exchange.date.slice(8, 10))}取外{exchangeIndex < (meter.exchanges?.length ?? 0) - 1 ? `（${exchange.newName}へ交換）` : ""}</td>
                </tr>)}
                <tr
                  className={draggingMeterId === meter.asset_meter_id ? "is-dragging" : ""}
                  onDragOver={(event) => event.preventDefault()}
                  onDrop={() => void moveMeter(meter.asset_meter_id)}
                >
                  <td className="drag-cell">
                    <span
                      className="drag-handle"
                      draggable
                      title="ドラッグして並べ替え"
                      onDragStart={() => setDraggingMeterId(meter.asset_meter_id)}
                      onDragEnd={() => setDraggingMeterId(null)}
                    >⠿</span>
                  </td>
                  <td>
                    <select className="meter-tag-select" value={meter.tag?.asset_meter_tag_id ?? ""} style={meter.tag ? { backgroundColor: meter.tag.color, color: readableTextColor(meter.tag.color) } : undefined} disabled={saving} onChange={(event) => void changeTag(meter, event.target.value)}>
                      <option value="">—</option>
                      {tags.map((tag) => <option key={tag.asset_meter_tag_id} value={tag.asset_meter_tag_id}>{tag.tag_name}</option>)}
                      <option value="__new__">＋ 新規タグを追加</option>
                    </select>
                  </td>
                  {meter.specialCalculation ? (
                    <>
                      <td><div className="meter-name-editor"><input value={meter.specialCalculation.name} disabled aria-label={`${meter.specialCalculation.name}のメーター名`} /></div></td>
                      <td><div className="unit-assignment-control"><select value={assignment?.tenant_id ? "__tenant_only__" : assignment?.unit_id ?? ""} disabled={saving} onChange={(event) => { if (event.target.value === "__tenant_only__") { setTenantSelectionDraft(assignment?.tenant_id ?? tenantOnlyOptions[0]?.[0] ?? ""); setTenantSelectionMeterId(meter.asset_meter_id); } else void changeUnit(meter.asset_meter_id, event.target.value); }}><option value="" disabled>設置先を選択</option><option value="__tenant_only__">テナントのみを選択</option>{sortedUnits.map((unit) => <option key={unit.unit_id} value={unit.unit_id}>{unitOptionLabel(unit)}</option>)}</select></div></td>
                      <td colSpan={5} className="special-calculation-settings-note">特殊計算の出力行</td>
                    </>
                  ) : allocationSourceSetting ? (
                    <>
                      <td>
                        <div className="meter-name-editor">
                          <input aria-label={`${combinedPositionName(meter)}の按分名`} value={combinedPositionName(meter)} disabled />
                        </div>
                      </td>
                      <td colSpan={6} className="allocation-source-settings-note">（メーター「{allocationParentMeter?.meter_label ?? allocationParentMeter?.meter_code ?? "未設定"}」の使用量から按分）</td>
                    </>
                  ) : <>
                  <td>
                    <div className="meter-name-editor">
                      {(meter.child_meter_ids?.length > 0 || meter.parent_meter_id) && <span className="child-meter-mark">↳ 親</span>}
                      <input
                        aria-label={`${meter.meter_code}のメーター名`}
                        value={combinedAllocation ? meter.meter_label ?? meter.meter_code : meterNameDrafts[meter.asset_meter_id] ?? meter.meter_code}
                        disabled={saving || combinedAllocation}
                        onChange={(event) => setMeterNameDrafts((current) => ({ ...current, [meter.asset_meter_id]: event.target.value }))}
                        onBlur={(event) => void renameMeter(meter, event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") event.currentTarget.blur();
                          if (event.key === "Escape") {
                            setMeterNameDrafts((current) => ({ ...current, [meter.asset_meter_id]: meter.meter_code }));
                            event.currentTarget.blur();
                          }
                        }}
                      />
                    </div>
                  </td>
                  <td>
                    <div className={`unit-assignment-control ${combinedAllocation || activeAssignments(meter).length > 1 && !meter.is_allocation_source ? "has-allocation-settings" : ""}`}>
                      <select disabled={meter.is_allocation_source || combinedAllocation} title={combinedAllocation ? "合算按分設定から変更してください" : meter.is_allocation_source ? "按分設定から変更してください" : undefined} value={meter.is_rate_source && allowsRateSource ? rateSourceUnitValue : activeAssignments(meter).length > 1 ? "__multiple__" : assignment?.tenant_id ? "__tenant_only__" : assignment?.unit_id ?? ""} onChange={(event) => { if (event.target.value === "__tenant_only__") { setTenantSelectionDraft(assignment?.tenant_id ?? tenantOnlyOptions[0]?.[0] ?? ""); setTenantSelectionMeterId(meter.asset_meter_id); } else void changeUnit(meter.asset_meter_id, event.target.value); }}>
                        {allowsRateSource && <option value={rateSourceUnitValue}>大元メーター</option>}
                        <option value="__multiple__">複数区画を選択</option>
                        <option value="" disabled>区画を選択</option>
                        <option value="__tenant_only__">テナントのみを選択</option>
                        {sortedUnits.map((unit) => (
                          <option key={unit.unit_id} value={unit.unit_id}>
                            {unitOptionLabel(unit)}
                          </option>
                        ))}
                      </select>
                      {combinedAllocation ? <button type="button" onClick={() => openCombinedAllocation(meter)}>按分設定</button>
                        : activeAssignments(meter).length > 1 && !meter.is_allocation_source ? <button type="button" onClick={() => void changeUnit(meter.asset_meter_id, "__multiple__")}>按分設定</button>
                        : null}
                    </div>
                  </td>
                  <td><input type="checkbox" aria-label={`${meter.meter_code}を読取値で入力`} checked={effectiveInputMode(meter) === "reading"} disabled={saving || meter.subItem.input_mode === "reading" || (meter.subItem.input_mode !== "mixed" && !isAllocationDisplayParent(meter))} title={meter.subItem.input_mode === "mixed" || isAllocationDisplayParent(meter) ? undefined : "メーターごとに選択する設定で変更できます"} onChange={(event) => void changeInputOverride(meter, event.target.checked)} /></td>
                  <td><div className="meter-adjustment-control">
                    <input type="checkbox" aria-label={`${meter.meter_code}の個別入力設定`} checked={meter.reading_decimal_digits != null || meter.usage_input_decimal_digits != null} disabled={saving || meter.is_allocation_source} onChange={(event) => event.target.checked ? openInputDigits(meter) : void disableInputDigits(meter)} />
                    {(meter.reading_decimal_digits != null || meter.usage_input_decimal_digits != null) && <button type="button" className="meter-adjustment-status" onClick={() => openInputDigits(meter)}>設定済み</button>}
                  </div></td>
                  <td>
                    {!meter.is_rate_source && !meter.is_allocation_source ? (
                      <div className="meter-adjustment-control">
                        <input type="checkbox" aria-label={`${meter.meter_code}の子メーター設定`} checked={(meter.child_meter_ids?.length ?? 0) > 0 || Boolean(meter.parent_meter_id)} disabled={saving} onChange={(event) => event.target.checked ? (setChildMeterDraft(meter.child_meter_ids?.length ? meter.child_meter_ids : meter.parent_meter_id ? [meter.parent_meter_id] : []), setChildMeterId(meter.asset_meter_id)) : void disableChildren(meter)} />
                        {((meter.child_meter_ids?.length ?? 0) > 0 || meter.parent_meter_id) && <button type="button" className="meter-adjustment-status" disabled={saving} onClick={() => { setChildMeterDraft(meter.child_meter_ids?.length ? meter.child_meter_ids : meter.parent_meter_id ? [meter.parent_meter_id] : []); setChildMeterId(meter.asset_meter_id); }}>設定済み</button>}
                      </div>
                    ) : null}
                  </td>
                  <td>
                    <div className="meter-adjustment-control">
                      <input
                        type="checkbox"
                        aria-label={`${meter.meter_code}の使用量補正`}
                        checked={meter.billing_adjustment_enabled}
                        disabled={saving || meter.is_allocation_source}
                        title={meter.is_allocation_source ? "按分用メーターでは編集できません" : undefined}
                        onChange={(event) => event.target.checked ? openAdjustment(meter) : void disableAdjustment(meter)}
                      />
                      {meter.billing_adjustment_enabled && (
                        <button type="button" className="meter-adjustment-status" disabled={meter.is_allocation_source} onClick={() => openAdjustment(meter)}>設定済み</button>
                      )}
                    </div>
                  </td>
                  <td><div className="meter-adjustment-control"><input type="checkbox" aria-label={`${meter.meter_code}の固定値登録`} checked={Boolean(meter.fixedValue)} disabled={saving || meter.is_allocation_source || Boolean(meter.specialCalculation)} onChange={(event) => event.target.checked ? openFixedValue(meter) : void disableFixedValue(meter)} />{meter.fixedValue && <button type="button" className="meter-adjustment-status" onClick={() => openFixedValue(meter)}>設定済み</button>}</div></td>
                  </>}
                  <td><div className="meter-adjustment-control"><input type="checkbox" aria-label={`${meter.meter_code}の増額分設定`} checked={Boolean(meter.surcharge_exclusion_mode)} disabled={saving || meter.subItem.category !== 'electric' || meter.is_rate_source || allocationSourceSetting} title={meter.subItem.category !== 'electric' ? '電気メーターで設定できます' : meter.is_rate_source || allocationSourceSetting ? '請求使用量のないメーターでは設定できません' : undefined} onChange={(event) => event.target.checked ? openSurchargeMode(meter) : void disableSurchargeMode(meter)} />{meter.surcharge_exclusion_mode && <button type="button" className="meter-adjustment-status" disabled={saving} onClick={() => openSurchargeMode(meter)}>{meter.surcharge_exclusion_mode === 'exclude_all' ? '計算・請求から除外' : '請求のみ除外'}</button>}</div></td>
                  <td><input type="checkbox" aria-label={`${meter.meter_code}でタグの請求明細項目を採用`} checked={meter.use_tag_billing_line_item} disabled={saving || allocationSourceSetting || activeAssignments(meter).length > 1 || !meter.tag?.asset_billing_line_item_id} title={activeAssignments(meter).length > 1 ? "按分設定で按分先ごとに指定してください" : !meter.tag?.asset_billing_line_item_id ? "タグ編集で請求明細項目を設定してください" : undefined} onChange={(event) => void changeTagBillingLineItemUse(meter, event.target.checked)} /></td>
                  <td><div className="meter-row-actions">{!allocationSourceSetting && !meter.specialCalculation && <><button type="button" className="meter-exchange-button" disabled={saving} onClick={() => { setExchangeMeterId(meter.asset_meter_id); setExchangeDraft({ name: meter.meter_code, date: "" }); }}>メーター交換</button><button className="danger-text" onClick={() => void remove(meter)}>削除</button></>}</div></td>
                  <td className="exchange-date-label">{latestExchange && `${Number(latestExchange.date.slice(5, 7))}/${Number(latestExchange.date.slice(8, 10))}取付`}</td>
                </tr>
              </Fragment>);
            })}
          </tbody>
        </ResizableTable>
      </div>
      <div className={`meter-add-form ${lockedSubItemId ? "is-locked" : ""}`}>
        {!lockedSubItemId && <label>
          小分類
          <select value={subItemId} onChange={(event) => setSubItemId(event.target.value)}>
            {subItems.map((item) => (
              <option key={item.asset_meter_sub_item_id} value={item.asset_meter_sub_item_id}>
                {labels[item.category]} / {item.sub_item_name}
              </option>
            ))}
          </select>
        </label>}
        <label>タグ<select value={newMeterTagId} disabled={saving} onChange={(event) => changeNewMeterTag(event.target.value)}><option value="">—</option>{tags.map((tag) => <option key={tag.asset_meter_tag_id} value={tag.asset_meter_tag_id}>{tag.tag_name}</option>)}<option value="__new__">＋ 新規タグを追加</option></select></label>
        <label>メーター番号<input value={meterCode} onChange={(event) => setMeterCode(event.target.value)} /></label>
        <label>区画<select value={unitId.startsWith("tenant:") ? "__tenant_only__" : unitId} onChange={(event) => { if (event.target.value === "__tenant_only__") { setTenantSelectionDraft(unitId.startsWith("tenant:") ? unitId.slice(7) : tenantOnlyOptions[0]?.[0] ?? ""); setTenantSelectionMeterId("__new__"); } else setUnitId(event.target.value); }}>{allowsRateSource && <option value={rateSourceUnitValue}>大元メーター</option>}<option value="__multiple__">複数区画を選択</option><option value="__tenant_only__">テナントのみを選択</option>{sortedUnits.map((unit) => <option key={unit.unit_id} value={unit.unit_id}>{unitOptionLabel(unit)}</option>)}</select></label>
        <button className="primary compact" disabled={saving || !subItemId || !unitId || !meterCode.trim()} onClick={() => void add()}>{saving ? "追加中…" : "追加"}</button>
      </div>
      <div className="combined-allocation-add"><button type="button" disabled={saving || !activeSubItem} onClick={openNewCombinedAllocation}>複数メーター合算按分</button></div>
    </section>
    {(tagMeterId || editingTagId) && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={closeTagModal}>
        <section className="rollover-modal meter-tag-modal" role="dialog" aria-modal="true" aria-labelledby="meter-tag-title" onMouseDown={(event) => event.stopPropagation()}>
          <header>
            <div><span>メーター設定</span><h2 id="meter-tag-title">{editingTagId ? "タグを編集" : "新規タグを追加"}</h2></div>
            <button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={saving} onClick={closeTagModal}>×</button>
          </header>
          <div className="meter-tag-form">
            {editingTagId && <label>編集するタグ<select value={editingTagId} onChange={(event) => openTagEditor(event.target.value)}>{tags.map((tag) => <option key={tag.asset_meter_tag_id} value={tag.asset_meter_tag_id}>{tag.tag_name}</option>)}</select></label>}
            <label>タグ名<input autoFocus maxLength={40} value={tagDraft.name} placeholder="例：動力" onChange={(event) => setTagDraft((current) => ({ ...current, name: event.target.value }))} /></label>
            <label>請求明細項目<select value={tagDraft.lineItemId} onChange={(event) => setTagDraft((current) => ({ ...current, lineItemId: event.target.value }))}><option value="">未設定（小分類の項目を使用）</option>{billingLineItems.filter((line) => line.utility_category === activeSubItem?.category && !line.is_surcharge).map((line) => <option key={line.asset_billing_line_item_id} value={line.asset_billing_line_item_id}>{line.display_name || line.line_item_name}</option>)}</select></label>
            <fieldset className="meter-tag-color-field"><legend>色</legend><div className="meter-tag-palette" role="radiogroup" aria-label="タグの色">{meterTagPalette.map((color, index) => <button key={`${color}-${index}`} type="button" role="radio" aria-checked={tagDraft.color === color} aria-label={`色 ${color}`} className={tagDraft.color === color ? "selected" : ""} style={{ backgroundColor: color }} onClick={() => setTagDraft((current) => ({ ...current, color }))} />)}</div><span className="meter-tag-preview" style={{ backgroundColor: tagDraft.color, color: readableTextColor(tagDraft.color) }}>{tagDraft.name.trim() || "タグ"}</span></fieldset>
          </div>
          <footer>
            {editingTagId && <button type="button" className="danger-text" disabled={saving} onClick={() => void removeEditingTag()}>タグを削除</button>}
            <button type="button" className="primary" disabled={saving || !tagDraft.name.trim()} onClick={() => void saveTagDraft()}>{saving ? "保存中…" : editingTagId ? "変更を保存" : "追加して選択"}</button>
          </footer>
        </section>
      </div>
    )}
    {exchangeMeterId && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setExchangeMeterId(null)}>
        <section className="rollover-modal meter-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="meter-exchange-title" onMouseDown={(event) => event.stopPropagation()}>
          <header><div><span>メーター設定</span><h2 id="meter-exchange-title">メーター交換</h2></div><button type="button" className="rollover-modal-close" aria-label="閉じる" onClick={() => setExchangeMeterId(null)}>×</button></header>
          <p>交換日を境に旧メーターと新メーターの使用量を分けます。名称をそのまま引き継ぐこともできます。</p>
          <div className="meter-adjustment-form"><label>交換後のメーター名<input autoFocus value={exchangeDraft.name} onChange={(event) => setExchangeDraft((current) => ({ ...current, name: event.target.value }))} /></label><label>交換日<input type="date" value={exchangeDraft.date} onChange={(event) => setExchangeDraft((current) => ({ ...current, date: event.target.value }))} /></label></div>
          <footer><button type="button" className="primary" disabled={saving || !exchangeDraft.name.trim() || !exchangeDraft.date} onClick={() => { if (!exchangeMeterId) return; setSaving(true); onError(""); void exchangeMeter(supabase!, exchangeMeterId, exchangeDraft.date, exchangeDraft.name).then(async () => { setExchangeMeterId(null); await onChanged(); onNotice("メーター交換を登録しました。"); }).catch((reason: Error) => onError(reason.message)).finally(() => setSaving(false)); }}>{saving ? "保存中…" : "交換を登録"}</button></footer>
        </section>
      </div>
    )}
    {tenantSelectionMeterId && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setTenantSelectionMeterId(null)}>
        <section className="rollover-modal meter-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="tenant-selection-title" onMouseDown={(event) => event.stopPropagation()}>
          <header><div><span>メーター設定</span><h2 id="tenant-selection-title">テナントのみを選択</h2></div><button type="button" className="rollover-modal-close" aria-label="閉じる" onClick={() => setTenantSelectionMeterId(null)}>×</button></header>
          <p>区画には紐づけず、選択したテナント全体へメーターを紐づけます。</p>
          <div className="meter-adjustment-form"><label>テナント<select autoFocus value={tenantSelectionDraft} onChange={(event) => setTenantSelectionDraft(event.target.value)}><option value="" disabled>選択してください</option>{tenantOnlyOptions.map(([tenantId, tenantName]) => <option key={tenantId} value={tenantId}>{tenantName}</option>)}</select></label></div>
          <footer><button type="button" className="primary" disabled={saving || !tenantSelectionDraft} onClick={() => void chooseTenant()}>{saving ? "保存中…" : "このテナントを選択"}</button></footer>
        </section>
      </div>
    )}
    {fixedValueMeterId && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setFixedValueMeterId(null)}>
        <section className="rollover-modal meter-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="fixed-value-title" onMouseDown={(event) => event.stopPropagation()}>
          <header><div><span>メーター設定</span><h2 id="fixed-value-title">固定値登録</h2></div><button type="button" className="rollover-modal-close" aria-label="閉じる" onClick={() => setFixedValueMeterId(null)}>×</button></header>
          <p>ここで設定した値を毎月の検針画面へ自動表示します。</p>
          <div className="meter-adjustment-form"><label>固定する内容<select value={fixedValueDraft.mode} onChange={(event) => setFixedValueDraft((current) => ({ ...current, mode: event.target.value as "usage" | "usage_amount" }))}><option value="usage">使用量のみ</option><option value="usage_amount">使用量と金額</option></select></label><label>固定使用量<input type="number" min="0" value={fixedValueDraft.usage} onChange={(event) => setFixedValueDraft((current) => ({ ...current, usage: event.target.value }))} /></label>{fixedValueDraft.mode === "usage_amount" && <label>固定税別金額<input type="number" min="0" value={fixedValueDraft.amount} onChange={(event) => setFixedValueDraft((current) => ({ ...current, amount: event.target.value }))} /></label>}</div>
          <footer><button type="button" className="primary" disabled={saving || fixedValueDraft.usage === "" || (fixedValueDraft.mode === "usage_amount" && fixedValueDraft.amount === "")} onClick={() => void saveFixedValue()}>{saving ? "保存中…" : "固定値を保存"}</button></footer>
        </section>
      </div>
    )}
    {surchargeMeterId && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setSurchargeMeterId(null)}>
        <section className="rollover-modal meter-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="surcharge-mode-title" onMouseDown={(event) => event.stopPropagation()}>
          <header><div><span>メーター設定</span><h2 id="surcharge-mode-title">増額分設定</h2></div><button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={saving} onClick={() => setSurchargeMeterId(null)}>×</button></header>
          <p>このメーターの使用量に適用します。複数の区画・テナントに按分している場合は、すべての按分先で同じ設定になります。</p>
          <div className="meter-adjustment-form"><label>除外方法<select value={surchargeModeDraft} onChange={(event) => setSurchargeModeDraft(event.target.value as Exclude<SurchargeExclusionMode, null>)}><option value="exclude_all">増額分単価計算に含めず、請求もしない</option><option value="exclude_billing">増額分単価計算に含め、請求はしない</option></select></label></div>
          <footer><button type="button" className="primary" disabled={saving} onClick={() => void saveSurchargeMode()}>{saving ? '保存中…' : '増額分設定を保存'}</button></footer>
        </section>
      </div>
    )}
    {allocationMeterId && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setAllocationMeterId(null)}>
        <section className="rollover-modal meter-allocation-modal" role="dialog" aria-modal="true" aria-labelledby="meter-allocation-title" onMouseDown={(event) => event.stopPropagation()}>
          <header>
            <div><span>メーター設定</span><h2 id="meter-allocation-title">複数区画への按分設定</h2></div>
            <button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={saving} onClick={() => setAllocationMeterId(null)}>×</button>
          </header>
          <div className="meter-allocation-form">
            <label>按分方法<select value={allocationMethod} onChange={(event) => setAllocationMethod(event.target.value as "area" | "ratio" | "meter_usage")}><option value="area">面積（㎡）で按分</option><option value="ratio">任意の比率で按分</option><option value="meter_usage">按分用メーターの使用量で按分</option></select></label>
            {allocationMethod === "meter_usage" ? <>
              <div className="meter-allocation-list meter-source-list">
                <div className="meter-source-head draggable-source-head"><span /><span>メーター名</span><span>タグ</span><span>紐づけ先（区画・共用部）</span><span /></div>
                {allocationSourceRows.map((row) => <div className={`meter-source-row draggable-source-row ${draggingAllocationSourceKey === row.key ? "is-dragging" : ""}`} key={row.key} onDragOver={(event) => { if (draggingAllocationSourceKey) event.preventDefault(); }} onDrop={(event) => { event.preventDefault(); const sourceKey = draggingAllocationSourceKey || event.dataTransfer.getData("text/plain"); setDraggingAllocationSourceKey(null); if (!sourceKey || sourceKey === row.key) return; setAllocationSourceRows((current) => { const from = current.findIndex((candidate) => candidate.key === sourceKey); const to = current.findIndex((candidate) => candidate.key === row.key); if (from < 0 || to < 0) return current; const next = [...current]; const [moved] = next.splice(from, 1); next.splice(to, 0, moved); return next; }); }}>
                  <span className="drag-handle" draggable role="button" tabIndex={0} aria-label={`${row.name || "按分用メーター"}をドラッグして並べ替え`} title="ドラッグして並べ替え" onDragStart={(event) => { setDraggingAllocationSourceKey(row.key); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", row.key); }} onDragEnd={() => setDraggingAllocationSourceKey(null)}>⠿</span>
                  <span className="meter-source-display-name" title={row.name}>{row.name}</span>
                  <select disabled={row.existing || row.unitId === "__common__"} value={row.tagId} style={tags.find((tag) => tag.asset_meter_tag_id === row.tagId) ? { backgroundColor: tags.find((tag) => tag.asset_meter_tag_id === row.tagId)!.color, color: readableTextColor(tags.find((tag) => tag.asset_meter_tag_id === row.tagId)!.color) } : undefined} onChange={(event) => setAllocationSourceRows((current) => current.map((candidate) => candidate.key === row.key ? { ...candidate, tagId: event.target.value } : candidate))}><option value="">—</option>{tags.map((tag) => <option key={tag.asset_meter_tag_id} value={tag.asset_meter_tag_id}>{tag.tag_name}</option>)}</select>
                  <select disabled={row.existing} value={row.unitId} onChange={(event) => setAllocationSourceRows((current) => current.map((candidate) => candidate.key === row.key ? { ...candidate, unitId: event.target.value, ...(event.target.value === "__common__" ? { tagId: "" } : {}) } : candidate))}><option value="">選択してください</option><option value="__common__">共用部</option>{sortedUnits.map((unit) => <option key={unit.unit_id} value={unit.unit_id}>{unitOptionLabel(unit)}</option>)}</select>
                  <span className="meter-source-actions">
                    <button type="button" className="danger-text" onClick={() => {
                      if (row.sourceMeterId && !row.existing) setRemovedAllocationSourceMeterIds((current) => [...current, row.sourceMeterId]);
                      setAllocationSourceRows((current) => current.filter((candidate) => candidate.key !== row.key));
                    }}>削除</button>
                  </span>
                </div>)}
              </div>
              <button type="button" className="meter-source-add" onClick={() => { setAllocationSourceAddKind("new"); setAllocationSourceAddMeterId(""); setAllocationSourceAddName(""); setAllocationSourceAddTagId(""); setAllocationSourceAddOpen(true); }}>＋ メーターを追加</button>
              <div className="allocation-target-tag-settings">
                <h3>紐づけ先ごとの請求明細</h3>
                <p>同じ区画に複数の按分用メーターがある場合も、区画ごとに一度だけ設定します。</p>
                {[...new Set(allocationSourceRows.map((row) => row.unitId).filter((id) => id && id !== "__common__"))].map((targetId) => {
                  const targetRows = allocationSourceRows.filter((row) => row.unitId === targetId);
                  const tagIds = targetRows.map((row) => row.tagId);
                  const canUseTagLineItem = tagIds.every((tagId) => Boolean(tags.find((tag) => tag.asset_meter_tag_id === tagId)?.asset_billing_line_item_id)) && new Set(tagIds).size === 1;
                  const target = sortedUnits.find((unit) => unit.unit_id === targetId);
                  return <label className="allocation-target-tag-row" key={targetId}>
                    <span>{target ? unitOptionLabel(target) : targetId}</span>
                    <span className="allocation-target-tag-toggle"><span>タグの明細を採用</span><input type="checkbox" checked={Boolean(allocationTagBillingByUnit[targetId])} onChange={(event) => setAllocationTagBillingByUnit((current) => ({ ...current, [targetId]: event.target.checked }))} /></span>
                    {allocationTagBillingByUnit[targetId] && !canUseTagLineItem && <small className="allocation-tag-warning">紐づく全メーターに同じタグを指定し、そのタグの請求明細項目を設定してください。</small>}
                  </label>;
                })}
              </div>
            </> : <div className="meter-allocation-list">
              <div className="meter-allocation-head with-tag-billing"><span>選択</span><span>区画</span><span>{allocationMethod === "area" ? "面積（㎡）" : "比率"}</span><span>タグ明細採用</span></div>
              {sortedUnits.map((unit) => {
                const selected = allocationWeights[unit.unit_id] !== undefined;
                return <div className="meter-allocation-row with-tag-billing" key={unit.unit_id}>
                  <input type="checkbox" aria-label={`${unitOptionLabel(unit)}を選択`} checked={selected} onChange={(event) => setAllocationWeights((current) => { const next = { ...current }; if (event.target.checked) next[unit.unit_id] = allocationMethod === "area" ? String(unit.rentable_area_sqm ?? "") : "1"; else delete next[unit.unit_id]; return next; })} />
                  <span>{unitOptionLabel(unit)}</span>
                  {allocationMethod === "area" ? <strong className={Number(unit.rentable_area_sqm) > 0 ? "" : "allocation-missing"}>{unit.rentable_area_sqm == null ? "未登録" : Number(unit.rentable_area_sqm).toLocaleString("ja-JP")}</strong> : <input type="number" min="1" step="1" disabled={!selected} value={selected ? allocationWeights[unit.unit_id] : ""} onChange={(event) => setAllocationWeights((current) => ({ ...current, [unit.unit_id]: event.target.value }))} />}
                  <input type="checkbox" aria-label={`${unitOptionLabel(unit)}でタグの明細を採用`} checked={Boolean(allocationTagBillingByUnit[unit.unit_id])} disabled={!selected} onChange={(event) => setAllocationTagBillingByUnit((current) => ({ ...current, [unit.unit_id]: event.target.checked }))} />
                </div>;
              })}
            </div>}
            <div className="calculator-rounding-settings">
              <label>按分結果の小数桁数<select value={allocationRoundingDigits} onChange={(event) => setAllocationRoundingDigits(Number(event.target.value))}>{[0, 1, 2, 3, 4].map((digits) => <option key={digits} value={digits}>小数第{digits}位まで</option>)}</select></label>
              <label>端数処理<select value={allocationRoundingMode} onChange={(event) => setAllocationRoundingMode(event.target.value as "floor" | "round" | "ceil")}><option value="ceil">切り上げ</option><option value="round">四捨五入</option><option value="floor">切り捨て</option></select></label>
            </div>
            <small>按分計算後、小数第{allocationRoundingDigits + 1}位を{allocationRoundingMode === "ceil" ? "切り上げ" : allocationRoundingMode === "round" ? "四捨五入" : "切り捨て"}、小数第{allocationRoundingDigits}位までの使用量にします。</small>
            <p>{allocationMethod === "meter_usage" ? "各区画に対応する按分用メーターの当月使用量合計を100%として、対象メーターの使用量と金額を按分します。" : `選択した区画の${allocationMethod === "area" ? "面積合計" : "比率合計"}を100%として使用量と金額を按分します。`}</p>
          </div>
          <footer><button type="button" className="primary" disabled={saving} onClick={() => void saveAllocations()}>{saving ? "保存中…" : "按分設定を保存"}</button></footer>
        </section>
      </div>
    )}
    {allocationMeterId && allocationSourceAddOpen && (
      <div className="rollover-modal-backdrop meter-source-add-backdrop" role="presentation" onMouseDown={() => setAllocationSourceAddOpen(false)}>
        <section className="rollover-modal meter-source-add-modal" role="dialog" aria-modal="true" aria-labelledby="meter-source-add-title" onMouseDown={(event) => event.stopPropagation()}>
          <header><div><span>按分設定</span><h2 id="meter-source-add-title">メーターを追加</h2></div><button type="button" className="rollover-modal-close" aria-label="閉じる" onClick={() => setAllocationSourceAddOpen(false)}>×</button></header>
          <div className="meter-allocation-form">
            <label>追加方法<select value={allocationSourceAddKind} onChange={(event) => { setAllocationSourceAddKind(event.target.value as "new" | "existing"); setAllocationSourceAddMeterId(""); }}><option value="new">新しい按分用メーターを作成</option><option value="existing">登録済みメーターを使用</option></select></label>
            {allocationSourceAddKind === "new" ? <><label>メーター名<input type="text" maxLength={80} value={allocationSourceAddName} placeholder="例：按分用①" onChange={(event) => setAllocationSourceAddName(event.target.value)} /></label><label>タグ<select value={allocationSourceAddTagId} style={tags.find((tag) => tag.asset_meter_tag_id === allocationSourceAddTagId) ? { backgroundColor: tags.find((tag) => tag.asset_meter_tag_id === allocationSourceAddTagId)!.color, color: readableTextColor(tags.find((tag) => tag.asset_meter_tag_id === allocationSourceAddTagId)!.color) } : undefined} onChange={(event) => setAllocationSourceAddTagId(event.target.value)}><option value="">タグなし</option>{tags.map((tag) => <option key={tag.asset_meter_tag_id} value={tag.asset_meter_tag_id}>{tag.tag_name}</option>)}</select></label></> : <label>登録済みメーター<select value={allocationSourceAddMeterId} onChange={(event) => setAllocationSourceAddMeterId(event.target.value)}><option value="">選択してください</option>{orderedMeters.filter((meter) => meter.asset_meter_id !== allocationMeterId && !meter.is_allocation_source && meter.subItem.asset_meter_sub_item_id === subItemId && activeAssignment(meter)?.unit_id && !allocationSourceRows.some((row) => row.sourceMeterId === meter.asset_meter_id)).map((meter) => <option key={meter.asset_meter_id} value={meter.asset_meter_id}>{meter.meter_label ?? meter.meter_code}</option>)}</select></label>}
          </div>
          <footer><button type="button" className="primary" disabled={allocationSourceAddKind === "new" ? !allocationSourceAddName.trim() : !allocationSourceAddMeterId} onClick={() => { const source = orderedMeters.find((meter) => meter.asset_meter_id === allocationSourceAddMeterId); setAllocationSourceRows((current) => [...current, allocationSourceAddKind === "existing" && source ? { key: crypto.randomUUID(), sourceMeterId: source.asset_meter_id, name: source.meter_label ?? source.meter_code, tagId: source.tag?.asset_meter_tag_id ?? "", unitId: activeAssignment(source)?.unit_id ?? "", existing: true } : { ...emptyAllocationSourceRow(), name: allocationSourceAddName.trim(), tagId: allocationSourceAddTagId }]); setAllocationSourceAddOpen(false); }}>追加</button></footer>
        </section>
      </div>
    )}
    {combinedAllocationOpen && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setCombinedAllocationOpen(false)}>
        <section className="rollover-modal meter-allocation-modal" role="dialog" aria-modal="true" aria-labelledby="combined-meter-allocation-title" onMouseDown={(event) => event.stopPropagation()}>
          <header>
            <div><span>メーター設定</span><h2 id="combined-meter-allocation-title">複数メーター合算按分{combinedAllocationMeterId ? "を編集" : ""}</h2></div>
            <button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={saving} onClick={() => setCombinedAllocationOpen(false)}>×</button>
          </header>
          <div className="meter-allocation-form">
            <p>合算用メーターを新規追加し、別に追加する表示位置用メーターへ区画と比率を設定します。</p>
            <label>合算名（検針画面のテナント名欄）<input type="text" maxLength={80} value={combinedAllocationName} placeholder="例：3F 空調動力" onChange={(event) => setCombinedAllocationName(event.target.value)} /></label>
            <div className="meter-source-list">
              <div className="meter-source-head"><span>メーター名</span><span /></div>
              {combinedMeterNames.map((name, index) => <div className="meter-source-row" key={index}>
                <input type="text" maxLength={80} value={name} placeholder={`合算用メーター${index + 1}`} onChange={(event) => setCombinedMeterNames((current) => current.map((value, itemIndex) => itemIndex === index ? event.target.value : value))} />
                <button type="button" className="danger-text" disabled={combinedMeterNames.length <= 2} onClick={() => setCombinedMeterNames((current) => current.filter((_, itemIndex) => itemIndex !== index))}>削除</button>
              </div>)}
            </div>
            <button type="button" className="meter-source-add" onClick={() => setCombinedMeterNames((current) => [...current, ""])}>＋ 合算用メーターを追加</button>
            <label>按分方法<select value={combinedAllocationMethod} onChange={(event) => setCombinedAllocationMethod(event.target.value as "area" | "ratio")}><option value="area">面積（㎡）で按分</option><option value="ratio">任意の比率で按分</option></select></label>
            <div className="meter-source-list combined-position-list">
              <div className="combined-position-head"><span>表示位置用メーター名</span><span>紐づける区画</span><span>{combinedAllocationMethod === "area" ? "面積（㎡）" : "比率"}</span><span>位置</span></div>
              {combinedPositionRows.map((row, index) => <div className="combined-position-row" key={row.key}>
                <input type="text" maxLength={80} value={row.name} placeholder={`按分先${index + 1}`} onChange={(event) => setCombinedPositionRows((current) => current.map((candidate) => candidate.key === row.key ? { ...candidate, name: event.target.value } : candidate))} />
                <select value={row.unitId} onChange={(event) => setCombinedPositionRows((current) => current.map((candidate) => candidate.key === row.key ? { ...candidate, unitId: event.target.value } : candidate))}><option value="">区画を選択</option>{sortedUnits.map((unit) => <option key={unit.unit_id} value={unit.unit_id}>{unitOptionLabel(unit)}</option>)}</select>
                {combinedAllocationMethod === "area" ? <strong>{row.unitId ? Number(sortedUnits.find((unit) => unit.unit_id === row.unitId)?.rentable_area_sqm ?? 0).toLocaleString("ja-JP") : "—"}</strong> : <input type="number" min="1" step="1" value={row.weight} onChange={(event) => setCombinedPositionRows((current) => current.map((candidate) => candidate.key === row.key ? { ...candidate, weight: event.target.value } : candidate))} />}
                <span className="combined-unit-order-actions"><button type="button" disabled={index === 0} onClick={() => setCombinedPositionRows((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next; })}>↑</button><button type="button" disabled={index === combinedPositionRows.length - 1} onClick={() => setCombinedPositionRows((current) => { const next = [...current]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; return next; })}>↓</button><button type="button" className="danger-text" disabled={combinedPositionRows.length <= 2} onClick={() => setCombinedPositionRows((current) => current.filter((candidate) => candidate.key !== row.key))}>削除</button></span>
              </div>)}
            </div>
            <button type="button" className="meter-source-add" onClick={() => setCombinedPositionRows((current) => [...current, emptyCombinedPositionRow()])}>＋ 表示位置用の行を追加</button>
            <div className="calculator-rounding-settings">
              <label>按分結果の小数桁数<select value={allocationRoundingDigits} onChange={(event) => setAllocationRoundingDigits(Number(event.target.value))}>{[0, 1, 2, 3, 4].map((digits) => <option key={digits} value={digits}>小数第{digits}位まで</option>)}</select></label>
              <label>端数処理<select value={allocationRoundingMode} onChange={(event) => setAllocationRoundingMode(event.target.value as "floor" | "round" | "ceil")}><option value="ceil">切り上げ</option><option value="round">四捨五入</option><option value="floor">切り捨て</option></select></label>
            </div>
            <small>按分計算後、小数第{allocationRoundingDigits + 1}位を{allocationRoundingMode === "ceil" ? "切り上げ" : allocationRoundingMode === "round" ? "四捨五入" : "切り捨て"}、小数第{allocationRoundingDigits}位までの使用量にします。</small>
          </div>
          <footer><button type="button" className="primary" disabled={saving} onClick={() => void saveCombinedAllocationMeters()}>{saving ? "保存中…" : "メーターと按分設定を保存"}</button></footer>
        </section>
      </div>
    )}
    {inputDigitsMeterId && (() => {
      const meter = orderedMeters.find((candidate) => candidate.asset_meter_id === inputDigitsMeterId);
      if (!meter) return null;
      const inheritedReading = getReadingDecimalDigits(meter.subItem.asset_meter_sub_item_id, meter.subItem.input_decimal_digits);
      const inheritedUsage = meter.subItem.input_decimal_digits;
      return <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setInputDigitsMeterId(null)}>
        <section className="rollover-modal meter-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="input-digits-title" onMouseDown={(event) => event.stopPropagation()}>
          <header>
            <div><span>メーター設定</span><h2 id="input-digits-title">個別入力設定</h2></div>
            <button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={saving} onClick={() => setInputDigitsMeterId(null)}>×</button>
          </header>
          <p>空欄にすると小分類の既定値を使用します。集計桁数と端数処理は変更されません。</p>
          <div className="meter-adjustment-form">
            <label>検針値入力桁数<input type="number" min="0" max="3" step="1" value={inputDigitsDraft.reading} placeholder={`既定: ${inheritedReading}`} onChange={(event) => setInputDigitsDraft((current) => ({ ...current, reading: event.target.value }))} /></label>
            <label>使用量入力桁数<input type="number" min="0" max="3" step="1" value={inputDigitsDraft.usage} placeholder={`既定: ${inheritedUsage}`} onChange={(event) => setInputDigitsDraft((current) => ({ ...current, usage: event.target.value }))} /></label>
          </div>
          <footer><button type="button" className="primary" disabled={saving} onClick={() => void saveInputDigits()}>{saving ? "保存中…" : "個別入力設定を保存"}</button></footer>
        </section>
      </div>;
    })()}
    {childMeterId && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setChildMeterId(null)}>
        <section className="rollover-modal meter-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="child-meter-title" onMouseDown={(event) => event.stopPropagation()}>
          <header>
            <div><span>メーター設定</span><h2 id="child-meter-title">子メーター設定</h2></div>
            <button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={saving} onClick={() => setChildMeterId(null)}>×</button>
          </header>
          <p>親メーターの実測使用量から、選択したすべての子メーターの使用量を差し引きます。</p>
          <div className="meter-adjustment-form">
            {orderedMeters
              .filter((candidate) => candidate.asset_meter_id !== childMeterId && !wouldCreateChildCycle(childMeterId, candidate.asset_meter_id))
              .map((candidate) => (
                <label className="child-meter-option" key={candidate.asset_meter_id}>
                  <input
                    type="checkbox"
                    checked={childMeterDraft.includes(candidate.asset_meter_id)}
                    onChange={(event) => setChildMeterDraft((current) => event.target.checked
                      ? [...new Set([...current, candidate.asset_meter_id])]
                      : current.filter((id) => id !== candidate.asset_meter_id))}
                  />
                  <span>{childMeterOptionLabel(candidate)}</span>
                </label>
              ))}
          </div>
          <footer>
            <button type="button" className="primary" disabled={saving || childMeterDraft.length === 0} onClick={() => void saveChildren()}>{saving ? "保存中…" : "子メーターを保存"}</button>
          </footer>
        </section>
      </div>
    )}
    {adjustmentMeterId && (
      <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !saving && setAdjustmentMeterId(null)}>
        <section className="rollover-modal meter-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="meter-adjustment-title" onMouseDown={(event) => event.stopPropagation()}>
          <header>
            <div><span>メーター設定</span><h2 id="meter-adjustment-title">使用量の補正設定</h2></div>
            <button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={saving} onClick={() => setAdjustmentMeterId(null)}>×</button>
          </header>
          <p>子メーター設定がある場合は、差し引きと補正の適用順を選択できます。</p>
          <div className="meter-adjustment-form">
            {(() => {
              const meter = orderedMeters.find((candidate) => candidate.asset_meter_id === adjustmentMeterId);
              const hasChildren = Boolean((meter?.child_meter_ids?.length ?? 0) > 0 || meter?.parent_meter_id);
              return hasChildren ? <label>子メーター差引との適用順
                <select value={adjustmentDraft.order} onChange={(event) => setAdjustmentDraft((current) => ({ ...current, order: event.target.value as "before_children" | "after_children" }))}>
                  <option value="after_children">子メーターを差し引いてから補正</option>
                  <option value="before_children">補正してから子メーターを差し引く</option>
                </select>
              </label> : null;
            })()}
            <label>補正方法
              <select value={adjustmentDraft.method} onChange={(event) => setAdjustmentDraft((current) => ({ ...current, method: event.target.value as "ratio" | "percent" }))}>
                <option value="ratio">割合計算</option>
                <option value="percent">％計算</option>
              </select>
            </label>
            {adjustmentDraft.method === "percent" ? (
              <label>割合（％）<input type="number" min="0" step="0.01" value={adjustmentDraft.percent} onChange={(event) => setAdjustmentDraft((current) => ({ ...current, percent: event.target.value }))} /></label>
            ) : (
              <div className="meter-adjustment-ratio">
                <label>分子<input type="number" min="0" step="0.01" value={adjustmentDraft.numerator} onChange={(event) => setAdjustmentDraft((current) => ({ ...current, numerator: event.target.value }))} /></label>
                <span>／</span>
                <label>分母<input type="number" min="0.01" step="0.01" value={adjustmentDraft.denominator} onChange={(event) => setAdjustmentDraft((current) => ({ ...current, denominator: event.target.value }))} /></label>
              </div>
            )}
            <div className="calculator-rounding-settings">
              <label>補正後の小数桁数
                <select value={adjustmentDraft.roundingDigits} onChange={(event) => setAdjustmentDraft((current) => ({ ...current, roundingDigits: Number(event.target.value) }))}>
                  {[0, 1, 2, 3, 4].map((digits) => <option key={digits} value={digits}>小数第{digits}位まで</option>)}
                </select>
              </label>
              <label>端数処理
                <select value={adjustmentDraft.roundingMode} onChange={(event) => setAdjustmentDraft((current) => ({ ...current, roundingMode: event.target.value as "floor" | "round" | "ceil" }))}>
                  <option value="ceil">切り上げ</option>
                  <option value="round">四捨五入</option>
                  <option value="floor">切り捨て</option>
                </select>
              </label>
            </div>
            <small>補正計算後、小数第{adjustmentDraft.roundingDigits + 1}位を{adjustmentDraft.roundingMode === "ceil" ? "切り上げ" : adjustmentDraft.roundingMode === "round" ? "四捨五入" : "切り捨て"}、小数第{adjustmentDraft.roundingDigits}位までの使用量にします。</small>
            <label>備考<textarea rows={4} value={adjustmentDraft.note} onChange={(event) => setAdjustmentDraft((current) => ({ ...current, note: event.target.value }))} /></label>
          </div>
          <footer>
            <button type="button" className="primary" disabled={saving} onClick={() => void saveAdjustment()}>{saving ? "保存中…" : "補正を有効にして保存"}</button>
          </footer>
        </section>
      </div>
    )}
    </>
  );
}
function BasicChargeTable({
  contracts,
  billingMonth,
  tenantAdvances,
  chargePeriods,
  category,
  showBasicCharge,
  basicSubItemId,
  monthlyFixedItems,
  focusSubItemId,
  focusMode,
  monthlyFixedCharges,
  allocatedUsages,
  showAllocatedUsage,
  allocatedUsageDigits,
  displayedFixedCharges,
  annualFixedMonths,
  confirmed,
  onMonthlyFixedChange,
}: {
  contracts: ContractUnit[];
  billingMonth: string;
  tenantAdvances: TenantAdvanceBilling[];
  chargePeriods: Record<string, { start: string; end: string }>;
  category: UtilityCategory;
  showBasicCharge: boolean;
  basicSubItemId: string | null;
  monthlyFixedItems: MeterSubItem[];
  focusSubItemId: string | null;
  focusMode: FixedChargeFocus;
  monthlyFixedCharges: Record<string, number>;
  allocatedUsages: Record<string, number>;
  showAllocatedUsage: boolean;
  allocatedUsageDigits: number;
  displayedFixedCharges: Record<string, number>;
  annualFixedMonths: Record<string, number>;
  confirmed: boolean;
  onMonthlyFixedChange: (contractId: string | null, tenantId: string, leaseContractUnitId: string, subItemId: string, amount: number, annualBillingMonth: number | null) => void;
}) {
  const [fixedModalOpen, setFixedModalOpen] = useState(false);
  const [draftItemId, setDraftItemId] = useState("");
  const [draftTenantKey, setDraftTenantKey] = useState("");
  const [draftAmount, setDraftAmount] = useState("");
  const [draftAnnualMonth, setDraftAnnualMonth] = useState(1);
  const eligibleContractsInBillingOrder = contracts.filter((row) =>
    ["office", "warehouse", "storage", "signage", "antenna"].includes(row.unit?.unit_type ?? ""),
  );
  const tenantKey = (contract: ContractUnit) => contract.contract?.tenant_id ?? billingGroupKey(contract);
  const tenantOrder = new Map<string, number>();
  eligibleContractsInBillingOrder.forEach((contract) => {
    const key = tenantKey(contract);
    if (!tenantOrder.has(key)) tenantOrder.set(key, tenantOrder.size);
  });
  const compareText = (left: string | null | undefined, right: string | null | undefined) =>
    (left ?? "").localeCompare(right ?? "", "ja-JP", { numeric: true });
  const eligibleContracts = [...eligibleContractsInBillingOrder].sort((left, right) =>
    (tenantOrder.get(tenantKey(left)) ?? Number.MAX_SAFE_INTEGER) -
      (tenantOrder.get(tenantKey(right)) ?? Number.MAX_SAFE_INTEGER) ||
    compareText(left.unit?.floor_label, right.unit?.floor_label) ||
    compareText(
      left.unit?.unit_name || left.unit?.unit_code,
      right.unit?.unit_name || right.unit?.unit_code,
    ),
  );
  const tenantContractsFor = (contract: ContractUnit) =>
    visibleContracts.filter((row) => tenantKey(row) === tenantKey(contract));
  const basicAmountFor = (contract: ContractUnit) =>
    Number(contract.basics.find((item) => item.category === category)?.amount ?? 0);
  const tenantBasicAmountFor = (contract: ContractUnit) =>
    tenantContractsFor(contract).reduce((sum, row) => sum + basicAmountFor(row), 0);
  const fixedAmountFor = (contract: ContractUnit, item: MeterSubItem) =>
    monthlyFixedCharges[`${contract.lease_contract_unit_id}|${item.asset_meter_sub_item_id}`];
  const displayedFixedAmountFor = (contract: ContractUnit, item: MeterSubItem) =>
    displayedFixedCharges[`${contract.lease_contract_unit_id}|${item.asset_meter_sub_item_id}`] ?? 0;
  const allocatedUsageFor = (contract: ContractUnit, item: MeterSubItem) =>
    allocatedUsages[`${contract.lease_contract_unit_id}|${item.asset_meter_sub_item_id}`] ?? 0;
  const tenantDisplayedFixedAmountFor = (contract: ContractUnit, item: MeterSubItem) =>
    tenantContractsFor(contract).reduce((sum, row) => sum + displayedFixedAmountFor(row, item), 0);
  const configurableFixedItems = monthlyFixedItems.filter((item) => item.calculation_mode === "fixed" || item.calculation_mode === "annual_fixed");
  const contractOptions = eligibleContracts.filter((contract, index, rows) =>
    Boolean(contract.contract?.tenant_id) && rows.findIndex((row) => row.lease_contract_unit_id === contract.lease_contract_unit_id) === index,
  );
  const contractLabel = (contract: ContractUnit) => `${billingGroupTenantName(contract)} ／ ${formatFloor(contract.unit?.floor_label)} ${contract.unit?.unit_name || contract.unit?.unit_code || "区画未設定"}`;
  const selectedFixedItem = configurableFixedItems.find((item) => item.asset_meter_sub_item_id === draftItemId);
  const selectedTenantContract = contractOptions.find((contract) => contract.lease_contract_unit_id === draftTenantKey);
  const visibleContracts = eligibleContracts.filter((contract) =>
    showsConfiguredFixedCharge(contract, category, focusMode, focusSubItemId, monthlyFixedCharges, monthlyFixedItems.map((item) => item.asset_meter_sub_item_id)));
  const configuredCharges = configurableFixedItems.flatMap((item) => eligibleContracts.flatMap((contract) => {
    const amount = fixedAmountFor(contract, item);
    if (amount == null || amount === 0) return [];
    const key = `${contract.lease_contract_unit_id}|${item.asset_meter_sub_item_id}`;
    return [{ item, contract, amount, annualMonth: annualFixedMonths[key] }];
  }));
  const startAddingCharge = () => {
    setDraftItemId(configurableFixedItems.find((item) => item.asset_meter_sub_item_id === focusSubItemId)?.asset_meter_sub_item_id ?? configurableFixedItems[0]?.asset_meter_sub_item_id ?? "");
    setDraftTenantKey(contractOptions[0]?.lease_contract_unit_id ?? "");
    setDraftAmount("");
    setDraftAnnualMonth(1);
  };
  useEffect(() => {
    const open = () => {
      startAddingCharge();
      setFixedModalOpen(true);
    };
    window.addEventListener("kanameter:open-fixed-charge-settings", open);
    return () => window.removeEventListener("kanameter:open-fixed-charge-settings", open);
  });
  const addFixedCharge = () => {
    const amount = Number(draftAmount.replace(/,/g, ""));
    const tenantId = selectedTenantContract?.contract?.tenant_id;
    if (confirmed || !selectedFixedItem || !selectedTenantContract || !tenantId || !Number.isFinite(amount) || amount <= 0) return;
    onMonthlyFixedChange(
      selectedTenantContract.meterBilling[0]?.meter_reading_contract_id ?? null,
      tenantId,
      selectedTenantContract.lease_contract_unit_id,
      selectedFixedItem.asset_meter_sub_item_id,
      amount,
      selectedFixedItem.calculation_mode === "annual_fixed" ? draftAnnualMonth : null,
    );
    setDraftAmount("");
  };
  const removeFixedCharge = (contract: ContractUnit, item: MeterSubItem) => {
    const tenantId = contract.contract?.tenant_id;
    if (confirmed || !tenantId) return;
    onMonthlyFixedChange(
      contract.meterBilling[0]?.meter_reading_contract_id ?? null,
      tenantId,
      contract.lease_contract_unit_id,
      item.asset_meter_sub_item_id,
      0,
      null,
    );
  };
  const headers = [
    "テナント",
    "階数",
    "区画",
    ...(showBasicCharge ? ["基本料（区画ごと）", "基本料（テナント合計）"] : []),
    ...monthlyFixedItems.flatMap((item) => item.calculation_mode === "allocated_amount" && showAllocatedUsage ? [`${item.sub_item_name} 使用量`, `${item.sub_item_name}（区画ごと）`, `${item.sub_item_name}（テナント合計）`] : [`${item.sub_item_name}（区画ごと）`, `${item.sub_item_name}（テナント合計）`]),
  ];
  const columnGroups = headers.map((_, index) => index === 0 ? "tenant" : index === 1 ? "floor" : index === 2 ? "unit" : "amount");
  const groupedHeaders = {
    leadingCount: 3,
    groups: [...(showBasicCharge ? ["基本料"] : []), ...monthlyFixedItems.map((item) => item.sub_item_name)],
    spans: [...(showBasicCharge ? [2] : []), ...monthlyFixedItems.map((item) => item.calculation_mode === "allocated_amount" && showAllocatedUsage ? 3 : 2)],
    subheaders: [...(showBasicCharge ? ["区画ごと", "テナント合計"] : []), ...monthlyFixedItems.flatMap((item) => item.calculation_mode === "allocated_amount" && showAllocatedUsage ? ["使用量", "区画ごと（税抜）", "テナント合計（税抜）"] : ["区画ごと（税抜）", "テナント合計（税抜）"])],
  };
  const advancePeriodFor = (contract: ContractUnit, itemId: string | null) => {
    const flag = tenantAdvances.find((row) => row.billingMonth === billingMonth && row.tenantId === contract.contract?.tenant_id);
    const regularEnd = itemId ? chargePeriods[itemId]?.end : null;
    if (!flag || !regularEnd || regularEnd >= flag.terminationDate) return null;
    const start = new Date(Date.parse(`${regularEnd}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    return { start, end: flag.terminationDate };
  };
  const advanceBasicAmountFor = (contract: ContractUnit) => {
    const period = advancePeriodFor(contract, basicSubItemId);
    return period && basicSubItemId && isBasicChargeBillable(contract.meterBilling[0]?.items, basicSubItemId)
      ? contractBasicChargeAmount([contract], category, period) : 0;
  };
  const advanceFixedAmountFor = (contract: ContractUnit, item: MeterSubItem) => {
    const period = advancePeriodFor(contract, item.asset_meter_sub_item_id);
    const amount = displayedFixedAmountFor(contract, item);
    return period && amount ? prorateUtilityFixedAmount(amount, contract, period) : 0;
  };
  const advanceContracts = eligibleContracts.filter((contract) =>
    (showBasicCharge && basicSubItemId && isBasicChargeBillable(contract.meterBilling[0]?.items, basicSubItemId) && advancePeriodFor(contract, basicSubItemId))
    || monthlyFixedItems.some((item) => advancePeriodFor(contract, item.asset_meter_sub_item_id) && displayedFixedAmountFor(contract, item) !== 0));
  const advanceTenantContractsFor = (contract: ContractUnit) => advanceContracts.filter((row) => tenantKey(row) === tenantKey(contract));
  const advanceRows = advanceContracts.map((contract, index) => {
    const firstInTenant = index === 0 || tenantKey(advanceContracts[index - 1]) !== tenantKey(contract);
    const tenantRowSpan = advanceTenantContractsFor(contract).length;
    const floor = contract.unit?.floor_label ?? "";
    const firstOnFloor = firstInTenant || (advanceContracts[index - 1]?.unit?.floor_label ?? "") !== floor;
    let floorRowSpan = 1;
    while (index + floorRowSpan < advanceContracts.length && tenantKey(advanceContracts[index + floorRowSpan]) === tenantKey(contract)
      && (advanceContracts[index + floorRowSpan].unit?.floor_label ?? "") === floor) floorRowSpan++;
    return [
      firstInTenant ? mergedTableCell(<TenantNameWithRounding name={billingGroupTenantName(contract)} contracts={advanceTenantContractsFor(contract)} />, tenantRowSpan) : skippedTableCell(),
      firstOnFloor ? mergedTableCell(formatFloor(contract.unit?.floor_label), floorRowSpan) : skippedTableCell(),
      contract.unit?.unit_name || contract.unit?.unit_code || "—",
      ...(showBasicCharge ? [formatYen(advanceBasicAmountFor(contract)), firstInTenant
        ? mergedTableCell(formatYen(advanceTenantContractsFor(contract).reduce((sum, row) => sum + advanceBasicAmountFor(row), 0)), tenantRowSpan) : skippedTableCell()] : []),
      ...monthlyFixedItems.flatMap((item) => [
        ...(item.calculation_mode === "allocated_amount" && showAllocatedUsage ? ["—"] : []),
        formatYen(advanceFixedAmountFor(contract, item)),
        firstInTenant ? mergedTableCell(formatYen(advanceTenantContractsFor(contract).reduce((sum, row) => sum + advanceFixedAmountFor(row, item), 0)), tenantRowSpan) : skippedTableCell(),
      ]),
    ];
  });

  return (
    <>
    <DataTable
      headers={headers}
      storageKey="basic-charge"
      columnGroups={columnGroups}
      groupedHeaders={groupedHeaders}
      rows={visibleContracts.map((contract, index) => {
        const firstInTenant = index === 0 || tenantKey(visibleContracts[index - 1]) !== tenantKey(contract);
        const tenantRowSpan = tenantContractsFor(contract).length;
        const floor = contract.unit?.floor_label ?? "";
        const firstOnFloor = firstInTenant || (visibleContracts[index - 1]?.unit?.floor_label ?? "") !== floor;
        let floorRowSpan = 1;
        while (
          index + floorRowSpan < visibleContracts.length &&
          tenantKey(visibleContracts[index + floorRowSpan]) === tenantKey(contract) &&
          (visibleContracts[index + floorRowSpan].unit?.floor_label ?? "") === floor
        ) {
          floorRowSpan += 1;
        }
        return [
          firstInTenant
            ? mergedTableCell(
              <TenantNameWithRounding
                name={billingGroupTenantName(contract)}
                contracts={tenantContractsFor(contract)}
              />,
              tenantRowSpan,
            )
            : skippedTableCell(),
          firstOnFloor
            ? mergedTableCell(formatFloor(contract.unit?.floor_label), floorRowSpan)
            : skippedTableCell(),
          contract.unit?.unit_name || contract.unit?.unit_code || "—",
          ...(showBasicCharge ? [
            formatYen(basicAmountFor(contract)),
            firstInTenant
              ? mergedTableCell(formatYen(tenantBasicAmountFor(contract)), tenantRowSpan)
              : skippedTableCell(),
          ] : []),
          ...monthlyFixedItems.flatMap((item) => [
            ...(item.calculation_mode === "allocated_amount" && showAllocatedUsage ? [formatUsage(allocatedUsageFor(contract, item), allocatedUsageDigits)] : []),
            formatYen(displayedFixedAmountFor(contract, item)),
            firstInTenant
              ? mergedTableCell(formatYen(tenantDisplayedFixedAmountFor(contract, item)), tenantRowSpan)
              : skippedTableCell(),
          ]),
        ];
      })}
      totalRow={[
        "合計", "", "",
        ...(showBasicCharge ? [
          formatYen(visibleContracts.reduce((sum, row) => sum + basicAmountFor(row), 0)),
          formatYen(visibleContracts.reduce((sum, row) => sum + basicAmountFor(row), 0)),
        ] : []),
        ...monthlyFixedItems.flatMap((item) => {
          const total = formatYen(visibleContracts.reduce((sum, contract) => sum + displayedFixedAmountFor(contract, item), 0));
          return item.calculation_mode === "allocated_amount" && showAllocatedUsage ? [formatUsage(visibleContracts.reduce((sum, contract) => sum + allocatedUsageFor(contract, item), 0), allocatedUsageDigits), total, total] : [total, total];
        }),
      ]}
    />
    {advanceRows.length > 0 && <div className="advance-meter-section"><h3>前倒し分</h3><DataTable
      headers={headers}
      storageKey="basic-charge"
      columnGroups={columnGroups}
      groupedHeaders={groupedHeaders}
      rows={advanceRows}
      totalRow={["合計", "", "", ...(showBasicCharge ? [formatYen(advanceContracts.reduce((sum, row) => sum + advanceBasicAmountFor(row), 0)), formatYen(advanceContracts.reduce((sum, row) => sum + advanceBasicAmountFor(row), 0))] : []),
        ...monthlyFixedItems.flatMap((item) => { const total = formatYen(advanceContracts.reduce((sum, row) => sum + advanceFixedAmountFor(row, item), 0)); return item.calculation_mode === "allocated_amount" && showAllocatedUsage ? ["—", total, total] : [total, total]; })]}
    /></div>}
    {fixedModalOpen && <div className="calculator-modal-backdrop" role="presentation" onMouseDown={() => setFixedModalOpen(false)}><section className="calculator-modal fixed-charge-modal" role="dialog" aria-modal="true" aria-label="定額設定" onMouseDown={(event) => event.stopPropagation()}><header><div><span className="eyebrow">FIXED CHARGES</span><h2>定額設定</h2></div><button type="button" className="calculator-modal-close" aria-label="閉じる" onClick={() => setFixedModalOpen(false)}>×</button></header><p>毎月定額・毎年定額の請求を区画の契約ごとに設定します。テナントが入れ替わった場合は、新しい契約へ設定してください。</p>{confirmed && <p className="fixed-charge-locked-note">この月は確定済みです。設定を変更するには先に確定を解除してください。</p>}<div className="fixed-charge-form"><h3>区画（契約）を追加</h3><label>請求項目<select value={draftItemId} onChange={(event) => setDraftItemId(event.target.value)}>{configurableFixedItems.map((item) => <option key={item.asset_meter_sub_item_id} value={item.asset_meter_sub_item_id}>{item.sub_item_name}（{item.calculation_mode === "annual_fixed" ? "毎年" : "毎月"}）</option>)}</select></label><label>区画（契約）<select value={draftTenantKey} onChange={(event) => setDraftTenantKey(event.target.value)}>{contractOptions.map((contract) => <option key={contract.lease_contract_unit_id} value={contract.lease_contract_unit_id}>{contractLabel(contract)}</option>)}</select></label><label>請求額（税抜）<input type="text" inputMode="numeric" value={draftAmount} placeholder="例：120,000" onChange={(event) => setDraftAmount(event.target.value)} /></label>{selectedFixedItem?.calculation_mode === "annual_fixed" && <label className="fixed-charge-annual-month">請求月<select value={draftAnnualMonth} onChange={(event) => setDraftAnnualMonth(Number(event.target.value))}>{Array.from({ length: 12 }, (_, index) => index + 1).map((month) => <option key={month} value={month}>{month}月</option>)}</select></label>}<button type="button" className="primary" disabled={confirmed || !selectedFixedItem || !selectedTenantContract || !(Number(draftAmount.replace(/,/g, "")) > 0)} onClick={addFixedCharge}>区画（契約）を追加</button></div><div className="fixed-charge-list"><h3>設定済みの区画（契約）</h3>{configuredCharges.length ? configuredCharges.map(({ item, contract, amount, annualMonth }) => <div className="fixed-charge-list-entry" key={`${contract.lease_contract_unit_id}|${item.asset_meter_sub_item_id}`}><button type="button" className="fixed-charge-list-row" onClick={() => { setDraftItemId(item.asset_meter_sub_item_id); setDraftTenantKey(contract.lease_contract_unit_id); setDraftAmount(String(amount)); setDraftAnnualMonth(annualMonth ?? 1); }}><span><strong>{contractLabel(contract)}</strong><small>{item.sub_item_name}</small></span><span>{formatYen(amount)}{item.calculation_mode === "annual_fixed" ? `／${annualMonth ?? 1}月請求` : "／毎月"}</span></button><button type="button" className="fixed-charge-list-delete" aria-label={`${contractLabel(contract)}の${item.sub_item_name}を削除`} disabled={confirmed} onClick={() => removeFixedCharge(contract, item)}>削除</button></div>) : <p className="empty-state">設定済みの定額請求はありません。</p>}</div><footer><button type="button" className="secondary" onClick={() => setFixedModalOpen(false)}>閉じる</button></footer></section></div>}
    </>
  );
}

function MonthlyMeterReadingTable({
  viewMode,
  assetId,
  billingMonth,
  startOffset,
  meters,
  contracts,
  category,
  lineItemId,
  unitPriceOverride,
  defaultUnitPrice,
  defaultPriceMode,
  variablePriceForUnpricedOnly,
  taxMode,
  amountCalculationScope,
  taxRoundingMode,
  columnStorageUserId,
  confirmed,
  onSaved,
  onStatusChanged,
  onError,
}: {
  viewMode: 'reference' | 'input';
  assetId: string;
  billingMonth: string;
  startOffset: number;
  meters: MeterReadingRow[];
  contracts: ContractUnit[];
  category: UtilityCategory;
  lineItemId: string | null;
  unitPriceOverride?: number;
  defaultUnitPrice: number | null;
  defaultPriceMode: MeterSubItem["price_mode"];
  variablePriceForUnpricedOnly: boolean;
  taxMode: TaxMode;
  amountCalculationScope: AmountCalculationScope;
  invoiceByMeterTag?: boolean;
  taxRoundingMode: "none" | "floor" | "round" | "ceil";
  columnStorageUserId: string;
  confirmed: boolean;
  onSaved: () => Promise<void>;
  onStatusChanged: () => void;
  onError: (message: string) => void;
}) {
  const serviceMonths = billingServiceMonths(billingMonth, startOffset);
  const initialValues = () => Object.fromEntries(meters.flatMap((meter) => serviceMonths.map((serviceMonth) => {
    const entry = meter.periodEntries?.find((row) => row.service_month.slice(0, 7) === serviceMonth);
    const value = effectiveInputMode(meter) === "reading" ? entry?.current_reading : entry?.usage_amount;
    return [`${meter.asset_meter_id}|${serviceMonth}`, value == null ? "" : String(value)];
  })));
  const [periodValues, setPeriodValues] = useState<Record<string, string>>(initialValues);
  useEffect(() => setPeriodValues(initialValues()), [meters, billingMonth, startOffset]);
  const entryFor = (meter: MeterReadingRow, serviceMonth: string) => meter.periodEntries?.find((row) => row.service_month.slice(0, 7) === serviceMonth);
  const previousFor = (meter: MeterReadingRow, index: number) => {
    if (index === 0) return entryFor(meter, serviceMonths[0])?.previous_reading ?? meter.entry?.previous_reading ?? null;
    const firstValue = periodValues[`${meter.asset_meter_id}|${serviceMonths[0]}`];
    return firstValue === "" || firstValue == null ? null : Number(firstValue);
  };
  const save = async (meter: MeterReadingRow, serviceMonth: string, index: number) => {
    const key = `${meter.asset_meter_id}|${serviceMonth}`;
    const raw = periodValues[key] ?? "";
    onError("");
    try {
      if (!raw.trim()) {
        await clearMeterPeriodReading(supabase!, assetId, billingMonth, serviceMonth, meter.asset_meter_id, index === 0 && effectiveInputMode(meter) === "reading");
        if (index === 0 && effectiveInputMode(meter) === "reading") {
          await clearMeterPeriodReading(supabase!, assetId, billingMonth, serviceMonths[1], meter.asset_meter_id);
          setPeriodValues((currentValues) => ({ ...currentValues, [`${meter.asset_meter_id}|${serviceMonths[1]}`]: "" }));
        }
      } else {
        const value = Number(raw);
        if (!Number.isFinite(value) || value < 0) throw new Error("検針値は0以上で入力してください。");
        await saveMeterPeriodReading(supabase!, assetId, billingMonth, serviceMonth, meter.asset_meter_id, effectiveInputMode(meter), value, previousFor(meter, index));
        if (index === 0 && effectiveInputMode(meter) === "reading") {
          const secondRaw = periodValues[`${meter.asset_meter_id}|${serviceMonths[1]}`] ?? "";
          if (secondRaw.trim()) await saveMeterPeriodReading(supabase!, assetId, billingMonth, serviceMonths[1], meter.asset_meter_id, "reading", Number(secondRaw), value);
        }
      }
      onStatusChanged();
      await onSaved();
    } catch (reason) { onError((reason as Error).message); }
  };
  const monthlyMeters = meters.flatMap((meter) => serviceMonths.map((serviceMonth, index): MeterReadingRow => {
    const entry = entryFor(meter, serviceMonth);
    const previous = previousFor(meter, index);
    return {
      ...meter,
      asset_meter_id: `${meter.asset_meter_id}|${serviceMonth}`,
      meter_code: `${meter.meter_label || meter.meter_code}（${Number(serviceMonth.slice(5, 7))}月分）`,
      meter_label: null,
      entry: entry || previous != null ? {
        previous_reading: previous,
        current_reading: entry?.current_reading ?? null,
        usage_amount: entry?.usage_amount ?? null,
      } : null,
      periodEntries: [],
      parent_meter_id: null,
      child_meter_ids: [],
    };
  }));
  return <CustomItemTable
    viewMode={viewMode}
    billingMonth={billingMonth} meters={monthlyMeters} contracts={contracts} category={category}
    lineItemId={lineItemId} unitPriceOverride={unitPriceOverride} defaultUnitPrice={defaultUnitPrice}
    defaultPriceMode={defaultPriceMode} variablePriceForUnpricedOnly={variablePriceForUnpricedOnly}
    taxMode={taxMode} amountCalculationScope={amountCalculationScope} taxRoundingMode={taxRoundingMode}
    values={periodValues} saveStates={{}} confirmed={confirmed}
    usageHistory={{ previous: {}, previousYear: {} }} rolloverValues={{}}
    columnStorageUserId={columnStorageUserId} usageOnly={false}
    onChange={(meter, value) => setPeriodValues((current) => ({ ...current, [meter.asset_meter_id]: value }))}
    onBlur={(meter) => {
      const [meterId, serviceMonth] = meter.asset_meter_id.split("|");
      const original = meters.find((row) => row.asset_meter_id === meterId);
      if (original) void save(original, serviceMonth, serviceMonths.indexOf(serviceMonth));
    }}
  />;
}

function nihonbashiTurnoverContracts(contracts: ContractUnit[], withVacancy = false): ContractUnit[] {
  const target = contracts.find((contract) => contract.unit?.unit_code.trim() === "601");
  if (!target?.contract) return contracts;
  const moveOut = withVacancy ? "2026-10-10" : "2026-10-15";
  const moveIn = withVacancy ? "2026-10-21" : "2026-10-16";
  const former: ContractUnit = {
    ...target,
    lease_end_date: moveOut,
    contract: { ...target.contract, tenant_id: "local-demo-former", tenant: { tenant_name: "【検証】退去テナント" }, actual_end_date: moveOut },
  };
  const incoming: ContractUnit = {
    ...target,
    lease_contract_unit_id: "local-demo-incoming",
    lease_start_date: moveIn,
    lease_end_date: null,
    contract: { ...target.contract, lease_contract_id: "local-demo-incoming", tenant_id: "local-demo-incoming", tenant: { tenant_name: "【検証】入居テナント" }, contract_start_date: moveIn, actual_end_date: null },
  };
  return contracts.flatMap((contract) => contract === target ? [former, incoming] : [contract]);
}

function turnoverDatesForMeter(meter: MeterReadingRow, contracts: ContractUnit[], period: { start: string; end: string }) {
  if (meter.turnoverPart) return [];
  if (meter.is_rate_source || meter.is_allocation_source || meter.specialCalculation || meter.fixedValue) return [];
  const effectivePeriod = effectiveMeterPeriod(meter, period);
  const unitIds = new Set(meter.assignments.map((assignment) => assignment.unit_id));
  const dates = new Set<string>();
  if (meter.advanceBilling?.regularEnd === period.end) dates.add(period.end);
  for (const contract of contracts) {
    if (!contract.unit?.unit_id || !unitIds.has(contract.unit.unit_id)) continue;
    const { start, end } = contractOccupancyDates(contract);
    if (start && start > effectivePeriod.start && start <= effectivePeriod.end) dates.add(turnoverBoundary(start, "move_in"));
    if (end && end >= effectivePeriod.start && end < effectivePeriod.end) dates.add(turnoverBoundary(end, "move_out"));
  }
  return [...dates].filter((date) => date >= effectivePeriod.start && date < effectivePeriod.end).sort();
}

function effectiveMeterPeriod(meter: MeterReadingRow, period: { start: string; end: string }) {
  return resolveMeterPeriod(period, meter.advanceBilling ?? null, meter.previousAdvanceEnd ?? null);
}

function expandTurnoverMeterRows(
  meters: MeterReadingRow[], contracts: ContractUnit[], period: { start: string; end: string },
  drafts: Record<string, Record<string, string>>, demo: boolean,
): MeterReadingRow[] {
  const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  return meters.flatMap((meter) => {
    const meterPeriod = effectiveMeterPeriod(meter, period);
    const dates = turnoverDatesForMeter(meter, contracts, period);
    if (!dates.length || meter.assignments.length !== 1 || meter.parent_meter_id || meter.child_meter_ids.length) {
      if (meter.previousAdvanceEnd && meterPeriod.start !== period.start && meter.assignments.length === 1) {
        const owner = turnoverOwnerForDate(contracts, meter.assignments[0].unit_id, meterPeriod.start);
        return [{ ...meter, assignments: [{ ...meter.assignments[0], tenant_id: owner?.contract?.tenant_id ?? "__vacant_after_advance__" }] }];
      }
      return [meter];
    }
    const mode = effectiveInputMode(meter);
    const values = dates.map((date, index) => {
      const saved = meter.turnoverBreaks?.find((row) => row.date === date);
      const demoValue = demo && mode === "reading" && meter.entry?.previous_reading != null && meter.entry.current_reading != null
        ? Number((Number(meter.entry.previous_reading) + (Number(meter.entry.current_reading) - Number(meter.entry.previous_reading)) * (index + 1) / (dates.length + 1)).toFixed(meter.reading_decimal_digits ?? 0)) : null;
      return drafts[meter.asset_meter_id]?.[date] ?? String((mode === "reading" ? saved?.reading : saved?.usage) ?? demoValue ?? "");
    });
    const finalValue = drafts[meter.asset_meter_id]?.final ?? String((mode === "reading" ? meter.entry?.current_reading
      : meter.entry?.usage_amount == null || dates.some((date, index) => values[index].trim() === "") ? null
        : values.reduce((remaining, value) => subtractMeterValues(remaining, Number(value)), Number(meter.entry.usage_amount))) ?? "");
    const unitId = meter.assignments[0].unit_id;
    return Array.from({ length: dates.length + 1 }, (_, index) => {
      const start = index === 0 ? meterPeriod.start : nextDay(dates[index - 1]);
      const end = dates[index] ?? meterPeriod.end;
      const boundary = dates[index] ?? null;
      const owner = turnoverOwnerForDate(contracts, unitId, start);
      const value = boundary ? values[index] : finalValue;
      const current = value.trim() === "" ? null : Number(value);
      const previousValue = index === 0 ? meter.entry?.previous_reading ?? null : values[index - 1].trim() === "" ? null : Number(values[index - 1]);
      const previous = mode === "reading" ? previousValue : null;
      const usage = current == null || !Number.isFinite(current) ? null : mode === "reading" ? previous == null ? null : subtractMeterValues(current, previous) : current;
      return {
        ...meter,
        asset_meter_id: `${meter.asset_meter_id}:turnover:${index}`,
        meter_code: meter.meter_code,
        meter_label: meter.meter_label,
        sort_order: meter.sort_order + index / 10,
        assignments: [{ ...meter.assignments[0], tenant_id: owner?.contract?.tenant_id ?? null }],
        entry: { ...meter.entry, previous_reading: previous, current_reading: mode === "reading" ? current : null, usage_amount: usage },
        turnoverPart: { originalMeterId: meter.asset_meter_id, index, start, end, boundary },
      };
    });
  });
}

function turnoverTenantSuffix(part: NonNullable<MeterReadingRow["turnoverPart"]>) {
  const short = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
  if (part.index === 0) return ` ※～${short(part.end)}`;
  if (!part.boundary) return ` ※${short(part.start)}～${short(part.end)}`;
  return ` ※${short(part.start)}～${short(part.end)}`;
}

function expandExchangeMeterRows(
  meters: MeterReadingRow[], period: { start: string; end: string }, drafts: Record<string, Record<string, string>>,
): MeterReadingRow[] {
  const value = (draft: string | undefined, stored: number | null | undefined) =>
    draft === undefined ? stored ?? null : draft.trim() === "" ? null : Number(draft);
  return meters.flatMap((meter) => {
    if (!meter.assignments.length) return [meter];
    const segmentStart = meter.turnoverPart?.start ?? period.start;
    const segmentEnd = meter.turnoverPart?.end ?? period.end;
    const exchanges = (meter.exchanges ?? []).filter((exchange) =>
      (meter.turnoverPart ? exchange.date >= segmentStart : exchange.date > segmentStart) && exchange.date <= segmentEnd);
    if (meter.turnoverPart && exchanges.length === 0) {
      const lastExchange = (meter.exchanges ?? []).filter((exchange) => exchange.date <= segmentStart).slice(-1)[0];
      const nextExchange = (meter.exchanges ?? []).find((exchange) => exchange.date > segmentEnd);
      return [{ ...meter, meter_code: lastExchange?.newName ?? nextExchange?.oldName ?? meter.meter_code }];
    }
    if (exchanges.length !== 1) return [meter];
    const exchange = exchanges[0];
    const originalMeterId = meter.turnoverPart?.originalMeterId ?? meter.asset_meter_id;
    const draft = drafts[originalMeterId] ?? {};
    const readingMode = effectiveInputMode(meter) === "reading";
    const oldStored = readingMode ? meter.entry?.exchange_removed_reading : meter.turnoverBreaks?.find((row) => row.date === exchange.date)?.usage;
    const newStored = readingMode ? meter.entry?.current_reading : meter.entry?.usage_amount == null || oldStored == null ? null : subtractMeterValues(Number(meter.entry.usage_amount), Number(oldStored));
    const removed = value(draft.removed, oldStored);
    const installed = value(draft.installed, meter.entry?.exchange_installed_reading);
    const current = value(meter.turnoverPart?.boundary ? undefined : draft.current, newStored);
    const previous = meter.entry?.previous_reading ?? null;
    const common = { ...meter, meter_label: null };
    return [
      { ...common, asset_meter_id: `${meter.asset_meter_id}:exchange:old`, meter_code: exchange.oldName,
        entry: { previous_reading: readingMode ? previous : null, current_reading: readingMode ? removed : null, usage_amount: readingMode ? previous == null || removed == null ? null : subtractMeterValues(removed, previous) : removed },
        exchangePart: { originalMeterId, side: "old" as const, date: exchange.date } },
      { ...common, asset_meter_id: `${meter.asset_meter_id}:exchange:new`, meter_code: exchange.newName, sort_order: meter.sort_order + 0.1,
        entry: { previous_reading: readingMode ? installed : null, current_reading: readingMode ? current : null, usage_amount: readingMode ? installed == null || current == null ? null : subtractMeterValues(current, installed) : current },
        exchangePart: { originalMeterId, side: "new" as const, date: exchange.date } },
    ];
  });
}

function CustomItemTable(props: {
  viewMode?: 'reference' | 'input';
  tagFilter?: boolean;
  selectedTagIds?: string[];
  billingMonth: string;
  meters: MeterReadingRow[];
  contracts: ContractUnit[];
  turnoverContracts?: ContractUnit[];
  turnoverPeriod?: { start: string; end: string };
  turnoverDemo?: boolean;
  category: UtilityCategory;
  billingFrequency?: "monthly" | "odd" | "even";
  lineItemId: string | null;
  unitPriceOverride?: number;
  defaultUnitPrice: number | null;
  defaultPriceMode: MeterSubItem["price_mode"];
  variablePriceForUnpricedOnly: boolean;
  taxMode: TaxMode;
  amountCalculationScope: AmountCalculationScope;
  invoiceByMeterTag?: boolean;
  taxRoundingMode: "none" | "floor" | "round" | "ceil";
  values: Record<string, string>;
  exchangeReadingDrafts?: Record<string, Record<string, string>>;
  advancedTenantIds?: Set<string>;
  saveStates: Record<string, SaveState>;
  confirmed: boolean;
  usageHistory: {
    previous: Record<string, number>;
    previousYear: Record<string, number>;
  };
  rolloverValues: Record<string, number>;
  columnStorageUserId: string;
  usageOnly: boolean;
  onChange: (meter: MeterReadingRow, value: string) => void;
  onBlur: (meter: MeterReadingRow) => void;
  onExchangeInstalledChange?: (meter: MeterReadingRow, value: string) => void;
  onExchangeInstalledBlur?: (meter: MeterReadingRow) => void;
  onToggleTenantAdvance?: (contract: ContractUnit, enabled: boolean) => void;
  section?: "regular" | "advance";
  layoutMeters?: MeterReadingRow[];
}) {
  const {
    viewMode = 'reference', tagFilter = false, selectedTagIds = [],
    billingMonth, meters, contracts, turnoverContracts, turnoverPeriod, turnoverDemo, category,
    billingFrequency, lineItemId, unitPriceOverride, defaultUnitPrice, defaultPriceMode,
    variablePriceForUnpricedOnly, taxMode, amountCalculationScope, invoiceByMeterTag = false, taxRoundingMode, values,
    exchangeReadingDrafts, advancedTenantIds, saveStates, confirmed, usageHistory,
    rolloverValues, columnStorageUserId, usageOnly, onChange, onBlur,
    onExchangeInstalledChange, onExchangeInstalledBlur, onToggleTenantAdvance, section, layoutMeters,
  } = props;
  if (!section) {
    const advanceMeters = meters.filter(isAdvanceDisplayMeter);
    if (advanceMeters.length) {
      const advanceIds = new Set(advanceMeters.map((meter) => meter.asset_meter_id));
      return <>
        <CustomItemTable {...props} section="regular" layoutMeters={meters} meters={meters.filter((meter) => !advanceIds.has(meter.asset_meter_id))} />
        <div className="advance-meter-section"><h3>前倒し分</h3><CustomItemTable {...props} section="advance" layoutMeters={meters} meters={advanceMeters} /></div>
      </>;
    }
  }
  const turnoverMeterIds = new Set(meters.filter((meter) => turnoverContracts && turnoverPeriod && turnoverDatesForMeter(meter, turnoverContracts, turnoverPeriod).length > 0).map((meter) => meter.asset_meter_id));
  const splitBillingTenantIds = new Set(
    contracts.flatMap((contract) => {
      const tenantId = contract.contract?.tenant_id;
      if (!tenantId) return [];
      const billingContractIds = new Set(
        contracts
          .filter((candidate) => candidate.contract?.tenant_id === tenantId)
          .map((candidate) => candidate.meterBilling[0]?.meter_reading_contract_id)
          .filter((id): id is string => Boolean(id)),
      );
      return billingContractIds.size > 1 ? [tenantId] : [];
    }),
  );
  const showsInclusiveAndExclusiveAmounts = taxMode === "inclusive";
  const isInclusiveContract = (contract?: ContractUnit) => (
    contract?.meterTerms?.find((term) => term.asset_meter_sub_item_id === meters[0]?.subItem.asset_meter_sub_item_id)?.tax_mode
    ?? taxMode
  ) === "inclusive";
  const unitPricesForDisplay = (price: number | null, contract?: ContractUnit) => {
    if (price == null) return { inclusive: null, exclusive: null };
    return isInclusiveContract(contract)
      ? { inclusive: price, exclusive: exclusiveUnitPriceFromInclusive(price) }
      : { inclusive: null, exclusive: price };
  };
  const toExclusiveAmount = (amount: number, _contract?: ContractUnit) => amount;
  const contractFor = (meter: MeterReadingRow) =>
    meter.turnoverPart && !meter.assignments[0]?.tenant_id ? undefined : contracts.find(
      (contract) =>
        meter.assignments[0]?.tenant_id
          ? contract.contract?.tenant_id === meter.assignments[0].tenant_id
          : contract.unit?.unit_id === meter.assignments[0]?.unit_id,
    );
  const settlementTenantIds = new Set(contracts.filter((contract) => contract.settlement_lease_contract_unit_id).map((contract) => contract.contract?.tenant_id).filter((id): id is string => Boolean(id)));
  const displayTagKeyForMeter = (meter: MeterReadingRow) => invoiceByMeterTag || meter.use_tag_billing_line_item
    ? meter.tag?.asset_meter_tag_id ?? "__untagged__" : "__default__";
  const displayTagKeyForAssignment = (parent: MeterReadingRow, assignment: MeterReadingRow["assignments"][number]) => {
    if (assignment.use_tag_billing_line_item) {
      const source = (layoutMeters ?? meters).find((meter) => meter.asset_meter_id === assignment.allocation_source_meter_id);
      return source?.tag?.asset_meter_tag_id ?? parent.tag?.asset_meter_tag_id ?? "__untagged__";
    }
    return invoiceByMeterTag ? parent.tag?.asset_meter_tag_id ?? "__untagged__" : "__default__";
  };
  const splitBillingTenantIdsWithMultipleGroups = new Set([...splitBillingTenantIds, ...settlementTenantIds].filter((tenantId) => {
    const groups = new Set((layoutMeters ?? meters).flatMap((meter) => meter.assignments.flatMap((assignment) => {
      const contract = contracts.find((candidate) => candidate.unit?.unit_id === assignment.unit_id || candidate.member_unit_ids?.includes(assignment.unit_id));
      return contract?.contract?.tenant_id === tenantId ? [billingGroupKey(contract)] : [];
    })));
    return groups.size > 1;
  }));
  const tagSplitTenantIds = new Set<string>();
  if (invoiceByMeterTag || meters.some((meter) => meter.use_tag_billing_line_item || meter.assignments.some((assignment) => assignment.use_tag_billing_line_item))) {
    const tagsByTenant = new Map<string, Set<string>>();
    for (const meter of layoutMeters ?? meters) {
      const tenantId = contractFor(meter)?.contract?.tenant_id;
      if (!tenantId || meter.is_rate_source || meter.is_allocation_source || isAllocationDisplayParent(meter)) continue;
      const tags = tagsByTenant.get(tenantId) ?? new Set<string>();
      tags.add(displayTagKeyForMeter(meter));
      tagsByTenant.set(tenantId, tags);
      if (meter.use_tag_billing_line_item) tagSplitTenantIds.add(tenantId);
    }
    for (const parent of layoutMeters ?? meters) {
      if (!isAllocationDisplayParent(parent)) continue;
      for (const assignment of parent.assignments) {
        const tenantId = contracts.find((contract) => contract.unit?.unit_id === assignment.unit_id || contract.member_unit_ids?.includes(assignment.unit_id))?.contract?.tenant_id;
        if (!tenantId) continue;
        const tags = tagsByTenant.get(tenantId) ?? new Set<string>();
        tags.add(displayTagKeyForAssignment(parent, assignment));
        tagsByTenant.set(tenantId, tags);
        if (assignment.use_tag_billing_line_item) tagSplitTenantIds.add(tenantId);
      }
    }
    for (const [tenantId, tags] of tagsByTenant) if (tags.size > 1) tagSplitTenantIds.add(tenantId);
  }
  // この小分類で複数の請求グループへメーターを結び付けた場合だけ区画合計を表示する。
  const showsSplitUnitTotals = amountCalculationScope === "tenant" && (splitBillingTenantIdsWithMultipleGroups.size > 0 || tagSplitTenantIds.size > 0);
  const showsUnitUsage = amountCalculationScope === "unit" || showsSplitUnitTotals;
  const showsUnitAmount = amountCalculationScope !== "tenant" || showsSplitUnitTotals;
  const isSplitBillingContract = (contract: ContractUnit | undefined) =>
    Boolean(contract?.contract?.tenant_id && splitBillingTenantIdsWithMultipleGroups.has(contract.contract.tenant_id));
  const isTagSplitContract = (contract: ContractUnit | undefined) =>
    Boolean(contract?.contract?.tenant_id && tagSplitTenantIds.has(contract.contract.tenant_id));
  const unitKey = (meter: MeterReadingRow) => {
    if (isAllocationDisplayParent(meter)) return `allocation-parent-${meter.asset_meter_id}`;
    if (meter.is_allocation_source && !isCombinedPositionSource(meter)) return `allocation-source-${meter.asset_meter_id}`;
    if (!meter.is_rate_source && !contractFor(meter)) {
      return meter.assignments[0]?.unit_id
        ? `vacant-unit-${meter.assignments[0].unit_id}`
        : `vacant-${meter.asset_meter_id}`;
    }
    return meter.assignments[0]?.unit_id ?? `unassigned-${meter.asset_meter_id}`;
  };
  const billingKey = (meter: MeterReadingRow) =>
    isAllocationDisplayParent(meter)
      ? `allocation-parent-${meter.asset_meter_id}`
      : meter.is_allocation_source && !isCombinedPositionSource(meter)
      ? `allocation-source-${meter.asset_meter_id}`
      : contractFor(meter)
      ? billingGroupKey(contractFor(meter))
      : `unassigned-${meter.asset_meter_id}`;
  const tenantKey = (meter: MeterReadingRow) =>
    isAllocationDisplayParent(meter)
      ? `allocation-parent-${meter.asset_meter_id}`
      : meter.is_allocation_source && !isCombinedPositionSource(meter)
      ? `allocation-source-${meter.asset_meter_id}`
      : contractFor(meter)?.contract?.tenant_id
        ?? (meter.assignments[0]?.unit_id
          ? `vacant-unit-${meter.assignments[0].unit_id}`
          : `unassigned-${meter.asset_meter_id}`);
  const rawMeterUsage = (meter: MeterReadingRow) => {
    if (meter.fixedValue) return meter.fixedValue.usage;
    if (meter.turnoverPart && effectiveInputMode(meter) === "reading" && meter.entry?.usage_amount == null) return 0;
    const raw = values[meter.asset_meter_id];
    if (raw !== undefined && raw.trim() === "") return 0;
    const entered = raw !== undefined && raw !== "" ? Number(raw) : null;
    const previousReading = meter.entry?.previous_reading;
    const previous = Number(previousReading);
    const rolloverValue = rolloverValues[meter.asset_meter_id];
    const usage = effectiveInputMode(meter) === "reading"
      ? entered === null
        ? storedMeterUsage(meter)
        : previousReading == null
          ? storedMeterUsage(meter)
        : entered < previous && rolloverValue
          ? rolloverValue - previous + entered
          : entered - previous
      : entered ?? storedMeterUsage(meter);
    return Number.isFinite(usage) ? usage : 0;
  };
  const meterUsage = (meter: MeterReadingRow) => calculatedMeterUsage(meter, meters, rawMeterUsage);
  const rawChargeUsage = (meter: MeterReadingRow) => unroundedMeterUsage(meter, meters, rawMeterUsage);
  const showReadings = (layoutMeters ?? meters).some((meter) => effectiveInputMode(meter) === "reading");
  const comparisonRatio = (current: number, comparison: number | undefined) =>
    comparison == null || comparison === 0 ? null : (current / comparison) * 100;
  const unitPrice = (meter: MeterReadingRow, targetContract?: ContractUnit) => {
    if (meter.specialCalculation?.amountMode === "special" || meter.fixedValue?.mode === "usage_amount") return null;
    const contract = targetContract ?? contractFor(meter);
    if (meter.turnoverPart && !contract) return null;
    const contractPrice = contract ? (
      contractUnitPriceForBillingMonth(contract.prices.find(
        (item) => item.asset_billing_line_item_id === lineItemId,
      ), billingMonth) ??
      contractUnitPriceForBillingMonth(
        contract.categoryPrices.find((item) => item.category === category),
        billingMonth,
      )
    ) : null;
    if (!contract) return unitPriceOverride ?? defaultUnitPrice;
    return resolvedUnitPrice(
      contract,
      {
        asset_meter_sub_item_id: meter.subItem.asset_meter_sub_item_id,
        price_mode: defaultPriceMode,
        variable_price_for_unpriced_only: variablePriceForUnpricedOnly,
      },
      contractPrice,
      defaultUnitPrice,
      unitPriceOverride ?? null,
    );
  };
  const allAllocationResults = meters.flatMap((parent) => {
    if (!isAllocationDisplayParent(parent)) return [];
    return parent.assignments.filter((assignment, index, assignments) => assignments.findIndex((candidate) => candidate.unit_id === assignment.unit_id) === index).flatMap((assignment) => {
      const combinedPositionSource = isCombinedAllocationParent(parent)
        ? parent.allocation_common_source_meter_ids
            .map((id) => meters.find((candidate) => candidate.asset_meter_id === id))
            .find((candidate) => candidate && isCombinedPositionSource(candidate) && candidate.assignments[0]?.unit_id === assignment.unit_id)
        : undefined;
      const source = assignment.allocation_source_meter_id
        ? meters.find((candidate) => candidate.asset_meter_id === assignment.allocation_source_meter_id)
        : combinedPositionSource ?? parent;
      const contract = contracts.find((candidate) => candidate.unit?.unit_id === assignment.unit_id || candidate.member_unit_ids?.includes(assignment.unit_id));
      if (!source || !contract) return [];
      const digits = parent.allocation_rounding_digits ?? parent.subItem.aggregation_decimal_digits;
      const usage = allocatedMeterUsage(parent, assignment.unit_id, meters, rawChargeUsage(parent));
      const previous = usageHistory.previous[parent.asset_meter_id] == null
        ? undefined
        : allocatedMeterUsage(parent, assignment.unit_id, meters, calculatedMeterUsage(parent, meters, (candidate) => usageHistory.previous[candidate.asset_meter_id] ?? 0));
      const previousYear = usageHistory.previousYear[parent.asset_meter_id] == null
        ? undefined
        : allocatedMeterUsage(parent, assignment.unit_id, meters, calculatedMeterUsage(parent, meters, (candidate) => usageHistory.previousYear[candidate.asset_meter_id] ?? 0));
      const price = unitPrice(source, contract);
      return [{ parent, source, assignment, contract, usage, previous, previousYear, price, digits }];
    });
  });
  // 合算按分の結果は表示位置用メーターの行そのものに表示する。
  // 通常のメーターがない区画でも表示し、設定した並び順を維持する。
  const combinedResults = new Map(allAllocationResults
    .filter((result) => isCombinedPositionSource(result.source))
    .map((result) => [result.source.asset_meter_id, result]));
  const allocationResults = allAllocationResults.filter((result) => !isCombinedPositionSource(result.source) && (!selectedTagIds.length ||
    selectedTagIds.includes(result.parent.tag?.asset_meter_tag_id ?? "__untagged__") ||
    result.parent.assignments.some((assignment) => assignment.unit_id === result.assignment.unit_id && selectedTagIds.includes(meters.find((meter) => meter.asset_meter_id === assignment.allocation_source_meter_id)?.tag?.asset_meter_tag_id ?? "__untagged__"))));
  // A unit can receive an allocation without having a regular meter of its own.
  const allocationOnlyResults = allocationResults.filter((result) => !meters.some((meter) =>
    !isAllocationDisplayParent(meter) && !meter.is_allocation_source && !meter.is_rate_source &&
    meter.assignments[0]?.unit_id === result.assignment.unit_id,
  )).sort((left, right) => contracts.indexOf(left.contract) - contracts.indexOf(right.contract)
    || displayTagKeyForAssignment(left.parent, left.assignment).localeCompare(displayTagKeyForAssignment(right.parent, right.assignment), "ja-JP"));
  const attachedAllocationResults = allocationResults.filter((result) => !allocationOnlyResults.includes(result));
  const displayedMeterUsage = (meter: MeterReadingRow) => combinedResults.get(meter.asset_meter_id)?.usage ?? meterUsage(meter);
  // contracts は asset_billing_tenant_order（KANAMEのテナント請求順）で読み込まれている。
  // 入居テナント間はその順序を維持し、空室だけをレントロールの区画順の位置へ差し込む。
  type DisplayUnit = { floor_label: string | null; unit_name: string | null; unit_code: string };
  const compareReadingUnits = (left: DisplayUnit | null | undefined, right: DisplayUnit | null | undefined) =>
    floorSortOrder(left?.floor_label) - floorSortOrder(right?.floor_label)
    || (left?.floor_label ?? "").localeCompare(right?.floor_label ?? "", "ja-JP", { numeric: true })
    || (left?.unit_name ?? "").localeCompare(right?.unit_name ?? "", "ja-JP", { numeric: true })
    || (left?.unit_code ?? "").localeCompare(right?.unit_code ?? "", "ja-JP", { numeric: true });
  const tenantEntries: Array<{ key: string; unit: DisplayUnit | null }> = [];
  for (const contract of contracts) {
    const tenantId = contract.contract?.tenant_id;
    if (!tenantId || tenantEntries.some((entry) => entry.key === `tenant:${tenantId}`)) continue;
    const tenantContracts = contracts.filter((row) => row.contract?.tenant_id === tenantId);
    const firstUnit = tenantContracts.map((row) => row.unit).filter(Boolean).sort(compareReadingUnits)[0] ?? null;
    tenantEntries.push({ key: `tenant:${tenantId}`, unit: firstUnit });
  }
  const vacantEntries = Array.from(new Map(meters.flatMap((meter) => {
    if (meter.is_rate_source || contractFor(meter)) return [];
    const unit = meter.assignments[0]?.unit;
    const key = unit?.unit_id ? `vacant:${unit.unit_id}` : `vacant:${meter.asset_meter_id}`;
    return [[key, { key, unit }] as const];
  })).values()).sort((left, right) => compareReadingUnits(left.unit, right.unit));
  const displayEntries: Array<{ key: string; unit: DisplayUnit | null }> = [...tenantEntries];
  for (const vacant of vacantEntries) {
    const insertBefore = displayEntries.findIndex((entry) => compareReadingUnits(entry.unit, vacant.unit) > 0);
    if (insertBefore < 0) displayEntries.push(vacant);
    else displayEntries.splice(insertBefore, 0, vacant);
  }
  const displayOrder = new Map(displayEntries.map((entry, index) => [entry.key, index]));
  const displayOrderKeyForMeter = (meter: MeterReadingRow) => {
    if (meter.turnoverPart) {
      const unitId = meter.assignments[0]?.unit_id;
      const owner = unitId && turnoverPeriod
        ? turnoverOwnerForDate(turnoverContracts ?? contracts, unitId, turnoverPeriod.start)
        : undefined;
      if (owner?.contract?.tenant_id) return `tenant:${owner.contract.tenant_id}`;
    }
    const tenantId = contractFor(meter)?.contract?.tenant_id;
    if (tenantId) return `tenant:${tenantId}`;
    const unitId = meter.assignments[0]?.unit?.unit_id;
    return unitId ? `vacant:${unitId}` : `vacant:${meter.asset_meter_id}`;
  };
  const billingOrderForMeter = (meter: MeterReadingRow) => displayOrder.get(displayOrderKeyForMeter(meter)) ?? Number.MAX_SAFE_INTEGER;
  const tagOrderForMeter = (meter: MeterReadingRow) => {
    const tenantId = contractFor(meter)?.contract?.tenant_id;
    return tenantId && tagSplitTenantIds.has(tenantId) && !splitBillingTenantIdsWithMultipleGroups.has(tenantId)
      ? displayTagKeyForMeter(meter) === "__default__" ? "\uffff" : meter.tag?.tag_name ?? "\ufffe"
      : "";
  };
  const orderedMeters = orderAllocationMeterBlocks([...meters].sort((left, right) =>
    Number(right.is_rate_source) - Number(left.is_rate_source) ||
    billingOrderForMeter(left) - billingOrderForMeter(right) ||
    (contractFor(left)?.contract?.tenant_id === contractFor(right)?.contract?.tenant_id
      ? tagOrderForMeter(left).localeCompare(tagOrderForMeter(right), "ja-JP")
        || (tagOrderForMeter(left) ? (left.tag?.asset_meter_tag_id ?? "").localeCompare(right.tag?.asset_meter_tag_id ?? "") : 0) : 0) ||
    (left.turnoverPart && right.turnoverPart && left.assignments[0]?.unit_id === right.assignments[0]?.unit_id
      ? left.turnoverPart.index - right.turnoverPart.index : 0) ||
    left.sort_order - right.sort_order ||
    left.meter_code.localeCompare(right.meter_code, "ja-JP", { numeric: true }),
  )).filter((meter) => viewMode === "input" || (!isAllocationDisplayParent(meter) && !meter.is_allocation_source && !isCombinedAllocationSource(meter, meters)));
  const allocationOwnerFor = (meter: MeterReadingRow) => isAllocationDisplayParent(meter)
    ? meter
    : !isCombinedPositionSource(meter) && (meter.is_allocation_source || isCombinedAllocationSource(meter, meters))
      ? meters.find((candidate) =>
          candidate.assignments.some((row) => row.allocation_source_meter_id === meter.asset_meter_id) ||
          candidate.allocation_common_source_meter_ids.includes(meter.asset_meter_id),
        )
      : undefined;
  const billableMeters = orderedMeters.filter((meter) => combinedResults.has(meter.asset_meter_id) || (!meter.is_rate_source && !meter.is_allocation_source && !isCombinedAllocationSource(meter, meters) && !isAllocationDisplayParent(meter)));
  const usageDigitsForMeter = (meter: MeterReadingRow) => Math.max(meter.subItem.aggregation_decimal_digits, meter.fixedValue ? fractionDigits(meter.fixedValue.usage) : 0);
  const usageDigitsForMeters = (rows: MeterReadingRow[]) => Math.max(0, ...rows.map(usageDigitsForMeter));
  const rankedUnitPrices = Array.from(new Set(
    orderedMeters.map((meter) => unitPrice(meter)).filter((price): price is number => price != null),
  )).sort((left, right) => right - left);
  const unitPriceClass = (price: number | null) => {
    if (price == null) return "unit-price-unset";
    const rank = rankedUnitPrices.indexOf(price);
    return rank >= 0 && rank < 3 ? `unit-price-rank-${rank + 1}` : "";
  };
  type AllocationResult = (typeof allocationResults)[number];
  const displayTagKeyForAllocation = (result: AllocationResult) => displayTagKeyForAssignment(result.parent, result.assignment);
  const allocationBreakdown = (result: AllocationResult) => {
    const childMeters = result.parent.child_meter_ids
      .map((childId) => meters.find((meter) => meter.asset_meter_id === childId))
      .filter((meter): meter is MeterReadingRow => Boolean(meter));
    const sources = result.parent.assignments
      .filter((assignment) => assignment.unit_id === result.assignment.unit_id && assignment.allocation_source_meter_id)
      .map((assignment) => meters.find((meter) => meter.asset_meter_id === assignment.allocation_source_meter_id))
      .filter((meter): meter is MeterReadingRow => Boolean(meter));
    return [
      `元メーター: ${result.parent.meter_label ?? result.parent.meter_code}／実測 ${formatUsage(rawMeterUsage(result.parent), result.digits)}`,
      ...childMeters.map((child) => `子メーター差引: ${child.meter_label ?? child.meter_code} ${formatUsage(rawMeterUsage(child), result.digits)}`),
      `按分対象使用量: ${formatUsage(rawChargeUsage(result.parent), result.digits)}`,
      ...sources.map((source) => `${source.meter_label ?? source.meter_code}: ${formatUsage(rawMeterUsage(source), result.digits)}`),
      `按分結果: ${formatUsage(result.usage, result.digits)}`,
    ].join("\n");
  };
  const chargeForMeters = (targetMeters: MeterReadingRow[], targetAllocations: AllocationResult[] = []) => {
    const first = targetMeters[0] ?? targetAllocations[0]?.parent;
    if (!first) return { usage: 0, amount: 0, groups: [] };
    const directAmountMeters = targetMeters.filter((targetMeter) =>
      (targetMeter.specialCalculation?.amountMode === "special" && targetMeter.specialCalculation.billedAmount != null)
      || (targetMeter.fixedValue?.mode === "usage_amount" && targetMeter.fixedValue.amount != null),
    );
    const calculated = calculateUsageCharge(
      [...targetMeters.filter((targetMeter) => !directAmountMeters.includes(targetMeter)).map((targetMeter) => ({
        meterId: targetMeter.asset_meter_id,
        unitId: targetMeter.assignments[0]?.unit_id,
        chargeGroupId: isSplitBillingContract(contractFor(targetMeter)) ? billingKey(targetMeter) : tenantKey(targetMeter),
        usageDigits: usageDigitsForMeter(targetMeter),
        usage: combinedResults.get(targetMeter.asset_meter_id)?.usage ?? rawChargeUsage(targetMeter),
        roundingDigits: combinedResults.get(targetMeter.asset_meter_id)?.parent.allocation_rounding_digits,
        roundingMode: combinedResults.get(targetMeter.asset_meter_id)?.parent.allocation_rounding_mode,
        price: unitPrice(targetMeter),
        taxMode: isInclusiveContract(contractFor(targetMeter)) ? "inclusive" as const : "exclusive" as const,
      })), ...targetAllocations.map((result) => ({
        meterId: `allocation:${result.parent.asset_meter_id}:${result.assignment.unit_id}`,
        unitId: result.assignment.unit_id,
        chargeGroupId: isSplitBillingContract(result.contract) ? billingGroupKey(result.contract) : result.contract.contract?.tenant_id,
        usage: result.usage,
        roundingDigits: result.parent.allocation_rounding_digits,
        roundingMode: result.parent.allocation_rounding_mode,
        price: result.price,
        taxMode: isInclusiveContract(result.contract) ? "inclusive" as const : "exclusive" as const,
      }))],
      first.subItem.aggregation_decimal_digits,
      first.subItem.usage_rounding_mode,
      amountCalculationScope,
    );
    return {
      usage: calculated.usage + directAmountMeters.reduce((sum, meter) => sum + roundToDigits(displayedMeterUsage(meter), usageDigitsForMeter(meter), first.subItem.usage_rounding_mode), 0),
      amount: calculated.amount + directAmountMeters.reduce((sum, meter) => sum + Number(meter.specialCalculation?.billedAmount ?? meter.fixedValue?.amount ?? 0), 0),
      groups: calculated.groups,
    };
  };
  const previousUsageFor = (meter: MeterReadingRow) => usageHistory.previous[meter.asset_meter_id] ?? 0;
  const previousYearUsageFor = (meter: MeterReadingRow) => usageHistory.previousYear[meter.asset_meter_id] ?? 0;
  const displayedPreviousUsage = (meter: MeterReadingRow) => combinedResults.get(meter.asset_meter_id)?.previous
    ?? calculatedMeterUsage(meter, meters, previousUsageFor);
  const displayedPreviousYearUsage = (meter: MeterReadingRow) => combinedResults.get(meter.asset_meter_id)?.previousYear
    ?? calculatedMeterUsage(meter, meters, previousYearUsageFor);
  const totalsFor = (targetMeters: MeterReadingRow[], targetAllocations: AllocationResult[] = []) => {
    const charge = chargeForMeters(targetMeters, targetAllocations);
    const inputUsageForTotal = (meter: MeterReadingRow) => {
      const rawValue = (values[meter.asset_meter_id] ?? "").trim();
      const rawNumber = Number(rawValue);
      return effectiveInputMode(meter) === "usage" && rawValue !== "" && Number.isFinite(rawNumber)
        ? rawNumber
        : displayedMeterUsage(meter);
    };
    return {
      // 入力合計は請求計算用の端数処理をせず、画面に入力・表示した値をそのまま足す。
      meterUsage: targetMeters.reduce((sum, meter) => sum + inputUsageForTotal(meter), 0)
        + targetAllocations.reduce((sum, result) => sum + result.usage, 0),
      unitUsage: charge.usage,
      amount: charge.amount,
      exclusiveAmount: charge.amount,
      tenantUsage: charge.usage,
      tenantAmount: charge.amount,
      tenantInclusiveAmount: charge.groups.reduce((sum, group) => sum + (group.inclusiveAmount ?? 0), 0),
      previousUsage: targetMeters.reduce((sum, meter) => sum + roundToDigits(
        displayedPreviousUsage(meter),
        meter.subItem.aggregation_decimal_digits,
        meter.subItem.usage_rounding_mode,
      ), 0) + targetAllocations.reduce((sum, result) => sum + (result.previous ?? 0), 0),
      previousYearUsage: targetMeters.reduce((sum, meter) => sum + roundToDigits(
        displayedPreviousYearUsage(meter),
        meter.subItem.aggregation_decimal_digits,
        meter.subItem.usage_rounding_mode,
      ), 0) + targetAllocations.reduce((sum, result) => sum + (result.previousYear ?? 0), 0),
    };
  };
  // 按分用メーターは計算根拠の表示専用で、合計には入れない。請求先への按分結果のみ加算する。
  const vacantMeters = billableMeters.filter((meter) => !contractFor(meter));
  const nonBillableMeters = billableMeters.filter((meter) => {
    const contract = contractFor(meter);
    return contract && !isContractCategoryBillable(contract, category);
  });
  const nonBillableAllocations = allocationResults.filter((result) => !isContractCategoryBillable(result.contract, category));
  const allTotals = totalsFor(billableMeters, allocationResults);
  if (tagFilter) {
    // フィルター中の使用量合計は表示中のメーターを対象にする。
    // 按分用メーターは請求額には含めず、検針した使用量だけを表示する。
    allTotals.meterUsage = billableMeters.reduce((sum, meter) => sum + displayedMeterUsage(meter), 0)
      + allocationResults.reduce((sum, result) => sum + result.usage, 0);
  }
  const vacantTotals = totalsFor(vacantMeters);
  const nonBillableTotals = totalsFor(nonBillableMeters, nonBillableAllocations);
  const tenantTotals = Object.fromEntries(Object.keys(allTotals).map((key) => [key,
    allTotals[key as keyof typeof allTotals] - vacantTotals[key as keyof typeof vacantTotals] - nonBillableTotals[key as keyof typeof nonBillableTotals],
  ])) as typeof allTotals;
  const tagTotals = (() => {
    if (!invoiceByMeterTag && tagSplitTenantIds.size === 0) return [];
    const groups = new Map<string, { tagId: string; tagName: string; tagColor: string | null; meters: MeterReadingRow[]; allocations: AllocationResult[] }>();
    for (const meter of billableMeters) {
      const contract = contractFor(meter);
      const tenantId = contract?.contract?.tenant_id;
      if (!tenantId || !isContractCategoryBillable(contract, category)) continue;
      const tagId = displayTagKeyForMeter(meter);
      const key = `${tenantId}\u0000${billingKey(meter)}\u0000${tagId}`;
      const group = groups.get(key) ?? { tagId, tagName: meter.tag?.tag_name ?? "タグなし", tagColor: meter.tag?.color ?? null, meters: [], allocations: [] };
      group.meters.push(meter);
      groups.set(key, group);
    }
    for (const allocation of allocationResults) {
      const tenantId = allocation.contract.contract?.tenant_id;
      if (!tenantId || !isContractCategoryBillable(allocation.contract, category)) continue;
      const tagId = displayTagKeyForAllocation(allocation);
      const key = `${tenantId}\u0000${billingGroupKey(allocation.contract)}\u0000${tagId}`;
      const tag = allocation.assignment.use_tag_billing_line_item ? allocation.source.tag : allocation.parent.tag;
      const group = groups.get(key) ?? { tagId, tagName: tag?.tag_name ?? "タグなし", tagColor: tag?.color ?? null, meters: [], allocations: [] };
      group.allocations.push(allocation);
      groups.set(key, group);
    }
    const totals = new Map<string, { tagId: string; tagName: string; tagColor: string | null; usage: number; amount: number }>();
    for (const group of groups.values()) {
      const charge = chargeForMeters(group.meters, group.allocations);
      const total = totals.get(group.tagId) ?? { tagId: group.tagId, tagName: group.tagName, tagColor: group.tagColor, usage: 0, amount: 0 };
      total.usage += charge.usage;
      total.amount += charge.amount;
      totals.set(group.tagId, total);
    }
    return [...totals.values()].sort((left, right) => left.tagName.localeCompare(right.tagName, "ja-JP"));
  })();
  if (invoiceByMeterTag || tagSplitTenantIds.size > 0) {
    tenantTotals.tenantUsage = tagTotals.reduce((sum, tag) => sum + tag.usage, 0);
    tenantTotals.tenantAmount = tagTotals.reduce((sum, tag) => sum + tag.amount, 0);
    tenantTotals.amount = tenantTotals.tenantAmount;
    tenantTotals.exclusiveAmount = tenantTotals.tenantAmount;
    allTotals.amount = tenantTotals.tenantAmount + vacantTotals.amount + nonBillableTotals.amount;
    allTotals.exclusiveAmount = allTotals.amount;
    allTotals.tenantUsage = tenantTotals.tenantUsage + vacantTotals.tenantUsage + nonBillableTotals.tenantUsage;
    allTotals.tenantAmount = tenantTotals.tenantAmount + vacantTotals.tenantAmount + nonBillableTotals.tenantAmount;
  }
  const totalRows = [
    { label: "総合計", totals: allTotals },
    { label: "空室合計", totals: vacantTotals },
    { label: "請求無し合計", totals: nonBillableTotals },
    { label: "テナント合計", totals: tenantTotals },
  ];
  const inputTotalDigits = Math.max(orderedMeters[0]?.subItem.input_decimal_digits ?? 1, ...billableMeters.map((meter) => meter.fixedValue ? fractionDigits(meter.fixedValue.usage) : 0));
  const aggregationTotalDigits = usageDigitsForMeters(billableMeters);
  const usageOnlyRows = Array.from(new Map(
    billableMeters.map((meter) => [unitKey(meter), billableMeters.filter((row) => unitKey(row) === unitKey(meter))]),
  ).values()).map((unitMeters) => {
    const meter = unitMeters[0];
    const unit = meter.assignments[0]?.unit;
    const contract = contractFor(meter);
    const tenantMeters = billableMeters.filter((row) => tenantKey(row) === tenantKey(meter));
    const prices = Array.from(new Set(unitMeters.map((row) => unitPrice(row)).filter((value): value is number => value != null)));
    const allocationResultsForUnit = unit?.unit_id
      ? allocationResults.filter((result) => result.assignment.unit_id === unit.unit_id)
      : [];
    const allocationResultsForTenant = contract?.contract?.tenant_id
      ? allocationResults.filter((result) => result.contract.contract?.tenant_id === contract.contract?.tenant_id)
      : [];
    const chargeByTag = (targetMeters: MeterReadingRow[], targetAllocations: AllocationResult[]) => {
      const keys = [...new Set([...targetMeters.map(displayTagKeyForMeter), ...targetAllocations.map(displayTagKeyForAllocation)])];
      const charges = keys.map((key) => chargeForMeters(
        targetMeters.filter((row) => displayTagKeyForMeter(row) === key),
        targetAllocations.filter((row) => displayTagKeyForAllocation(row) === key),
      ));
      return { usage: charges.reduce((sum, item) => sum + item.usage, 0), amount: charges.reduce((sum, item) => sum + item.amount, 0) };
    };
    const charge = isTagSplitContract(contract) ? chargeByTag(unitMeters, allocationResultsForUnit) : chargeForMeters(unitMeters, allocationResultsForUnit);
    const tenantCharge = isTagSplitContract(contract) ? chargeByTag(tenantMeters, allocationResultsForTenant) : chargeForMeters(tenantMeters, allocationResultsForTenant);
    const previousUsage = unitMeters.reduce((sum, row) => sum + displayedPreviousUsage(row), 0)
      + allocationResultsForUnit.reduce((sum, result) => sum + (result.previous ?? 0), 0);
    const previousYearUsage = unitMeters.reduce((sum, row) => sum + displayedPreviousYearUsage(row), 0)
      + allocationResultsForUnit.reduce((sum, result) => sum + (result.previousYear ?? 0), 0);
    return {
      key: unitKey(meter),
      tenantKey: tenantKey(meter),
      tenantName: contract?.contract?.tenant?.tenant_name ?? "空室",
      floor: formatFloor(unit?.floor_label),
      unitName: meter.is_rate_source ? "大元メーター" : unit?.unit_name || unit?.unit_code || "未割当",
      unitPriceInclusive: prices.length === 1 ? unitPricesForDisplay(prices[0], contract).inclusive == null ? "—" : formatYen(unitPricesForDisplay(prices[0], contract).inclusive) : prices.length > 1 ? "複数" : "未設定",
      unitPriceExclusive: prices.length === 1 ? formatYen(unitPricesForDisplay(prices[0], contract).exclusive) : prices.length > 1 ? "複数" : "未設定",
      usage: charge.usage,
      amount: toExclusiveAmount(charge.amount, contract),
      tenantUsage: tenantCharge.usage,
      tenantAmount: tenantCharge.amount,
      previousUsage: roundToDigits(previousUsage, meter.subItem.aggregation_decimal_digits, meter.subItem.usage_rounding_mode),
      previousYearUsage: roundToDigits(previousYearUsage, meter.subItem.aggregation_decimal_digits, meter.subItem.usage_rounding_mode),
      digits: meter.subItem.aggregation_decimal_digits,
    };
  });
  if (viewMode === 'input') {
    const inputMeters = [...meters].sort((left, right) => left.sort_order - right.sort_order
      || left.meter_code.localeCompare(right.meter_code, 'ja-JP', { numeric: true })
      || left.asset_meter_id.localeCompare(right.asset_meter_id));
    const inputShowsReadings = inputMeters.some((meter) => effectiveInputMode(meter) === 'reading');
    const inputUsageTotal = inputMeters.reduce((sum, meter) => sum + meterUsage(meter), 0);
    const focusAdjacent = (event: KeyboardEvent<HTMLInputElement>) => {
      if (!['Enter', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const inputs = Array.from(event.currentTarget.closest('table')?.querySelectorAll<HTMLInputElement>('input.reading-input:not(:disabled)') ?? []);
      const index = inputs.indexOf(event.currentTarget);
      const next = inputs[index + (event.key === 'ArrowUp' ? -1 : 1)];
      next?.focus(); next?.select();
    };
    return <div className="table-wrap meter-input-table-wrap"><ResizableTable className="workspace-data-table meter-input-table" storageKey="readings-input-v2" storageUserId={columnStorageUserId} columnGroups={[
      'meter', 'tenant', 'floor', 'unit', ...(inputShowsReadings ? ['usage', 'usage'] : []), 'usage', 'previous-usage', 'previous-ratio', 'year-usage', 'year-ratio',
    ]}>
      <thead><tr>
        <ColumnHeader rowSpan={2} columnGroup="meter">メーター番号</ColumnHeader>
        <ColumnHeader rowSpan={2} columnGroup="tenant">テナント名</ColumnHeader>
        <ColumnHeader rowSpan={2} columnGroup="floor">階</ColumnHeader>
        <ColumnHeader rowSpan={2} columnGroup="unit">区画</ColumnHeader>
        {inputShowsReadings && <ColumnHeader colSpan={2}>検針値</ColumnHeader>}
        <ColumnHeader rowSpan={2} columnGroup="usage">使用量</ColumnHeader>
        <ColumnHeader colSpan={2}>前月</ColumnHeader>
        <ColumnHeader colSpan={2}>前年同月</ColumnHeader>
      </tr><tr>
        {inputShowsReadings && <><ColumnHeader columnGroup="usage">前月</ColumnHeader><ColumnHeader columnGroup="usage">当月</ColumnHeader></>}
        <ColumnHeader columnGroup="previous-usage">使用量</ColumnHeader><ColumnHeader columnGroup="previous-ratio">当月比</ColumnHeader>
        <ColumnHeader columnGroup="year-usage">使用量</ColumnHeader><ColumnHeader columnGroup="year-ratio">当月比</ColumnHeader>
      </tr></thead>
      <tbody>{inputMeters.map((meter) => {
        const locations = meter.assignments.map((assignment) => {
          const contract = contracts.find((candidate) => assignment.tenant_id
            ? candidate.contract?.tenant_id === assignment.tenant_id
            : candidate.unit?.unit_id === assignment.unit_id || candidate.member_unit_ids?.includes(assignment.unit_id));
          return {
            tenant: contract?.contract?.tenant?.tenant_name ?? (meter.is_rate_source ? '共通' : '空室'),
            floor: assignment.unit?.floor_label ? formatFloor(assignment.unit.floor_label) : '—',
            unit: assignment.unit?.unit_name || assignment.unit?.unit_code || '—',
          };
        });
        const labels = (key: keyof (typeof locations)[number]) => [...new Set(locations.map((location) => location[key]))].join('・')
          || (key === 'tenant' && meter.is_rate_source ? '共通' : '—');
        const readingMode = effectiveInputMode(meter) === 'reading';
        const locked = (confirmed && !(turnoverDemo && meter.turnoverPart)) || Boolean(meter.specialCalculation) || turnoverMeterIds.has(meter.asset_meter_id);
        const previous = meter.entry?.previous_reading;
        const previousUsage = usageHistory.previous[meter.asset_meter_id] == null ? undefined : calculatedMeterUsage(meter, meters, previousUsageFor);
        const previousYearUsage = usageHistory.previousYear[meter.asset_meter_id] == null ? undefined : calculatedMeterUsage(meter, meters, previousYearUsageFor);
        const currentUsage = meterUsage(meter);
        return <tr key={meter.asset_meter_id}>
          <td className="meter-code-cell"><strong>{meter.tag && <span className="meter-tag-badge" style={{ backgroundColor: meter.tag.color, color: readableTextColor(meter.tag.color) }}>{meter.tag.tag_name}</span>}{meter.meter_label || meter.meter_code}</strong></td>
          <td>{labels('tenant')}{meter.turnoverPart && <span className="turnover-period-note">{turnoverTenantSuffix(meter.turnoverPart)}</span>}</td>
          <td>{labels('floor')}</td><td>{labels('unit')}</td>
          {inputShowsReadings && <td className="numeric">{readingMode && meter.exchangePart?.side === 'new'
            ? <input className="reading-input" inputMode="decimal" aria-label={`${meter.meter_code}の設置時指針`} disabled={confirmed} value={exchangeReadingDrafts?.[meter.exchangePart.originalMeterId]?.installed ?? String(previous ?? '')} onChange={(event) => onExchangeInstalledChange?.(meter, event.target.value)} onBlur={() => onExchangeInstalledBlur?.(meter)} onKeyDown={focusAdjacent} />
            : readingMode && previous != null ? formatUsage(Number(previous), meterReadingDecimalDigits(meter)) : '—'}</td>}
          {inputShowsReadings && <td className="reading-entry-cell">{readingMode ? <input className="reading-input" inputMode="decimal" aria-label={`${meter.meter_code}の当月検針値`} disabled={locked} value={values[meter.asset_meter_id] ?? ''} onChange={(event) => onChange(meter, event.target.value)} onBlur={() => onBlur(meter)} onKeyDown={focusAdjacent} /> : '—'}</td>}
          <td className={readingMode ? 'numeric' : 'reading-entry-cell'}>{readingMode
            ? meter.entry?.usage_amount == null ? '—' : formatUsage(Number(meter.entry.usage_amount), meter.subItem.aggregation_decimal_digits)
            : <input className="reading-input" inputMode="decimal" aria-label={`${meter.meter_code}の使用量`} disabled={locked} value={values[meter.asset_meter_id] ?? ''} onChange={(event) => onChange(meter, event.target.value)} onBlur={() => onBlur(meter)} onKeyDown={focusAdjacent} />}</td>
          <td className="numeric">{previousUsage == null ? '—' : formatUsage(previousUsage, meter.subItem.aggregation_decimal_digits)}</td>
          <td className="numeric">{formatComparison(comparisonRatio(currentUsage, previousUsage))}</td>
          <td className="numeric">{previousYearUsage == null ? '—' : formatUsage(previousYearUsage, meter.subItem.aggregation_decimal_digits)}</td>
          <td className="numeric">{formatComparison(comparisonRatio(currentUsage, previousYearUsage))}</td>
        </tr>;
      })}</tbody>
      {!!inputMeters.length && <tfoot><tr className="table-total-row"><th colSpan={4 + (inputShowsReadings ? 2 : 0)}>使用量合計</th><th className="numeric">{formatUsage(inputUsageTotal, aggregationTotalDigits)}</th><th colSpan={4} /></tr></tfoot>}
    </ResizableTable></div>;
  }
  return (
    <>
      {usageOnly ? <div className="table-wrap"><ResizableTable className="workspace-data-table usage-only-table" storageKey="readings-usage-only" storageUserId={columnStorageUserId} columnGroups={[
        "tenant", "floor", "unit", ...(showsInclusiveAndExclusiveAmounts ? ["price", "price"] : ["price"]),
        "usage", "amount", "usage", "amount", "usage", "comparison", "usage", "comparison",
      ]}>
        <thead><tr><ColumnHeader rowSpan={2} columnGroup="tenant">テナント名</ColumnHeader><ColumnHeader rowSpan={2} columnGroup="floor">階数</ColumnHeader><ColumnHeader rowSpan={2} columnGroup="unit">区画</ColumnHeader>{showsInclusiveAndExclusiveAmounts ? <th colSpan={2}>単価</th> : <ColumnHeader rowSpan={2} columnGroup="price">単価</ColumnHeader>}<ColumnHeader rowSpan={2} columnGroup="usage">使用量</ColumnHeader><ColumnHeader rowSpan={2} columnGroup="amount">金額</ColumnHeader><th colSpan={2}>テナント合計</th><th colSpan={2}>前月</th><th colSpan={2}>前年同月</th></tr><tr>{showsInclusiveAndExclusiveAmounts && <><ColumnHeader columnGroup="price">税込</ColumnHeader><ColumnHeader columnGroup="price">税抜</ColumnHeader></>}<ColumnHeader columnGroup="usage">使用量</ColumnHeader><ColumnHeader columnGroup="amount">金額</ColumnHeader><ColumnHeader columnGroup="usage">使用量</ColumnHeader><ColumnHeader columnGroup="comparison">当月比</ColumnHeader><ColumnHeader columnGroup="usage">使用量</ColumnHeader><ColumnHeader columnGroup="comparison">当月比</ColumnHeader></tr></thead>
        <tbody>{usageOnlyRows.map((row, index) => { const firstInTenant = index === 0 || usageOnlyRows[index - 1].tenantKey !== row.tenantKey; let tenantRowCount = 1; while (index + tenantRowCount < usageOnlyRows.length && usageOnlyRows[index + tenantRowCount].tenantKey === row.tenantKey) tenantRowCount += 1; return <tr key={row.key}>{firstInTenant && <td className="tenant-cell tenant-identity" rowSpan={tenantRowCount}><strong>{row.tenantName}</strong></td>}<td>{row.floor}</td><td>{row.unitName}</td>{showsInclusiveAndExclusiveAmounts && <td className="numeric">{row.unitPriceInclusive}</td>}<td className="numeric">{row.unitPriceExclusive}</td><td className="numeric"><strong>{formatUsage(row.usage, row.digits)}</strong></td><td className="numeric">{formatYen(row.amount)}</td><td className="numeric">{formatUsage(row.tenantUsage, row.digits)}</td><td className="numeric">{formatYen(row.tenantAmount)}</td><td className="numeric">{formatUsage(row.previousUsage, row.digits)}</td><td className="numeric">{formatComparison(comparisonRatio(row.usage, row.previousUsage))}</td><td className="numeric">{formatUsage(row.previousYearUsage, row.digits)}</td><td className="numeric">{formatComparison(comparisonRatio(row.usage, row.previousYearUsage))}</td></tr>; })}{!usageOnlyRows.length && <tr><td colSpan={12 + (showsInclusiveAndExclusiveAmounts ? 1 : 0)} className="empty-cell">対象メーターがありません。</td></tr>}</tbody>
        {!!usageOnlyRows.length && <tfoot><tr className="table-total-row"><th colSpan={4 + (showsInclusiveAndExclusiveAmounts ? 1 : 0)}>合計</th><th className="numeric">{formatUsage(usageOnlyRows.reduce((sum, row) => sum + row.usage, 0), aggregationTotalDigits)}</th><th className="numeric">{formatYen(usageOnlyRows.reduce((sum, row) => sum + row.amount, 0))}</th><th className="numeric">—</th><th className="numeric">—</th><th className="numeric">{formatUsage(usageOnlyRows.reduce((sum, row) => sum + row.previousUsage, 0), aggregationTotalDigits)}</th><th className="numeric">{formatComparison(comparisonRatio(usageOnlyRows.reduce((sum, row) => sum + row.usage, 0), usageOnlyRows.reduce((sum, row) => sum + row.previousUsage, 0)))}</th><th className="numeric">{formatUsage(usageOnlyRows.reduce((sum, row) => sum + row.previousYearUsage, 0), aggregationTotalDigits)}</th><th className="numeric">{formatComparison(comparisonRatio(usageOnlyRows.reduce((sum, row) => sum + row.usage, 0), usageOnlyRows.reduce((sum, row) => sum + row.previousYearUsage, 0)))}</th></tr></tfoot>}
      </ResizableTable></div> : <div className="table-wrap">
      <ResizableTable className="workspace-data-table meter-reading-table" storageKey={`readings-${showReadings ? "reading" : "usage"}`} storageUserId={columnStorageUserId} columnGroups={[
        "tenant", "floor", "unit", "meter", "price", ...(showsInclusiveAndExclusiveAmounts ? ["price"] : []),
        ...(showReadings ? ["reading", "reading"] : []),
        "usage", ...(showsUnitUsage ? ["usage"] : []), ...(showsUnitAmount ? ["amount"] : []), "usage", "amount",
        "usage", "comparison", "usage", "comparison",
      ]}>
        <thead>
          <tr>
            <ColumnHeader rowSpan={2} textAlign="tenant" columnGroup="tenant">テナント名</ColumnHeader>
            <ColumnHeader rowSpan={2} columnGroup="floor">階数</ColumnHeader>
            <ColumnHeader rowSpan={2} columnGroup="unit">区画</ColumnHeader>
            <ColumnHeader rowSpan={2} columnGroup="meter">メーター番号</ColumnHeader>
            <ColumnHeader rowSpan={showsInclusiveAndExclusiveAmounts ? undefined : 2} colSpan={showsInclusiveAndExclusiveAmounts ? 2 : undefined} textAlign="amount" columnGroup="price">単価</ColumnHeader>
            {showReadings && <ColumnHeader colSpan={2} className="usage-heading">検針値</ColumnHeader>}
            <ColumnHeader rowSpan={showsUnitUsage ? undefined : 2} colSpan={showsUnitUsage ? 2 : undefined} className="usage-heading" columnGroup="usage">使用量</ColumnHeader>
            {showsUnitAmount && <ColumnHeader rowSpan={2} textAlign="amount" columnGroup="amount">{showsSplitUnitTotals ? "区画金額（税抜）" : "金額（税抜）"}</ColumnHeader>}
            <ColumnHeader colSpan={2} className="usage-heading">テナント合計</ColumnHeader>
            <ColumnHeader colSpan={2} className="usage-heading">前月</ColumnHeader>
            <ColumnHeader colSpan={2} className="usage-heading">前年同月</ColumnHeader>
          </tr>
          <tr>
            {showsInclusiveAndExclusiveAmounts && <><ColumnHeader textAlign="amount" columnGroup="price">税込</ColumnHeader><ColumnHeader textAlign="amount" columnGroup="price">税抜</ColumnHeader></>}
            {showReadings && <><ColumnHeader columnGroup="reading">前月</ColumnHeader><ColumnHeader columnGroup="reading">当月</ColumnHeader></>}
            {showsUnitUsage && <><ColumnHeader columnGroup="usage">メーターごと</ColumnHeader><ColumnHeader columnGroup="usage">区画合計</ColumnHeader></>}
            <ColumnHeader columnGroup="usage">使用量</ColumnHeader>
            <ColumnHeader columnGroup="amount">{showsInclusiveAndExclusiveAmounts ? "金額（税抜）" : "金額"}</ColumnHeader>
            <ColumnHeader columnGroup="usage">使用量</ColumnHeader>
            <ColumnHeader columnGroup="comparison">当月比</ColumnHeader>
            <ColumnHeader columnGroup="usage">使用量</ColumnHeader>
            <ColumnHeader columnGroup="comparison">当月比</ColumnHeader>
          </tr>
        </thead>
        <tbody>
          {orderedMeters.map((meter, index) => {
            const combinedResult = combinedResults.get(meter.asset_meter_id);
            const unit = meter.assignments[0]?.unit;
            const tenantOnlyAssignment = !meter.turnoverPart && Boolean(meter.assignments[0]?.tenant_id);
            const isVacant = !meter.is_rate_source && !contractFor(meter);
            const allocationOwner = allocationOwnerFor(meter);
            const displayUnitKey = (candidate: MeterReadingRow) => {
              const owner = allocationOwnerFor(candidate);
              if (candidate.turnoverPart) return `turnover-unit:${candidate.assignments[0]?.unit_id}:${candidate.turnoverPart.index}`;
              return owner ? `allocation-block-${owner.asset_meter_id}` : unitKey(candidate);
            };
            const displayTenantKey = (candidate: MeterReadingRow) => {
              const owner = allocationOwnerFor(candidate);
              if (candidate.turnoverPart) return `turnover-tenant:${candidate.assignments[0]?.unit_id}:${candidate.turnoverPart.index}`;
              return owner ? `allocation-block-${owner.asset_meter_id}` : tenantKey(candidate);
            };
            const displayFloorKey = (candidate: MeterReadingRow) => {
              const owner = allocationOwnerFor(candidate);
              const floor = owner?.assignments[0]?.unit?.floor_label ?? candidate.assignments[0]?.unit?.floor_label ?? "";
              return `${displayTenantKey(candidate)}\u0000${floor}`;
            };
            const currentUnitKey = displayUnitKey(meter);
            const firstInUnit = index === 0 || displayUnitKey(orderedMeters[index - 1]) !== currentUnitKey;
            const lastInUnit = index === orderedMeters.length - 1 || displayUnitKey(orderedMeters[index + 1]) !== currentUnitKey;
            let unitMeterCount = 1;
            while (index + unitMeterCount < orderedMeters.length && displayUnitKey(orderedMeters[index + unitMeterCount]) === currentUnitKey) unitMeterCount += 1;
            const unitPeriodMeter = turnoverPeriod && orderedMeters.slice(index, index + unitMeterCount).find((candidate) => candidate.previousAdvanceEnd && effectiveMeterPeriod(candidate, turnoverPeriod).start !== turnoverPeriod.start);
            const currentTenantKey = displayTenantKey(meter);
            const firstInTenant = index === 0 || displayTenantKey(orderedMeters[index - 1]) !== currentTenantKey;
            const lastInTenant = index === orderedMeters.length - 1 || displayTenantKey(orderedMeters[index + 1]) !== currentTenantKey;
            let tenantStartIndex = index;
            while (tenantStartIndex > 0 && displayTenantKey(orderedMeters[tenantStartIndex - 1]) === currentTenantKey) tenantStartIndex -= 1;
            let tenantEndIndex = index;
            while (tenantEndIndex + 1 < orderedMeters.length && displayTenantKey(orderedMeters[tenantEndIndex + 1]) === currentTenantKey) tenantEndIndex += 1;
            const tenantMeters = orderedMeters.slice(tenantStartIndex, tenantEndIndex + 1);
            const tenantBillableMeters = tenantMeters.filter((candidate) => billableMeters.includes(candidate));
            const tagIdOf = displayTagKeyForMeter;
            const currentFloorKey = displayFloorKey(meter);
            const firstInFloor = index === 0 || displayFloorKey(orderedMeters[index - 1]) !== currentFloorKey;
            let floorMeterCount = 1;
            while (index + floorMeterCount < orderedMeters.length && displayFloorKey(orderedMeters[index + floorMeterCount]) === currentFloorKey) floorMeterCount += 1;
            const floorEndIndex = index + floorMeterCount - 1;
            const floorEndsTenant = firstInFloor && (floorEndIndex === orderedMeters.length - 1 || displayTenantKey(orderedMeters[floorEndIndex + 1]) !== currentTenantKey);
            const currentBillingKey = billingKey(meter);
            const firstInBillingGroup = index === 0 || billingKey(orderedMeters[index - 1]) !== currentBillingKey;
            let billingStartIndex = index;
            while (billingStartIndex > 0 && billingKey(orderedMeters[billingStartIndex - 1]) === currentBillingKey) billingStartIndex -= 1;
            let billingEndIndex = index;
            while (billingEndIndex + 1 < orderedMeters.length && billingKey(orderedMeters[billingEndIndex + 1]) === currentBillingKey) billingEndIndex += 1;
            const billingMeters = orderedMeters.slice(billingStartIndex, billingEndIndex + 1);
            const billingBillableMeters = billingMeters.filter((candidate) => billableMeters.includes(candidate));
            const taggedBillingMeters = billingBillableMeters.filter((candidate) => tagIdOf(candidate) === tagIdOf(meter));
            const firstInBillingTag = !billingMeters.slice(0, index - billingStartIndex).some((candidate) => tagIdOf(candidate) === tagIdOf(meter) && billableMeters.includes(candidate));
            let tagGroupEndIndex = index;
            while (tagGroupEndIndex + 1 < orderedMeters.length
              && billingKey(orderedMeters[tagGroupEndIndex + 1]) === currentBillingKey
              && tagIdOf(orderedMeters[tagGroupEndIndex + 1]) === tagIdOf(meter)) tagGroupEndIndex += 1;
            let billingMeterCount = 1;
            while (index + billingMeterCount < orderedMeters.length && billingKey(orderedMeters[index + billingMeterCount]) === currentBillingKey) billingMeterCount += 1;
            const unitEndIndex = index + unitMeterCount - 1;
            const unitEndsTenant =
              firstInUnit &&
              (unitEndIndex === orderedMeters.length - 1 ||
                tenantKey(orderedMeters[unitEndIndex + 1]) !== currentTenantKey);
            const contract = contractFor(meter);
            const usesTagGroupTotal = isTagSplitContract(contract) && !isSplitBillingContract(contract);
            const usesUnitTotalsForBilling = amountCalculationScope !== "tenant" || isSplitBillingContract(contract);
            const price = unitPrice(meter);
            const displayPrices = unitPricesForDisplay(price, contract);
            const hideDisplayedUnitPrice = Boolean(meter.fixedValue || meter.specialCalculation?.amountMode === "special");
            const state =
              saveStates[meter.asset_meter_id] ??
              (meter.entry ? "saved" : "idle");
            const aggregationDigits = meter.subItem.aggregation_decimal_digits ?? 1;
            const usageRoundingMode = meter.subItem.usage_rounding_mode ?? "round";
            const allocationResultsForUnit = unit?.unit_id
              ? allocationResults.filter((result) => result.assignment.unit_id === unit.unit_id)
              : [];
            const allocationResultsForBilling = allocationResults.filter((result) => billingGroupKey(result.contract) === currentBillingKey);
            const allocationResultsForTenant = contract?.contract?.tenant_id
              ? allocationResults.filter((result) => result.contract.contract?.tenant_id === contract.contract?.tenant_id)
              : [];
            const allocationResultsForFloor = contract?.contract?.tenant_id
              ? allocationResults.filter((result) =>
                  result.contract.contract?.tenant_id === contract.contract?.tenant_id &&
                  (result.contract.unit?.floor_label ?? "") === (unit?.floor_label ?? "") &&
                  attachedAllocationResults.includes(result),
                )
              : [];
            const unitMeters = billableMeters.filter((row) => unitKey(row) === currentUnitKey);
            const tenantDigits = usageDigitsForMeters(tenantBillableMeters);
            const unitCharge = unitMeters.length || allocationResultsForUnit.length ? chargeForMeters(unitMeters, allocationResultsForUnit) : { usage: 0, amount: 0, groups: [] };
            const billingCharge = usesTagGroupTotal
              ? chargeForMeters(taggedBillingMeters, allocationResultsForBilling.filter((result) => displayTagKeyForAllocation(result) === tagIdOf(meter)))
              : invoiceByMeterTag
              ? (() => {
                  const charges = [...new Set(billingBillableMeters.map(tagIdOf))].map((tagId) => chargeForMeters(
                    billingBillableMeters.filter((candidate) => tagIdOf(candidate) === tagId),
                     allocationResultsForBilling.filter((result) => displayTagKeyForAllocation(result) === tagId),
                  ));
                  return { usage: charges.reduce((sum, charge) => sum + charge.usage, 0), amount: charges.reduce((sum, charge) => sum + charge.amount, 0), groups: charges.flatMap((charge) => charge.groups) };
                })()
              : billingBillableMeters.length || allocationResultsForBilling.length ? chargeForMeters(billingBillableMeters, allocationResultsForBilling) : { usage: 0, amount: 0, groups: [] };
            const tenantCharge = invoiceByMeterTag || isTagSplitContract(contract)
              ? (() => {
                  const taggedCharges = [...new Set(tenantBillableMeters.map((candidate) => `${billingKey(candidate)}\u0000${tagIdOf(candidate)}`))].map((key) => chargeForMeters(
                    tenantBillableMeters.filter((candidate) => `${billingKey(candidate)}\u0000${tagIdOf(candidate)}` === key),
                     allocationResultsForTenant.filter((result) => `${billingGroupKey(result.contract)}\u0000${displayTagKeyForAllocation(result)}` === key),
                  ));
                  return { usage: taggedCharges.reduce((sum, charge) => sum + charge.usage, 0), amount: taggedCharges.reduce((sum, charge) => sum + charge.amount, 0), groups: taggedCharges.flatMap((charge) => charge.groups) };
                })()
              : tenantBillableMeters.length || allocationResultsForTenant.length ? chargeForMeters(tenantBillableMeters, allocationResultsForTenant) : { usage: 0, amount: 0, groups: [] };
            const unitHasPrice = unitMeters.some((row) => unitPrice(row) != null || row.specialCalculation?.billedAmount != null || row.fixedValue?.amount != null) || allocationResultsForUnit.some((result) => result.price != null);
            const unitUsage = unitCharge.usage;
            const unitAmount = unitCharge.amount;
            const unitInclusiveAmount = unitCharge.groups.reduce((sum, group) => sum + (group.inclusiveAmount ?? 0), 0);
            const tenantUsage = tenantCharge.usage;
            const billingUsage = billingCharge.usage;
            const billingAmount = billingCharge.amount;
            const billingInclusiveAmount = billingCharge.groups.reduce((sum, group) => sum + (group.inclusiveAmount ?? 0), 0);
            const billingHasPrice = (usesTagGroupTotal ? taggedBillingMeters : billingBillableMeters).some((row) => unitPrice(row) != null || row.specialCalculation?.billedAmount != null || row.fixedValue?.amount != null)
              || allocationResultsForBilling.some((result) => (!usesTagGroupTotal || displayTagKeyForAllocation(result) === tagIdOf(meter)) && result.price != null);
            const tenantAmount = tenantCharge.amount;
            const tenantInclusiveAmount = tenantCharge.groups.reduce((sum, group) => sum + (group.inclusiveAmount ?? 0), 0);
            const previousUsage = combinedResult ? combinedResult.previous : usageHistory.previous[meter.asset_meter_id] == null
              ? undefined
              : calculatedMeterUsage(meter, meters, previousUsageFor);
            const previousYearUsage = combinedResult ? combinedResult.previousYear : usageHistory.previousYear[meter.asset_meter_id] == null
              ? undefined
              : calculatedMeterUsage(meter, meters, previousYearUsageFor);
            const currentUsage = combinedResult?.usage ?? (isCombinedAllocationParent(meter) ? roundedMeterUsage(meter, rawMeterUsage(meter)) : meterUsage(meter));
            const specialResultMissing = Boolean((meter.specialCalculation || meter.turnoverPart) && meter.entry?.usage_amount == null);
            const meterUsesReading = !combinedResult && !meter.specialCalculation && !meter.fixedValue && effectiveInputMode(meter) === "reading";
            const isUnentered = (values[meter.asset_meter_id] ?? "").trim() === ""
              || Boolean(meter.turnoverPart && meter.entry?.usage_amount == null);
            const allocationParent = isAllocationDisplayParent(meter);
            const combinedInputParent = isCombinedAllocationParent(meter);
            const allocationSource = (meter.is_allocation_source || Boolean(allocationOwner)) && !allocationParent;
            const combinedInputSource = allocationSource && Boolean(allocationOwner && isCombinedAllocationParent(allocationOwner));
            const combinedInputRowCount = combinedInputParent
              ? orderedMeters.filter((candidate) => candidate.asset_meter_id === meter.asset_meter_id || allocationOwnerFor(candidate)?.asset_meter_id === meter.asset_meter_id).length
              : 0;
            const allocationOwnerId = allocationOwner?.asset_meter_id;
            const lastAllocationSource = allocationOwnerId != null && (
              index === orderedMeters.length - 1 ||
              allocationOwnerFor(orderedMeters[index + 1])?.asset_meter_id !== allocationOwnerId
            );
            const calculationOnly = meter.is_rate_source || allocationSource || allocationParent;
            // テナント計算をデータ分割している場合だけ、「区画合計」を物理区画単位ではなく
            // 分割データに含まれる全区画（例: A1+A2、倉庫A～D）単位で表示する。
            const usesBillingGroupUnitTotal = amountCalculationScope === "tenant" && (isSplitBillingContract(contract) || isTagSplitContract(contract));
            const displayedUnitDigits = usageDigitsForMeters(usesTagGroupTotal ? taggedBillingMeters : usesBillingGroupUnitTotal ? billingBillableMeters : unitMeters);
            const firstInDisplayedUnitTotal = usesBillingGroupUnitTotal
              ? !calculationOnly && billingBillableMeters[0]?.asset_meter_id === meter.asset_meter_id
              : firstInUnit;
            const displayedUnitTotalRowSpan = usesBillingGroupUnitTotal
              ? billingEndIndex - index + 1 + allocationResultsForBilling.length
              : unitMeterCount + allocationResultsForUnit.length;
            const displayedUnitUsage = usesBillingGroupUnitTotal ? billingUsage : unitUsage;
            const displayedUnitAmount = usesBillingGroupUnitTotal ? billingAmount : unitAmount;
            const displayedUnitInclusiveAmount = usesBillingGroupUnitTotal ? billingInclusiveAmount : unitInclusiveAmount;
            const displayedUnitHasPrice = usesBillingGroupUnitTotal ? billingHasPrice : unitHasPrice;
            const firstBillableInTenant = !calculationOnly && tenantBillableMeters[0]?.asset_meter_id === meter.asset_meter_id;
            const tenantHasInclusiveAmount = tenantBillableMeters.some((row) => isInclusiveContract(contractFor(row)))
              || allocationResultsForTenant.some((result) => isInclusiveContract(result.contract));
            const currentTenantId = contract?.contract?.tenant_id;
            const currentUnitId = unit?.unit_id;
            const lastRegularMeterForUnit = Boolean(currentUnitId) &&
              !allocationSource &&
              !allocationParent &&
              !orderedMeters.slice(index + 1).some((candidate) =>
                !allocationOwnerFor(candidate) &&
                candidate.assignments[0]?.unit_id === currentUnitId,
              );
            const tenantAllocationResults = lastRegularMeterForUnit
              ? allocationResultsForUnit
              : [];
            const tenantAllocationResultCount = firstInTenant && currentTenantId && !allocationSource && !allocationParent
              ? attachedAllocationResults.filter((result) => result.contract.contract?.tenant_id === currentTenantId).length
              : 0;
            const unitAllocationResultCount = firstInUnit && unit?.unit_id && !allocationSource && !allocationParent
              ? allocationResults.filter((result) => result.assignment.unit_id === unit.unit_id).length
              : 0;
            const inputControl = <span className="numeric">{values[meter.asset_meter_id] === "" || values[meter.asset_meter_id] == null ? "—" : values[meter.asset_meter_id]}</span>;
            return (
              <Fragment key={meter.asset_meter_id}>
              <tr className={`${firstInUnit ? "unit-group-start" : ""} ${lastInUnit && !tenantAllocationResults.length ? "unit-group-end" : ""} ${firstInTenant ? "tenant-group-start" : ""} ${lastInTenant && !tenantAllocationResults.length ? "tenant-group-end" : ""} ${isVacant ? "vacant-meter-row" : ""} ${allocationSource ? "allocation-source-input-row" : ""} ${allocationParent ? "allocation-parent-input-row allocation-block-start" : ""} ${combinedInputParent || combinedInputSource ? "combined-allocation-input-row" : ""} ${allocationParent || allocationOwner ? "allocation-block-row" : ""} ${lastAllocationSource ? "allocation-block-end" : ""}`}>
                {firstInTenant && (
                  <td className="tenant-cell tenant-identity" rowSpan={tenantMeters.length + tenantAllocationResultCount}>
                    <span className="merged-value">
                      {allocationOwner ? allocationOwner.meter_label ?? allocationOwner.meter_code : <TenantNameWithRounding
                        name={contract?.contract?.tenant?.tenant_name ?? "空室"}
                        contracts={tenantMeters.map((tenantMeter) => contractFor(tenantMeter)).filter((item): item is ContractUnit => Boolean(item))}
                      />}
                      {section !== "advance" && !allocationOwner && contract?.contract?.tenant_id && turnoverPeriod && !orderedMeters.slice(0, index).some((candidate) => contractFor(candidate)?.contract?.tenant_id === contract.contract?.tenant_id) && (() => { const end = contractOccupancyDates(contract).end; const checked = advancedTenantIds?.has(contract.contract!.tenant_id) ?? false; return end && (checked || advanceEligible(turnoverPeriod.end, end)) ? <span className="advance-billing-toggle">{checked ? "解約日までの請求を前倒し" : ""}</span> : null; })()}
                    </span>
                  </td>
                )}
                {firstInFloor && <td className={`floor-identity ${floorEndsTenant ? "tenant-boundary" : ""}`} rowSpan={floorMeterCount + (!allocationSource && !allocationParent ? allocationResultsForFloor.length : 0)}><span className="merged-value">{allocationParent ? "—" : formatFloor(allocationOwner?.assignments[0]?.unit?.floor_label ?? unit?.floor_label)}</span></td>}
                {firstInUnit && (
                  <>
                    <td className={`unit-identity ${unitEndsTenant ? "tenant-boundary" : ""}`} rowSpan={unitMeterCount + unitAllocationResultCount}><span className="merged-value">{allocationOwner || tenantOnlyAssignment ? "—" : meter.is_rate_source ? "大元メーター" : unit?.unit_name || unit?.unit_code || "未割当"}{!allocationOwner && meter.turnoverPart && <span className="turnover-period-note">{turnoverTenantSuffix(meter.turnoverPart)}</span>}{!meter.turnoverPart && unitPeriodMeter && turnoverPeriod && <span className="turnover-period-note"> ※{Number(effectiveMeterPeriod(unitPeriodMeter, turnoverPeriod).start.slice(5, 7))}/{Number(effectiveMeterPeriod(unitPeriodMeter, turnoverPeriod).start.slice(8, 10))}～</span>}</span></td>
                  </>
                )}
                <td className="meter-code-cell"><strong className="meter-code-with-tag">{combinedResult ? <span>└{combinedResult.parent.meter_label ?? combinedResult.parent.meter_code} 按分</span> : allocationParent ? <>{meter.tag && <span className="meter-tag-badge" style={{ backgroundColor: meter.tag.color, color: readableTextColor(meter.tag.color) }}>{meter.tag.tag_name}</span>}{isDirectMultiUnitAllocationParent(meter) ? meter.meter_code : "按分用親メーター"}</> : allocationSource ? <span className="allocation-source-meter-code">{meter.meter_label ?? meter.meter_code}</span> : <>{meter.tag && <span className="meter-tag-badge" style={{ backgroundColor: meter.tag.color, color: readableTextColor(meter.tag.color) }}>{meter.tag.tag_name}</span>}{((meter.child_meter_ids?.length ?? 0) > 0 || meter.parent_meter_id) && <span className="child-meter-mark">↳ 親</span>}{meter.meter_code}{(() => { const exchange = meter.exchangePart?.side === "new" ? meter.exchanges?.find((row) => row.date === meter.exchangePart?.date) : meter.exchangePart ? null : meter.exchanges?.filter((row) => row.date > (turnoverPeriod?.start ?? `${billingMonth}-01`) && row.date <= (turnoverPeriod?.end ?? `${billingMonth}-31`)).slice(-1)[0]; return exchange && <span className="meter-install-note">※{Number(exchange.date.slice(5, 7))}/{Number(exchange.date.slice(8, 10))}取付</span>; })()}</>}</strong></td>
                {showsInclusiveAndExclusiveAmounts && <td className={`numeric unit-price-cell ${calculationOnly || hideDisplayedUnitPrice ? "" : unitPriceClass(price)}`}>{calculationOnly || hideDisplayedUnitPrice || displayPrices.inclusive == null ? "—" : formatYen(displayPrices.inclusive)}</td>}
                <td className={`numeric unit-price-cell ${calculationOnly || hideDisplayedUnitPrice ? "" : unitPriceClass(price)}`}>{calculationOnly || hideDisplayedUnitPrice || isVacant && meter.turnoverPart ? "—" : formatYen(displayPrices.exclusive)}</td>
                {showReadings && (
                  <td className="numeric reading-value">
                    {meter.exchangePart?.side === "new" ? (meter.entry?.previous_reading == null ? "—" : formatUsage(Number(meter.entry.previous_reading), meterReadingDecimalDigits(meter))) : !meterUsesReading || meter.entry?.previous_reading == null ? "—" : formatUsage(Number(meter.entry.previous_reading), meterReadingDecimalDigits(meter))}
                  </td>
                )}
                {showReadings && (
                  <td className="reading-entry-cell">{meterUsesReading ? inputControl : "—"}</td>
                )}
                <td className={meterUsesReading || combinedResult || meter.specialCalculation || meter.fixedValue ? `numeric meter-usage ${allocationSource || allocationParent ? "allocation-source-usage" : ""}` : "reading-entry-cell"}>
                  {combinedResult ? <strong>{formatUsage(currentUsage, aggregationDigits)}</strong> : meter.fixedValue ? <strong>{meter.fixedValue.usage.toLocaleString("ja-JP", { maximumFractionDigits: 20 })}</strong> : meter.specialCalculation ? <strong>{meter.entry?.usage_amount == null ? "" : formatUsage(currentUsage, aggregationDigits)}</strong> : meterUsesReading ? <strong>{meter.is_rate_source || isUnentered ? "—" : formatUsage(currentUsage, aggregationDigits)}</strong> : inputControl}
                </td>
                {showsUnitUsage && (usesTagGroupTotal ? (
                  calculationOnly && firstInBillingTag ? <td className="numeric">—</td>
                    : firstInBillingTag ? <td className={`numeric unit-total ${tagGroupEndIndex === tenantEndIndex ? "tenant-boundary" : ""}`} rowSpan={tagGroupEndIndex - index + 1}>
                      <span className="merged-value">{formatUsage(displayedUnitUsage, displayedUnitDigits)}</span>
                    </td> : null
                ) : combinedInputParent ? (
                  <td className={`numeric unit-total combined-allocation-total ${unitEndsTenant ? "tenant-boundary" : ""}`} rowSpan={combinedInputRowCount}>
                    <span className="merged-value">{formatUsage(meterUsage(meter), aggregationDigits)}</span>
                  </td>
                ) : combinedInputSource ? null : calculationOnly ? (
                  <td className="numeric">—</td>
                ) : firstInDisplayedUnitTotal ? (
                  <td className={`numeric unit-total ${unitEndsTenant ? "tenant-boundary" : ""}`} rowSpan={displayedUnitTotalRowSpan}>
                    <span className="merged-value">{specialResultMissing ? "" : unit && usesUnitTotalsForBilling ? formatUsage(displayedUnitUsage, displayedUnitDigits) : "—"}</span>
                  </td>
                ) : null)}
                {showsUnitAmount && (usesTagGroupTotal ? (
                  calculationOnly && firstInBillingTag ? <td className="numeric">—</td>
                    : firstInBillingTag ? <td className={`numeric unit-amount ${tagGroupEndIndex === tenantEndIndex ? "tenant-boundary" : ""}`} rowSpan={tagGroupEndIndex - index + 1}>
                      <span className="merged-value">{displayedUnitHasPrice ? formatYen(displayedUnitAmount) : "未設定"}</span>
                    </td> : null
                ) : calculationOnly ? (
                  <td className="numeric">—</td>
                ) : firstInDisplayedUnitTotal ? (
                  <td className={`numeric unit-amount ${unitEndsTenant ? "tenant-boundary" : ""}`} rowSpan={displayedUnitTotalRowSpan}>
                    <span className="merged-value">{specialResultMissing ? "" : isVacant && meter.turnoverPart ? "—" : usesUnitTotalsForBilling ? displayedUnitHasPrice ? formatYen(toExclusiveAmount(displayedUnitAmount, contract)) : "未設定" : "—"}</span>
                  </td>
                ) : null)}
                {calculationOnly ? (
                  <><td className="numeric">—</td><td className="numeric">—</td></>
                ) : firstBillableInTenant && (
                  <>
                    <td className="numeric tenant-total" rowSpan={tenantEndIndex - index + 1 + allocationResultsForTenant.length}><span className="merged-value">{specialResultMissing ? "" : formatUsage(tenantUsage, tenantDigits)}</span></td>
                    <td className="numeric tenant-total" rowSpan={tenantEndIndex - index + 1 + allocationResultsForTenant.length}><span className="merged-value">{specialResultMissing ? "" : isVacant && meter.turnoverPart ? "—" : formatYen(tenantAmount)}</span></td>
                  </>
                )}
                <td className="numeric">{calculationOnly || previousUsage == null ? "—" : formatUsage(previousUsage, aggregationDigits)}</td>
                <td className="numeric">{calculationOnly ? "—" : formatComparison(comparisonRatio(currentUsage, previousUsage))}</td>
                <td className="numeric">{calculationOnly || previousYearUsage == null ? "—" : formatUsage(previousYearUsage, aggregationDigits)}</td>
                <td className="numeric">{calculationOnly ? "—" : formatComparison(comparisonRatio(currentUsage, previousYearUsage))}</td>
              </tr>
              {tenantAllocationResults.map((result, resultIndex) => (
                <tr className={resultIndex === tenantAllocationResults.length - 1 ? "unit-group-end tenant-group-end" : "allocation-result-intermediate"} key={`allocation-result:${result.parent.asset_meter_id}:${result.assignment.unit_id}`}>
                  <td className="meter-code-cell"><strong className="meter-code-with-tag">{result.source.tag && <span className="meter-tag-badge" style={{ backgroundColor: result.source.tag.color, color: readableTextColor(result.source.tag.color) }}>{result.source.tag.tag_name}</span>}<span className="allocation-result-meter-code" title={allocationBreakdown(result)}>{result.parent.meter_label ?? result.parent.meter_code} 按分</span></strong></td>
                  {showsInclusiveAndExclusiveAmounts && <td className={`numeric unit-price-cell ${unitPriceClass(result.price)}`}>{unitPricesForDisplay(result.price, result.contract).inclusive == null ? "—" : formatYen(unitPricesForDisplay(result.price, result.contract).inclusive)}</td>}
                  <td className={`numeric unit-price-cell ${unitPriceClass(result.price)}`}>{formatYen(unitPricesForDisplay(result.price, result.contract).exclusive)}</td>
                  {showReadings && <><td className="numeric reading-value">—</td><td className="numeric reading-value">—</td></>}
                  <td className="numeric meter-usage">{formatUsage(result.usage, result.digits)}</td>
                  <td className="numeric">{result.previous == null ? "—" : formatUsage(result.previous, result.digits)}</td>
                  <td className="numeric">{formatComparison(comparisonRatio(result.usage, result.previous))}</td>
                  <td className="numeric">{result.previousYear == null ? "—" : formatUsage(result.previousYear, result.digits)}</td>
                  <td className="numeric">{formatComparison(comparisonRatio(result.usage, result.previousYear))}</td>
                </tr>
              ))}
              </Fragment>
            );
          })}
          {allocationOnlyResults.map((result, index) => {
            const unit = result.contract.unit;
            const prices = unitPricesForDisplay(result.price, result.contract);
            const tenantKey = (row: AllocationResult) => row.contract.contract?.tenant_id ?? row.assignment.unit_id;
            const unitKey = (row: AllocationResult) => `${tenantKey(row)}:${row.assignment.unit_id}:${isSplitBillingContract(row.contract) ? billingGroupKey(row.contract) : ""}`;
            const chargeKey = (row: AllocationResult) => `${unitKey(row)}:${isTagSplitContract(row.contract) ? displayTagKeyForAllocation(row) : ""}`;
            const floorKey = (row: AllocationResult) => `${tenantKey(row)}:${row.contract.unit?.floor_label ?? ""}`;
            const firstInTenant = index === 0 || tenantKey(allocationOnlyResults[index - 1]) !== tenantKey(result);
            const lastInTenant = index === allocationOnlyResults.length - 1 || tenantKey(allocationOnlyResults[index + 1]) !== tenantKey(result);
            const firstInUnit = index === 0 || unitKey(allocationOnlyResults[index - 1]) !== unitKey(result);
            const lastInUnit = index === allocationOnlyResults.length - 1 || unitKey(allocationOnlyResults[index + 1]) !== unitKey(result);
            const firstInChargeGroup = index === 0 || chargeKey(allocationOnlyResults[index - 1]) !== chargeKey(result);
            const chargeGroupEndsUnit = index === allocationOnlyResults.length - 1 || unitKey(allocationOnlyResults[index + 1]) !== unitKey(result);
            const firstInFloor = index === 0 || floorKey(allocationOnlyResults[index - 1]) !== floorKey(result);
            const tenantResults = allocationOnlyResults.filter((row) => tenantKey(row) === tenantKey(result));
            const unitResults = allocationOnlyResults.filter((row) => unitKey(row) === unitKey(result));
            const chargeResults = allocationOnlyResults.filter((row) => chargeKey(row) === chargeKey(result));
            const floorResults = allocationOnlyResults.filter((row) => floorKey(row) === floorKey(result));
            const nextAfterUnit = allocationOnlyResults[index + unitResults.length];
            const unitEndsTenant = firstInUnit && (!nextAfterUnit || tenantKey(nextAfterUnit) !== tenantKey(result));
            const nextAfterFloor = allocationOnlyResults[index + floorResults.length];
            const floorEndsTenant = firstInFloor && (!nextAfterFloor || tenantKey(nextAfterFloor) !== tenantKey(result));
            const unitCharge = chargeForMeters([], chargeResults);
            const tenantCharges = isTagSplitContract(result.contract)
              ? [...new Set(tenantResults.map(chargeKey))].map((key) => chargeForMeters([], tenantResults.filter((row) => chargeKey(row) === key)))
              : [chargeForMeters([], tenantResults)];
            const tenantCharge = { usage: tenantCharges.reduce((sum, charge) => sum + charge.usage, 0), amount: tenantCharges.reduce((sum, charge) => sum + charge.amount, 0) };
            const unitDigits = Math.max(...chargeResults.map((row) => row.digits));
            return <tr className={`${firstInUnit ? "unit-group-start" : ""} ${lastInUnit ? "unit-group-end" : ""} ${firstInTenant ? "tenant-group-start" : ""} ${lastInTenant ? "tenant-group-end" : ""}`} key={`allocation-only:${result.parent.asset_meter_id}:${result.assignment.unit_id}`}>
              {firstInTenant && <td className="tenant-cell tenant-identity" rowSpan={tenantResults.length}><span className="merged-value"><TenantNameWithRounding name={result.contract.contract?.tenant?.tenant_name ?? "空室"} contracts={tenantResults.map((row) => row.contract)} /></span></td>}
              {firstInFloor && <td className={`floor-identity ${floorEndsTenant ? "tenant-boundary" : ""}`} rowSpan={floorResults.length}><span className="merged-value">{formatFloor(unit?.floor_label)}</span></td>}
              {firstInUnit && <td className={`unit-identity ${unitEndsTenant ? "tenant-boundary" : ""}`} rowSpan={unitResults.length}><span className="merged-value">{unit?.unit_name || unit?.unit_code || "未割当"}</span></td>}
              <td className="meter-code-cell"><strong className="meter-code-with-tag">{result.source.tag && <span className="meter-tag-badge" style={{ backgroundColor: result.source.tag.color, color: readableTextColor(result.source.tag.color) }}>{result.source.tag.tag_name}</span>}<span className="allocation-result-meter-code" title={allocationBreakdown(result)}>{result.parent.meter_label ?? result.parent.meter_code} 按分</span></strong></td>
              {showsInclusiveAndExclusiveAmounts && <td className="numeric unit-price-cell">{prices.inclusive == null ? "—" : formatYen(prices.inclusive)}</td>}
              <td className="numeric unit-price-cell">{formatYen(prices.exclusive)}</td>
              {showReadings && <><td className="numeric reading-value">—</td><td className="numeric reading-value">—</td></>}
              <td className="numeric meter-usage">{formatUsage(result.usage, result.digits)}</td>
              {showsUnitUsage && firstInChargeGroup && <td className={`numeric unit-total ${chargeGroupEndsUnit && unitEndsTenant ? "tenant-boundary" : ""}`} rowSpan={chargeResults.length}><span className="merged-value">{formatUsage(unitCharge.usage, unitDigits)}</span></td>}
              {showsUnitAmount && firstInChargeGroup && <td className={`numeric unit-amount ${chargeGroupEndsUnit && unitEndsTenant ? "tenant-boundary" : ""}`} rowSpan={chargeResults.length}><span className="merged-value">{formatYen(unitCharge.amount)}</span></td>}
              {firstInTenant && <><td className="numeric tenant-total" rowSpan={tenantResults.length}>{formatUsage(tenantCharge.usage, result.digits)}</td>
              <td className="numeric tenant-total" rowSpan={tenantResults.length}>{formatYen(tenantCharge.amount)}</td></>}
              <td className="numeric">{result.previous == null ? "—" : formatUsage(result.previous, result.digits)}</td>
              <td className="numeric">{formatComparison(comparisonRatio(result.usage, result.previous))}</td>
              <td className="numeric">{result.previousYear == null ? "—" : formatUsage(result.previousYear, result.digits)}</td>
              <td className="numeric">{formatComparison(comparisonRatio(result.usage, result.previousYear))}</td>
            </tr>;
          })}
          {!meters.length && (
            <tr>
              <td colSpan={5 + (showsInclusiveAndExclusiveAmounts ? 1 : 0) + (showReadings ? 2 : 0) + (showsUnitUsage ? 2 : 1) + (showsUnitAmount ? 1 : 0) + 2 + 4} className="empty-cell">
                対象メーターがありません。
              </td>
            </tr>
          )}
        </tbody>
        {!!orderedMeters.length && (
          <tfoot>
            {totalRows.map(({ label, totals }) => (
              <tr className="table-total-row" key={label}>
                <th colSpan={4}>{label}</th>
                {showsInclusiveAndExclusiveAmounts && <th>—</th>}
                <th>—</th>
                {showReadings && <><th className="numeric">—</th><th className="numeric">—</th></>}
                <th className="numeric">{formatUsage(totals.meterUsage, showReadings ? aggregationTotalDigits : inputTotalDigits)}</th>
                {showsUnitUsage && <th className="numeric">{showsSplitUnitTotals ? "—" : formatUsage(totals.unitUsage, aggregationTotalDigits)}</th>}
                {showsUnitAmount && <th className="numeric">{showsSplitUnitTotals ? "—" : formatYen(totals.exclusiveAmount)}</th>}
                <th className="numeric">{formatUsage(totals.tenantUsage, aggregationTotalDigits)}</th>
                <th className="numeric">{formatYen(totals.tenantAmount)}</th>
                <th className="numeric">{formatUsage(totals.previousUsage, aggregationTotalDigits)}</th>
                <th className="numeric">{formatComparison(comparisonRatio(totals.meterUsage, totals.previousUsage))}</th>
                <th className="numeric">{formatUsage(totals.previousYearUsage, aggregationTotalDigits)}</th>
                <th className="numeric">{formatComparison(comparisonRatio(totals.meterUsage, totals.previousYearUsage))}</th>
              </tr>
            ))}
            {invoiceByMeterTag && tagTotals.map((tag) => (
              <tr className="table-total-row" key={`tag-total:${tag.tagId || "untagged"}`}>
                <th colSpan={4}>タグ別合計：{tag.tagColor
                  ? <span className="meter-tag-badge" style={{ backgroundColor: tag.tagColor, color: readableTextColor(tag.tagColor) }}>{tag.tagName}</span>
                  : tag.tagName}</th>
                {showsInclusiveAndExclusiveAmounts && <th />}
                <th />
                {showReadings && <><th /><th /></>}
                <th />
                {showsUnitUsage && <th />}
                {showsUnitAmount && <th />}
                <th className="numeric">{formatUsage(tag.usage, aggregationTotalDigits)}</th>
                <th className="numeric">{formatYen(tag.amount)}</th>
                <th colSpan={4} />
              </tr>
            ))}
          </tfoot>
        )}
      </ResizableTable>
    </div>}
    </>
  );
}

function formatComparison(value: number | null) {
  return value == null || !Number.isFinite(value) ? "—" : `${value.toFixed(1)}%`;
}
function SurchargeWorkspace({
  confirmedSurchargeSections,
  surcharge,
  assetId,
  hotelBuilding,
  billingMonth,
  unit,
  contracts,
  meters: allMeters,
  tenantAdvances,
  chargePeriods,
  subItems,
  categorySettings,
  utilitySettings,
  unitPriceCalculations,
  monthlyFixedCharges,
  allocatedUsages,
  allocatedUsageSettings,
  annualFixedMonths,
  onPriceChange,
  onSettingsSaved,
}: {
  confirmedSurchargeSections: ReturnType<typeof buildMeterAmountSections>;
  surcharge: MeterSurcharge;
  assetId: string;
  hotelBuilding: HotelAllocationBuilding | null;
  billingMonth: string;
  unit: string;
  contracts: ContractUnit[];
  meters: MeterReadingRow[];
  tenantAdvances: TenantAdvanceBilling[];
  chargePeriods: Record<string, { start: string; end: string }>;
  subItems: MeterSubItem[];
  categorySettings: MeterCategorySetting[];
  utilitySettings: AssetUtilitySetting[];
  unitPriceCalculations: Record<string, MeterUnitPriceCalculation>;
  monthlyFixedCharges: Record<string, number>;
  allocatedUsages: Record<string, number>;
  allocatedUsageSettings: Record<string, { digits: number; mode: "floor" | "round" | "ceil" }>;
  annualFixedMonths: Record<string, number>;
  onPriceChange: (price: number) => void;
  onSettingsSaved: (settings: Pick<MeterSurcharge, "calculation_scope" | "recovery_inclusive_mode">) => void;
}) {
  const meters = allMeters.map((meter) => splitAdvanceMeter(meter, chargePeriods[meter.subItem.asset_meter_sub_item_id]).regular);
  const surchargeMeters = meters.flatMap((meter) => {
    const period = chargePeriods[meter.subItem.asset_meter_sub_item_id]
      ?? { start: `${billingMonth}-01`, end: new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)), 0)).toISOString().slice(0, 10) };
    return expandTurnoverMeterRows([meter], contracts, period, {}, false);
  });
  const storageKey = `kanameter-surcharge-evidence:${assetId}:${billingMonth}:${surcharge.asset_meter_surcharge_id}`;
  const storedEvidence = (() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "{}") as { periodFrom?: string; periodTo?: string; purchaseUsage?: string; purchaseInvoice?: string; adjustedUnitPrice?: string; carryShortfallForward?: boolean };
    } catch {
      return {};
    }
  })();
  const [periodFrom, setPeriodFrom] = useState(storedEvidence.periodFrom ?? "");
  const [periodTo, setPeriodTo] = useState(storedEvidence.periodTo ?? "");
  const [purchaseUsage, setPurchaseUsage] = useState(storedEvidence.purchaseUsage ?? "");
  const [purchaseInvoice, setPurchaseInvoice] = useState(storedEvidence.purchaseInvoice ?? "");
  const [purchaseSource, setPurchaseSource] = useState<PurchaseSource>(manualPurchaseSource);
  const [purchaseSourceDraft, setPurchaseSourceDraft] = useState<PurchaseSource>(manualPurchaseSource);
  const [electricContracts, setElectricContracts] = useState<Array<{ external_contract_id: string; contract_name: string; supplier: string }>>([]);
  const [previewDetail, setPreviewDetail] = useState<PurchaseDetail | null>(null);
  const [activeDetail, setActiveDetail] = useState<PurchaseDetail | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [adjustedUnitPrice, setAdjustedUnitPrice] = useState(storedEvidence.adjustedUnitPrice ?? "");
  const [carryShortfallForward, setCarryShortfallForward] = useState(storedEvidence.carryShortfallForward ?? false);
  const [carriedShortfallExclusive, setCarriedShortfallExclusive] = useState(0);
  const [pendingCarryoverExclusive, setPendingCarryoverExclusive] = useState(0);
  const [calculationScope, setCalculationScope] = useState<"tenant" | "unit">(surcharge.calculation_scope ?? "tenant");
  const recoveryModeStorageKey = `kanameter-surcharge-recovery-mode:${surcharge.asset_meter_surcharge_id}`;
  const [recoveryInclusiveMode, setRecoveryInclusiveMode] = useState<"from_exclusive" | "use_calculated_inclusive">(
    surcharge.recovery_inclusive_mode
      ?? localStorage.getItem(recoveryModeStorageKey) as "from_exclusive" | "use_calculated_inclusive" | null
      ?? "from_exclusive",
  );
  const [scopeSaving, setScopeSaving] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [evidenceLoaded, setEvidenceLoaded] = useState(false);
  const [priorAdvanceRecovery, setPriorAdvanceRecovery] = useState<Array<{ tenantId: string; tenantName: string; amount: number }>>([]);
  const [priorAdvanceContracts, setPriorAdvanceContracts] = useState<ContractUnit[]>([]);
  const [nextSurchargePrice, setNextSurchargePrice] = useState(0);
  useEffect(() => {
    let active = true;
    const nextMonth = new Date(Date.UTC(Number(billingMonth.slice(0, 4)), Number(billingMonth.slice(5, 7)), 1)).toISOString().slice(0, 7);
    void loadSurchargeEvidence(supabase!, assetId, nextMonth, surcharge.asset_meter_surcharge_id)
      .then((evidence) => {
        if (!active) return;
        const price = loadStoredSurchargeUnitPrice(assetId, nextMonth, surcharge.asset_meter_surcharge_id) ?? Number(evidence?.unit_price ?? 0);
        setNextSurchargePrice(Number.isFinite(price) ? Math.max(0, price) : 0);
      }).catch(console.error);
    return () => { active = false; };
  }, [assetId, billingMonth, surcharge.asset_meter_surcharge_id]);
  useEffect(() => {
    const priorFlags = tenantAdvances.filter((flag) => flag.billingMonth < billingMonth
      && (flag.surchargeInclusion === "next" || flag.recoveryInclusion === "next"));
    if (!priorFlags.length) { setPriorAdvanceRecovery([]); setPriorAdvanceContracts([]); return; }
    let active = true;
    void Promise.all(Array.from(new Set(priorFlags.map((flag) => flag.billingMonth))).map((month) =>
      loadContractUnits(supabase!, assetId, month),
    )).then((groups) => { if (active) setPriorAdvanceContracts(groups.flat().filter((contract) =>
      priorFlags.some((flag) => flag.tenantId === contract.contract?.tenant_id))); }).catch(console.error);
    void Promise.all(priorFlags.filter((flag) => flag.recoveryInclusion === "next").map(async (flag) => {
      const result = await supabase!.from("meter_reading_confirmed_amount")
        .select("tenant_name,amount,source_name,source_id")
        .eq("asset_id", assetId).eq("billing_month", `${flag.billingMonth}-01`)
        .eq("tenant_id", flag.tenantId).eq("category", "electric").eq("source_kind", "subItem")
        .like("source_name", "【前倒し】%");
      if (result.error) throw result.error;
      return { tenantId: flag.tenantId, tenantName: result.data?.[0]?.tenant_name ?? "", amount: (result.data ?? []).filter((row) => !subItems.some((item) => item.asset_meter_sub_item_id === row.source_id && item.surcharge_calculation_excluded)).reduce((sum, row) => sum + Number(row.amount ?? 0), 0) };
    })).then((rows) => { if (active) setPriorAdvanceRecovery(rows); }).catch(console.error);
    return () => { active = false; };
  }, [assetId, billingMonth, tenantAdvances, subItems]);
  const [hotelSpecialResults, setHotelSpecialResults] = useState<HotelAllocationSpecialResult[]>([]);
  const [hotelSpecialLoaded, setHotelSpecialLoaded] = useState(!hotelBuilding);
  const [hotelSpecialError, setHotelSpecialError] = useState("");
  const [hotelDbSettings, setHotelDbSettings] = useState<SavedHotelAllocationSettings | null>(null);
  const [hotelDbDraft, setHotelDbDraft] = useState<Record<string, string> | null>(null);
  const [hotelDbLoaded, setHotelDbLoaded] = useState(!hotelBuilding);
  useEffect(() => {
    if (!hotelBuilding) { setHotelDbLoaded(true); return; }
    let active = true;
    setHotelDbLoaded(false);
    void waitForHotelAllocationWrites(assetId, 'electric', billingMonth).then(() => Promise.all([
      loadHotelAllocationSettings(supabase!, assetId, 'electric'),
      loadHotelAllocationDraft(supabase!, assetId, 'electric', billingMonth),
    ])).then(([settings, draft]) => {
      if (active) { setHotelDbSettings(settings); setHotelDbDraft(draft); setHotelDbLoaded(true); }
    }).catch(() => { if (active) { setHotelDbSettings(null); setHotelDbDraft(null); setHotelDbLoaded(true); } });
    return () => { active = false; };
  }, [assetId, billingMonth, hotelBuilding]);
  useEffect(() => {
    if (!hotelBuilding) { setHotelSpecialResults([]); setHotelSpecialLoaded(true); return; }
    let active = true;
    setHotelSpecialLoaded(false);
    setHotelSpecialError("");
    void Promise.resolve(supabase!.from('meter_reading_month_special_calculation')
      .select('calculation_id,result_snapshot')
      .eq('asset_id', assetId)
      .eq('billing_month', `${billingMonth}-01`))
      .then(({ data, error }) => {
        if (error) throw error;
        if (active) setHotelSpecialResults((data ?? []) as HotelAllocationSpecialResult[]);
      })
      .catch((reason: Error) => { if (active) setHotelSpecialError(reason.message); })
      .finally(() => { if (active) setHotelSpecialLoaded(true); });
    return () => { active = false; };
  }, [assetId, billingMonth, hotelBuilding]);
  useEffect(() => {
    localStorage.setItem(recoveryModeStorageKey, recoveryInclusiveMode);
  }, [recoveryInclusiveMode, recoveryModeStorageKey]);
  useEffect(() => {
    let active = true;
    void loadSurchargeEvidence(supabase!, assetId, billingMonth, surcharge.asset_meter_surcharge_id)
      .then((saved) => {
        if (!active || !saved) return;
        setPeriodFrom(saved.manual_purchase_period_start ?? "");
        setPeriodTo(saved.manual_purchase_period_end ?? "");
        setPurchaseUsage(saved.manual_purchase_usage == null ? "" : String(saved.manual_purchase_usage));
        setPurchaseInvoice(saved.manual_purchase_amount_inclusive == null ? "" : String(saved.manual_purchase_amount_inclusive));
        setPurchaseSource(saved.purchase_source);
        setPurchaseSourceDraft(saved.purchase_source);
        setAdjustedUnitPrice(saved.adjusted_unit_price == null ? (storedEvidence.adjustedUnitPrice ?? "") : String(saved.adjusted_unit_price));
        setCarryShortfallForward(Boolean(saved.carry_shortfall_forward || storedEvidence.carryShortfallForward));
        setCarriedShortfallExclusive(Number(saved.carryover_amount_exclusive ?? 0));
        setPendingCarryoverExclusive(Number(saved.pending_carryover_amount_exclusive ?? 0));
      })
      .catch((reason) => console.error(reason))
      .finally(() => { if (active) setEvidenceLoaded(true); });
    return () => { active = false; };
  }, [assetId, billingMonth, surcharge.asset_meter_surcharge_id]);
  useEffect(() => {
    let active = true;
    void loadElectricContracts(supabase!, assetId)
      .then((contracts) => { if (active) setElectricContracts(contracts); })
      .catch((reason) => { if (active) setPreviewError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [assetId]);
  useEffect(() => {
    let active = true;
    setPreviewDetail(null);
    setPreviewError('');
    if (!purchaseSourceDraft.external_contract_id) return () => { active = false; };
    void loadPurchaseDetail(supabase!, assetId, billingMonth, purchaseSourceDraft)
      .then((detail) => { if (active) setPreviewDetail(detail); })
      .catch((reason) => { if (active) setPreviewError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [assetId, billingMonth, purchaseSourceDraft]);
  useEffect(() => {
    let active = true;
    setActiveDetail(null);
    if (purchaseSource.input_method !== 'detail') return () => { active = false; };
    void loadPurchaseDetail(supabase!, assetId, billingMonth, purchaseSource)
      .then((detail) => { if (active) setActiveDetail(detail); })
      .catch((reason) => { if (active) setPreviewError(reason instanceof Error ? reason.message : String(reason)); });
    return () => { active = false; };
  }, [assetId, billingMonth, purchaseSource]);
  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify({ periodFrom, periodTo, purchaseUsage, purchaseInvoice }));
  }, [storageKey, periodFrom, periodTo, purchaseUsage, purchaseInvoice]);
  const moveToNextEvidenceInput = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const inputs = Array.from(event.currentTarget.closest("aside")?.querySelectorAll<HTMLInputElement>("input:not(:disabled)") ?? []);
    const currentIndex = inputs.indexOf(event.currentTarget);
    inputs[currentIndex + 1]?.focus();
    inputs[currentIndex + 1]?.select();
  };
  const eligibleContracts = contracts.filter((row) => isUtilityChargeContract(row, monthlyFixedCharges, allMeters));
  const surchargeTenantKey = (contract: ContractUnit) => contract.contract?.tenant_id ?? billingGroupKey(contract);
  const tenantOrder = new Map<string, number>();
  eligibleContracts.forEach((contract) => { const key = surchargeTenantKey(contract); if (!tenantOrder.has(key)) tenantOrder.set(key, tenantOrder.size); });
  const compareText = (left: string | null | undefined, right: string | null | undefined) => (left ?? "").localeCompare(right ?? "", "ja-JP", { numeric: true });
  const sortedEligibleContracts = [...eligibleContracts].sort((left, right) =>
    (tenantOrder.get(surchargeTenantKey(left)) ?? Number.MAX_SAFE_INTEGER) - (tenantOrder.get(surchargeTenantKey(right)) ?? Number.MAX_SAFE_INTEGER) ||
    compareText(left.unit?.floor_label, right.unit?.floor_label) || compareText(left.unit?.unit_name || left.unit?.unit_code, right.unit?.unit_name || right.unit?.unit_code));
  const billingGroupIds = Array.from(new Set(sortedEligibleContracts.map((row) => billingGroupKey(row))));
  const excludedSubItemIds = new Set(subItems.filter((item) => item.surcharge_calculation_excluded).map((item) => item.asset_meter_sub_item_id));
  const subItemIds = Array.from(new Set(surchargeMeters.map((meter) => meter.subItem.asset_meter_sub_item_id))).filter((id) => !excludedSubItemIds.has(id));
  const aggregationDigits = Math.max(0, ...surchargeMeters.map((meter) => meter.subItem.aggregation_decimal_digits));
  const confirmedUsageRowsFor = (purpose: 'all' | 'denominator' | 'billing') => buildMeterAmountSections({
    contracts: eligibleContracts,
    meters: purpose === 'all' ? allMeters : allMeters.filter((meter) => purpose === 'denominator'
      ? includesSurchargeDenominator(meter.surcharge_exclusion_mode)
      : includesSurchargeBilling(meter.surcharge_exclusion_mode)),
    categorySettings, utilitySettings, subItems, surcharges: [], surchargePrices: {},
    unitPriceCalculations, billingLineItems: [], monthlyFixedCharges,
    allocatedUsages, allocatedUsageSettings, annualFixedMonths, billingMonth, chargePeriods,
  }, tenantAdvances).regular;
  // 集計と同じ入力全体で小分類明細を一度確定する。対象行だけに絞った再計算は丸めを変えてしまう。
  const confirmedUsageRows = confirmedUsageRowsFor('all');
  const denominatorUsageRows = allMeters.some((meter) => !includesSurchargeDenominator(meter.surcharge_exclusion_mode))
    ? confirmedUsageRowsFor('denominator') : confirmedUsageRows;
  const billingUsageRows = allMeters.some((meter) => !includesSurchargeBilling(meter.surcharge_exclusion_mode))
    ? confirmedUsageRowsFor('billing') : confirmedUsageRows;
  const currentAdvanceRows = surchargeIncludedSubItemRows(buildMeterAmountSections({
    contracts: eligibleContracts, meters: allMeters, categorySettings, utilitySettings, subItems,
    surcharges: [], surchargePrices: {}, unitPriceCalculations, billingLineItems: [], monthlyFixedCharges,
    billingMonth, chargePeriods,
  }, tenantAdvances).advance, excludedSubItemIds);
  const advanceUsageFor = (tenantContracts: ContractUnit[]) => {
    const tenantId = tenantContracts[0]?.contract?.tenant_id;
    if (!tenantId) return 0;
    const rows = buildMeterAmountSections({
      contracts: tenantContracts,
      meters: allMeters.filter((meter) => !excludedSubItemIds.has(meter.subItem.asset_meter_sub_item_id) && includesSurchargeDenominator(meter.surcharge_exclusion_mode)),
      categorySettings, utilitySettings, subItems, surcharges: [], surchargePrices: {},
      unitPriceCalculations, billingLineItems: [], monthlyFixedCharges, billingMonth, chargePeriods,
    }, tenantAdvances).advance;
    return surchargeIncludedSubItemRows(rows, excludedSubItemIds).filter((row) => row.tenant_id === tenantId && subItemIds.includes(row.source_id))
      .reduce((sum, row) => sum + Number(row.usage_amount ?? 0), 0);
  };
  const currentAdvanceByTenant = new Map(tenantAdvances.filter((flag) => flag.billingMonth === billingMonth).map((flag) => {
    const usage = advanceUsageFor(eligibleContracts.filter((contract) => contract.contract?.tenant_id === flag.tenantId));
    const recovery = currentAdvanceRows.filter((row) => row.tenant_id === flag.tenantId)
      .reduce((sum, row) => sum + Number(row.amount ?? 0), 0);
    return [flag.tenantId, { flag, usage, recovery }] as const;
  }));
  const priorAdvanceUsageByTenant = new Map<string, number>();
  for (const flag of tenantAdvances.filter((row) => row.billingMonth < billingMonth && row.surchargeInclusion === "next")) {
    const unitIds = new Set([...eligibleContracts, ...priorAdvanceContracts].filter((contract) => contract.contract?.tenant_id === flag.tenantId)
      .flatMap((contract) => contract.unit?.unit_id ? [contract.unit.unit_id] : []));
    const usage = allMeters.reduce((total, meter) => {
      if (!meter.previousAdvanceEnd || excludedSubItemIds.has(meter.subItem.asset_meter_sub_item_id) || !includesSurchargeDenominator(meter.surcharge_exclusion_mode)
        || !meter.assignments.some((assignment) => unitIds.has(assignment.unit_id))) return total;
      const period = chargePeriods[meter.subItem.asset_meter_sub_item_id];
      if (!period || meter.previousAdvanceEnd < period.start || meter.previousAdvanceEnd >= period.end) return total;
      const tenantShare = meter.assignments.filter((assignment) => unitIds.has(assignment.unit_id))
        .reduce((sum, assignment) => sum + meterAllocationShare(meter, assignment.unit_id, allMeters), 0);
      return total + Number(meter.priorAdvanceUsage ?? 0) * tenantShare;
    }, 0);
    priorAdvanceUsageByTenant.set(flag.tenantId, (priorAdvanceUsageByTenant.get(flag.tenantId) ?? 0) + usage);
  }
  const usageForMeters = (itemMeters: MeterReadingRow[], unitIds: Set<string>, purpose: 'all' | 'denominator' | 'billing', tenantIds: Set<string>) => {
    const meterItem = itemMeters[0]?.subItem;
    if (!meterItem) return 0;
    const item = subItems.find((candidate) => candidate.asset_meter_sub_item_id === meterItem.asset_meter_sub_item_id);
    if (!item) return 0;
    const targetContracts = eligibleContracts.filter((contract) =>
      contract.unit?.unit_id && unitIds.has(contract.unit.unit_id)
      && (!contract.contract?.tenant_id || tenantIds.has(contract.contract.tenant_id)));
    if (!targetContracts.length) return 0;
    if (calculationScope === 'unit') {
      const selectedMeters = allMeters.filter((meter) => purpose === 'all' || (purpose === 'denominator'
        ? includesSurchargeDenominator(meter.surcharge_exclusion_mode)
        : includesSurchargeBilling(meter.surcharge_exclusion_mode)));
      const rows = buildMeterAmountSections({
        contracts: targetContracts, meters: selectedMeters, categorySettings, utilitySettings,
        subItems, surcharges: [], surchargePrices: {}, unitPriceCalculations,
        billingLineItems: [], monthlyFixedCharges, allocatedUsages, allocatedUsageSettings,
        annualFixedMonths, billingMonth, chargePeriods,
      }, tenantAdvances).regular;
      return surchargeConfirmedUsage(rows, item.asset_meter_sub_item_id);
    }
    const rows = purpose === 'denominator' ? denominatorUsageRows : purpose === 'billing' ? billingUsageRows : confirmedUsageRows;
    const groupKeys = new Set(targetContracts.map(billingGroupKey));
    return surchargeConfirmedUsageForGroups(rows, item.asset_meter_sub_item_id, groupKeys);
  };
  const usageForUnitIds = (unitIds: Set<string>, purpose: 'denominator' | 'billing', tenantIds: Set<string>) => subItemIds.reduce((total, subItemId) => {
    const itemMeters = surchargeMeters.filter((meter) => meter.subItem.asset_meter_sub_item_id === subItemId);
    return total + usageForMeters(itemMeters, unitIds, purpose, tenantIds);
  }, 0);
  const calculationGroups = calculationScope === "unit"
    ? sortedEligibleContracts.map((contract) => [contract])
    : billingGroupIds.map((billingGroupId) => sortedEligibleContracts.filter((row) => billingGroupKey(row) === billingGroupId));
  const currentTenantIds = new Set(eligibleContracts.map((contract) => contract.contract?.tenant_id));
  for (const historical of priorAdvanceContracts) {
    if (!historical.contract?.tenant_id || currentTenantIds.has(historical.contract.tenant_id)) continue;
    const existing = calculationGroups.find((group) => group[0]?.contract?.tenant_id === historical.contract?.tenant_id);
    if (existing) existing.push(historical);
    else calculationGroups.push([historical]);
  }
  const isSurchargeExcluded = (contract: ContractUnit) => {
    const setting = contract.meterBilling[0];
    return setting?.surcharge_excluded === true;
  };
  const tenantRows = calculationGroups.map((tenantContracts) => {
    const unitIds = new Set(tenantContracts.flatMap((row) => row.unit?.unit_id ? [row.unit.unit_id] : []));
    const tenantId = tenantContracts[0]?.contract?.tenant_id ?? "";
    const tenantIds = new Set(tenantContracts.flatMap((row) => row.contract?.tenant_id ? [row.contract.tenant_id] : []));
    const currentAdvance = currentAdvanceByTenant.get(tenantId);
    const includedCurrent = currentAdvance?.flag.surchargeInclusion === "current" ? currentAdvance.usage : 0;
    const includedPrior = priorAdvanceUsageByTenant.get(tenantId) ?? 0;
    const historicalOnly = !currentTenantIds.has(tenantId);
    return {
      tenantContracts,
      usage: (historicalOnly ? 0 : usageForUnitIds(unitIds, 'denominator', tenantIds)) + includedCurrent + includedPrior,
      billableUsage: historicalOnly ? 0 : usageForUnitIds(unitIds, 'billing', tenantIds),
      excluded: tenantContracts.some(isSurchargeExcluded),
      alreadyBilled: includedPrior > 0 || priorAdvanceRecovery.some((entry) => entry.tenantId === tenantId && entry.amount !== 0),
    };
  });
  // 除外は増額分の配賦先と、その分母となる使用量だけに適用する。
  // 既に回収している電気代・基本料は除外テナント分も仕入から差し引き、
  // 残った回収不足額を除外していないテナントの使用量だけで割り振る。
  const recoveryUsage = tenantRows.reduce((total, row) => total + (row.excluded ? 0 : row.usage), 0);
  // 回収額は小分類の確定明細を参照する。増額分の表には別途、使用量と増額分単価から請求額を表示する。
  const subItemAmounts = tenantRows.map((row, index) => {
    const sections = buildMeterAmountSections({
      contracts: row.tenantContracts, meters: allMeters, categorySettings, utilitySettings,
      subItems, surcharges: [], surchargePrices: {}, unitPriceCalculations,
      billingLineItems: [], monthlyFixedCharges, billingMonth, chargePeriods,
    }, tenantAdvances);
    const tenantId = row.tenantContracts[0]?.contract?.tenant_id ?? "";
    const firstTenantRow = !tenantRows.slice(0, index).some((previous) => previous.tenantContracts[0]?.contract?.tenant_id === tenantId);
    const regularRows = row.tenantContracts.some((contract) => eligibleContracts.includes(contract))
      ? surchargeIncludedSubItemRows(sections.regular, excludedSubItemIds) : [];
    const regularAmount = regularRows.reduce((sum, amount) => sum + Number(amount.amount ?? 0), 0);
    const regularInclusiveAmount = regularRows.reduce((sum, amount) =>
      sum + Math.round(Number(amount.amount ?? 0) * (1 + DEFAULT_CONSUMPTION_TAX_RATE)), 0);
    const advanceAmount = surchargeIncludedSubItemRows(sections.advance, excludedSubItemIds)
      .reduce((sum, amount) => sum + Number(amount.amount ?? 0), 0);
    const currentFlag = currentAdvanceByTenant.get(tenantId)?.flag;
    const priorAmount = firstTenantRow ? priorAdvanceRecovery.filter((entry) => entry.tenantId === tenantId)
      .reduce((sum, entry) => sum + entry.amount, 0) : 0;
    return { regularAmount, regularInclusiveAmount, advanceAmount, priorAmount, currentFlag };
  });
  const recoveryAmountExcludingTax = subItemAmounts.reduce((sum, row) => sum + row.regularAmount
    + (row.currentFlag?.recoveryInclusion === "current" ? row.advanceAmount : 0) + row.priorAmount, 0);
  const includedAdvanceRecovery = Array.from(currentAdvanceByTenant.values()).filter((entry) => entry.flag.recoveryInclusion === "current")
    .reduce((sum, entry) => sum + entry.recovery, 0)
    + priorAdvanceRecovery.reduce((sum, entry) => sum + entry.amount, 0);
  const recoveryAmountIncludingTax = recoveryInclusiveMode === "use_calculated_inclusive"
    ? subItemAmounts.reduce((sum, row) => sum + row.regularInclusiveAmount, 0)
      + Math.round(includedAdvanceRecovery * (1 + DEFAULT_CONSUMPTION_TAX_RATE))
    : Math.round(recoveryAmountExcludingTax * (1 + DEFAULT_CONSUMPTION_TAX_RATE));
  const hotelAllocation = (() => {
    if (!hotelBuilding || !hotelDbLoaded) return null;
    try {
      const draft = JSON.parse(localStorage.getItem('kanameter-hotel-allocation-draft') ?? '{}') as Record<string, string>;
      if (hotelDbDraft) {
        const prefix = `${hotelBuilding}:electric:${billingMonth}:`;
        for (const field of ['periodStart', 'periodEnd', 'totalUsage', 'amount', 'previousHotelUsage']) delete draft[`${prefix}${field}`];
        for (const [field, value] of Object.entries(hotelDbDraft)) draft[`${prefix}${field}`] = String(value);
      }
      const settings = hotelDbSettings?.settings as { method?: string; items?: OsakaElectricAllocationItem[]; remainderDestination?: 'hotel' | 'building' } | undefined ?? (hotelBuilding === 'osaka'
        ? JSON.parse(localStorage.getItem('kanameter-osaka-electric-allocation-settings') ?? 'null') as { method?: string; items?: OsakaElectricAllocationItem[]; remainderDestination?: 'hotel' | 'building' } | null
        : (JSON.parse(localStorage.getItem('kanameter-hotel-allocation-settings') ?? '{}') as Record<string, { method?: string; items?: OsakaElectricAllocationItem[]; remainderDestination?: 'hotel' | 'building' }>)[`${hotelBuilding}:electric`]);
      if (settings?.method === 'percentage') {
        const meterValues = osakaElectricMeterValues(meters, subItems, contracts, utilitySettings, Object.values(unitPriceCalculations), billingMonth);
        return calculateOsakaElectricPercentageAllocation(billingMonth, draft, settings.items ?? [], meterValues, settings.remainderDestination ?? 'hotel', hotelBuilding, 'electric');
      }
      if (!hotelSpecialLoaded || hotelSpecialError) return null;
      const groups = JSON.parse(localStorage.getItem('kanameter-hotel-allocation-meters') ?? '{}') as Record<string, HotelAllocationMeterGroup>;
      const group = hotelDbSettings?.meter_group && Array.isArray(hotelDbSettings.meter_group.hotel)
        ? hotelDbSettings.meter_group as HotelAllocationMeterGroup : groups[`${hotelBuilding}:electric`];
      return calculateHotelAllocation(hotelBuilding, 'electric', billingMonth, draft, group, meters, hotelSpecialResults);
    } catch { return null; }
  })();
  const displayedPeriodFrom = purchaseSource.input_method === 'detail' && activeDetail ? activeDetail.purchase_period_start : periodFrom;
  const displayedPeriodTo = purchaseSource.input_method === 'detail' && activeDetail ? activeDetail.purchase_period_end : periodTo;
  const displayedPurchaseUsage = purchaseSource.input_method === 'detail' && activeDetail ? String(activeDetail.purchase_usage) : purchaseUsage;
  const displayedPurchaseInvoice = purchaseSource.input_method === 'detail' && activeDetail ? String(activeDetail.purchase_amount_inclusive) : purchaseInvoice;
  const purchaseInvoiceValue = displayedPurchaseInvoice.trim() === "" ? null : Number(displayedPurchaseInvoice);
  const hotelAmountIncludingTax = hotelAllocation ? Math.round(hotelAllocation.hotelAmount) : 0;
  const recoveryShortfall = purchaseInvoiceValue == null || !Number.isFinite(purchaseInvoiceValue) || (hotelBuilding && !hotelAllocation)
    ? null
    : Math.max(0, purchaseInvoiceValue - recoveryAmountIncludingTax - hotelAmountIncludingTax
      + Math.round(carriedShortfallExclusive * (1 + DEFAULT_CONSUMPTION_TAX_RATE)));
  const surchargeDenominatorUsage = recoveryUsage + (hotelAllocation?.hotelUsage ?? 0);
  const tenantUnitPriceIncludingTax = recoveryShortfall == null || surchargeDenominatorUsage === 0
    ? null
    : recoveryShortfall / surchargeDenominatorUsage;
  const tenantUnitPriceExcludingTax = tenantUnitPriceIncludingTax == null
    ? null
    : Math.ceil((tenantUnitPriceIncludingTax / 1.1) * 100) / 100;
  const adjustedUnitPriceValue = adjustedUnitPrice.trim() === "" ? null : Number(adjustedUnitPrice);
  const effectiveTenantUnitPriceExcludingTax = adjustedUnitPriceValue != null && Number.isFinite(adjustedUnitPriceValue) && adjustedUnitPriceValue >= 0
    ? adjustedUnitPriceValue
    : tenantUnitPriceExcludingTax;
  useEffect(() => {
    if (effectiveTenantUnitPriceExcludingTax != null) onPriceChange(effectiveTenantUnitPriceExcludingTax);
  }, [effectiveTenantUnitPriceExcludingTax]);
  // 表示する使用量・金額は集計と共通の確定明細から読む。
  const confirmedSurchargeFor = (row: (typeof tenantRows)[number], section: "regular" | "advance") =>
    surchargeConfirmedForGroup(confirmedSurchargeSections[section], surcharge.asset_meter_surcharge_id,
      billingGroupKey(row.tenantContracts[0]));
  const currentAdvanceChargeFor = (tenantContracts: ContractUnit[], currentPrice: number | null) => {
    const entry = currentAdvanceByTenant.get(tenantContracts[0]?.contract?.tenant_id ?? "");
    if (!entry || entry.flag.surchargeInclusion !== "current" || entry.flag.surchargePriceMode === "none") return 0;
    const price = entry.flag.surchargePriceMode === "next" ? nextSurchargePrice : currentPrice;
    return price == null ? 0 : calculateSurchargeCharge(entry.usage, price, false);
  };
  const surchargeTotalAt = (price: number | null) => price == null ? 0 : tenantRows.reduce((total, row) =>
    total + (row.excluded ? 0 : calculateSurchargeCharge(row.billableUsage, price, false) + currentAdvanceChargeFor(row.tenantContracts, price)), 0);
  const adjustmentShortfallExclusive = adjustedUnitPriceValue == null || tenantUnitPriceExcludingTax == null
    ? 0
    : surchargeAdjustmentShortfallExclusive(surchargeTotalAt(tenantUnitPriceExcludingTax), surchargeTotalAt(effectiveTenantUnitPriceExcludingTax));
  useEffect(() => {
    localStorage.setItem(storageKey, JSON.stringify({
      periodFrom,
      periodTo,
      purchaseUsage,
      purchaseInvoice,
      unitPrice: effectiveTenantUnitPriceExcludingTax,
      adjustedUnitPrice,
      carryShortfallForward,
    }));
  }, [periodFrom, periodTo, purchaseInvoice, purchaseUsage, storageKey, effectiveTenantUnitPriceExcludingTax, adjustedUnitPrice, carryShortfallForward]);
  useEffect(() => {
    if (!evidenceLoaded || (purchaseUsage.trim() === "" && purchaseInvoice.trim() === "") || (hotelBuilding && !hotelAllocation)
      || (purchaseSource.input_method === 'detail' && !activeDetail)) return;
    const timer = window.setTimeout(() => {
      void saveSurchargeEvidence(supabase!, {
        assetId,
        billingMonth,
        surchargeId: surcharge.asset_meter_surcharge_id,
        unitPrice: effectiveTenantUnitPriceExcludingTax ?? 0,
        periodStart: periodFrom || null,
        periodEnd: periodTo || null,
        purchaseUsage: Number(purchaseUsage || 0),
        purchaseAmountInclusive: Number(purchaseInvoice || 0),
        adjustedUnitPrice: adjustedUnitPriceValue,
        carryShortfallForward,
        shortfallAmountExclusive: adjustmentShortfallExclusive,
        carriedShortfallExclusive,
      }).catch((reason) => console.error(reason));
    }, 500);
    return () => window.clearTimeout(timer);
  }, [assetId, billingMonth, evidenceLoaded, periodFrom, periodTo, purchaseInvoice, purchaseUsage, purchaseSource, activeDetail, surcharge.asset_meter_surcharge_id, effectiveTenantUnitPriceExcludingTax, adjustedUnitPriceValue, carryShortfallForward, adjustmentShortfallExclusive, carriedShortfallExclusive, hotelBuilding, hotelAllocation?.hotelAmount, hotelAllocation?.hotelUsage]);
  const regularUsageFor = (row: (typeof tenantRows)[number]) => calculationScope === "tenant"
    ? confirmedSurchargeFor(row, "regular").usage
    : row.usage - (row.tenantContracts[0]?.contract?.tenant_id
      && currentAdvanceByTenant.get(row.tenantContracts[0].contract.tenant_id)?.flag.surchargeInclusion === "current"
      ? currentAdvanceByTenant.get(row.tenantContracts[0].contract.tenant_id)?.usage ?? 0 : 0);
  const regularSurchargeAmountFor = (row: (typeof tenantRows)[number]) =>
    calculationScope === "tenant" ? confirmedSurchargeFor(row, "regular").amount
      : calculateSurchargeCharge(row.billableUsage, effectiveTenantUnitPriceExcludingTax, row.excluded);
  const advanceSurchargeAmountFor = (row: (typeof tenantRows)[number], usage: number) => {
    if (calculationScope === "tenant") return confirmedSurchargeFor(row, "advance").amount;
    const flag = currentAdvanceByTenant.get(row.tenantContracts[0]?.contract?.tenant_id ?? "")?.flag;
    if (!flag || flag.surchargePriceMode === "none") return 0;
    const price = flag.surchargePriceMode === "next" ? nextSurchargePrice : effectiveTenantUnitPriceExcludingTax;
    return calculateSurchargeCharge(usage, price, row.excluded);
  };
  const rows = tenantRows.map(({ tenantContracts, excluded }, index) => {
    const usage = regularUsageFor(tenantRows[index]);
    const amount = regularSurchargeAmountFor(tenantRows[index]);
    const tenantId = surchargeTenantKey(tenantContracts[0]);
    const floor = Array.from(new Set(tenantContracts.map((row) => formatFloor(row.unit?.floor_label)))).join("・");
    const firstInTenant = index === 0 || surchargeTenantKey(tenantRows[index - 1].tenantContracts[0]) !== tenantId;
    let tenantRowSpan = 1;
    while (index + tenantRowSpan < tenantRows.length && surchargeTenantKey(tenantRows[index + tenantRowSpan].tenantContracts[0]) === tenantId) tenantRowSpan += 1;
    const firstOnFloor = firstInTenant || Array.from(new Set(tenantRows[index - 1].tenantContracts.map((row) => formatFloor(row.unit?.floor_label)))).join("・") !== floor;
    let floorRowSpan = 1;
    while (index + floorRowSpan < tenantRows.length && surchargeTenantKey(tenantRows[index + floorRowSpan].tenantContracts[0]) === tenantId && Array.from(new Set(tenantRows[index + floorRowSpan].tenantContracts.map((row) => formatFloor(row.unit?.floor_label)))).join("・") === floor) floorRowSpan += 1;
    const tenantCell = <><TenantNameWithRounding name={billingGroupTenantName(tenantContracts[0])} contracts={tenantRows.slice(index, index + tenantRowSpan).flatMap((row) => row.tenantContracts)} />{tenantRows.slice(index, index + tenantRowSpan).some((row) => row.alreadyBilled) && <span className="meter-install-note">※請求済み</span>}</>;
    const leadingCells = [
      firstInTenant ? mergedTableCell(tenantCell, tenantRowSpan) : skippedTableCell(),
      firstOnFloor ? mergedTableCell(floor, floorRowSpan) : skippedTableCell(),
      tenantContracts.map((row) => row.unit?.unit_name || row.unit?.unit_code).filter(Boolean).join("・") || "—",
    ];
    if (calculationScope !== "unit") {
      return [...leadingCells, excluded ? "—" : formatUsagePreservingFraction(usage, aggregationDigits), formatYen(amount)];
    }
    const tenantUsage = tenantRows
      .slice(index, index + tenantRowSpan)
      .reduce((sum, row) => sum + (row.excluded ? 0 : regularUsageFor(row)), 0);
    const tenantAmount = tenantRows.slice(index, index + tenantRowSpan).reduce((sum, row) => sum + regularSurchargeAmountFor(row), 0);
    return [
      ...leadingCells,
      excluded ? "—" : formatUsagePreservingFraction(usage, aggregationDigits),
      formatYen(amount),
      firstInTenant ? mergedTableCell(formatUsagePreservingFraction(tenantUsage, aggregationDigits), tenantRowSpan) : skippedTableCell(),
      firstInTenant ? mergedTableCell(formatYen(tenantAmount), tenantRowSpan) : skippedTableCell(),
    ];
  });
  const totalDisplayedAmount = tenantRows.reduce((total, row) => total + regularSurchargeAmountFor(row), 0);
  const totalDisplayedUsage = tenantRows.reduce((total, row) => total + (row.excluded ? 0 : regularUsageFor(row)), 0);
  const separatedAdvances = tenantRows.flatMap((row, index) => {
    const entry = currentAdvanceByTenant.get(row.tenantContracts[0]?.contract?.tenant_id ?? "");
    return entry && currentAdvanceRows.some((amount) => amount.tenant_id === entry.flag.tenantId)
      && row.tenantContracts.some((contract) => allMeters.some((meter) => meter.advanceBilling?.contractUnitId === contract.lease_contract_unit_id))
      ? [{ ...row, entry, usage: advanceUsageFor(row.tenantContracts), index }] : [];
  });
  const separatedRows = separatedAdvances.map(({ tenantContracts, usage, index }, sectionIndex) => {
    const amount = advanceSurchargeAmountFor(tenantRows[index], usage);
    const tenantId = surchargeTenantKey(tenantContracts[0]);
    const floor = Array.from(new Set(tenantContracts.map((row) => formatFloor(row.unit?.floor_label)))).join("・");
    const firstInTenant = sectionIndex === 0 || surchargeTenantKey(separatedAdvances[sectionIndex - 1].tenantContracts[0]) !== tenantId;
    let tenantRowSpan = 1;
    while (sectionIndex + tenantRowSpan < separatedAdvances.length && surchargeTenantKey(separatedAdvances[sectionIndex + tenantRowSpan].tenantContracts[0]) === tenantId) tenantRowSpan++;
    const firstOnFloor = firstInTenant || Array.from(new Set(separatedAdvances[sectionIndex - 1].tenantContracts.map((row) => formatFloor(row.unit?.floor_label)))).join("・") !== floor;
    let floorRowSpan = 1;
    while (sectionIndex + floorRowSpan < separatedAdvances.length && surchargeTenantKey(separatedAdvances[sectionIndex + floorRowSpan].tenantContracts[0]) === tenantId
      && Array.from(new Set(separatedAdvances[sectionIndex + floorRowSpan].tenantContracts.map((row) => formatFloor(row.unit?.floor_label)))).join("・") === floor) floorRowSpan++;
    const leading = [firstInTenant ? mergedTableCell(billingGroupTenantName(tenantContracts[0]), tenantRowSpan) : skippedTableCell(),
      firstOnFloor ? mergedTableCell(floor, floorRowSpan) : skippedTableCell(),
      tenantContracts.map((row) => row.unit?.unit_name || row.unit?.unit_code).filter(Boolean).join("・") || "—",
      formatUsagePreservingFraction(usage, aggregationDigits), formatYen(amount)];
    const tenantUsage = separatedAdvances.slice(sectionIndex, sectionIndex + tenantRowSpan).reduce((sum, row) => sum + row.usage, 0);
    const tenantAmount = separatedAdvances.slice(sectionIndex, sectionIndex + tenantRowSpan).reduce((sum, row) => sum + advanceSurchargeAmountFor(tenantRows[row.index], row.usage), 0);
    return calculationScope === "unit" ? [...leading,
      firstInTenant ? mergedTableCell(formatUsagePreservingFraction(tenantUsage, aggregationDigits), tenantRowSpan) : skippedTableCell(),
      firstInTenant ? mergedTableCell(formatYen(tenantAmount), tenantRowSpan) : skippedTableCell()] : leading;
  });

  return (
    <>
      <div className="surcharge-tables">
      <div className="workspace-table-card">
        <div className="surcharge-workspace-toolbar"><button type="button" onClick={() => setSettingsOpen(true)}>設定</button></div>
        <DataTable
          headers={calculationScope === "unit"
            ? ["テナント名", "階数", "区画", "使用量", "金額", "使用量", "金額"]
            : ["テナント名", "階数", "区画", "使用量", "金額"]}
          groupedHeaders={calculationScope === "unit" ? {
            leadingCount: 3,
            groups: ["区画ごと", "テナント合計"],
            spans: [2, 2],
            subheaders: ["使用量", "金額", "使用量", "金額"],
          } : undefined}
          rows={rows}
          totalRow={calculationScope === "unit"
            ? [
                "合計",
                "",
                "",
                formatUsagePreservingFraction(totalDisplayedUsage, aggregationDigits),
                formatYen(totalDisplayedAmount),
                formatUsagePreservingFraction(totalDisplayedUsage, aggregationDigits),
                formatYen(totalDisplayedAmount),
              ]
            : ["合計", "", "", formatUsagePreservingFraction(totalDisplayedUsage, aggregationDigits), formatYen(totalDisplayedAmount)]}
        />
      </div>
      {separatedRows.length > 0 && <div className="workspace-table-card">
        <h3>前倒し分</h3>
        <DataTable
          headers={calculationScope === "unit"
            ? ["テナント名", "階数", "区画", "使用量", "金額", "使用量", "金額"]
            : ["テナント名", "階数", "区画", "使用量", "金額"]}
          groupedHeaders={calculationScope === "unit" ? {
            leadingCount: 3,
            groups: ["区画ごと", "テナント合計"],
            spans: [2, 2],
            subheaders: ["使用量", "金額", "使用量", "金額"],
          } : undefined}
          rows={separatedRows}
          totalRow={calculationScope === "unit"
            ? ["合計", "", "", formatUsagePreservingFraction(separatedAdvances.reduce((sum, row) => sum + row.usage, 0), aggregationDigits), formatYen(separatedAdvances.reduce((sum, row) => sum + advanceSurchargeAmountFor(tenantRows[row.index], row.usage), 0)), formatUsagePreservingFraction(separatedAdvances.reduce((sum, row) => sum + row.usage, 0), aggregationDigits), formatYen(separatedAdvances.reduce((sum, row) => sum + advanceSurchargeAmountFor(tenantRows[row.index], row.usage), 0))]
            : ["合計", "", "", formatUsagePreservingFraction(separatedAdvances.reduce((sum, row) => sum + row.usage, 0), aggregationDigits), formatYen(separatedAdvances.reduce((sum, row) => sum + advanceSurchargeAmountFor(tenantRows[row.index], row.usage), 0))]} />
      </div>}
      </div>
      <aside className="evidence-panel">
        <p className="eyebrow">SURCHARGE</p>
        <h2>{displaySurchargeName(surcharge.surcharge_name)}単価計算</h2>
        <h3>＜仕入＞</h3>
        <label>
          対象期間
          <div className="period-fields">
            <input type="date" value={displayedPeriodFrom} disabled={purchaseSource.input_method === 'detail'} onChange={(event) => setPeriodFrom(event.target.value)} onKeyDown={moveToNextEvidenceInput} />
            <span>～</span>
            <input type="date" value={displayedPeriodTo} disabled={purchaseSource.input_method === 'detail'} onChange={(event) => setPeriodTo(event.target.value)} onKeyDown={moveToNextEvidenceInput} />
          </div>
        </label>
        <label>使用量（{unit || "単位未設定"}）<input type="number" min="0" value={displayedPurchaseUsage} disabled={purchaseSource.input_method === 'detail'} onChange={(event) => setPurchaseUsage(event.target.value)} onKeyDown={moveToNextEvidenceInput} placeholder="0" /></label>
        <label>請求額（税込）<input type="number" min="0" value={displayedPurchaseInvoice} disabled={purchaseSource.input_method === 'detail'} onChange={(event) => setPurchaseInvoice(event.target.value)} onKeyDown={moveToNextEvidenceInput} placeholder="0" /></label>
        {purchaseSource.input_method === 'detail' && !activeDetail && <p role="alert">参照する明細がありません。手入力値を保持しています。設定を確認してください。</p>}
        <h3>＜回収＞</h3>
        <dl>
          <div><dt>使用量</dt><dd>{formatUsagePreservingFraction(recoveryUsage, aggregationDigits)} {unit}</dd></div>
          <div><dt>金額（税抜）</dt><dd>{formatYen(recoveryAmountExcludingTax)}</dd></div>
          <div><dt>金額（税込）</dt><dd>{formatYen(recoveryAmountIncludingTax)}</dd></div>
          <div><dt>前月以前から今回含める回収不足額（税抜）</dt><dd>{formatYen(carriedShortfallExclusive)}</dd></div>
        </dl>
        {pendingCarryoverExclusive > 0 && <label className="checkbox-label surcharge-carry-checkbox"><input type="checkbox" checked={carriedShortfallExclusive > 0} onChange={(event) => setCarriedShortfallExclusive(event.target.checked ? pendingCarryoverExclusive : 0)} />未精算の回収不足額 {formatYen(pendingCarryoverExclusive)} を今月の増額分単価計算に含める</label>}
        {hotelBuilding && <><h3>＜ホテル使用分＞</h3><dl>
          <div><dt>使用量</dt><dd>{hotelAllocation ? `${formatUsage(hotelAllocation.hotelUsage, 0)} ${unit}` : "—"}</dd></div>
          <div><dt>金額（税込）</dt><dd>{hotelAllocation ? formatYen(hotelAmountIncludingTax) : "—"}</dd></div>
        </dl>{!hotelAllocation && <p className="surcharge-hotel-note">{hotelSpecialError || "この請求月の按分画面でホテル使用分を入力・設定してください。"}</p>}</>}
        <dl className="surcharge-result-list">
          <div><dt>回収不足分（税込）</dt><dd>{recoveryShortfall == null ? "—" : formatYen(recoveryShortfall)}</dd></div>
          <div><dt>テナント使用量単価（税込）</dt><dd>{tenantUnitPriceIncludingTax == null ? "—" : `${tenantUnitPriceIncludingTax.toLocaleString("ja-JP", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 円`}</dd></div>
          <div><dt>テナント使用量単価（税抜）</dt><dd>{tenantUnitPriceExcludingTax == null ? "—" : `${tenantUnitPriceExcludingTax.toLocaleString("ja-JP", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} 円`}</dd></div>
        </dl>
        <h3>＜請求する増額分単価の調整＞</h3>
        <label>調整単価（税抜）<input type="number" min="0" step="0.01" value={adjustedUnitPrice} onChange={(event) => { setAdjustedUnitPrice(event.target.value); if (event.target.value === "") setCarryShortfallForward(false); }} placeholder={tenantUnitPriceExcludingTax == null ? "0.00" : tenantUnitPriceExcludingTax.toFixed(2)} /></label>
        <label className="checkbox-label surcharge-carry-checkbox"><input type="checkbox" checked={carryShortfallForward} disabled={adjustedUnitPrice.trim() === ""} onChange={(event) => setCarryShortfallForward(event.target.checked)} />回収不足額を次月以降精算する</label>
        <dl className="surcharge-result-list surcharge-adjustment-result">
          <div><dt>請求する増額分単価（税抜）</dt><dd>{effectiveTenantUnitPriceExcludingTax == null ? "—" : `${effectiveTenantUnitPriceExcludingTax.toLocaleString("ja-JP", { minimumFractionDigits: 2, maximumFractionDigits: 4 })} 円`}</dd></div>
          <div><dt>調整による回収不足額（税抜）</dt><dd>{formatYen(adjustmentShortfallExclusive)}</dd></div>
        </dl>
      </aside>
      {settingsOpen && <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => !scopeSaving && setSettingsOpen(false)}>
        <section className="rollover-modal surcharge-settings-modal" role="dialog" aria-modal="true" aria-labelledby="surcharge-settings-title" onMouseDown={(event) => event.stopPropagation()}>
          <header><div><span>増額分設定</span><h2 id="surcharge-settings-title">増額分単価の計算設定</h2></div><button type="button" className="rollover-modal-close" aria-label="閉じる" disabled={scopeSaving} onClick={() => setSettingsOpen(false)}>×</button></header>
          <p>仕入の入力方法と参照先、増額分単価の計算方法を設定します。</p>
          <div className="surcharge-settings-form">
            <label>仕入の入力方法<select value={purchaseSourceDraft.input_method} onChange={(event) => setPurchaseSourceDraft({ ...purchaseSourceDraft, input_method: event.target.value as PurchaseSource['input_method'] })}><option value="manual">手入力</option><option value="detail">明細から参照</option></select></label>
            {purchaseSourceDraft.input_method === 'detail' && <>
              <label>電気契約<select value={purchaseSourceDraft.external_contract_id ?? ''} onChange={(event) => setPurchaseSourceDraft({ ...purchaseSourceDraft, external_contract_id: event.target.value || null })}><option value="">契約を選択</option>{electricContracts.map((contract) => <option key={contract.external_contract_id} value={contract.external_contract_id}>{contract.contract_name} / {contract.supplier}</option>)}</select></label>
              <label>明細の処理月<select value={purchaseSourceDraft.processing_month_offset} onChange={(event) => setPurchaseSourceDraft({ ...purchaseSourceDraft, processing_month_offset: Number(event.target.value) as PurchaseSource['processing_month_offset'] })}><option value={-2}>前々月</option><option value={-1}>前月</option><option value={0}>当月</option></select></label>
              <p>請求月 {billingMonth} → 処理月 {processingMonth(billingMonth, purchaseSourceDraft.processing_month_offset).slice(0, 7)}</p>
              {previewError && <p role="alert">{previewError}</p>}
              {!previewError && purchaseSourceDraft.external_contract_id && !previewDetail && <p>参照明細がありません。手入力値は保持されます。</p>}
              {billingMonth === '2026-12' && <div className="surcharge-purchase-comparison"><strong>2026年12月分の差異確認</strong>{previewDetail && <table><thead><tr><th>項目</th><th>手入力</th><th>明細</th><th>結果</th></tr></thead><tbody>{([['対象期間', `${periodFrom} ～ ${periodTo}`, `${previewDetail.purchase_period_start} ～ ${previewDetail.purchase_period_end}`, periodFrom === previewDetail.purchase_period_start && periodTo === previewDetail.purchase_period_end], ['使用量', purchaseUsage, String(previewDetail.purchase_usage), purchaseUsage.trim() !== '' && Number(purchaseUsage) === Number(previewDetail.purchase_usage)], ['請求額（税込）', purchaseInvoice, String(previewDetail.purchase_amount_inclusive), purchaseInvoice.trim() !== '' && Number(purchaseInvoice) === Number(previewDetail.purchase_amount_inclusive)]] as const).map(([label, manual, detail, same]) => <tr key={label}><th>{label}</th><td>{manual || '未入力'}</td><td>{detail}</td><td>{same ? '一致' : '差異あり'}</td></tr>)}</tbody></table>}</div>}
            </>}
            <label>計算単位<select value={calculationScope} onChange={(event) => setCalculationScope(event.target.value as "tenant" | "unit")}><option value="tenant">テナントごとに計算</option><option value="unit">区画ごとに計算</option></select></label>
            <label>回収税込金額<select value={recoveryInclusiveMode} onChange={(event) => setRecoveryInclusiveMode(event.target.value as "from_exclusive" | "use_calculated_inclusive")}><option value="from_exclusive">税抜合計から税込を算出</option><option value="use_calculated_inclusive">税込で計算した金額をそのまま使用</option></select></label>
          </div>
          {settingsError && <p role="alert">{settingsError}</p>}
          <footer><button type="button" className="primary" disabled={scopeSaving} onClick={() => {
            setSettingsError('');
            if (purchaseSourceDraft.input_method === 'detail' && !purchaseSourceDraft.external_contract_id) { setSettingsError('電気契約を選択してください。'); return; }
            setScopeSaving(true);
            void savePurchaseSource(supabase!, surcharge.asset_meter_surcharge_id, purchaseSourceDraft)
              .then(() => saveSurchargeCalculationSettings(supabase!, surcharge.asset_meter_surcharge_id, calculationScope, recoveryInclusiveMode))
              .then(() => {
                setPurchaseSource(purchaseSourceDraft);
                onSettingsSaved({ calculation_scope: calculationScope, recovery_inclusive_mode: recoveryInclusiveMode });
                setSettingsOpen(false);
              })
              .catch((reason) => setSettingsError(reason instanceof Error ? reason.message : String(reason)))
              .finally(() => setScopeSaving(false));
          }}>{scopeSaving ? "保存中…" : "設定を保存"}</button></footer>
        </section>
      </div>}
    </>
  );
}

function BuildingSettingsView({
  assetId,
  contracts,
  categorySettings,
  utilitySettings,
  buildingMeterSetting,
  meterDateSettings,
  subItems,
  surcharges,
  periodPatterns,
  billingLineItems,
  columnStorageUserId,
  onSaved,
  onMeterDateSettingsSaved,
  onNotice,
  onError,
}: {
  assetId: string;
  contracts: ContractUnit[];
  categorySettings: MeterCategorySetting[];
  utilitySettings: AssetUtilitySetting[];
  buildingMeterSetting: AssetMeterBuildingSetting;
  meterDateSettings: MeterDateSetting[];
  subItems: MeterSubItem[];
  surcharges: MeterSurcharge[];
  periodPatterns: BillingPeriodPattern[];
  billingLineItems: BillingLineItem[];
  columnStorageUserId: string;
  onSaved: (categories: MeterCategorySetting[], utilitySettings: AssetUtilitySetting[], buildingMeterSetting: AssetMeterBuildingSetting, subItems: MeterSubItem[], surcharges: MeterSurcharge[]) => void;
  onMeterDateSettingsSaved: (settings: MeterDateSetting[]) => void;
  onNotice: (message: string) => void;
  onError: (message: string) => void;
}) {
  const [tab, setTab] = useState<"meter" | "tenant">("meter");
  const [draftCategories, setDraftCategories] = useState(categorySettings);
  const [draftUtilitySettings, setDraftUtilitySettings] = useState(utilitySettings);
  const [draftBuildingMeterSetting, setDraftBuildingMeterSetting] = useState(buildingMeterSetting);
  const [draftSubItems, setDraftSubItems] = useState(subItems);
  const [editingSubItemId, setEditingSubItemId] = useState<string | null>(null);
  const [draggingSubItemId, setDraggingSubItemId] = useState<string | null>(null);
  const [draftSurcharges, setDraftSurcharges] = useState(surcharges);
  const withStandardMeterDate = (settings: MeterDateSetting[]) => settings.some((setting) => setting.date_number === 1)
    ? settings
    : [{ asset_meter_date_setting_id: crypto.randomUUID(), date_number: 1, setting_name: "標準" }, ...settings];
  const [draftMeterDateSettings, setDraftMeterDateSettings] = useState(() => withStandardMeterDate(meterDateSettings));
  const [meterDateModalOpen, setMeterDateModalOpen] = useState(false);
  const [meterDateSaving, setMeterDateSaving] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraftCategories(categorySettings), [categorySettings]);
  useEffect(() => setDraftUtilitySettings(utilitySettings), [utilitySettings]);
  useEffect(() => setDraftBuildingMeterSetting(buildingMeterSetting), [buildingMeterSetting]);
  useEffect(() => setDraftSubItems(ensureBasicSubItems(categorySettings, subItems)), [categorySettings, subItems]);
  useEffect(() => setDraftSurcharges(surcharges), [surcharges]);
  useEffect(() => setDraftMeterDateSettings(withStandardMeterDate(meterDateSettings)), [meterDateSettings]);
  const monthlyPeriodOrder = ["前々月分", "前月分", "当月分", "翌月分", "検針期間（前月検針日を含める）", "検針期間（前月検針日を含めない）"];
  const bimonthlyPeriodOrder = ["前々月から2か月分", "前月から2か月分", "当月から2か月分", "検針期間（前々月検針日を含める）", "検針期間（前々月検針日を含めない）"];
  const annualPeriodOrder = ["当月から1年分", "翌月から1年分"];
  const updateCategory = (category: UtilityCategory, patch: Partial<MeterCategorySetting>) =>
    setDraftCategories((current) => current.map((row) => row.category === category ? { ...row, ...patch } : row));
  const updateBasicBillable = (category: UtilityCategory, checked: boolean) => {
    setDraftCategories((current) => current.map((row) => row.category === category ? { ...row, is_basic_billable: checked } : row));
    if (checked) setDraftSubItems((current) => ensureBasicSubItems([{
      category,
      usage_unit: "",
      is_billable: true,
      is_basic_billable: true,
      basic_charge_method: "fixed",
      basic_charge_fixed_amount: null,
      basic_charge_area_unit_price: null,
      separate_invoice_lines: false,
    }], current));
  };
  const updateUtilitySetting = (category: UtilityCategory, patch: Partial<AssetUtilitySetting>) =>
    setDraftUtilitySettings((current) => {
      const existing = current.find((row) => row.category === category) ?? {
        category, price_scope: "category" as const, default_unit_price: null, default_tax_mode: "exclusive" as const, show_in_rent_roll: true, billing_frequency: "monthly" as const,
      };
      return [...current.filter((row) => row.category !== category), { ...existing, ...patch }];
    });
  const updateSubItem = (id: string, patch: Partial<MeterSubItem>) =>
    setDraftSubItems((current) => current.map((row) => row.asset_meter_sub_item_id === id ? { ...row, ...patch } : row));
  const moveSubItem = (targetId: string) =>
    setDraftSubItems((current) => {
      if (!draggingSubItemId || draggingSubItemId === targetId) return current;
      const draggedItem = current.find((row) => row.asset_meter_sub_item_id === draggingSubItemId);
      const targetItem = current.find((row) => row.asset_meter_sub_item_id === targetId);
      if (!draggedItem || !targetItem || draggedItem.category !== targetItem.category) return current;
      const category = targetItem.category;
      const basicIsVisible = draftCategories.find((setting) => setting.category === category)?.is_basic_billable ?? false;
      const hiddenItems = current.filter((row) => row.category === category && row.sub_item_kind === "basic" && !basicIsVisible);
      const categoryItems = current.filter((row) => row.category === category && (row.sub_item_kind !== "basic" || basicIsVisible));
      const currentIndex = categoryItems.findIndex((row) => row.asset_meter_sub_item_id === draggingSubItemId);
      const targetIndex = categoryItems.findIndex((row) => row.asset_meter_sub_item_id === targetId);
      if (currentIndex < 0 || targetIndex < 0) return current;
      const reordered = [...categoryItems];
      const [moved] = reordered.splice(currentIndex, 1);
      reordered.splice(targetIndex, 0, moved);
      const orderById = new Map([...hiddenItems, ...reordered].map((row, index) => [row.asset_meter_sub_item_id, index]));
      return current
        .map((row) => row.category === category ? { ...row, sort_order: orderById.get(row.asset_meter_sub_item_id) ?? row.sort_order } : row)
        .sort((left, right) => categories.indexOf(left.category) - categories.indexOf(right.category) || left.sort_order - right.sort_order);
    });
  const updateSurcharge = (id: string, patch: Partial<MeterSurcharge>) =>
    setDraftSurcharges((current) => current.map((row) => row.asset_meter_surcharge_id === id ? { ...row, ...patch } : row));
  const addSubItem = (category: UtilityCategory) => setDraftSubItems((current) => [...current, {
    asset_meter_sub_item_id: crypto.randomUUID(), category, sub_item_name: "", sub_item_kind: "custom",
    asset_billing_line_item_id: null, sort_order: current.filter((row) => row.category === category).length,
    input_mode: "usage", input_decimal_digits: 1, aggregation_decimal_digits: 1, usage_rounding_mode: "round",
    billing_period_pattern_id: null, price_mode: "fixed", default_unit_price: null, tax_mode: "exclusive",
    invoice_display_unit: "period_total", monthly_period_start_offset: -1,
    asset_meter_date_setting_id: null,
    tax_rounding_mode: "none", show_unit_price_on_invoice: true, show_usage_on_invoice: true, invoice_by_meter_tag: false,
    is_monthly_fixed: false, calculation_mode: "meter",
    amount_calculation_scope: "tenant", surcharge_calculation_excluded: false,
  }]);
  const addMeterDateSetting = () => setDraftMeterDateSettings((current) => [...current, {
    asset_meter_date_setting_id: crypto.randomUUID(),
    date_number: Math.max(1, ...current.map((setting) => setting.date_number)) + 1,
    setting_name: "",
  }]);
  const saveMeterDates = async () => {
    if (draftMeterDateSettings.some((setting) => !setting.setting_name.trim())) { onError("検針日の管理名称を入力してください。"); return; }
    setMeterDateSaving(true);
    try {
      const removedIds = meterDateSettings.filter((setting) => !draftMeterDateSettings.some((draft) => draft.asset_meter_date_setting_id === setting.asset_meter_date_setting_id)).map((setting) => setting.asset_meter_date_setting_id);
      const normalized = [...draftMeterDateSettings]
        .sort((left, right) => left.date_number - right.date_number)
        .map((setting, index) => ({ ...setting, date_number: index + 1, setting_name: setting.setting_name.trim() }));
      const saved = await saveMeterDateSettings(supabase!, assetId, normalized, removedIds);
      setDraftMeterDateSettings(saved); onMeterDateSettingsSaved(saved); setMeterDateModalOpen(false); onNotice("複数検針日の設定を保存しました。");
    } catch (reason) { onError((reason as Error).message); }
    finally { setMeterDateSaving(false); }
  };
  const save = async () => {
    if (draftSubItems.some((item) => !item.sub_item_name.trim())) {
      onError("小分類名を入力してください。");
      return;
    }
    const subItemNames = new Set<string>();
    for (const item of draftSubItems) {
      if (item.sub_item_kind === "basic" && !draftCategories.find((setting) => setting.category === item.category)?.is_basic_billable) continue;
      const key = `${item.category}\u0000${item.sub_item_name.trim().toLocaleLowerCase("ja-JP")}`;
      if (subItemNames.has(key)) {
        onError(`同じ分類に小分類「${item.sub_item_name.trim()}」が重複しています。`);
        return;
      }
      subItemNames.add(key);
    }
    setSaving(true); onError("");
    try {
      const removed = subItems.filter((row) => !draftSubItems.some((next) => next.asset_meter_sub_item_id === row.asset_meter_sub_item_id)).map((row) => row.asset_meter_sub_item_id);
      const [savedSubItems] = await Promise.all([
        saveMeteringSettings(supabase!, assetId, draftCategories, draftSubItems.map((item) => ({
          ...item,
          invoice_display_unit: (draftUtilitySettings.find((setting) => setting.category === item.category)?.billing_frequency ?? "monthly") === "monthly"
            ? "period_total"
            : item.invoice_display_unit,
        })), draftSurcharges, removed),
        saveAssetUtilitySettings(supabase!, assetId, draftUtilitySettings),
        saveAssetMeterBuildingSetting(supabase!, assetId, draftBuildingMeterSetting),
      ]);
      setDraftSubItems(savedSubItems);
      onSaved(draftCategories, draftUtilitySettings, draftBuildingMeterSetting, savedSubItems, draftSurcharges);
      onNotice("検針設定を保存しました。");
    } catch (reason) { onError((reason as Error).message); }
    finally { setSaving(false); }
  };
  return (
    <section className="building-settings">
      <nav className="settings-tabs" aria-label="設定項目">
        <button type="button" className={tab === "meter" ? "active" : ""} onClick={() => setTab("meter")}>検針設定</button>
        <button type="button" className={tab === "tenant" ? "active" : ""} onClick={() => setTab("tenant")}>テナント一覧</button>
      </nav>
      {tab === "meter" ? (
        <div className="meter-configuration-panel">
          <div className="tenant-settings-heading"><div><h2>検針設定</h2><p>標準検針日を使用します。必要な場合は複数の検針日を登録し、小分類ごとに適用先を選択できます。</p></div><button type="button" className="secondary compact" onClick={() => setMeterDateModalOpen(true)}>検針日を複数設定</button><button type="button" className="primary compact" disabled={saving} onClick={() => void save()}>{saving ? "保存中…" : "設定を保存"}</button></div>
          {categories.map((category) => {
            const setting = draftCategories.find((row) => row.category === category);
            if (!setting?.is_billable) return null;
            const items = draftSubItems
              .filter((row) => row.category === category && (row.sub_item_kind !== "basic" || setting.is_basic_billable))
              .sort((left, right) => left.sort_order - right.sort_order);
            const categoryLineItems = billingLineItems.filter((line) => line.utility_category === category);
            const surchargeLineItems = categoryLineItems.filter((line) => line.is_surcharge);
            const categorySurcharges = category === "electric" ? draftSurcharges.filter((row) => row.category === category) : [];
            const utilitySetting = draftUtilitySettings.find((row) => row.category === category) ?? { category, price_scope: "category" as const, default_unit_price: null, default_tax_mode: "exclusive" as const, show_in_rent_roll: true, billing_frequency: "monthly" as const };
            const usesSharedPrice = utilitySetting.price_scope === "category";
            const periodOrder = utilitySetting.billing_frequency === "monthly" ? monthlyPeriodOrder : bimonthlyPeriodOrder;
            const periodOptions = periodPatterns
              .filter((period) => periodOrder.includes(period.pattern_name ?? ""))
              .sort((a, b) => periodOrder.indexOf(a.pattern_name ?? "") - periodOrder.indexOf(b.pattern_name ?? ""));
            return <section className={`configuration-category utility-${category}`} key={category}>
              <header className="configuration-category-header"><strong>{labels[category]}</strong><label>請求タイミング<select value={utilitySetting.billing_frequency} onChange={(event) => updateUtilitySetting(category, { billing_frequency: event.target.value as AssetUtilitySetting["billing_frequency"] })}><option value="monthly">毎月</option><option value="odd">奇数月</option><option value="even">偶数月</option></select></label><label>使用量の単位<input value={setting.usage_unit} onChange={(event) => updateCategory(category, { usage_unit: event.target.value })} /></label><label className="checkbox-label"><input type="checkbox" checked={setting.is_basic_billable} onChange={(event) => updateBasicBillable(category, event.target.checked)} />基本料を請求する</label>{setting.is_basic_billable && <><label className="basic-charge-setting">算定方法<select value={setting.basic_charge_method} onChange={(event) => updateCategory(category, { basic_charge_method: event.target.value as MeterCategorySetting["basic_charge_method"] })}><option value="fixed">定額</option><option value="sqm">㎡ × 単価</option><option value="tsubo">坪数 × 単価</option></select></label>{setting.basic_charge_method !== "fixed" && <label className="basic-charge-setting">面積単価<input type="number" min="0" step="0.01" value={setting.basic_charge_area_unit_price ?? ""} placeholder="未設定" onChange={(event) => updateCategory(category, { basic_charge_area_unit_price: event.target.value === "" ? null : Number(event.target.value) })} /><span>{setting.basic_charge_method === "sqm" ? "円/㎡" : "円/坪"}</span></label>}</>}<label className="price-setting-label price-setting-separator">既定単価設定<select value={utilitySetting.price_scope} onChange={(event) => updateUtilitySetting(category, { price_scope: event.target.value as AssetUtilitySetting["price_scope"] })}><option value="category">共通して設定</option><option value="line_item">小分類ごとに設定</option></select></label>{usesSharedPrice && <><label className="price-setting-label">共通単価<input type="number" min="0" step="0.0001" value={utilitySetting.default_unit_price ?? ""} onChange={(event) => updateUtilitySetting(category, { default_unit_price: event.target.value === "" ? null : Number(event.target.value) })} /></label><label className="price-setting-label">共通単価の税区分<select value={utilitySetting.default_tax_mode} onChange={(event) => updateUtilitySetting(category, { default_tax_mode: event.target.value as TaxMode })}><option value="exclusive">税抜</option><option value="inclusive">税込</option></select></label></>}<label className="checkbox-label"><input type="checkbox" checked={utilitySetting.show_in_rent_roll} onChange={(event) => updateUtilitySetting(category, { show_in_rent_roll: event.target.checked })} />単価をレントロールに表示</label><label className="checkbox-label"><input type="checkbox" checked={setting.separate_invoice_lines} onChange={(event) => updateCategory(category, { separate_invoice_lines: event.target.checked })} />同じ請求明細項目を別行で表示</label></header>
              <div className="sub-item-panel"><div className="sub-item-panel-heading"><h3>小分類</h3><button type="button" className="secondary compact" onClick={() => addSubItem(category)}>小分類を追加</button></div><div className="compact-sub-item-columns" aria-hidden="true"><span>小分類名</span><span>請求明細項目</span><span>計算方法</span><span>操作</span></div><div className="compact-sub-item-list">
                {items.map((item) => <div className="compact-sub-item-row" key={item.asset_meter_sub_item_id}>
                  <strong>{item.sub_item_name}</strong>
                  <span>{categoryLineItems.find((line) => line.asset_billing_line_item_id === item.asset_billing_line_item_id)?.display_name ?? categoryLineItems.find((line) => line.asset_billing_line_item_id === item.asset_billing_line_item_id)?.line_item_name ?? "請求明細未設定"}</span>
                  <span>{item.sub_item_kind === "basic" ? "基本料" : item.calculation_mode === "meter" ? "検針データから計算" : item.calculation_mode === "fixed" ? "毎月定額" : item.calculation_mode === "annual_fixed" ? "毎年定額" : "請求額から計算"}</span>
                  <button type="button" className="secondary compact" onClick={() => setEditingSubItemId(item.asset_meter_sub_item_id)}>詳細を編集</button>
                </div>)}
                {categorySurcharges.filter((item) => item.is_billable).map((item) => <div className="compact-sub-item-row" key={item.asset_meter_surcharge_id}><strong>{item.surcharge_name}</strong><span>{categoryLineItems.find((line) => line.asset_billing_line_item_id === item.asset_billing_line_item_id)?.line_item_name ?? "請求明細未設定"}</span><span>増額分</span><button type="button" className="secondary compact" onClick={() => setEditingSubItemId(`surcharge:${category}`)}>詳細を編集</button></div>)}
              </div></div>
              {editingSubItemId && (items.some((item) => item.asset_meter_sub_item_id === editingSubItemId) || editingSubItemId === `surcharge:${category}`) && <div className="rollover-modal-backdrop" role="presentation" onMouseDown={() => setEditingSubItemId(null)}><section className="rollover-modal sub-item-settings-modal" role="dialog" aria-modal="true" aria-label="小分類の詳細設定" onMouseDown={(event) => event.stopPropagation()}><header><div><span>検針設定</span><h2>{editingSubItemId.startsWith("surcharge:") ? "増額分" : items.find((item) => item.asset_meter_sub_item_id === editingSubItemId)?.sub_item_name}の詳細設定</h2></div><button type="button" className="rollover-modal-close" aria-label="閉じる" onClick={() => setEditingSubItemId(null)}>×</button></header><p>変更後は、画面上部の「設定を保存」で確定してください。</p><div className="table-wrap"><table className="configuration-table sub-item-detail-table"><tbody>
                {items.filter((item) => item.asset_meter_sub_item_id === editingSubItemId).map((item) => <tr key={item.asset_meter_sub_item_id} className={draggingSubItemId === item.asset_meter_sub_item_id ? "is-dragging" : ""} onDragOver={(event) => event.preventDefault()} onDrop={() => { moveSubItem(item.asset_meter_sub_item_id); setDraggingSubItemId(null); }}>
                  <td className="sub-item-drag-cell"><span className="drag-handle" draggable title="ドラッグして並べ替え" aria-label={`${item.sub_item_name}を並べ替え`} onDragStart={() => setDraggingSubItemId(item.asset_meter_sub_item_id)} onDragEnd={() => setDraggingSubItemId(null)}>⠿</span></td>
                  <td>{item.sub_item_kind === "basic"
                    ? <strong>{item.sub_item_name}</strong>
                    : <input value={item.sub_item_name} placeholder="新しい小分類" onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { sub_item_name: event.target.value })} />}</td>
                  <td className="align-left"><select value={item.asset_billing_line_item_id ?? ""} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { asset_billing_line_item_id: event.target.value || null })}><option value="">未設定</option>{categoryLineItems.map((line) => <option key={line.asset_billing_line_item_id} value={line.asset_billing_line_item_id}>{line.line_item_name}</option>)}</select></td>
                  <td><input type="checkbox" aria-label={`${item.sub_item_name}をタグ別に計算・表示する`} checked={item.invoice_by_meter_tag} disabled={item.sub_item_kind === "basic" || item.is_monthly_fixed} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { invoice_by_meter_tag: event.target.checked })} /></td>
                  <td>{item.sub_item_kind === "basic" ? "—" : <select value={item.calculation_mode} onChange={(event) => { const mode = event.target.value as MeterSubItem["calculation_mode"]; const annualDefault = periodPatterns.find((period) => period.pattern_name === "当月から1年分")?.billing_period_pattern_id ?? null; updateSubItem(item.asset_meter_sub_item_id, { calculation_mode: mode, is_monthly_fixed: mode !== "meter", ...(mode === "fixed" || mode === "annual_fixed" ? { tax_mode: "exclusive" as TaxMode } : {}), ...(mode === "annual_fixed" ? { billing_period_pattern_id: annualDefault } : {}) }); }}><option value="meter">検針データから計算</option><option value="fixed">毎月定額</option><option value="annual_fixed">毎年定額</option><option value="allocated_amount">請求額から計算</option></select>}</td>
                  <td>{item.sub_item_kind === "basic" || item.is_monthly_fixed ? "—" : <select value={item.amount_calculation_scope} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { amount_calculation_scope: event.target.value as MeterSubItem["amount_calculation_scope"] })}><option value="meter">メーターごと</option><option value="unit">区画ごと</option><option value="tenant">テナントごと</option></select>}</td>
                  <td>{category === "electric" ? <input type="checkbox" aria-label={`${item.sub_item_name}を増額分計算対象外にする`} checked={item.surcharge_calculation_excluded} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { surcharge_calculation_excluded: event.target.checked })} /> : "—"}</td>
                  <td>{item.sub_item_kind === "basic" || item.is_monthly_fixed ? "—" : <select value={item.price_mode} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { price_mode: event.target.value as MeterSubItem["price_mode"] })}><option value="fixed">固定</option><option value="amount">金額から計算</option><option value="master_meter">大元メーターから計算</option></select>}</td>
                  <td>{item.is_monthly_fixed ? "—" : <input type="number" min="0" step="0.0001" disabled={item.sub_item_kind === "basic" || usesSharedPrice} value={item.default_unit_price ?? ""} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { default_unit_price: event.target.value === "" ? null : Number(event.target.value) })} />}</td>
                  <td>{item.sub_item_kind === "basic" || item.is_monthly_fixed ? "—" : <input type="checkbox" checked={item.show_unit_price_on_invoice} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { show_unit_price_on_invoice: event.target.checked })} />}</td>
                  <td>{item.sub_item_kind === "basic" || item.is_monthly_fixed ? "—" : <input type="checkbox" checked={item.show_usage_on_invoice} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { show_usage_on_invoice: event.target.checked })} />}</td>
                  <td>{item.calculation_mode === "fixed" || item.calculation_mode === "annual_fixed" ? "—" : item.calculation_mode === "allocated_amount" ? <select value={item.tax_mode} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { tax_mode: event.target.value as TaxMode })}><option value="exclusive">税抜</option><option value="inclusive">税込</option></select> : usesSharedPrice ? <span>{utilitySetting.default_tax_mode === "inclusive" ? "税込（分類共通）" : "税抜（分類共通）"}</span> : <select value={item.tax_mode} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { tax_mode: event.target.value as TaxMode })}><option value="exclusive">税抜</option><option value="inclusive">税込</option></select>}</td>
                  <td className="align-left">{item.calculation_mode === "annual_fixed" ? <select value={item.billing_period_pattern_id ?? ""} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { billing_period_pattern_id: event.target.value || null })}><option value="">未設定</option>{periodPatterns.filter((period) => annualPeriodOrder.includes(period.pattern_name ?? "")).sort((a, b) => annualPeriodOrder.indexOf(a.pattern_name ?? "") - annualPeriodOrder.indexOf(b.pattern_name ?? "")).map((period) => <option key={period.billing_period_pattern_id} value={period.billing_period_pattern_id}>{period.pattern_name}</option>)}</select> : utilitySetting.billing_frequency !== "monthly" && item.invoice_display_unit === "monthly_lines" ? <select value={item.monthly_period_start_offset} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { monthly_period_start_offset: Number(event.target.value) as MeterSubItem["monthly_period_start_offset"] })}><option value={-3}>3カ月前から2カ月分</option><option value={-2}>前々月から2カ月分</option><option value={-1}>前月から2カ月分</option><option value={0}>当月から2カ月分</option></select> : <select value={item.billing_period_pattern_id ?? ""} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { billing_period_pattern_id: event.target.value || null })}><option value="">未設定</option>{periodOptions.map((period) => <option key={period.billing_period_pattern_id} value={period.billing_period_pattern_id}>{period.pattern_name}</option>)}</select>}</td>
                  <td><select value={utilitySetting.billing_frequency === "monthly" ? "period_total" : item.invoice_display_unit} disabled={utilitySetting.billing_frequency === "monthly" || item.is_monthly_fixed} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { invoice_display_unit: event.target.value as MeterSubItem["invoice_display_unit"] })}><option value="period_total">期間合算</option><option value="monthly_lines">1カ月ごと</option></select></td>
                  <td><select value={item.asset_meter_date_setting_id ?? ""} disabled={!draftMeterDateSettings.some((setting) => setting.date_number >= 2)} onChange={(event) => updateSubItem(item.asset_meter_sub_item_id, { asset_meter_date_setting_id: event.target.value || null })}><option value="">1. {draftMeterDateSettings.find((setting) => setting.date_number === 1)?.setting_name || "標準"}</option>{draftMeterDateSettings.filter((setting) => setting.date_number >= 2).map((dateSetting) => <option key={dateSetting.asset_meter_date_setting_id} value={dateSetting.asset_meter_date_setting_id}>{dateSetting.date_number}. {dateSetting.setting_name || "名称未設定"}</option>)}</select></td>
                  <td>{item.sub_item_kind === "custom" && <button type="button" className="danger-link" onClick={() => window.confirm(`「${item.sub_item_name}」を削除しますか？`) && setDraftSubItems((current) => current.filter((row) => row.asset_meter_sub_item_id !== item.asset_meter_sub_item_id))}>削除</button>}</td>
                </tr>)}
                {categorySurcharges.filter((item) => editingSubItemId === `surcharge:${category}` && item.is_billable && surchargeLineItems.length > 0).map((item) => <tr key={item.asset_meter_surcharge_id} className="surcharge-setting-row"><td /><td><strong>{item.surcharge_name}</strong></td><td className="align-left"><select value={item.asset_billing_line_item_id ?? ""} onChange={(event) => updateSurcharge(item.asset_meter_surcharge_id, { asset_billing_line_item_id: event.target.value || null })}><option value="">未設定</option>{surchargeLineItems.map((line) => <option key={line.asset_billing_line_item_id} value={line.asset_billing_line_item_id}>{line.line_item_name}</option>)}</select></td><td colSpan={9}>—</td><td className="align-left"><select value={item.billing_period_pattern_id ?? ""} onChange={(event) => updateSurcharge(item.asset_meter_surcharge_id, { billing_period_pattern_id: event.target.value || null })}><option value="">未設定</option>{periodOptions.map((period) => <option key={period.billing_period_pattern_id} value={period.billing_period_pattern_id}>{period.pattern_name}</option>)}</select></td><td>—</td><td><select value={item.asset_meter_date_setting_id ?? ""} disabled={!draftMeterDateSettings.some((setting) => setting.date_number >= 2)} onChange={(event) => updateSurcharge(item.asset_meter_surcharge_id, { asset_meter_date_setting_id: event.target.value || null })}><option value="">1. {draftMeterDateSettings.find((setting) => setting.date_number === 1)?.setting_name || "標準"}</option>{draftMeterDateSettings.filter((setting) => setting.date_number >= 2).map((dateSetting) => <option key={dateSetting.asset_meter_date_setting_id} value={dateSetting.asset_meter_date_setting_id}>{dateSetting.date_number}. {dateSetting.setting_name}</option>)}</select></td><td /></tr>)}
              </tbody></table></div><footer><button type="button" className="primary compact" disabled={saving} onClick={() => void save().then(() => setEditingSubItemId(null))}>{saving ? "保存中…" : "保存"}</button></footer></section></div>}
            </section>;
          })}
        </div>
      ) : (
      <div className="tenant-settings-panel">
          <div className="tenant-settings-heading">
            <div>
              <h2>テナント一覧</h2>
              <p>KANAMEで設定された公共料金の条件を区画ごとに表示します。</p>
            </div>
            <span>読み取り専用</span>
          </div>
          <DataTable
            headers={["階数", "区画", "テナント名", "基本料", "単価設定"]}
            rows={contracts
              .filter((contract) => ["office", "warehouse", "storage", "signage"].includes(contract.unit?.unit_type ?? ""))
              .map((contract) => [
              formatFloor(contract.unit?.floor_label),
              contract.unit?.unit_name || contract.unit?.unit_code || "—",
              contract.contract?.tenant?.tenant_name ?? "—",
              contract.basics.length
                ? contract.basics.map((item) => `${labels[item.category]} ${formatYen(item.amount)}`).join(" / ")
                : "未設定",
              formatContractPrices(contract),
            ])}
          />
      </div>
      )}
      {meterDateModalOpen && <div className="calculator-modal-backdrop" role="presentation"><section className="calculator-modal meter-date-settings-modal" role="dialog" aria-modal="true" aria-label="複数検針日の設定"><header><div><span className="eyebrow">METER DATES</span><h2>検針日を複数設定</h2></div><button type="button" className="calculator-modal-close" aria-label="閉じる" onClick={() => setMeterDateModalOpen(false)}>×</button></header><p>検針日ごとに、画面表示と管理に使用する名称を設定してください。</p><div className="meter-date-setting-list">{[...draftMeterDateSettings].sort((left, right) => left.date_number - right.date_number).map((setting) => <div className="meter-date-setting-row" key={setting.asset_meter_date_setting_id}><strong>{setting.date_number}</strong><input value={setting.setting_name} placeholder="例：電気、水道" onChange={(event) => setDraftMeterDateSettings((current) => current.map((row) => row.asset_meter_date_setting_id === setting.asset_meter_date_setting_id ? { ...row, setting_name: event.target.value } : row))} />{setting.date_number === 1 ? <span /> : <button type="button" className="danger-link" onClick={() => { setDraftMeterDateSettings((current) => current.filter((row) => row.asset_meter_date_setting_id !== setting.asset_meter_date_setting_id).sort((left, right) => left.date_number - right.date_number).map((row, index) => ({ ...row, date_number: index + 1 }))); setDraftSubItems((current) => current.map((row) => row.asset_meter_date_setting_id === setting.asset_meter_date_setting_id ? { ...row, asset_meter_date_setting_id: null } : row)); }}>削除</button>}</div>)}</div><button type="button" className="text-button" onClick={addMeterDateSetting}>検針日を追加</button><footer><button type="button" className="primary" disabled={meterDateSaving} onClick={() => void saveMeterDates()}>{meterDateSaving ? "保存中…" : "保存"}</button></footer></section></div>}
    </section>
  );
}

function formatContractPrices(contract: ContractUnit) {
  const itemPrices = contract.prices.map(
    (price) => `${price.item?.line_item_name ?? "項目"} ${formatYen(price.unit_price)}`,
  );
  const categoryPrices = contract.categoryPrices.map(
    (price) => `${labels[price.category]} ${formatYen(price.unit_price)}`,
  );
  return [...itemPrices, ...categoryPrices].join(" / ") || "未設定";
}

function TenantNameWithRounding({
  name,
  contracts: _contracts,
}: {
  name: string;
  contracts: ContractUnit[];
}) {
  return <span>{name}</span>;
}

type DataTableCell = ReactNode | {
  kind: "data-table-cell";
  content: ReactNode;
  rowSpan?: number;
  skipped?: boolean;
};

function mergedTableCell(content: ReactNode, rowSpan: number): DataTableCell {
  return { kind: "data-table-cell", content, rowSpan };
}

function skippedTableCell(): DataTableCell {
  return { kind: "data-table-cell", content: null, skipped: true };
}

function isDataTableCell(value: DataTableCell): value is Exclude<DataTableCell, ReactNode> {
  return typeof value === "object" && value !== null && "kind" in value && value.kind === "data-table-cell";
}

function DataTable({
  headers,
  groupedHeaders,
  storageKey,
  columnGroups,
  rows,
  totalRow,
}: {
  headers: string[];
  groupedHeaders?: {
    leadingCount: number;
    groups: string[];
    spans?: number[];
    subheaders: string[];
  };
  storageKey?: string;
  columnGroups?: string[];
  rows: DataTableCell[][];
  totalRow?: ReactNode[];
}) {
  return (
    <div className="table-wrap">
      <ResizableTable
        className="workspace-data-table"
        storageKey={storageKey ?? `data-${headers.join("-")}`}
        columnGroups={columnGroups ?? headers.map(semanticColumnKey)}
      >
        <thead>
          <tr>
            {(groupedHeaders ? headers.slice(0, groupedHeaders.leadingCount) : headers).map((header, index) => (
              <ColumnHeader
                key={`${header}-${index}`}
                rowSpan={groupedHeaders ? 2 : undefined}
                textAlign={columnAlignment(header)}
                columnGroup={columnGroups?.[index] ?? semanticColumnKey(header)}
              >
                {header}
              </ColumnHeader>
            ))}
            {groupedHeaders?.groups.map((header, index) => (
              <ColumnHeader key={`${header}-${index}`} colSpan={groupedHeaders.spans?.[index] ?? 2}>{header}</ColumnHeader>
            ))}
          </tr>
          {groupedHeaders && (
            <tr>
              {groupedHeaders.subheaders.map((header, index) => {
                const sourceIndex = groupedHeaders.leadingCount + index;
                const sourceHeader = headers[sourceIndex];
                return (
                  <ColumnHeader
                    key={`${header}-${index}`}
                    textAlign={columnAlignment(sourceHeader)}
                    columnGroup={columnGroups?.[sourceIndex] ?? semanticColumnKey(sourceHeader)}
                  >
                    {header}
                  </ColumnHeader>
                );
              })}
            </tr>
          )}
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((value, cell) => {
                const descriptor = isDataTableCell(value) ? value : null;
                if (descriptor?.skipped) return null;
                const content = descriptor ? descriptor.content : value as ReactNode;
                return (
                  <td
                    key={cell}
                    rowSpan={descriptor?.rowSpan}
                    className={columnAlignment(headers[cell]) === "amount" ? "numeric" : columnAlignment(headers[cell]) === "tenant" ? "tenant-cell" : ""}
                  >
                    {content}
                  </td>
                );
              })}
            </tr>
          ))}
          {!rows.length && (
            <tr>
              <td colSpan={headers.length} className="empty-cell">
                対象データがありません。
              </td>
            </tr>
          )}
        </tbody>
        {totalRow && rows.length > 0 && (
          <tfoot>
            <tr className="table-total-row">
              {totalRow.map((value, cell) => (
                <th
                  key={cell}
                  className={columnAlignment(headers[cell]) === "amount" ? "numeric" : columnAlignment(headers[cell]) === "tenant" ? "tenant-cell" : ""}
                >
                  {value}
                </th>
              ))}
            </tr>
          </tfoot>
        )}
      </ResizableTable>
    </div>
  );
}
function formatYen(value: number | null | undefined) {
  return value == null
    ? "未設定"
    : `${Number(value).toLocaleString("ja-JP")} 円`;
}

function exclusiveUnitPriceFromInclusive(
  inclusiveUnitPrice: number,
  applicableTaxRate = DEFAULT_CONSUMPTION_TAX_RATE,
) {
  return roundToDigits(inclusiveUnitPrice / (1 + applicableTaxRate), BILLING_UNIT_PRICE_DIGITS, "ceil");
}

function exclusiveAmountFromInclusive(
  inclusiveAmount: number,
  taxRoundingMode: "none" | "floor" | "round" | "ceil",
  applicableTaxRate = DEFAULT_CONSUMPTION_TAX_RATE,
) {
  const dividedAmount = inclusiveAmount / (1 + applicableTaxRate);
  const nearestInteger = Math.round(dividedAmount);
  const rawExclusiveAmount = Math.abs(dividedAmount - nearestInteger) <= Number.EPSILON * Math.max(1, Math.abs(dividedAmount)) * 8
    ? nearestInteger : dividedAmount;
  if (taxRoundingMode === "none") return inclusiveAmount;
  return taxRoundingMode === "ceil"
    ? Math.ceil(rawExclusiveAmount)
    : taxRoundingMode === "round"
      ? Math.round(rawExclusiveAmount)
      : Math.floor(rawExclusiveAmount);
}

function fractionDigits(value: number) {
  const decimal = String(value).split('.')[1];
  return decimal?.length ?? 0;
}

function formatUsage(value: number, digits: number) {
  return value.toLocaleString("ja-JP", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

function formatUsagePreservingFraction(value: number, minimumDigits: number) {
  const normalized = Number(value.toFixed(10));
  return formatUsage(normalized, Math.max(minimumDigits, fractionDigits(normalized)));
}

function formatInputValue(value: number | null | undefined, digits: number) {
  if (value == null || !Number.isFinite(Number(value))) return "";
  return Number(value).toFixed(digits);
}

function displaySurchargeName(name: string) {
  return name === "電気増額分" ? "増額分" : name;
}

function isContractCategoryBillable(contract: ContractUnit, category: UtilityCategory) {
  if (!contract.meterBilling.length) return true;
  const key = `${category}_billable` as "electric_billable" | "water_billable" | "gas_billable";
  return contract.meterBilling.some((setting) => setting[key]);
}

function isContractAnyCategoryBillable(contract: ContractUnit, targetCategories: UtilityCategory[] = categories) {
  return targetCategories.some((category) => isContractCategoryBillable(contract, category));
}

function isContractSubItemBillable(contract: ContractUnit, subItemId: string) {
  if (!contract.meterBilling.length) return true;
  const configuredItems = contract.meterBilling.flatMap((setting) => setting.items);
  const configured = configuredItems.find((item) => item.asset_meter_sub_item_id === subItemId);
  return configured?.is_billable ?? true;
}

function billableContractsForSubItem(contracts: ContractUnit[], subItemId: string) {
  return contracts.filter((contract) => isContractSubItemBillable(contract, subItemId));
}

function readingDigitsStorageKey(subItemId: string) {
  return `kanameter-reading-decimal-digits:${subItemId}`;
}

function variablePriceStorageKey(subItemId: string) {
  return `kanameter-variable-price-unpriced-only:${subItemId}`;
}

function getReadingDecimalDigits(subItemId: string, fallback: number) {
  const stored = Number(localStorage.getItem(readingDigitsStorageKey(subItemId)));
  return Number.isInteger(stored) && stored >= 0 && stored <= 3 ? stored : fallback;
}

function meterReadingDecimalDigits(meter: MeterReadingRow) {
  return meter.reading_decimal_digits
    ?? getReadingDecimalDigits(meter.subItem.asset_meter_sub_item_id, meter.subItem.input_decimal_digits);
}

function meterUsageInputDecimalDigits(meter: MeterReadingRow) {
  return meter.usage_input_decimal_digits ?? meter.subItem.input_decimal_digits;
}

function formatFloor(value: string | null | undefined) {
  return value ? value.replace(/[FＦ]$/i, "") : "—";
}

function floorSortOrder(value: string | null | undefined) {
  const floor = (value ?? "").trim().toUpperCase().replace(/[ＦF階]/g, "");
  const basement = floor.match(/^(?:B|地下)\s*(\d+)/);
  if (basement) return -Number(basement[1]);
  const aboveGround = floor.match(/-?\d+/);
  if (aboveGround) return Number(aboveGround[0]);
  if (/^(?:R|RF|屋上)$/.test(floor)) return 10000;
  return 20000;
}

function formatMeterPeriod(previousMeterDate: string, meterDate: string) {
  if (!meterDate) return "検針日を入力してください";
  if (!previousMeterDate) return `開始日未設定 ～ ${formatShortDate(meterDate)}`;
  const start = new Date(`${previousMeterDate}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() + 1);
  return `${formatShortDate(start.toISOString().slice(0, 10))} ～ ${formatShortDate(meterDate)}`;
}

function formatShortDate(value: string) {
  const [year, month, day] = value.split("-");
  return `${year}/${month}/${day}`;
}

type ColumnAlignment = "tenant" | "amount" | "center";
function columnAlignment(header: string): ColumnAlignment {
  if (header === "テナント" || header.includes("テナント名")) return "tenant";
  if (header.includes("金額") || header.includes("料") || header.includes("単価")) return "amount";
  return "center";
}

function semanticColumnKey(header: string) {
  if (header.includes("階数")) return "floor";
  if (header === "区画" || header.includes("設置区画")) return "unit";
  if (header.includes("テナント")) return "tenant";
  if (header.includes("メーター番号")) return "meter";
  if (header.includes("使用量")) return "usage";
  if (header.includes("単価")) return "price";
  if (header.includes("金額") || header.includes("基本料")) return "amount";
  return header;
}

function ColumnHeader({ children, textAlign = "center", columnGroup, className = "", ...props }: ThHTMLAttributes<HTMLTableCellElement> & { textAlign?: ColumnAlignment; columnGroup?: string }) {
  return (
    <th {...props} className={`${className} align-${textAlign}`} data-column-group={columnGroup}>
      {children}
      {columnGroup && <span className="column-resizer" aria-hidden="true" />}
    </th>
  );
}

function ResizableTable({ children, className, storageKey, columnGroups, storageUserId = "shared" }: { children: ReactNode; className: string; storageKey: string; columnGroups: string[]; storageUserId?: string }) {
  const tableRef = useRef<HTMLTableElement>(null);
  const persistenceKey = `kanameter-column-widths:${storageUserId}:${storageKey}`;
  const columnSignature = columnGroups.join("|");
  useLayoutEffect(() => {
    const table = tableRef.current;
    if (!table) return;
    try {
      const saved = JSON.parse(localStorage.getItem(persistenceKey) ?? "null") as { groupWidths?: Record<string, number> } | null;
      const columns = Array.from(table.querySelectorAll<HTMLTableColElement>("colgroup col"));
      const firstLinkedTable = Array.from(document.querySelectorAll<HTMLTableElement>("table[data-column-persistence-key]"))
        .find((candidate) => candidate.dataset.columnPersistenceKey === persistenceKey);
      const linkedColumns = firstLinkedTable && firstLinkedTable !== table
        ? Array.from(firstLinkedTable.querySelectorAll<HTMLTableColElement>("colgroup col")) : [];
      const availableWidth = Math.max(880, table.parentElement?.getBoundingClientRect().width ?? 0, table.scrollWidth);
      const defaultColumnWidth = Math.max(72, availableWidth / Math.max(1, columns.length));
      columns.forEach((column, index) => {
        const group = column.dataset.columnGroup ?? "";
        const linkedWidth = Number.parseFloat(linkedColumns[index]?.style.width ?? "");
        const width = saved?.groupWidths?.[group] ?? (Number.isFinite(linkedWidth) ? linkedWidth : defaultColumnWidth);
        column.style.width = `${width}px`;
      });
      const linkedTableWidth = columns.reduce((sum, column) => sum + (Number.parseFloat(column.style.width) || defaultColumnWidth), 0);
      if (linkedTableWidth) {
        const width = linkedColumns.length ? linkedTableWidth : Math.max(availableWidth, linkedTableWidth);
        table.style.width = `${width}px`;
        table.style.minWidth = `${width}px`;
        table.style.maxWidth = `${width}px`;
      }
    } catch {
      localStorage.removeItem(persistenceKey);
    }
  }, [persistenceKey, columnSignature]);
  const beginResize = (event: PointerEvent<HTMLTableElement>) => {
    const handle = (event.target as HTMLElement).closest(".column-resizer");
    const header = handle?.parentElement as HTMLTableCellElement | null;
    if (!header || !tableRef.current) return;
    event.preventDefault();
    const startX = event.clientX;
    const columnGroup = header.dataset.columnGroup;
    if (!columnGroup) return;
    const linkedColumns = Array.from(tableRef.current.querySelectorAll<HTMLTableColElement>(`colgroup col[data-column-group="${columnGroup}"]`));
    if (!linkedColumns.length) return;
    const startWidth = linkedColumns[0].getBoundingClientRect().width;
    const startTableWidth = tableRef.current.getBoundingClientRect().width;
    const syncLinkedColumnWidth = (width: number) => {
      document.querySelectorAll<HTMLTableElement>("table[data-column-persistence-key]").forEach((linkedTable) => {
        if (linkedTable === tableRef.current || linkedTable.dataset.columnPersistenceKey !== persistenceKey) return;
        const linkedGroupColumns = linkedTable.querySelectorAll<HTMLTableColElement>(`colgroup col[data-column-group="${columnGroup}"]`);
        if (!linkedGroupColumns.length) return;
        linkedGroupColumns.forEach((column) => { column.style.width = `${width}px`; });
        const tableWidth = Array.from(linkedTable.querySelectorAll<HTMLTableColElement>("colgroup col"))
          .reduce((sum, item) => sum + (Number.parseFloat(item.style.width) || item.getBoundingClientRect().width), 0);
        linkedTable.style.width = `${tableWidth}px`;
        linkedTable.style.minWidth = `${tableWidth}px`;
        linkedTable.style.maxWidth = `${tableWidth}px`;
      });
    };
    handle?.setPointerCapture?.(event.pointerId);
    const move = (moveEvent: globalThis.PointerEvent) => {
      const nextWidth = Math.max(72, startWidth + moveEvent.clientX - startX);
      const widthDelta = nextWidth - startWidth;
      const nextTableWidth = Math.max(320, startTableWidth + widthDelta * linkedColumns.length);
      linkedColumns.forEach((linkedColumn) => { linkedColumn.style.width = `${nextWidth}px`; });
      syncLinkedColumnWidth(nextWidth);
      tableRef.current!.style.width = `${nextTableWidth}px`;
      tableRef.current!.style.minWidth = `${nextTableWidth}px`;
      tableRef.current!.style.maxWidth = `${nextTableWidth}px`;
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      const table = tableRef.current;
      if (table) {
        const groupWidths = Object.fromEntries(
          Array.from(table.querySelectorAll<HTMLTableColElement>("colgroup col")).map((column) => [
            column.dataset.columnGroup ?? "",
            column.getBoundingClientRect().width,
          ]),
        );
        localStorage.setItem(persistenceKey, JSON.stringify({
          groupWidths,
        }));
        document.querySelectorAll<HTMLTableElement>("table[data-column-persistence-key]").forEach((linkedTable) => {
          if (linkedTable === table || linkedTable.dataset.columnPersistenceKey !== persistenceKey) return;
          const linkedColumns = Array.from(linkedTable.querySelectorAll<HTMLTableColElement>("colgroup col"));
          linkedColumns.forEach((column) => {
            const width = groupWidths[column.dataset.columnGroup ?? ""];
            if (width) column.style.width = `${width}px`;
          });
          const linkedWidth = linkedColumns.reduce((sum, column) => sum + column.getBoundingClientRect().width, 0);
          linkedTable.style.width = `${linkedWidth}px`;
          linkedTable.style.minWidth = `${linkedWidth}px`;
          linkedTable.style.maxWidth = `${linkedWidth}px`;
        });
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
  };
  return (
    <table ref={tableRef} className={className} data-column-persistence-key={persistenceKey} onPointerDown={beginResize}>
      <colgroup>{columnGroups.map((group, index) => <col key={`${group}-${index}`} data-column-group={group} />)}</colgroup>
      {children}
    </table>
  );
}
