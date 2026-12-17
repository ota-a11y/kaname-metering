export function placeAllocationSourcesAfterParent(
  currentMeterIds: string[],
  parentId: string,
  sourceIds: string[],
): string[] {
  const uniqueSources = [...new Set(sourceIds)].filter((id) => id !== parentId);
  const withoutSources = currentMeterIds.filter((id) => !uniqueSources.includes(id) && id !== parentId);
  const originalParentIndex = currentMeterIds.indexOf(parentId);
  const insertionIndex = originalParentIndex < 0
    ? withoutSources.length
    : currentMeterIds.slice(0, originalParentIndex).filter((id) => !uniqueSources.includes(id)).length;
  withoutSources.splice(insertionIndex, 0, parentId, ...uniqueSources);
  return withoutSources;
}
