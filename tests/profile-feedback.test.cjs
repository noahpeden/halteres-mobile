const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const source = fs.readFileSync("app/(athlete)/profile.tsx", "utf8");
const js = ts.transpileModule(source, {
  compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX,
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
}).outputText;
const helper = { exports: {} };
vm.runInNewContext(ts.transpileModule(fs.readFileSync("lib/profileEdit.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, helper);
function load(path, deps = {}) {
  const box = { exports: {}, require: name => { if (!(name in deps)) throw new Error(`Unexpected import: ${name}`); return deps[name]; } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(path, `utf8`), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, box);
  return box.exports;
}
const units = load(`lib/measurements.ts`);
const draft = load(`lib/measurementDraft.ts`, { [`./measurements`]: units });
const profileDraft = load(`lib/profileMeasurementDraft.ts`, { [`./measurementDraft`]: draft });
const jsx = (type, props) => ({ type, props: props || {} });
function nodes(value) {
  if (Array.isArray(value)) return value.flatMap(nodes);
  if (!value || typeof value !== "object" || !value.props) return [];
  return [value, ...nodes(value.props.children)];
}
function harness() {
  const state = [];
  state[2] = false;
  state[5] = true;
  let index = 0,
    saving = false,
    result = { success: false };
  const calls = [];
  const react = {
    useState(initial) {
      const i = index++;
      if (!(i in state)) state[i] = initial;
      return [
        state[i],
        (v) => {
          state[i] = typeof v === "function" ? v(state[i]) : v;
        },
      ];
    },
    useContext: () => ({
      user: { id: "synthetic" },
      profile: { display_name: "Synthetic" },
      athleteMetrics: null,
    }),
    useEffect: () => {},
    useCallback: (fn) => fn,
  };
  const native = new Proxy(
    { StyleSheet: { create: (x) => x, hairlineWidth: 1 }, Modal: "Modal" },
    { get: (o, k) => (k in o ? o[k] : String(k)) },
  );
  const paper = new Proxy(
    {
      Button: "Button",
      IconButton: "IconButton",
      Avatar: { Text: "Avatar.Text" },
      List: { Item: "List.Item", Section: "List.Section" },
    },
    { get: (o, k) => (k in o ? o[k] : String(k)) },
  );
  const palette = new Proxy({}, { get: () => "#000" });
  const modules = {
    [`../../components/providers/UnitSystemProvider`]: { useUnitSystem: () => ({ system: `metric`, phase: `ready`, saving: false, setSystem: () => {}, reload: () => {} }) },
    [`../../lib/measurements`]: units,
    [`../../lib/profileMeasurementDraft`]: profileDraft,
    "@/lib/profileEdit": helper.exports,
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "Fragment" },
    react,
    "react-native": native,
    "react-native-paper": paper,
    "expo-router": { useRouter: () => ({}) },
    "@/hooks/useAthleteProfile": {
      useAthleteProfile: () => ({
        loading: saving,
        updateProfile: async (data) => {
          calls.push(data);
          return result;
        },
      }),
    },
    "@/lib/theme": {
      palette,
      SUPPORT_EMAIL: "support@example.invalid",
      SUPPORT_MAILTO: "mailto:support@example.invalid",
    },
    "@/lib/ai/aiConsent": {
      useAIConsentStore: () => ({}),
      ensureAIConsent: async () => false,
    },
  };
  const sandbox = {
    exports: {},
    require: (name) =>
      modules[name] || new Proxy({}, { get: (_, k) => String(k) }),
    console,
  };
  vm.runInNewContext(js, sandbox);
  return {
    render: () => {
      index = 0;
      return sandbox.exports.default();
    },
    setSaving: (x) => {
      saving = x;
    },
    setResult: (x) => {
      result = x;
    },
    calls,
  };
}
const modal = (tree) =>
  nodes(tree).find(
    (n) => n.type === "Modal" && n.props.presentationStyle === "pageSheet",
  );
const button = (tree, label) =>
  nodes(tree).find((n) => n.type === "Button" && n.props.children === label);
const message = (tree) =>
  nodes(tree).find(
    (n) =>
      n.props.children === "Could not confirm your changes. Please try again.",
  );
test("failed save keeps editor open, shows feedback, and successful retry closes it", async () => {
  const h = harness();
  let tree = h.render();
  nodes(tree).find((n) => n.type === "List.Item" && n.props.title === "Edit Profile").props.onPress();
  tree = h.render();
  nodes(tree).find((n) => n.type === "TextInput" && n.props.label === "Display Name").props.onChangeText("Updated");
  tree = h.render();
  assert.equal(modal(tree).props.visible, true);
  await button(tree, "Save Changes").props.onPress();
  tree = h.render();
  assert.equal(modal(tree).props.visible, true);
  assert.ok(message(tree));
  assert.equal(h.calls.length, 1);
  h.setResult({ success: true });
  await button(tree, "Save Changes").props.onPress();
  tree = h.render();
  assert.equal(modal(tree).props.visible, false);
  assert.equal(message(tree), undefined);
  assert.equal(h.calls.length, 2);
});
test("pending save disables controls and ignores request-close", () => {
  const h = harness();
  let tree = h.render();
  nodes(tree).find((n) => n.type === `List.Item` && n.props.title === `Edit Profile`).props.onPress();
  h.setSaving(true);
  tree = h.render();
  const m = modal(tree);
  const inputs = nodes(m).filter((n) => n.type === "TextInput");
  assert.equal(inputs.length, 7);
  assert.ok(inputs.every((n) => n.props.editable === false));
  assert.equal(button(tree, "Save Changes").props.disabled, true);
  assert.equal(button(tree, "Save Changes").props.loading, true);
  assert.equal(button(tree, "Cancel").props.disabled, true);
  assert.equal(
    nodes(m).find((n) => n.type === "IconButton").props.disabled,
    true,
  );
  m.props.onRequestClose();
  tree = h.render();
  assert.equal(modal(tree).props.visible, true);
  h.setSaving(false);
  tree = h.render();
  assert.ok(nodes(modal(tree)).filter((n) => n.type === "TextInput").every((n) => n.props.editable === true));
  modal(tree).props.onRequestClose();
  tree = h.render();
  assert.equal(modal(tree).props.visible, false);
});
test("unchanged profile closes without a request", async () => {
    const h = harness();
    let tree = h.render();
    nodes(tree).find((n) => n.type === "List.Item" && n.props.title === "Edit Profile").props.onPress();
    tree = h.render();
    await button(tree, "Save Changes").props.onPress();
    tree = h.render();
    assert.equal(h.calls.length, 0);
    assert.equal(modal(tree).props.visible, false);
    });
test("invalid metric keeps the draft open without a request", async () => {
    const h = harness();
    let tree = h.render();
    nodes(tree).find((n) => n.type === "List.Item" && n.props.title === "Edit Profile").props.onPress();
    tree = h.render();
    nodes(tree).find((n) => n.type === "TextInput" && n.props.label === "Squat 1RM (kg)").props.onChangeText("12abc");
    tree = h.render();
    await button(tree, "Save Changes").props.onPress();
    tree = h.render();
    assert.equal(h.calls.length, 0);
    assert.equal(modal(tree).props.visible, true);
    assert.ok(nodes(tree).some((n) => n.props.children === "Enter a positive number for Squat 1RM using a decimal point."));
});
test("busy save does not close or show a failure", async () => {
    const h = harness();
    h.setResult({ success: false, busy: true });
    let tree = h.render();
    nodes(tree).find((n) => n.type === "List.Item" && n.props.title === "Edit Profile").props.onPress();
    tree = h.render();
    nodes(tree).find((n) => n.type === "TextInput" && n.props.label === "Display Name").props.onChangeText("Updated");
    tree = h.render();
    await button(tree, "Save Changes").props.onPress();
    tree = h.render();
    assert.equal(h.calls.length, 1);
    assert.equal(modal(tree).props.visible, true);
    assert.equal(message(tree), undefined);
});
