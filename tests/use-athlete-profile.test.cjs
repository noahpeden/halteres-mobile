const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const source = fs.readFileSync('hooks/useAthleteProfile.ts', 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
function confirmation(completed) {
  return { profile: { id: "synthetic-user", onboarding_completed: completed }, isCurrent: () => true };
}
function harness(post, refetchProfile = async () => confirmation(true)) {
  const state = []; let cursor = 0;
  const react = {
    useState(initial) { const slot = cursor++; if (!(slot in state)) state[slot] = initial; return [state[slot], value => { state[slot] = value; }]; },
    useRef(initial) { const slot = cursor++; if (!(slot in state)) state[slot] = { current: initial }; return state[slot]; },
    useEffect: effect => effect(),
    useCallback: fn => fn, useContext: () => ({ refetchProfile })
  };
  const modules = { react, '@/lib/api/client': { apiClient: { post } }, '@/components/providers/AuthProvider': { AuthContext: {} } };
  const sandbox = { exports: {}, Error, console: { error() {} }, require(name) { if (name in modules) return modules[name]; throw new Error('Unexpected import: ' + name); } };
  vm.runInNewContext(compiled, sandbox);
  return () => { cursor = 0; return sandbox.exports.useAthleteProfile(); };
}
test('pending failure then retry success updates hook state', async () => {
  let resolve; const calls = []; let refreshes = 0;
  const render = harness((path, data) => { calls.push({ path, data }); return new Promise(r => { resolve = r; }); }, async () => { refreshes++; return confirmation(true); });
  const pending = render().updateProfile({ onboarding_completed: true }, 'synthetic-user');
  assert.equal(render().loading, true); assert.equal(render().error, null);
  resolve({ success: false, error: 'synthetic failure' });
  const failure = await pending;
  assert.equal(failure.success, false); assert.equal(render().loading, false); assert.equal(render().error, 'synthetic failure'); assert.equal(refreshes, 0);
  const retry = render().updateProfile({ onboarding_completed: true }, 'synthetic-user');
  assert.equal(render().loading, true); assert.equal(render().error, null);
  resolve({ success: true, data: { synthetic: true } });
  const success = await retry;
  assert.equal(success.success, true); assert.equal(success.data.synthetic, true); assert.equal(render().loading, false); assert.equal(render().error, null);
  assert.equal(refreshes, 1); assert.equal(calls.length, 2); assert.equal(calls[0].path, '/api/athlete/update-profile'); assert.equal(calls[0].data.onboarding_completed, true);
});
test('thrown transport error clears loading and surfaces error', async () => {
  const render = harness(async () => { throw new Error('synthetic network error'); });
  const result = await render().updateProfile({}, 'synthetic-user');
  assert.equal(result.success, false); assert.equal(render().loading, false); assert.equal(render().error, 'synthetic network error');
});
test('refetch error after successful response is still reported as failure', async () => {
  let posts = 0;
  const render = harness(async () => { posts++; return { success: true }; }, async () => { throw new Error('synthetic refresh error'); });
  const result = await render().updateProfile({}, 'synthetic-user');
  assert.equal(posts, 1); assert.equal(result.success, false); assert.equal(render().loading, false); assert.equal(render().error, 'synthetic refresh error');
});
test('overlap is rejected until post and refetch finish, then retry is allowed', async () => {
  let resolvePost, resolveRefresh, posts = 0;
  const render = harness(() => { posts++; return new Promise(r => { resolvePost = r; }); }, () => new Promise(r => { resolveRefresh = r; }));
  const hook = render();
  const first = hook.updateProfile({}, 'synthetic-user');
  const sameRender = await hook.updateProfile({}, 'synthetic-user');
  const nextRender = await render().updateProfile({}, 'synthetic-user');
  assert.equal(sameRender.busy, true); assert.equal(nextRender.busy, true); assert.equal(posts, 1);
  assert.equal(render().loading, true); assert.equal(render().error, null);
  resolvePost({ success: false, error: 'synthetic failure' });
  assert.equal((await first).success, false);
  const retry = render().updateProfile({}, 'synthetic-user');
  assert.equal(posts, 2);
  resolvePost({ success: true });
  await new Promise(setImmediate);
  assert.equal(typeof resolveRefresh, 'function');
  assert.equal((await render().updateProfile({}, 'synthetic-user')).busy, true); assert.equal(posts, 2);
  resolveRefresh(confirmation(false));
  assert.equal((await retry).success, true);
  const after = render().updateProfile({}, 'synthetic-user');
  assert.equal(posts, 3);
  resolvePost({ success: false, error: 'synthetic failure' });
  assert.equal((await after).success, false);
  });
test('owner is required and forwarded to the client', async () => {
  const calls = [];
  const render = harness(async (...args) => { calls.push(args); return { success: true }; });
  const missing = await render().updateProfile({});
  assert.equal(missing.success, false); assert.equal(calls.length, 0);
  const result = await render().updateProfile({ onboarding_completed: true }, 'synthetic-user');
  assert.equal(result.success, true); assert.equal(calls.length, 1);
  assert.equal(calls[0][0], '/api/athlete/update-profile');
  assert.equal(calls[0][1].onboarding_completed, true);
  assert.equal(calls[0][2], 'synthetic-user');
});

