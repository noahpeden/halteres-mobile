const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
function load(path, deps = {}) {
  const source = fs.readFileSync(path, "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
  const m = { exports: {} };
  new Function("exports", "require", "module", js)(
    m.exports,
    (id) => deps[id] || require(id),
    m,
  );
  return m.exports;
}
const units = load("lib/measurements.ts");
const { makeMeasurementDraft, editMeasurementDraft, switchMeasurementDraft } =
  load("lib/measurementDraft.ts", { "./measurements": units });
test("switching units retains the canonical value without rounding drift", () => {
  let d = makeMeasurementDraft(70.123456, "weight", "metric");
  for (let i = 0; i < 10; i++) {
    d = switchMeasurementDraft(d, "imperial");
    assert.equal(d.text, "154.6");
    d = switchMeasurementDraft(d, "metric");
    assert.equal(d.canonical, 70.123456);
  }
});
test("edits convert pounds and inches into canonical metric values", () => {
  const w = editMeasurementDraft(
    makeMeasurementDraft(null, "weight", "imperial"),
    "220",
  );
  assert.ok(Math.abs(w.canonical - 99.7903214) < 1e-10);
  const h = editMeasurementDraft(
    makeMeasurementDraft(null, "height", "imperial"),
    "70",
  );
  assert.equal(h.canonical, 177.8);
  assert.equal(switchMeasurementDraft(h, "metric").canonical, 177.8);
});
test("empty drafts are allowed and invalid edits cannot switch units", () => {
  const empty = editMeasurementDraft(
    makeMeasurementDraft(80, "weight", "metric"),
    "",
  );
  assert.equal(empty.canonical, null);
  assert.equal(empty.valid, true);
  for (const value of ["0", "-1", ".", "12abc", "1e3", "Infinity"]) {
    const invalid = editMeasurementDraft(empty, value);
    assert.equal(invalid.valid, false);
    assert.equal(switchMeasurementDraft(invalid, "imperial"), invalid);
  }
  assert.equal(makeMeasurementDraft(0, "weight", "metric").valid, false);
});
test("small values remain visible and editable", () => {
  const d = makeMeasurementDraft(0.001, "weight", "metric");
  assert.notEqual(Number(d.text), 0);
  assert.equal(editMeasurementDraft(d, d.text).valid, true);
  assert.equal(d.canonical, 0.001);
});
test("large finite values render as editable decimals", () => {
  const d = makeMeasurementDraft(1e21, "weight", "metric");
  assert.equal(d.valid, true);
  assert.doesNotMatch(d.text, /e/i);
  assert.equal(editMeasurementDraft(d, d.text).valid, true);
});
test("overflow and same-unit switches preserve the draft", () => {
  const d = makeMeasurementDraft(Number.MAX_VALUE, "weight", "metric");
  assert.equal(switchMeasurementDraft(d, "imperial"), d);
  assert.equal(
    makeMeasurementDraft(Number.MAX_VALUE, "weight", "imperial").valid,
    false,
  );
  const e = editMeasurementDraft(
    makeMeasurementDraft(null, "weight", "metric"),
    "70.1234",
  );
  assert.equal(switchMeasurementDraft(e, "metric"), e);
});
test("unchanged rendered input preserves canonical precision", () => {
  const d = makeMeasurementDraft(70.123456, "weight", "imperial");
  assert.equal(editMeasurementDraft(d, d.text), d);
});
test("rendered decimals parse in fresh drafts", () => {
  for (const value of [0.001, 1e-8, 1e21, Number.MAX_VALUE]) {
    const d = makeMeasurementDraft(value, "weight", "metric");
    const parsed = editMeasurementDraft(
      makeMeasurementDraft(null, "weight", "metric"),
      d.text,
    );
    assert.equal(parsed.valid, true);
    assert.equal(parsed.canonical, Number(d.text));
  }
});
test("invalid initialization can be cleared", () => {
  for (const value of [0, -1, NaN, Infinity]) {
    const d = makeMeasurementDraft(value, "weight", "metric");
    assert.equal(d.valid, false);
    const cleared = editMeasurementDraft(d, "");
    assert.equal(cleared.valid, true);
    assert.equal(cleared.canonical, null);
  }
});
test("underflowing unit switch leaves original draft unchanged", () => {
  const d = makeMeasurementDraft(Number.MIN_VALUE, "height", "metric");
  assert.equal(d.valid, true);
  assert.equal(switchMeasurementDraft(d, "imperial"), d);
});
