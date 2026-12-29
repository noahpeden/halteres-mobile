const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(path, deps = {}) {
  const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const m = { exports: {} };
  new Function('exports', 'require', 'module', js)(m.exports, name => { if (!(name in deps)) throw Error('Unexpected import: ' + name); return deps[name]; }, m);
  return m.exports;
}
const measurements = load('lib/measurements.ts');
const { formatWeightDisplay: format } = load('lib/weightDisplay.ts', { './measurements': measurements });
test('converts finite weights when imperial is selected', () => {
  assert.equal(format(100, '100 kg', 'imperial'), '220.46 lb');
  assert.equal(format(0, '0 kg', 'imperial'), '0 lb');
  assert.ok(parseFloat(format(0.001, 'tiny', 'imperial')) > 0);
});
test('retains the original label for unknown systems and invalid values', () => {
  assert.equal(format(100, '100 kg', 'metric'), '100 kg');
  assert.equal(format(100, '100 kg', null), '100 kg');
  for (const value of [null, undefined, '100', NaN, Infinity, Number.MAX_VALUE]) assert.equal(format(value, 'original', 'imperial'), 'original');
});

