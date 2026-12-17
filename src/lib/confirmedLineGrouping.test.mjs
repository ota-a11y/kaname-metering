import test from "node:test";
import assert from "node:assert/strict";
import { confirmedLineGroupKey } from "./confirmedLineGrouping.ts";
import { roundUtilityAmount } from "./utilityAmount.ts";

test("tag line adoption separates the same invoice item before yen rounding", () => {
  const rows = [
    { effectiveLineItemId: "electric", splitByTag: true, invoiceTagId: "light", usage: 0.3 },
    { effectiveLineItemId: "electric", splitByTag: true, invoiceTagId: "power", usage: 0.3 },
  ];
  const groups = new Map();
  for (const row of rows) groups.set(confirmedLineGroupKey(row), (groups.get(confirmedLineGroupKey(row)) ?? 0) + row.usage);
  assert.equal(groups.size, 2);
  assert.equal([...groups.values()].reduce((sum, usage) => sum + roundUtilityAmount(usage * 33.77), 0), 22);
  assert.equal(roundUtilityAmount(0.6 * 33.77), 21);
});

test("without tag adoption, equal invoice items stay together", () => {
  assert.equal(
    confirmedLineGroupKey({ effectiveLineItemId: "electric", splitByTag: false, invoiceTagId: "light" }),
    confirmedLineGroupKey({ effectiveLineItemId: "electric", splitByTag: false, invoiceTagId: "power" }),
  );
  assert.notEqual(
    confirmedLineGroupKey({ effectiveLineItemId: "electric", splitByTag: true, invoiceTagId: null }),
    confirmedLineGroupKey({ effectiveLineItemId: "electric", splitByTag: false, invoiceTagId: null }),
  );
  assert.notEqual(
    confirmedLineGroupKey({ effectiveLineItemId: "electric", splitByTag: false, invoiceTagId: null }),
    confirmedLineGroupKey({ effectiveLineItemId: "water", splitByTag: false, invoiceTagId: null }),
  );
});
