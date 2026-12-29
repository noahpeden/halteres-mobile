const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const sourceText = fs.readFileSync('app/(athlete)/home.tsx', 'utf8');
const source = ts.createSourceFile('home.tsx', sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let callback;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'fetchData') {
    callback = node.initializer?.arguments?.[0];
  }
  ts.forEachChild(node, visit);
}
visit(source);
assert.ok(callback && ts.isArrowFunction(callback));

function harness() {
  let resolveFirst, rejectFirst;
  const first = new Promise((resolve, reject) => {
    resolveFirst = resolve; rejectFirst = reject;
  });
  let entityCalls = 0;
  const state = {};
  const supabase = {
    from(table) {
      let response;
      if (table === 'entities') {
        response = ++entityCalls === 1 ? first : Promise.resolve({ data: [] });
      } else if (table === 'programs') {
        response = Promise.resolve({ data: [{ id: 'old-program', name: 'Old' }] });
      } else if (table === 'program_workouts') {
        response = Promise.resolve({ data: [{ id: 'old-workout', program_id: 'old-program' }] });
      } else {
        response = Promise.resolve({ data: [], count: 0 });
      }
      const query = { then: (resolve, reject) => response.then(resolve, reject) };
      for (const name of ['select', 'eq', 'is', 'in', 'gte', 'lt', 'or', 'order', 'limit', 'throwOnError']) {
        query[name] = () => query;
      }
      return query;
    }
  };
  const ctx = {
    user: { id: 'synthetic-user' }, weekStart: '2026-01-01', supabase,
    shiftDay: () => '2026-01-08', formatResult: () => '',
    loadGeneration: { current: 0 },
  };
  for (const name of ['Loading', 'Refreshing', 'LoadFailed', 'HasProgram', 'WeeklyWorkouts', 'RecentResults', 'Stats']) {
    ctx['set' + name] = value => { state[name] = value; };
  }
  const code = ts.transpile('globalThis.fetchData = ' + callback.getText(source), { target: ts.ScriptTarget.ES2020 });
  vm.runInNewContext(code, ctx);
  return { ctx, state, resolveFirst, rejectFirst };
}

test('late older success cannot overwrite the newer result', async () => {
  const h = harness();
  const older = h.ctx.fetchData();
  await h.ctx.fetchData();
  assert.equal(h.state.HasProgram, false);
  h.resolveFirst({ data: [{ id: 'old-entity' }] });
  await older;
  assert.equal(h.state.HasProgram, false);
  assert.equal(h.state.WeeklyWorkouts.length, 0);
});

test('late older failure cannot replace a newer success with an error', async () => {
  const h = harness();
  const older = h.ctx.fetchData();
  await h.ctx.fetchData();
  assert.equal(h.state.LoadFailed, false);
  h.rejectFirst(new Error('synthetic old failure'));
  await older;
  assert.equal(h.state.LoadFailed, false);
});

test('current request still publishes data and errors', async () => {
  const ok = harness();
  const current = ok.ctx.fetchData();
  ok.resolveFirst({ data: [{ id: 'entity' }] });
  await current;
  assert.equal(ok.state.HasProgram, true);
  assert.equal(ok.state.WeeklyWorkouts.length, 1);
  assert.equal(ok.state.LoadFailed, false);
  const failed = harness();
  const failure = failed.ctx.fetchData();
  failed.rejectFirst(new Error('synthetic current failure'));
  await failure;
  assert.equal(failed.state.LoadFailed, true);
  assert.equal(failed.state.Loading, false);
  assert.equal(failed.state.Refreshing, false);
});

test('older finalization cannot stop a newer pending refresh', async () => {
  const h = harness();
  const older = h.ctx.fetchData();
  let resolveSecond;
  const second = new Promise(resolve => { resolveSecond = resolve; });
  const originalFrom = h.ctx.supabase.from.bind(h.ctx.supabase);
  h.ctx.supabase.from = table => {
    if (table !== 'entities') return originalFrom(table);
    const q = { then: (resolve, reject) => second.then(resolve, reject) };
    for (const name of ['select', 'eq', 'is', 'throwOnError']) q[name] = () => q;
    return q;
  };
  const newer = h.ctx.fetchData();
  h.state.Loading = true; h.state.Refreshing = true;
  h.resolveFirst({ data: [] });
  await older;
  assert.equal(h.state.Loading, true);
  assert.equal(h.state.Refreshing, true);
  resolveSecond({ data: [] });
  await newer;
  assert.equal(h.state.Loading, false);
  assert.equal(h.state.Refreshing, false);
});


test('the focus callback invalidates a pending load on cleanup', async () => {
  let effect;
  function find(node) {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 'useFocusEffect') {
      effect = node.arguments[0]?.arguments?.[0];
    }
    ts.forEachChild(node, find);
  }
  find(source);
  assert.ok(effect && ts.isArrowFunction(effect));
  const h = harness();
  const original = h.ctx.fetchData;
  let pending;
  h.ctx.fetchData = () => { pending = original(); return pending; };
  vm.runInNewContext(ts.transpile('globalThis.focus = ' + effect.getText(source)), h.ctx);
  const cleanup = h.ctx.focus();
  assert.equal(typeof cleanup, 'function');
  cleanup();
  h.resolveFirst({ data: [{ id: 'entity' }] });
  await pending;
  assert.equal(h.state.HasProgram, undefined);
  assert.equal(h.state.WeeklyWorkouts, undefined);
  assert.equal(h.state.Loading, undefined);
});

