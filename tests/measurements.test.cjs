const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");

const source = readFileSync("lib/measurements.ts", "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const compiled = { exports: {} };
new Function("exports", "module", js)(compiled.exports, compiled);
const { toMetric, fromMetric, measurementLabel } = compiled.exports;
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

test("known imperial conversion factors", () => {
  near(toMetric(1, "weight", "imperial"), 0.45359237);
  near(toMetric(72, "height", "imperial"), 182.88);
  near(toMetric(5280, "distance", "imperial"), 1609.344);
  near(fromMetric(0.45359237, "weight", "imperial"), 1);
  near(fromMetric(182.88, "height", "imperial"), 72);
  near(fromMetric(1609.344, "distance", "imperial"), 5280);
});

test("metric is unchanged and conversions round-trip without display rounding", () => {
  for (const kind of ["weight", "height", "distance"]) {
    for (const value of [0, 0.125, 74.234567, 1000]) {
      assert.equal(toMetric(value, kind, "metric"), value);
      assert.equal(fromMetric(value, kind, "metric"), value);
      near(toMetric(fromMetric(value, kind, "imperial"), kind, "imperial"), value);
    }
  }
});

test("labels match each measurement system", () => {
  assert.deepEqual(["weight", "height", "distance"].map(k => measurementLabel(k, "metric")), ["kg", "cm", "m"]);
  assert.deepEqual(["weight", "height", "distance"].map(k => measurementLabel(k, "imperial")), ["lb", "in", "ft"]);
});
