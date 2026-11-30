export type UsageRoundingMode = "floor" | "round" | "ceil";

export function roundToDigits(value: number, digits: number, mode: UsageRoundingMode) {
  const factor = 10 ** digits;
  if (mode === "ceil") return Math.ceil(value * factor) / factor;
  if (mode === "floor") return Math.floor(value * factor) / factor;
  return Math.round(value * factor) / factor;
}

// Round at the billing unit boundary, after combining every meter's raw usage.
export function sumUsageThenRound(
  rows: Array<{ usage: number; usageDigits?: number }>,
  digits: number,
  mode: UsageRoundingMode,
) {
  if (!rows.length) return 0;
  const groupDigits = Math.max(digits, ...rows.map((row) => row.usageDigits ?? digits));
  return roundToDigits(rows.reduce((sum, row) => sum + row.usage, 0), groupDigits, mode);
}

// Allocation results are settled before they enter a unit or tenant total.
export function roundAllocationResult(totalUsage: number, share: number, digits: number, mode: UsageRoundingMode) {
  return roundToDigits(totalUsage * share, digits, mode);
}

export function groupUsageByRoundingPolicy<T extends {
  usage: number;
  usageDigits?: number;
  roundingDigits?: number | null;
  roundingMode?: UsageRoundingMode | null;
}>(rows: T[], groupKey: (row: T) => string, digits: number, mode: UsageRoundingMode) {
  const buckets = new Map<string, { rows: T[]; digits: number; mode: UsageRoundingMode }>();
  for (const row of rows) {
    const effectiveDigits = row.roundingDigits ?? digits;
    const effectiveMode = row.roundingMode ?? mode;
    const key = `${groupKey(row)}\u0000${effectiveDigits}\u0000${effectiveMode}`;
    const bucket = buckets.get(key) ?? { rows: [], digits: effectiveDigits, mode: effectiveMode };
    bucket.rows.push(row);
    buckets.set(key, bucket);
  }
  return Array.from(buckets.values()).map((bucket) => ({
    ...bucket,
    usage: sumUsageThenRound(bucket.rows, bucket.digits, bucket.mode),
  }));
}
