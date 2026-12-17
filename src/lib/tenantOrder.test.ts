import test from "node:test";
import assert from "node:assert/strict";
// @ts-ignore Node's built-in TypeScript loader requires the extension.
import { orderTenants } from "./tenantOrder.ts";

const rows = [
  { tenant_id: "A", unit_id: "u1", floor_label: "B1", unit_code: "A" },
  { tenant_id: "B", unit_id: "u2", floor_label: "1F", unit_code: "B" },
  { tenant_id: "C", unit_id: "u2", floor_label: "1F", unit_code: "B" },
  { tenant_id: "D", unit_id: "u3", floor_label: "2F", unit_code: "C" },
];

test("KANAMEと同じく未保存なら地下階からレントロール順に並べる", () => {
  assert.deepEqual(orderTenants(rows, []), ["A", "B", "C", "D"]);
});

test("保存済み順序を優先し、同じ区画の未保存テナントを直後に置く", () => {
  assert.deepEqual(orderTenants(rows, [
    { tenant_id: "B", sort_order: 0 },
    { tenant_id: "A", sort_order: 1 },
    { tenant_id: "D", sort_order: 2 },
  ]), ["B", "C", "A", "D"]);
});
