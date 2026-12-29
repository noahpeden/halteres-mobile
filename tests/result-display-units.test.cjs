const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
function load(path, deps = {}) {
	const js = ts.transpileModule(fs.readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
	const m = { exports: {} };
	new Function("exports", "require", "module", js)(m.exports, name => { if (!(name in deps)) throw Error(name); return deps[name]; }, m);
	return m.exports;
}
const measurements = load("lib/measurements.ts");
const { formatWeightForSystem } = load("lib/resultWeightDisplay.ts", { "./measurements": measurements });
function expression(path, subject) {
	const source = ts.createSourceFile(path, fs.readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
	const found = [];
	function visit(node) {
		if (ts.isJsxExpression(node) && node.expression && (node.expression.getText(source) === subject + ".displayValue" || node.expression.getText(source).startsWith(subject + ".result_type ==="))) found.push(node.expression.getText(source));
		ts.forEachChild(node, visit);
	}
	visit(source);
	assert.equal(found.length, 1, path);
	return new Function(subject, "displayUnits", "formatWeightForSystem", `return (${found[0]});`);
}
const screens = [["home", "app/(athlete)/home.tsx", "result"], ["history", "app/(athlete)/history.tsx", "result"], ["workout", "app/(athlete)/workout/[id].tsx", "userResult"]];
for (const [name, path, subject] of screens) {
	test(name + " result label expression follows units", () => {
		const selected = process.env.BEFORE_DIR ? `${process.env.BEFORE_DIR}/${name}.before.tsx` : path;
		const render = expression(selected, subject);
		const weight = { result_type: "weight", weight_kg: 100, displayValue: "100 kg" };
		assert.equal(render(weight, "metric", formatWeightForSystem), "100 kg");
		assert.equal(render(weight, "imperial", formatWeightForSystem), "220.46 lb");
		assert.equal(render(weight, "metric", formatWeightForSystem), "100 kg");
		assert.equal(render({ result_type: "reps", weight_kg: 100, displayValue: "12" }, "imperial", formatWeightForSystem), "12");
	});
}
test("weight fallback and small values", () => {
	assert.equal(formatWeightForSystem(0, "imperial", "0 kg"), "0 lb");
	assert.ok(parseFloat(formatWeightForSystem(0.001, "imperial", "0.001 kg")) > 0);
	for (const value of [null, NaN, Infinity, "100"]) assert.equal(formatWeightForSystem(value, "imperial", "fallback"), "fallback");
	assert.equal(formatWeightForSystem(100, null, "100 kg"), "100 kg");
});
