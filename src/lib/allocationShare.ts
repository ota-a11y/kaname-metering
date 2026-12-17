export function allocationShareForTarget<T>(
  assignments: T[],
  target: string,
  targetOf: (assignment: T) => string,
  weightOf: (assignment: T) => number,
  commonWeight = 0,
): number {
  const total = assignments.reduce((sum, assignment) => sum + weightOf(assignment), commonWeight);
  if (total <= 0) return 0;
  const targetWeight = assignments.reduce((sum, assignment) =>
    sum + (targetOf(assignment) === target ? weightOf(assignment) : 0), 0);
  return targetWeight / total;
}
