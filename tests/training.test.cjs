const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const ts = require("typescript");
function loadModule(filename, mocks = {}) {
  const source = readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const exports = {};
  new Function("exports", "require", compiled.outputText)(
    exports,
    (name) => mocks[name],
  );
  return exports;
}
const { localDay, trainingWeek, shiftDay } = loadModule(
  "lib/trainingCalendar.ts",
);
const { reviewCycle } = loadModule("lib/cycleReview.ts");
test("Local training days stay on the athlete's calendar across DST and new year", () => {
  process.env.TZ = "America/Detroit";
  assert.equal(localDay(new Date("2026-12-25T02:15:00Z")), "2026-12-24");
  assert.equal(trainingWeek("2027-01-03")[0], "2026-12-28");
  assert.equal(shiftDay("2026-03-02", 84), "2026-05-25");
  assert.equal(shiftDay("2026-10-26", 7), "2026-11-02");
});
test("Review restricts results to this cycle and counts each session once", () => {
  const workouts = [{ id: "a", title: "Squat" }];
  const score = {
    workout_id: "a",
    result_type: "weight",
    weight_kg: 75,
    created_at: "2026-12-10",
  };
  assert.equal(reviewCycle(workouts, []), null);
  const review = reviewCycle(workouts, [
    { ...score, created_at: "2026-12-15", weight_kg: 80, is_pr: true },
    score,
    { ...score, workout_id: "b", weight_kg: 100 },
  ]);
  assert.equal(review.summary, "1 of 1 sessions logged · 1 PRs");
  assert.match(review.reference, /80 kg/);
  assert.doesNotMatch(review.reference, /75 kg|100 kg/);
});
test("Reviews limit AI context to twelve recent results without free text notes", () => {
  const workouts = Array.from({ length: 14 }, (_, index) => ({
    id: String(index),
    title: "Run",
  }));
  const review = reviewCycle(
    workouts,
    workouts.map(({ id }) => ({
      workout_id: id,
      result_type: "time",
      time_seconds: 300,
      notes: "private",
      created_at: "2026-12-12",
    })),
  );
  assert.equal(review.reference.match(/300 seconds/g).length, 12);
  assert.doesNotMatch(review.reference, /private/);
});
function createConsentFixture() {
  const consent = loadModule("lib/ai/aiConsent.ts", { zustand: require("zustand") });
  const state = consent.useAIConsentStore.getState;
  state().setAccount("first");
  return { ...consent, state };
}

test("AI sharing requires consent per account and ends on sign-out", async () => {
  const { state, ensureAIConsent, hasAIConsent, AIConsentDeclinedError } = createConsentFixture();
  assert.equal(hasAIConsent("first"), false);
  const denied = ensureAIConsent("first");
  state().respond(false, state().promptId);
  await assert.rejects(denied, AIConsentDeclinedError);
  const allowed = ensureAIConsent("first");
  state().respond(true, state().promptId);
  await allowed;
  assert.equal(hasAIConsent("first"), true);
  assert.equal(hasAIConsent("second"), false);
  await assert.rejects(ensureAIConsent("second"), AIConsentDeclinedError);
  state().setAccount("first");
  assert.equal(hasAIConsent("first"), true);
  state().setAccount(undefined);
  assert.equal(hasAIConsent("first"), false);
  await assert.rejects(ensureAIConsent(), AIConsentDeclinedError);
  state().setAccount("first");
  assert.equal(hasAIConsent("first"), false);
});

test("Revoking or switching accounts dismisses the old prompt and ignores late replies", async () => {
  for (const change of ["revoke", "switch"]) {
    const { state, ensureAIConsent, hasAIConsent, AIConsentDeclinedError } = createConsentFixture();
    const pending = ensureAIConsent("first");
    const oldPromptId = state().promptId;
    if (change === "revoke") state().revoke();
    else state().setAccount("second");
    await assert.rejects(pending, AIConsentDeclinedError);
    assert.equal(state().promptVisible, false);
    const freshRequest = ensureAIConsent();
    state().respond(true, oldPromptId);
    assert.equal(hasAIConsent(), false);
    assert.equal(state().promptVisible, true);
    state().respond(false, state().promptId);
    await assert.rejects(freshRequest, AIConsentDeclinedError);
  }
});

test("Simultaneous AI requests share one prompt, and revocation blocks subsequent requests", async () => {
  const { state, ensureAIConsent, hasAIConsent } = createConsentFixture();
  const first = ensureAIConsent();
  const promptId = state().promptId;
  const second = ensureAIConsent();
  assert.equal(state().promptId, promptId);
  state().respond(true, promptId);
  await Promise.all([first, second]);
  assert.equal(hasAIConsent(), true);
  state().revoke();
  assert.equal(hasAIConsent(), false);
});
