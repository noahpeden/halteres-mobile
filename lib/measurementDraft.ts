import {
  fromMetric,
  toMetric,
  type MeasurementKind,
  type UnitSystem,
} from "./measurements";
export type MeasurementDraft = {
  kind: MeasurementKind;
  system: UnitSystem;
  text: string;
  canonical: number | null;
  valid: boolean;
};
function plainDecimal(value: number): string {
  const s = String(value);
  if (!/[eE]/.test(s)) return s;
  const [mantissa, exp] = s.split(/[eE]/);
  const [whole, fraction = ""] = mantissa.split(".");
  const digits = whole + fraction;
  const point = whole.length + Number(exp);
  if (point <= 0) return "0." + "0".repeat(-point) + digits;
  if (point >= digits.length) return digits + "0".repeat(point - digits.length);
  return digits.slice(0, point) + "." + digits.slice(point);
}
function renderValue(
  value: number | null,
  kind: MeasurementKind,
  system: UnitSystem,
): string | null {
  if (value === null) return "";
  if (!Number.isFinite(value) || value <= 0) return null;
  const displayed = fromMetric(value, kind, system);
  if (!Number.isFinite(displayed) || displayed <= 0) return null;
  const formatted =
    displayed < 0.01
      ? Number(displayed.toPrecision(4))
      : Number(displayed.toFixed(2));
  return plainDecimal(formatted);
}
export function makeMeasurementDraft(
  value: number | null,
  kind: MeasurementKind,
  system: UnitSystem,
): MeasurementDraft {
  const rendered = renderValue(value, kind, system);
  return {
    kind,
    system,
    text: rendered ?? "",
    canonical: value,
    valid: rendered !== null,
  };
}
export function editMeasurementDraft(
  draft: MeasurementDraft,
  text: string,
): MeasurementDraft {
  if (draft.valid && text === draft.text) return draft;
  if (text === "") return { ...draft, text, canonical: null, valid: true };
  const validNumber = /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text);
  const value = validNumber ? Number(text) : NaN;
  const canonical = toMetric(value, draft.kind, draft.system);
  const valid =
    Number.isFinite(value) &&
    value > 0 &&
    Number.isFinite(canonical) &&
    canonical > 0;
  return { ...draft, text, canonical: valid ? canonical : null, valid };
}
export function switchMeasurementDraft(
  draft: MeasurementDraft,
  system: UnitSystem,
): MeasurementDraft {
  if (!draft.valid || draft.system === system) return draft;
  const rendered = renderValue(draft.canonical, draft.kind, system);
  if (rendered === null) return draft;
  return { ...draft, system, text: rendered };
}
