const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(path, modules, fetch) {
  const source = fs.readFileSync(path, 'utf8');
  const { outputText, diagnostics } = ts.transpileModule(source, {
    fileName: path, reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
  });
  assert.equal(diagnostics.length, 0);
  const exports = {};
  vm.runInNewContext(outputText, { exports, fetch, require(name) {
    assert.ok(name in modules, name);
    return modules[name];
  } });
  return exports;
}

const tick = () => new Promise(setImmediate);
const own = { notes: 'SYNTH_SAVED', rating: 'thumbs_up' };
const stats = { thumbs_up: 1, thumbs_down: 0, total: 1 };
const ok = userFeedback => Response.json({ userFeedback, stats });
const failed = () => Response.json({ error: 'Unavailable' }, { status: 500 });

function harness() {
  let index, cleanup, previous;
  const state = [];
  const requests = [];
  const react = {
    useState(initial) {
      const slot = index++;
      if (!(slot in state)) state[slot] = initial;
      return [state[slot], value => { state[slot] = value; }];
    },
    useRef(initial) { return state[index++] ??= { current: initial }; },
    useCallback(fn) { return fn; },
    useEffect(effect) {
      if (previous === id) return;
      cleanup?.();
      previous = id;
      cleanup = effect();
    },
  };
  let id;
  const session = { access_token: 'synthetic', user: { id: 'self' } };
  const modules = {
    react,
    '@/lib/supabase/client': { supabase: { auth: { getSession: async () => ({ data: { session } }) } } },
    '@/lib/ai/aiConsent': { ensureAIConsent: async () => {} },
    '@/lib/api/getApiUrl': { API_BASE: 'https://synthetic.invalid' },
  };
  const fetch = (url, options) => new Promise(resolve => requests.push({ url, options, resolve }));
  const { useTemplateFeedback } = load('hooks/useWorkoutFeedback.ts', modules, fetch);
  return {
    requests,
    render(workout = 'A') {
      index = 0;
      id = workout;
      return useTemplateFeedback(id);
    },
  };
}

test('own feedback clears on null and workout switch, including late responses', async () => {
  const { render, requests } = harness();
  assert.equal(render().ready, false);
  await tick();
  requests.shift().resolve(ok(own));
  await tick();
  assert.equal(render().userFeedback.notes, own.notes);
  const refresh = render().refetch();
  await tick();
  requests.shift().resolve(ok(null));
  await refresh;
  assert.equal(render().userFeedback, null);
  assert.equal(render().ready, true);
  const slow = render().refetch();
  await tick();
  const old = requests.shift();
  assert.equal(render('B').userFeedback, null);
  await tick();
  requests.shift().resolve(ok(null));
  await tick();
  old.resolve(ok(own));
  await slow;
  assert.equal(render('B').userFeedback, null);
  assert.equal(render('B').ready, true);
});

test('failed load blocks editing, reload recovers, partial save keeps own note', async () => {
  const { render, requests } = harness();
  render();
  await tick();
  requests.shift().resolve(failed());
  await tick();
  assert.equal(render().ready, false);
  assert.match(render().error, /load/);
  const retry = render().refetch();
  await tick();
  requests.shift().resolve(ok(own));
  await retry;
  assert.equal(render().error, null);
  const save = render().submitFeedback('thumbs_up', own.notes);
  await tick();
  const post = requests.shift();
  assert.equal(JSON.parse(post.options.body).notes, own.notes);
  post.resolve(Response.json({ success: true, feedback: own, stats: { total: null } }));
  assert.equal((await save).success, true);
  assert.equal(render().userFeedback.notes, own.notes);
  assert.equal(render().stats, null);
  assert.match(render().error, /saved/);
  assert.equal(requests.length, 0);
  const pending = render().submitFeedback('thumbs_up', own.notes);
  await tick();
  const late = requests.shift();
  assert.equal(render('B').userFeedback, null);
  await tick();
  requests.shift().resolve(ok(null));
  await tick();
  late.resolve(Response.json({ success: true, feedback: own, stats }));
  await pending;
  assert.equal(render('B').userFeedback, null);
});

test('mobile rating change forwards saved note, workout key resets the draft', async () => {
  const calls = [];
  const jsx = (type, props, key) => ({ type, props, key });
  const { TemplateFeedbackButton } = load('components/feedback/TemplateFeedbackButton.tsx', {
    react: { useState: initial => [typeof initial === 'string' ? 'SYNTH_DRAFT' : initial, () => {}] },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { StyleSheet: { create: styles => styles } },
    'react-native-paper': { useTheme: () => ({ colors: {} }), Dialog: {} },
    'lucide-react-native': {},
    '@/hooks/useWorkoutFeedback': { useTemplateFeedback: () => ({
      userFeedback: own, ready: true, stats: null, submitFeedback: (...args) => calls.push(args),
    }) },
  });
  const first = TemplateFeedbackButton({ workoutId: 'A' });
  assert.notEqual(first.key, TemplateFeedbackButton({ workoutId: 'B' }).key);
  const row = first.type(first.props).props.children[0];
  await row.props.children.at(-1).props.onPress();
  assert.deepEqual(calls, [['thumbs_down', own.notes]]);
});

test('mobile search distinguishes a generic 500 from an empty match and recovers', async () => {
  const session = { access_token: 'synthetic', user: { id: 'self' } };
  const replies = [
    Response.json({ error: 'Failed to search for workouts' }, { status: 500 }),
    Response.json({ workouts: [] }),
    Response.json({ workouts: [{ id: 'workout', tags: [], difficulty: 'intermediate' }] }),
  ];
  const { useWorkoutSearch } = load('hooks/useWorkoutSearch.ts', {
    react: { useState: value => [value, () => {}], useCallback: fn => fn },
    '@/lib/supabase/client': { supabase: { auth: { getSession: async () => ({ data: { session } }) } } },
    '@/lib/ai/aiConsent': { ensureAIConsent: async () => {} },
    '@/lib/api/getApiUrl': { API_BASE: 'https://synthetic.invalid' },
  }, async () => replies.shift());
  const { search } = useWorkoutSearch();
  const query = { searchQuery: 'synthetic' };
  const failure = await search(query);
  assert.equal(failure.success, false);
  assert.equal(failure.error, 'Failed to search for workouts');
  const empty = await search(query);
  assert.equal(empty.success, true);
  assert.equal(empty.workouts.length, 0);
  assert.equal((await search(query)).workouts[0].id, 'workout');
});
