const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync("lib/profileEdit.ts", "utf8");
const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
vm.runInNewContext(js, { exports: mod.exports });
const { prepareProfileEdit } = mod.exports;
const plain = (value) => JSON.parse(JSON.stringify(value));
const base = Object.freeze({ display_name: "Synthetic", mile_time: "8:00", squat_1rm: "0", deadlift_1rm: "1e-7", bench_1rm: "", weight_kg: "70.123456", height_cm: "170" });
test("no-op omits all fields, even unusual existing values", () => {
  assert.deepEqual(plain(prepareProfileEdit(base, { ...base })), { ok: true, update: {} });
});
test("only intentional changes are sent", () => {
  const current = { ...base, display_name: "Example", weight_kg: "72.5" };
  assert.deepEqual(plain(prepareProfileEdit(base, current)), { ok: true, update: { display_name: "Example", weight_kg: 72.5 } });
  assert.equal(base.weight_kg, "70.123456");
});
test("positive decimal edits work in each numeric field", () => {
  for (const field of ["squat_1rm", "deadlift_1rm", "bench_1rm", "weight_kg", "height_cm"]) {
    assert.deepEqual(plain(prepareProfileEdit(base, { ...base, [field]: ".5" })), { ok: true, update: { [field]: 0.5 } });
  }
});
test("malformed, zero, negative, exponent and overflowing edits are rejected", () => {
  for (const value of ["0", "-1", "12abc", "Infinity", "1e3", "1,5", "1..2", "9".repeat(400)]) {
    assert.deepEqual(plain(prepareProfileEdit(base, { ...base, weight_kg: value })), { ok: false, field: "weight_kg", reason: "number" });
  }
});
test("changed blank values are not silently ignored or cleared", () => {
  for (const field of ["display_name", "mile_time", "weight_kg"]) {
    assert.deepEqual(plain(prepareProfileEdit(base, { ...base, [field]: "  " })), { ok: false, field, reason: "blank" });
  }
});
