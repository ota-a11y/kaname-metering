/** Decimal usage and unit prices can produce a tiny binary floating-point excess. */
export function roundUtilityAmount(value: number): number {
  return Math.ceil(Number(value.toFixed(8)));
}
