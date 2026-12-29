const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
function load(path, deps = {}) {
const js = ts.transpileModule(fs.readFileSync(path, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } }).outputText;
const m = { exports: {} };
new Function('exports', 'require', 'module', js)(m.exports, name => { if (!(name in deps)) throw new Error('Unexpected import: ' + name); return deps[name]; }, m);
return m.exports;
}
const units = load('lib/measurements.ts');
function nodes(v) { if (Array.isArray(v)) return v.flatMap(nodes); if (!v || typeof v !== 'object') return []; return [v, ...nodes(v.props && v.props.children)]; }
function harness(records) {
let index = 0, system = 'metric';
const noop = () => {};
const jsx = (type, props) => ({ type, props: props || {} });
const components = new Proxy({}, { get: (_, key) => String(key) });
const react = { useState: v => { const i = index++; return [i === 0 ? records : i === 2 ? false : typeof v === 'function' ? v() : v, noop]; }, useEffect: noop, useCallback: f => f, useContext: () => ({ user: { id: 'synthetic-user' }, profile: { display_name: 'Test' }, athleteMetrics: null, signOut: noop, refetchProfile: noop }) };
const deps = {
'react/jsx-runtime': { jsx, jsxs: jsx }, 'react': react,
'react-native': { View: 'View', ScrollView: 'ScrollView', StyleSheet: { create: x => Object.fromEntries(Object.keys(x).map(k => [k, k])) }, Alert: {}, Linking: {} },
'react-native-paper': components, 'react-native-safe-area-context': components, 'lucide-react-native': components,
'expo-router': { useRouter: () => ({}) }, '../../components/providers/UnitSystemProvider': { useUnitSystem: () => ({ system, phase: 'ready', saving: false, setSystem: noop, reload: noop }) },
'../../lib/measurements': units, '../../lib/measurementDraft': {}, '../../lib/profileMeasurementDraft': {},
'@/components/providers/AuthProvider': { AuthContext: {} }, '@/components/ui/AppText': components, '@/components/ui/Screen': components,
'@/hooks/useAthleteProfile': { useAthleteProfile: () => ({ updateProfile: noop, loading: false }) },
'@/lib/profileEdit': {}, '@/lib/ai/aiConsent': { useAIConsentStore: f => f({ status: 'unknown', revoke: noop }) }, '@/lib/api/client': {}, '@/lib/supabase/client': {},
'@/lib/theme': { palette: new Proxy({}, { get: () => '#000' }) }
};
const Profile = load('app/(athlete)/profile.tsx', deps).default;
const render = next => { system = next; index = 0; return nodes(Profile()); };
return { render };
}
const pr = (id, result_type, weight_kg, displayValue) => ({ id, category: 'Synthetic', custom_name: id, result_type, weight_kg, displayValue, achieved_at: '2026-01-01', scale: 'rx' });
test('PR labels follow the selected units without changing non-weight records', () => {
const h = harness([pr('weight', 'weight', 100, '100 kg'), pr('reps', 'reps', null, '12 reps')]);
const values = s => h.render(s).filter(n => n.type === 'Text' && n.props.style === 'prValueText').map(n => n.props.children);
assert.deepEqual(values('metric'), ['100 kg', '12 reps']);
assert.deepEqual(values('imperial'), ['220.46 lb', '12 reps']);
assert.deepEqual(values('metric'), ['100 kg', '12 reps']);
});
test('zero, tiny and unavailable weights preserve meaningful labels', () => {
const h = harness([pr('zero', 'weight', 0, '0 kg'), pr('tiny', 'weight', 0.001, '0.001 kg'), pr('missing', 'weight', null, 'fallback')]);
const values = h.render('imperial').filter(n => n.type === 'Text' && n.props.style === 'prValueText').map(n => n.props.children);
assert.equal(values[0], '0 lb');
assert.ok(parseFloat(values[1]) > 0 && values[1].endsWith(' lb'));
assert.equal(values[2], 'fallback');
});

