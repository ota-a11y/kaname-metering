export type MeterPeriod = { start: string; end: string };
export type AdvancePeriod = { regularEnd: string; advanceEnd: string } | null;

export function subtractMeterValues(left: number, right: number): number {
  const decimals = (value: number) => String(value).split('.')[1]?.length ?? 0;
  const scale = 10 ** Math.min(9, Math.max(decimals(left), decimals(right)));
  return (Math.round(left * scale) - Math.round(right * scale)) / scale;
}

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

export function effectiveMeterPeriod(period: MeterPeriod, advance: AdvancePeriod, previousAdvanceEnd: string | null): MeterPeriod {
  return {
    start: previousAdvanceEnd && previousAdvanceEnd >= period.start && previousAdvanceEnd < period.end
      ? nextDay(previousAdvanceEnd) : period.start,
    end: advance?.regularEnd === period.end ? advance.advanceEnd : period.end,
  };
}

export function exchangeUsage(previous: number, removed: number, installed: number, current: number) {
  if ([previous, removed, installed, current].some((value) => !Number.isFinite(value) || value < 0) || removed < previous || current < installed) {
    throw new Error("交換前後の指針を確認してください。");
  }
  return { oldUsage: removed - previous, newUsage: current - installed, totalUsage: removed - previous + current - installed };
}

export function advanceEligible(periodEnd: string, terminationDate: string) {
  const [year, month, day] = periodEnd.split('-').map(Number);
  const nextMonthLastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const nextEnd = new Date(Date.UTC(year, month, Math.min(day, nextMonthLastDay))).toISOString().slice(0, 10);
  return terminationDate > periodEnd && terminationDate <= nextEnd;
}

import type { MeterReadingRow } from '../types';

export function isAdvanceDisplayMeter(meter: MeterReadingRow) {
  return meter.advanceBilling != null && meter.turnoverPart?.start != null
    && meter.turnoverPart.start > meter.advanceBilling.regularEnd;
}

export function splitAdvanceMeter(meter: MeterReadingRow, period?: MeterPeriod): { regular: MeterReadingRow; advance: MeterReadingRow | null } {
  const advance = meter.advanceBilling;
  if (!advance) return { regular: meter, advance: null };
  const boundary = meter.turnoverBreaks?.find((row) => row.date === advance.regularEnd);
  const remainingBreaks = (meter.turnoverBreaks ?? []).filter((row) => row.date !== advance.regularEnd);
  const regular = { ...meter, advanceBilling: null, turnoverBreaks: remainingBreaks };
  if (meter.fixedValue && period) {
    const days = (start: string, end: string) => (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000 + 1;
    const normalDays = days(period.start, advance.regularEnd);
    const extraDays = days(nextDay(advance.regularEnd), advance.advanceEnd);
    const ratio = extraDays / normalDays;
    return { regular, advance: { ...regular, previousAdvanceEnd: null,
      fixedValue: { ...meter.fixedValue, usage: meter.fixedValue.usage * ratio,
        amount: meter.fixedValue.amount == null ? null : meter.fixedValue.amount * ratio } } };
  }
  if (!boundary || !meter.entry) return { regular: { ...regular, entry: null }, advance: null };
  const readingMode = boundary.reading != null;
  const exchange = readingMode && period
    ? meter.exchanges?.find((row) => row.date > period.start && row.date <= advance.advanceEnd)
    : null;
  const removed = meter.entry.exchange_removed_reading;
  const installed = meter.entry.exchange_installed_reading;
  const exchangedReadingsReady = exchange && removed != null && installed != null
    && meter.entry.previous_reading != null;
  const before = readingMode
    ? exchange && exchange.date <= advance.regularEnd
      ? exchangedReadingsReady ? Number(removed) - Number(meter.entry.previous_reading) + Number(boundary.reading) - Number(installed) : null
      : meter.entry.previous_reading == null ? null : Number(boundary.reading) - Number(meter.entry.previous_reading)
    : boundary.usage;
  const after = readingMode
    ? exchange && exchange.date > advance.regularEnd
      ? exchangedReadingsReady && meter.entry.current_reading != null
        ? subtractMeterValues(Number(removed), Number(boundary.reading)) + subtractMeterValues(Number(meter.entry.current_reading), Number(installed)) : null
      : meter.entry.current_reading == null ? null : subtractMeterValues(Number(meter.entry.current_reading), Number(boundary.reading))
    : meter.entry.usage_amount == null || boundary.usage == null ? null : subtractMeterValues(Number(meter.entry.usage_amount), Number(boundary.usage));
  return {
    regular: { ...regular, entry: { ...meter.entry, current_reading: readingMode ? boundary.reading : null, usage_amount: before } },
    advance: after == null ? null : { ...regular, previousAdvanceEnd: null, turnoverBreaks: [],
      entry: { ...meter.entry, previous_reading: readingMode ? boundary.reading : null,
        current_reading: readingMode ? meter.entry.current_reading : null, usage_amount: after } },
  };
}
