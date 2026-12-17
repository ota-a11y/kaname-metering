import assert from 'node:assert/strict';
import test from 'node:test';
import { allocationShareForTarget } from './allocationShare.ts';

test('sums multiple source meters for the same allocation target', () => {
  const rows = [
    { target: 'A', usage: 20 },
    { target: 'A', usage: 30 },
    { target: 'B', usage: 50 },
  ];
  assert.equal(allocationShareForTarget(rows, 'A', row => row.target, row => row.usage), 0.5);
  assert.equal(allocationShareForTarget(rows, 'B', row => row.target, row => row.usage), 0.5);
  assert.equal(allocationShareForTarget(rows, 'A', row => row.target, row => row.usage, 100), 0.25);
});
