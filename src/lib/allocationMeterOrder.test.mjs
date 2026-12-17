import assert from 'node:assert/strict';
import test from 'node:test';
import { placeAllocationSourcesAfterParent } from './allocationMeterOrder.ts';

test('moves existing and new sources directly below an existing parent', () => {
  assert.deepEqual(
    placeAllocationSourcesAfterParent(['a', 'old', 'parent', 'b'], 'parent', ['old', 'new']),
    ['a', 'parent', 'old', 'new', 'b'],
  );
});

test('appends a newly created parent and its sources in configured order', () => {
  assert.deepEqual(
    placeAllocationSourcesAfterParent(['a', 'b'], 'parent', ['second', 'first']),
    ['a', 'b', 'parent', 'second', 'first'],
  );
});
