const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(path, deps = {}) {
const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), {
compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 }
}).outputText;
const m = { exports: {} };
new Function('exports', 'require', 'module', js)(m.exports, name => {
if (!(name in deps)) throw new Error('Unexpected import: ' + name);
return deps[name];
}, m);
return m.exports;
}
const units = load('lib/measurements.ts');
const weightDisplay = load('lib/resultWeightDisplay.ts', { './measurements': units });
const drafts = load('lib/measurementDraft.ts', { './measurements': units });
const resultWriter = load('lib/workoutResults/upsertWorkoutResult.ts');
function nodes(value) {
if (Array.isArray(value)) return value.flatMap(nodes);
if (!value || typeof value !== 'object') return [];
return [value, ...nodes(value.props && value.props.children)];
}
function harness(existingResult = null, preference = 'metric') {
let index = 0, refIndex = 0, effects = []; const refs = [];
const state = [], writes = [], successes = [];
const jsx = (type, props) => ({ type, props: props || {} });
const useState = initial => {
const i = index++;
if (!(i in state)) state[i] = typeof initial === 'function' ? initial() : initial;
return [state[i], next => { state[i] = typeof next === 'function' ? next(state[i]) : next; }];
};
const useRef = initial => { const i = refIndex++; if (!refs[i]) refs[i] = { current: initial }; return refs[i]; };
const useEffect = fn => effects.push(fn);
const paper = Object.fromEntries(['Button','Chip','SegmentedButtons','Surface','Text','TextInput'].map(x => [x, x]));
const supabase = { auth: { getUser: async () => ({ data: { user: { id: 'synthetic-user' } } }) } };
const deps = {
'react/jsx-runtime': { jsx, jsxs: jsx },
'react': { useState, useRef, useEffect },
'@/components/providers/UnitSystemProvider': { useUnitSystem: () => ({ system: preference }) },
'react-native': { ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: x => x } },
'react-native-paper': paper,
'@/lib/supabase/client': { supabase },
'@/lib/measurementDraft': drafts,
'@/lib/measurements': units,
'@/lib/resultWeightDisplay': weightDisplay,
'@/lib/theme': { palette: new Proxy({}, { get: () => '#000' }) },
'@/lib/workoutResults/upsertWorkoutResult': {
buildSimpleResultWrite: resultWriter.buildSimpleResultWrite,
friendlyWorkoutResultError: () => 'error',
upsertWorkoutResult: async (_client, data) => { writes.push(data); return { data, created: true }; }
}
};
const Component = load('components/athlete/ResultEntryForm.tsx', deps).default;
const render = () => { index = 0; refIndex = 0; effects = []; const tree = Component({ workoutId: 'synthetic-workout', gymId: 'synthetic-gym', defaultResultType: 'weight', existingResult, onSuccess: (...args) => successes.push(args) }); effects.forEach(fn => fn()); return tree; };
const all = () => nodes(render());
const weight = () => all().find(n => n.type === 'TextInput' && String(n.props.label).startsWith('Weight ('));
const selector = () => all().find(n => n.type === 'SegmentedButtons' && n.props.buttons.some(b => b.label === 'kg'));
const save = () => all().find(n => n.type === 'Button' && ['Save','Log it'].includes(n.props.children));
return { all, weight, selector, save, writes, successes, setPreference: value => { preference = value; } };
}
test('unchanged seeded weight survives unit switches', async () => {
const h = harness({ result_type: 'weight', weight_kg: 70.123456 });
assert.equal(h.weight().props.label, 'Weight (kg)');
h.selector().props.onValueChange('imperial');
assert.equal(h.weight().props.label, 'Weight (lb)');
h.selector().props.onValueChange('metric');
await h.save().props.onPress();
assert.equal(h.writes.length, 1);
assert.equal(h.writes[0].weight_kg, 70.123456);
});
test('pound input is passed to result builder as kg', async () => {
const h = harness();
h.selector().props.onValueChange('imperial');
h.weight().props.onChangeText('220');
await h.save().props.onPress();
assert.equal(h.writes.length, 1);
assert.ok(Math.abs(h.writes[0].weight_kg - 99.7903214) < 1e-9);
});
test('zero survives switching and is submitted', async () => {
const h = harness({ result_type: 'weight', weight_kg: 0 });
assert.equal(h.weight().props.value, '0');
h.selector().props.onValueChange('imperial');
h.weight().props.onChangeText('0.0');
h.selector().props.onValueChange('metric');
await h.save().props.onPress();
assert.equal(h.writes.length, 1);
assert.equal(h.writes[0].weight_kg, 0);
});
test('empty or invalid weight does not write', async () => {
const h = harness();
await h.save().props.onPress();
assert.equal(h.writes.length, 0);
h.weight().props.onChangeText('bad');
assert.ok(h.selector().props.buttons.every(b => b.disabled));
await h.save().props.onPress();
assert.equal(h.writes.length, 0);
assert.ok(h.all().some(n => n.type === 'Text' && n.props.children === 'Please enter a valid weight'));
});


test('PR celebration uses entry units', async () => {
  const h = harness();
  h.selector().props.onValueChange('imperial');
  h.weight().props.onChangeText('220');
  await h.save().props.onPress();
  assert.equal(h.successes.length, 1);
  assert.equal(h.successes[0][2].displayValue, '220 lb');
});

test('ready imperial preference seeds the form', () => {
 const h = harness({ result_type: 'weight', weight_kg: 100 }, 'imperial');
 assert.equal(h.weight().props.label, 'Weight (lb)');
 assert.equal(h.weight().props.value, '220.46');
});
test('late preference applies only before interaction', async () => {
 const untouched = harness(null, null);
 assert.equal(untouched.weight().props.label, 'Weight (lb)');
 untouched.setPreference('metric'); untouched.all();
 assert.equal(untouched.weight().props.label, 'Weight (kg)');
 const edited = harness(null, null);
 edited.weight().props.onChangeText('50');
 edited.setPreference('metric'); edited.all();
 assert.equal(edited.weight().props.label, 'Weight (lb)');
 assert.equal(edited.weight().props.value, '50');
 await edited.save().props.onPress();
 assert.ok(Math.abs(edited.writes[0].weight_kg - 22.6796185) < 1e-9);
});
test('manual unit choice wins over a late preference', async () => {
  const h = harness(null, null);
  h.selector().props.onValueChange('metric');
  h.setPreference('imperial'); h.all();
  assert.equal(h.weight().props.label, 'Weight (kg)');
  h.weight().props.onChangeText('50');
  await h.save().props.onPress();
  assert.equal(h.writes[0].weight_kg, 50);
});

test('late preference converts seeded weight without changing canonical value', async () => {
  const h = harness({ result_type: 'weight', weight_kg: 70.123456 }, null);
  h.setPreference('imperial'); h.all();
  assert.equal(h.weight().props.label, 'Weight (lb)');
  assert.equal(h.weight().props.value, '154.6');
  await h.save().props.onPress();
  assert.equal(h.writes[0].weight_kg, 70.123456);
});

test('late preference preserves a seeded zero', async () => {
  const h = harness({ result_type: 'weight', weight_kg: 0 }, null);
  h.setPreference('imperial'); h.all();
  assert.equal(h.weight().props.label, 'Weight (lb)');
  assert.equal(h.weight().props.value, '0');
  await h.save().props.onPress();
  assert.equal(h.writes[0].weight_kg, 0);
});

