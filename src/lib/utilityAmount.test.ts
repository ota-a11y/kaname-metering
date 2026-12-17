import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's built-in TypeScript loader requires the extension.
import { roundUtilityAmount } from "./utilityAmount.ts";

test("exact yen amounts are not increased by floating-point error", () => {
  assert.equal(roundUtilityAmount(400 * 33.77), 13508);
});

test("real fractional yen amounts are still rounded up", () => {
  assert.equal(roundUtilityAmount(58.2 * 33.77), 1966);
  assert.equal(roundUtilityAmount(400 * 33.7725), 13509);
});
