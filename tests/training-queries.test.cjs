const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { PostgrestClient } = require("@supabase/postgrest-js");
const ts = require("typescript");

function queryCallback(filename, name) {
  const source = ts.createSourceFile(filename, readFileSync(filename, "utf8"), ts.ScriptTarget.Latest, true);
  function find(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) {
      return node.initializer.arguments[0];
    }
    if (ts.isPropertyAssignment(node) && node.name.getText(source) === name) {
      return node.initializer;
    }
    return ts.forEachChild(node, find);
  }
  const callback = find(source);
  assert.ok(ts.isArrowFunction(callback));
  return ts.transpile("globalThis.query = " + callback.getText(source), { target: ts.ScriptTarget.ES2022 });
}

const today = queryCallback("app/(athlete)/home.tsx", "fetchData");
const programs = queryCallback("hooks/usePrograms.ts", "queryFn");
const cycle = queryCallback("hooks/useCycleReview.ts", "queryFn");

function load(filename, mocks = {}) {
  const exports = {};
  const js = ts.transpileModule(readFileSync(filename, "utf8"), {
    fileName: filename,
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;
  runInNewContext(js, { exports, require: name => mocks[name] ?? {} });
  return exports;
}

const { shiftDay, trainingWeek } = load("lib/trainingCalendar.ts");
class Clock extends Date {
  constructor(...args) {
    super(...(args.length ? args : ["2026-12-29T12:00:00Z"]));
  }
}

function fixture() {
  const user = { id: "athlete" };
  const rows = {
    entities: [{ id: "entity" }],
    programs: [{ id: "program", name: "Strength", duration_weeks: 4 }],
    program_workouts: [{ id: "session", program_id: "program", scheduled_date: "2026-12-28T00:00:00+00:00" }],
    workout_results: [{ workout_id: "session", workout: { title: "Squat" } }],
    personal_records: [],
  };
  const requests = [];
  const faults = {};
  const counts = { workout_results: 3, personal_records: 1 };
  const supabase = new PostgrestClient("https://example.invalid", {
    async fetch(url, options) {
      const { pathname, searchParams } = new URL(url);
      const table = pathname.slice(1);
      const head = options.method === "HEAD";
      const stage = head ? table + " count"
        : table === "workout_results" && searchParams.has("workout_id") ? "logged"
        : table;
      requests.push({
        stage, table, filters: searchParams, method: options.method,
        prefer: new Headers(options.headers).get("prefer"),
      });
      if (faults[stage]) {
        return new Response(head ? null : JSON.stringify({ code: "42501", message: "denied" }), {
          status: 403, headers: { "Content-Type": "application/json" },
        });
      }
      if (["programs", "program_workouts"].includes(table) && searchParams.has("deleted_at")) {
        return Response.json({ code: "42703", message: table + ".deleted_at does not exist" }, { status: 400 });
      }
      if (head) {
        const count = counts[table];
        return new Response(null, {
          headers: count == null ? {} : { "Content-Range": "*/" + count },
        });
      }
      return Response.json(rows[table]);
    },
  });
  supabase.auth = { getUser: async () => ({ data: { user } }) };
  const state = {};
  const context = {
    supabase, user, account: user, userId: user.id, programId: "program", loadGeneration: { current: 0 },
    Date: Clock, weekStart: trainingWeek("2027-01-03")[0], shiftDay, localDay: () => "2026-12-29",
    formatResult: () => "", reviewCycle: (workouts, results) => ({ workouts, results }),
  };
  for (const key of ["LoadFailed", "Loading", "Refreshing", "HasProgram", "WeeklyWorkouts", "RecentResults", "Stats"]) {
    context["set" + key] = value => { state[key] = value; };
  }
  async function run(callback) {
    runInNewContext(callback, context);
    const result = await context.query();
    for (const { table, filters } of requests) {
      if (table === "entities" || table === "workout_results") {
        assert.equal(filters.get("user_id"), "eq.athlete");
        assert.equal(filters.get("deleted_at"), "is.null");
      }
      if (table === "personal_records") assert.equal(filters.get("user_id"), "eq.athlete");
      if (table === "programs") assert.equal(filters.get("entity_id"), "in.(entity)");
      if (table === "program_workouts") {
        assert.equal(filters.get("program_id"), callback === cycle ? "eq.program" : "in.(program)");
        assert.equal(filters.get("or"), "(is_reference.is.null,is_reference.eq.false)");
      }
    }
    return result;
  }
  return { run, rows, state, requests, faults, counts, supabase };
}

test("Today loads an existing program, scheduled workout and logged result", async () => {
  const { run, state, requests, rows } = fixture();
  rows.program_workouts.push({
    id: "sunday", program_id: "program", scheduled_date: "2027-01-03T23:59:59.999Z",
  });
  await run(today);
  assert.equal(state.LoadFailed, false);
  assert.equal(state.HasProgram, true);
  assert.equal(state.WeeklyWorkouts[0].programName, "Strength");
  assert.equal(state.WeeklyWorkouts[0].hasLogged, true);
  assert.equal(state.WeeklyWorkouts[1].hasLogged, false);
  assert.equal(state.RecentResults[0].workout.title, "Squat");
  assert.equal(state.Stats.workoutsThisWeek, 3);
  assert.equal(state.Stats.prsThisMonth, 1);
  assert.deepEqual(requests.map(r => r.stage), [
    "entities", "programs", "program_workouts", "logged", "workout_results",
    "workout_results count", "personal_records count",
  ]);
  const [, , workout, logged, recent, logs, prs] = requests;
  assert.equal(workout.filters.get("order"), "scheduled_date.asc");
  assert.equal(logged.filters.get("workout_id"), "in.(session,sunday)");
  assert.equal(logged.filters.get("select"), "workout_id");
  assert.match(recent.filters.get("select"), /workout:program_workouts\(title\)/);
  assert.equal(recent.filters.get("order"), "created_at.desc");
  assert.equal(recent.filters.get("limit"), "5");
  for (const request of [logs, prs]) {
    assert.equal(request.method, "HEAD");
    assert.equal(request.prefer, "count=exact");
  }
  const weekAgo = new Clock();
  weekAgo.setDate(weekAgo.getDate() - 7);
  const monthAgo = new Clock();
  monthAgo.setMonth(monthAgo.getMonth() - 1);
  assert.equal(logs.filters.get("created_at"), "gte." + weekAgo.toISOString());
  assert.equal(prs.filters.get("achieved_at"), "gte." + monthAgo.toISOString());
  assert.deepEqual(workout.filters.getAll("scheduled_date"), ["gte.2026-12-28", "lt.2027-01-04"]);
});

test("Today skips program and workout queries without active entities", async () => {
  const { run, rows, state, requests } = fixture();
  rows.entities = [];
  await run(today);
  assert.equal(state.LoadFailed, false);
  assert.equal(state.HasProgram, false);
  assert.equal(requests.some(({ table }) => table === "programs" || table === "program_workouts"), false);
});

test("No active entities is a successful empty Programs list", async () => {
  const { rows, requests, run } = fixture();
  rows.entities = [];
  assert.equal((await run(programs)).length, 0);
  assert.deepEqual(requests.map(r => r.table), ["entities"]);
});

test("Programs lists programs for the signed-in athlete's active entities", async () => {
  const { run, requests } = fixture();
  assert.equal((await run(programs))[0].id, "program");
  assert.deepEqual(requests.map(r => r.table), ["entities", "programs"]);
  assert.equal(requests[1].filters.get("order"), "created_at.desc");
});

test("Cycle review scopes workouts and active results to the requested program", async () => {
  const { run, requests } = fixture();
  const review = await run(cycle);
  assert.equal(review.workouts[0].id, "session");
  assert.equal(review.results[0].workout_id, "session");
  const [sessions, scores] = requests;
  assert.deepEqual(sessions.filters.getAll("scheduled_date"), ["lte.2026-12-29T23:59:59.999Z"]);
  assert.match(scores.filters.get("select"), /workout:program_workouts!inner\(program_id\)/);
  assert.equal(scores.filters.get("workout.program_id"), "eq.program");
  assert.equal(scores.filters.get("order"), "created_at.desc");
});

for (const stage of [
  "entities", "programs", "program_workouts", "logged", "workout_results",
  "workout_results count", "personal_records count",
]) {
  test("Today fails safely and recovers after denied " + stage, async () => {
    const { run, state, faults } = fixture();
    faults[stage] = true;
    await run(today);
    assert.equal(state.LoadFailed, true);
    assert.equal(state.Refreshing, false);
    assert.equal(state.Loading, false);
    for (const key of ["HasProgram", "WeeklyWorkouts", "RecentResults", "Stats"]) {
      assert.equal(state[key], undefined);
    }
    delete faults[stage];
    const retry = run(today);
    assert.equal(state.LoadFailed, true);
    await retry;
    assert.equal(state.LoadFailed, false);
    assert.equal(state.WeeklyWorkouts[0].hasLogged, true);
    assert.equal(state.Stats.workoutsThisWeek, 3);
  });
}

test("Today distinguishes missing counts from confirmed zero and empty results", async () => {
  const { run, state, counts, rows } = fixture();
  rows.workout_results = [];
  for (const table of Object.keys(counts)) {
    counts[table] = null;
    await run(today);
    assert.equal(state.LoadFailed, true);
    assert.equal(state.Stats, undefined);
    counts[table] = "*";
    await run(today);
    assert.equal(state.LoadFailed, true);
    counts[table] = 0;
  }
  await run(today);
  assert.equal(state.LoadFailed, false);
  assert.equal(state.Stats.workoutsThisWeek, 0);
  assert.equal(state.Stats.prsThisMonth, 0);
  assert.equal(state.WeeklyWorkouts[0].hasLogged, false);
  assert.equal(state.RecentResults.length, 0);
});

test("Programs and cycle review propagate denied reads", async () => {
  for (const [callback, stages] of [
    [programs, ["entities", "programs"]],
    [cycle, ["program_workouts", "workout_results"]],
  ]) {
    for (const stage of stages) {
      const { run, faults } = fixture();
      faults[stage] = true;
      await assert.rejects(run(callback), { code: "42501" });
    }
  }
});

// Execute screen branches with inert JSX and local hook state. No native modules load.
function screen(filename, dependencies) {
  const slots = [];
  let cursor, elements, focus;
  function jsx(type, props) {
    elements.push(props);
    return { type, props };
  }
  const { default: Screen } = load("app/(athlete)/" + filename, {
    "react/jsx-runtime": { jsx, jsxs: jsx },
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
        return [slots[index], value => { slots[index] = value; }];
      },
      useContext: () => ({ user: { id: "athlete" } }),
      useCallback: callback => callback,
      useRef: value => ({ current: value }),
    },
    "expo-router": { useRouter: () => ({}), useFocusEffect: effect => { focus = effect; } },
    "react-native": { StyleSheet: { create: styles => styles } },
    "@/lib/theme": { palette: {} },
    "@/lib/trainingCalendar": { trainingWeek, shiftDay, localDay: () => "2026-12-28" },
    "@/components/providers/UnitSystemProvider": { useUnitSystem: () => ({}) },
    ...dependencies,
  });
  return {
    focus: () => focus(),
    render() {
      cursor = 0;
      elements = [];
      const root = Screen();
      if (typeof root.type === "function") root.type();
      return {
        labels: elements.map(p => p.label ?? p.children).filter(v => typeof v === "string"),
        button: label => elements.find(p => p.label === label),
        refresh: elements.find(p => p.onRefresh)?.onRefresh,
      };
    },
  };
}

test("Today hides a previous snapshot on failed refresh until retry succeeds", async () => {
  const { supabase, faults } = fixture();
  const home = screen("home.tsx", { "@/lib/supabase/client": { supabase } });
  home.render();
  home.focus();
  await new Promise(resolve => setImmediate(resolve));
  const loaded = home.render();
  assert.ok(loaded.button("View result"));
  faults.logged = true;
  await loaded.refresh();
  const failed = home.render();
  assert.deepEqual(failed.labels, [
    "Couldn’t load training", "Try again to check your schedule and logged results.", "Try again",
  ]);
  delete faults.logged;
  const retry = failed.button("Try again").onPress();
  assert.equal(home.render().button("Try again").loading, true);
  await retry;
  assert.ok(home.render().button("View result"));
});

test("Programs offers retry on failure and the first-cycle prompt only after empty success", async () => {
  let attempts = 0;
  const query = {
    isError: true,
    refetch: async () => {
      attempts++;
      query.isError = false;
      query.data = [];
    },
  };
  const list = screen("programs.tsx", { "@/hooks/usePrograms": { usePrograms: () => query } });
  for (const data of [undefined, [], [{ id: "cached" }]]) {
    query.data = data;
    assert.deepEqual(list.render().labels, ["Couldn’t load programs", "Try again"]);
  }
  await list.render().button("Try again").onPress();
  assert.equal(attempts, 1);
  assert.ok(list.render().labels.includes("Your first cycle"));
});

test("Programs refuses to cache another account's rows", async () => {
  const f = fixture();
  f.supabase.auth.getUser = async () => ({ data: { user: { id: "someone-else" } } });
  await assert.rejects(f.run(programs), /Account changed/);
  assert.equal(f.requests.length, 0);
});
