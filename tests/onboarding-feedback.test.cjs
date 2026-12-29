const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../components/athlete/AthleteOnboardingModal.tsx'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
function load(relativePath, dependencies = {}) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', relativePath), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const sandbox = { exports: {}, require: name => { if (!(name in dependencies)) throw new Error('Unexpected import: ' + name); return dependencies[name]; } };
  vm.runInNewContext(code, sandbox);
  return sandbox.exports;
}
const units = load('lib/measurements.ts');
const measurementDraft = load('lib/measurementDraft.ts', { './measurements': units });
const profileMeasurementDraft = load('lib/profileMeasurementDraft.ts', { './measurementDraft': measurementDraft });
const profileEdit = load('lib/profileEdit.ts');
function harness(success, loading = false, error = null, profile = { display_name: 'Synthetic' }, preference = 'imperial', step = 3) {
  let index = 0, completed = 0;
  const calls = [], owners = [], savedUnits = [];
  const jsx = (type, props) => ({ type, props: props || {} });
  const modules = {
    '@/lib/profileEdit': profileEdit,
    '@/components/providers/UnitSystemProvider': { useUnitSystem: () => ({ system: preference, setSystem: async next => { savedUnits.push(next); return true; } }) },
    '@/lib/measurements': units,
    '@/lib/profileMeasurementDraft': profileMeasurementDraft,
    'react/jsx-runtime': { jsx, jsxs: jsx },
    react: { useState: initial => [index++ === 0 ? step : typeof initial === 'function' ? initial() : initial, () => {}] },
    'react-native': { Modal: 'Modal', ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: styles => styles } },
    'react-native-paper': { Button: 'Button', ProgressBar: 'ProgressBar', Surface: 'Surface', Text: 'Text', TextInput: 'TextInput' },
    'lucide-react-native': { Check: 'Check' },
    '@/lib/theme': { palette: new Proxy({}, { get: () => '#000' }) },
    '@/hooks/useAthleteProfile': { useAthleteProfile: () => ({ loading, error, updateProfile: async (data, owner) => { calls.push(data); owners.push(owner); return { success }; } }) },
  };
  const sandbox = { exports: {}, require: name => { if (!(name in modules)) throw new Error('Unexpected import: ' + name); return modules[name]; } };
  vm.runInNewContext(compiled, sandbox);
  const tree = sandbox.exports.default({ ownerId: 'synthetic-owner', profile, gymName: '', visible: true, onComplete: () => { completed++; } });
  return { tree, calls, owners, savedUnits, completed: () => completed };
}
function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== 'object') return [];
  return [value, ...nodes(value.props && value.props.children)];
}
function go(tree) { return nodes(tree).find(n => n.type === 'Button' && n.props.children === "Let's Go!"); }
test('mocked failure keeps onboarding open; injected error renders retry text', async () => {
  const h = harness(false, false, 'synthetic error');
  await go(h.tree).props.onPress();
  assert.equal(h.completed(), 0);
  assert.equal(h.calls[0].onboarding_completed, true);
  assert.equal(h.owners[0], 'synthetic-owner');
  assert.ok(nodes(h.tree).some(n => n.type === 'Text' && n.props.accessibilityLiveRegion === 'polite' && n.props.children === 'Could not complete setup. Please try again.'));
});
test('successful POST cannot dismiss onboarding independently', async () => {
  const h = harness(true);
  await go(h.tree).props.onPress();
  assert.equal(h.completed(), 0);
});
test('blank or whitespace display names do not complete onboarding', async () => {
  for (const profile of [null, { display_name: '   ' }]) {
    const h = harness(true, false, null, profile);
    await go(h.tree).props.onPress();
    assert.equal(h.calls.length, 0);
    assert.equal(h.completed(), 0);
  }
});
test('save button is disabled and loading while the hook reports saving', () => {
  const button = go(harness(false, true).tree);
  assert.equal(button.props.disabled, true);
  assert.equal(button.props.loading, true);
});
test('baseline step follows the unit preference and saves a change app-wide', () => {
  const label = h => nodes(h.tree).find(n => n.type === 'TextInput').props.label;
  const start = preference => harness(true, false, null, undefined, preference, 2);
  assert.equal(label(start('metric')), 'Squat 1RM (kg)');
  assert.equal(label(start(null)), 'Squat 1RM (lb)');
  const h = start('imperial');
  assert.equal(label(h), 'Squat 1RM (lb)');
  nodes(h.tree).find(n => n.type === 'Button' && n.props.children === 'Metric (kg, cm)').props.onPress();
  assert.deepEqual(h.savedUnits, ['metric']);
});
