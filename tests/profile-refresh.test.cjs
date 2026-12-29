const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function compile(filename) {
  return ts.transpileModule(readFileSync(filename, "utf8"), {
    compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}

const providerSource = compile("components/providers/AuthProvider.tsx");
const hookSource = compile("hooks/useAthleteProfile.ts");
const settle = () => new Promise(setImmediate);
const row = (id, completed) => ({ data: { id, onboarding_completed: completed }, error: null });

function harness(runtime = {}) {
  const reads = [];
  const slots = [];
  let cursor = 0;
  let authChanged;
  let context;
  let post = async () => ({ success: true, data: { onboarding_completed: true } });
  const react = {
    createContext: () => ({ Provider: "Provider" }),
    useContext: () => context,
    useCallback: callback => callback,
    useMemo: factory => factory(),
    useRef(initial) {
      const index = cursor++;
      return slots[index] ??= { current: initial };
    },
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = initial;
      return [slots[index], value => { slots[index] = value; }];
    },
    useEffect(effect) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = effect();
    },
  };
  const supabase = {
    auth: {
      onAuthStateChange(callback) {
        authChanged = callback;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      getSession: async () => ({ data: { session: null } }),
    },
    from(table) {
      return {
        select(fields) {
          return {
            eq(column, account) {
              return {
                abortSignal(signal) { this.signal = signal; return this; },
                maybeSingle() { return new Promise((resolve, reject) => {
                  reads.push({ table, fields, column, account, signal: this.signal, resolve, reject });
                }); },
              };
            },
          };
        },
      };
    },
  };
  let cacheClears = 0;
  const queryClient = { clear: () => { cacheClears++; } };
  const modules = {
    react: runtime.react ?? react,
    "@tanstack/react-query": { useQueryClient: () => queryClient },
    "react/jsx-runtime": runtime.jsx ?? { jsx: (_, props) => props },
    "@/lib/ai/aiConsent": { useAIConsentStore: { getState: () => ({ setAccount() {} }) } },
    "@/lib/supabase/client": { supabase },
    "@/lib/api/client": { apiClient: { post: (...args) => post(...args) } },
  };
  function load(source) {
    const exports = {};
    runInNewContext(source, {
      exports,
      AbortController,
      setTimeout: runtime.setTimeout ?? setTimeout,
      clearTimeout: runtime.clearTimeout ?? clearTimeout,
      require(name) {
        if (!Object.hasOwn(modules, name)) throw new Error("Unexpected import " + name);
        return modules[name];
      },
    });
    return exports;
  }
  const provider = load(providerSource);
  modules["@/components/providers/AuthProvider"] = provider;
  const { useAthleteProfile } = load(hookSource);
  function render() {
    cursor = 0;
    context = provider.AuthProvider({}).value;
    return { ...context, ...useAthleteProfile() };
  }
  if (!runtime.react) render();
  return {
    ...provider,
    useAthleteProfile,
    render,
    reads,
    setPost(callback) { post = callback; },
    cacheClears: () => cacheClears,
    session(id) { authChanged(id ? "SIGNED_IN" : "SIGNED_OUT", id ? { user: { id } } : null); },
    save() { return render().updateProfile({ onboarding_completed: true }, "first"); },
  };
}

async function signedIn() {
  const app = harness();
  app.session("first");
  assert.equal(app.render().loadingProfile, true);
  app.reads[0].resolve(row("first", false));
  await settle();
  assert.equal(app.render().loadingProfile, false);
  assert.equal(app.render().profile.onboarding_completed, false);
  return app;
}

for (const [reason, finish] of [
  ["database error", read => read.resolve({ ...row("first", true), error: { code: "synthetic" } })],
  ["rejected query", read => read.reject(new Error("offline"))],
  ["missing row", read => read.resolve({ data: null, error: null })],
  ["wrong owner", read => read.resolve(row("second", true))],
]) {
  test(reason + " during confirmation preserves the last profile and allows retry", async () => {
    const app = await signedIn();
    const original = app.render().profile;
    const pending = app.save();
    await settle();
    assert.equal(app.render().loadingProfile, false);
    assert.equal(app.render().loading, true);
    finish(app.reads[1]);
    assert.equal((await pending).success, false);
    assert.equal(app.render().profile, original);
    assert.match(app.render().error, /confirm/);
    assert.equal(app.render().loading, false);
    const retry = app.save();
    await settle();
    app.reads[2].resolve(row("first", true));
    assert.equal((await retry).success, true);
    assert.equal(app.render().profile.onboarding_completed, true);
    assert.equal(app.render().error, null);
  });
}

test("only a fresh boolean true for the expected account confirms onboarding", async () => {
  const app = await signedIn();
  for (const flag of [false, undefined, null, "true", true]) {
    const pending = app.save();
    await settle();
    const read = app.reads.at(-1);
    assert.equal(read.table, "profiles");
    assert.equal(read.column, "id");
    assert.equal(read.account, "first");
    assert.match(read.fields, /\bid\b/);
    assert.match(read.fields, /\bonboarding_completed\b/);
    read.resolve(row("first", flag));
    assert.equal((await pending).success, flag === true);
  }
});

test("an older successful read cannot confirm a save or replace a newer profile", async () => {
  const app = await signedIn();
  const pending = app.save();
  await settle();
  app.session("first");
  assert.equal(app.render().loadingProfile, false);
  assert.equal(app.reads[1].signal.aborted, true);
  await settle();
  assert.equal(app.render().loading, false);
  app.reads[2].resolve(row("first", false));
  await settle();
  app.reads[1].resolve(row("first", true));
  assert.equal((await pending).success, false);
  assert.equal(app.render().profile.onboarding_completed, false);
});

test("switching accounts invalidates pending confirmation and protects initial loading", async () => {
  const app = await signedIn();
  const pending = app.save();
  await settle();
  app.session("second");
  assert.equal(app.render().profile, null);
  app.reads[1].resolve(row("first", true));
  assert.equal((await pending).success, false);
  assert.equal(app.render().loadingProfile, true);
  assert.equal(app.render().profile, null);
  app.reads[2].resolve(row("second", false));
  await settle();
  assert.equal(app.render().profile.id, "second");
  assert.equal(app.render().loadingProfile, false);
});

test("a delayed POST cannot start a read after sign-out and sign-in to the same account", async () => {
  const app = await signedIn();
  let finishPost;
  app.setPost(() => new Promise(resolve => { finishPost = resolve; }));
  const pending = app.save();
  app.session(null);
  assert.equal(await app.render().refetchProfile(), null);
  app.session("first");
  finishPost({ success: true });
  await settle();
  assert.equal(app.reads.length, 2);
  assert.equal((await pending).success, false);
  app.reads[1].resolve(row("first", false));
  await settle();
  assert.equal(app.render().profile.onboarding_completed, false);
});

test("initial errors and missing rows remain distinct until retry succeeds", async () => {
  const app = harness();
  app.session("first");
  app.reads[0].reject(new Error("offline"));
  await settle();
  assert.equal(app.render().loadingProfile, false);
  assert.equal(app.render().profileIssue, "failed");
  const retry = app.render().refetchProfile();
  assert.equal(app.render().loadingProfile, true);
  app.reads[1].resolve({ data: null, error: null });
  await retry;
  assert.equal(app.render().loadingProfile, false);
  assert.equal(app.render().profileIssue, "missing");
  const recovery = app.render().refetchProfile();
  app.reads[2].resolve(row("first", false));
  await recovery;
  assert.equal(app.render().profileIssue, null);
  assert.equal(app.render().profile.id, "first");
});

test("timeout releases a save even when the query ignores abort", async () => {
  let expire;
  const app = harness({ setTimeout(callback, delay) {
    assert.equal(delay, 15000);
    expire = callback;
  } });
  app.session("first");
  app.reads[0].resolve(row("first", false));
  await settle();
  const pending = app.save();
  await settle();
  expire();
  assert.equal((await pending).success, false);
  assert.equal(app.render().loading, false);
  assert.equal(app.reads[1].signal.aborted, true);
  app.reads[1].resolve(row("first", true));
  await settle();
  assert.equal(app.render().profile.onboarding_completed, false);
});

test("React scheduling invalidates confirmations between publication and consumption", async t => {
  const { createRequire } = require("node:module");
  const webRequire = createRequire(require("node:path").resolve("../halteres.ai/package.json"));
  try {
    webRequire.resolve("react-dom/client");
  } catch {
    return t.skip("Local web React DOM unavailable");
  }
  const react = webRequire("react");
  const { act, createElement } = react;
  let afterRead;
  const app = harness({
    react,
    jsx: webRequire("react/jsx-runtime"),
    clearTimeout(timer) {
      clearTimeout(timer);
      if (afterRead) {
        queueMicrotask(afterRead);
        afterRead = undefined;
      }
    },
  });
  const document = { nodeType: 9, addEventListener() {} };
  global.window = { document, HTMLIFrameElement: class {} };
  document.defaultView = global.window;
  global.IS_REACT_ACT_ENVIRONMENT = true;
  const root = webRequire("react-dom/client").createRoot({
    nodeType: 1, tagName: "DIV", ownerDocument: document,
    namespaceURI: "http://www.w3.org/1999/xhtml", addEventListener() {},
  });
  let context;
  let hook;
  function Probe() {
    context = react.useContext(app.AuthContext);
    hook = app.useAthleteProfile();
    return null;
  }
  let pending;
  const beginSave = () => act(async () => {
    pending = hook.updateProfile({ onboarding_completed: true }, "first");
  });
  const tree = child => createElement(react.StrictMode, null, createElement(app.AuthProvider, null, child));
  await act(async () => root.render(tree(createElement(Probe))));
  await act(async () => {
    app.session("first");
    app.reads.at(-1).resolve(row("first", false));
  });
  for (const signOut of [false, true]) {
    const generation = context.profileGeneration;
    await beginSave();
    await act(async () => {
      afterRead = () => {
        if (signOut) app.session(null);
        app.session("first");
        app.reads.at(-1).resolve(row("first", false));
      };
      app.reads.at(-1).resolve(row("first", true));
    });
    assert.equal((await pending).success, false);
    assert.equal(context.profile.onboarding_completed, false);
    assert.equal(context.profileGeneration !== generation, signOut);
    assert.equal(hook.loading, false);
  }
  let finishPost;
  app.setPost(() => new Promise(resolve => { finishPost = resolve; }));
  await beginSave();
  const previousCount = app.reads.length;
  await act(async () => root.render(tree(null)));
  await act(async () => finishPost({ success: true }));
  assert.equal(app.reads.length, previousCount);
  assert.equal((await pending).success, false);
  app.setPost(async () => ({ success: true }));
  await act(async () => root.render(tree(createElement(Probe))));
  await beginSave();
  await act(async () => root.unmount());
  assert.equal(app.reads.at(-1).signal.aborted, true);
  assert.equal((await pending).success, false);
});

test("cached rows are dropped when the account changes, not on token refresh", async () => {
  const app = harness();
  app.session("first");
  const afterSignIn = app.cacheClears();
  app.session("first");
  assert.equal(app.cacheClears(), afterSignIn);
  app.session("second");
  assert.equal(app.cacheClears(), afterSignIn + 1);
  app.session(null);
  assert.equal(app.cacheClears(), afterSignIn + 2);
});
