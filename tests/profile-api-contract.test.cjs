// Offline contract test: real local client and candidate route, mocked auth and database.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function compile(path) {
  return ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
}

const routeSource = compile("../halteres.ai/app/api/athlete/update-profile/route.js");
const helperSource = compile("../halteres.ai/app/utils/supabase/mobile.js");
const compiled = compile("lib/api/client.ts");

async function harness(token, overrides = {}) {
  const calls = [];
  const query = {
    update(data) {
      calls.push(["update", data]);
      return this;
    },
    eq(field, value) {
      calls.push(["eq", field, value]);
      return this;
    },
    select() {
      return this;
    },
    async single() {
      return { data: { id: "synthetic-user" }, error: null };
    },
  };
  const serverClient = {
    auth: {
      async getUser(value) {
        calls.push(["getUser", value]);
        return value === "synthetic-token"
          ? { data: { user: { id: "synthetic-user" } }, error: null }
          : { data: { user: null }, error: new Error("invalid") };
      },
    },
    from(table) {
      calls.push(["from", table]);
      return query;
    },
  };
  const mocks = {
    "@supabase/ssr": { createServerClient() { throw new Error("Unexpected cookie auth"); } },
    "next/headers": { cookies() { throw new Error("Unexpected cookies"); } },
    "next/server": { NextResponse: Response },
    "@supabase/supabase-js": {
      createClient(_, key, options) {
        calls.push(["helper", options.global.headers.Authorization]);
        return serverClient;
      },
    },
  };
  function load(source) {
    const exports = {};
    vm.runInNewContext(source, {
      exports, Headers, process: { env: {} }, console: { log() {} },
      require(name) {
        if (!Object.hasOwn(mocks, name)) throw new Error("Unexpected import: " + name);
        return mocks[name];
      },
    });
    return exports;
  }
  mocks["@/utils/supabase/mobile"] = load(helperSource);
  const route = load(routeSource);
  const modules = {
    "@/lib/supabase/client": {
      supabase: {
        auth: {
          getSession: overrides.getSession || (async () => ({
            data: { session: token ? { access_token: token, user: { id: "synthetic-user" } } : null },
          })),
        },
      },
    },
    "@/lib/api/getApiUrl": { API_BASE: "https://example.invalid" },
  };
  const sandbox = {
    exports: {},
    AbortController,
    setTimeout: overrides.setTimeout || setTimeout,
    clearTimeout: overrides.clearTimeout || clearTimeout,
    Error,
    console: {
      error: (...args) => calls.push(["log", ...args]),
      warn: (...args) => calls.push(["log", ...args]),
      log: (...args) => calls.push(["log", ...args]),
    },
    require(name) {
      if (!modules[name]) throw new Error("Unexpected import: " + name);
      return modules[name];
    },
    async fetch(url, options) {
      calls.push(["request", url, options]);
      if (overrides.fetch) return overrides.fetch(url, options);
      return route.POST(new Request(url, options));
    },
  };
  vm.runInNewContext(compiled, sandbox);
  return { api: sandbox.exports.apiClient, calls };
}

test("synthetic mobile request reaches candidate with verified id", async () => {
  const { api, calls } = await harness("synthetic-token");
  const result = await api.post("/api/athlete/update-profile", {
    display_name: "Synthetic",
    id: "other-user",
    onboarding_completed: true,
  }, "synthetic-user");
  assert.equal(result.success, true);
  assert.deepEqual(calls.find(([name]) => name === "helper"), ["helper", "Bearer synthetic-token"]);
  const request = calls.find((call) => call[0] === "request");
  assert.equal(
    request[1],
    "https://example.invalid/api/athlete/update-profile",
  );
  assert.equal(request[2].method, "POST");
  assert.equal(request[2].headers.Authorization, "Bearer synthetic-token");
  assert.equal(request[2].headers["Content-Type"], "application/json");
  assert.ok(
    calls.some(
      (call) => call[0] === "getUser" && call[1] === "synthetic-token",
    ),
  );
  assert.ok(
    calls.some(
      (call) =>
        call[0] === "eq" && call[1] === "id" && call[2] === "synthetic-user",
    ),
  );
  const data = calls.find((call) => call[0] === "update")[1];
  assert.equal(data.display_name, "Synthetic");
  assert.equal(data.onboarding_completed, true);
  assert.equal(data.id, undefined);
});

test("invalid token returns an error without an update", async () => {
  const { api, calls } = await harness("invalid-token");
  await assert.rejects(
    api.post("/api/athlete/update-profile", { onboarding_completed: true }),
    /API Error/,
  );
  assert.ok(
    calls.some((call) => call[0] === "getUser" && call[1] === "invalid-token"),
  );
  assert.equal(
    calls.some((call) => call[0] === "update"),
    false,
  );
});

test("missing session does not make a request", async () => {
  const { api, calls } = await harness(null);
  await assert.rejects(
    api.post("/api/athlete/update-profile", { onboarding_completed: true }),
    /No authentication token/,
  );
  assert.equal(
    calls.some((call) => call[0] === "request"),
    false,
  );
});

test("a different account blocks the real client before fetch", async () => {
  const { api, calls } = await harness("synthetic-token");
  await assert.rejects(
    api.post("/api/athlete/update-profile", { onboarding_completed: true }, "other-user"),
    /Account changed/,
  );
  assert.deepEqual(calls, []);
});

test("HTTP errors expose only status and never log or read the server body", async () => {
  let reads = 0;
  const { api, calls } = await harness("synthetic-token", {
    fetch: async () => ({
      ok: false, status: 401, statusText: "synthetic-private-detail",
      text() { reads++; return "synthetic-token"; },
      json() { reads++; return { error: "synthetic-token" }; },
    }),
  });
  for (const method of ["post", "get", "put", "delete"]) {
    await assert.rejects(api[method]("/synthetic"), { message: "API Error: 401" });
  }
  assert.equal(reads, 0);
  assert.equal(calls.some(([name]) => name === "log"), false);
});

test("session, transport and response parsing exceptions are sanitized", async () => {
  const fail = async () => { throw new Error("Bearer synthetic-token"); };
  for (const overrides of [
    { getSession: fail },
    { fetch: fail },
    { fetch: async () => ({ ok: true, json: fail }) },
  ]) {
    const { api, calls } = await harness("synthetic-token", overrides);
    await assert.rejects(api.post("/synthetic"), {
      message: overrides.getSession ? "Unable to check authentication" : "Unable to complete API request",
    });
    assert.equal(calls.some(([name]) => name === "log"), false);
  }
});

test("POST timeout stays active until JSON consumption finishes", async () => {
  let fire;
  let delay;
  let cleared = 0;
  let requestSignal;
  const { api } = await harness("synthetic-token", {
    setTimeout(callback, ms) { fire = callback; delay = ms; return 0; },
    clearTimeout() { cleared++; fire = undefined; },
    fetch: async (_, { signal }) => ({
      ok: true,
      async json() {
        requestSignal = signal;
        fire();
        return new Promise(() => {});
      },
    }),
  });
  await assert.rejects(api.post("/synthetic"), { message: "Request timed out after 30 seconds" });
  assert.equal(delay, 30000);
  assert.equal(requestSignal.aborted, true);
  assert.equal(cleared, 1);
  assert.equal(fire, undefined);
});
