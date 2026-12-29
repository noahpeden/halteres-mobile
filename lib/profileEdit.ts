const NUMERIC_FIELDS = ["squat_1rm", "deadlift_1rm", "bench_1rm", "weight_kg", "height_cm"] as const;
const TEXT_FIELDS = ["display_name", "mile_time"] as const;
type NumericField = (typeof NUMERIC_FIELDS)[number];
type TextField = (typeof TEXT_FIELDS)[number];
export type ProfileEdit = Record<NumericField | TextField, string>;
export type ProfileEditUpdate = Partial<Record<NumericField, number> & Record<TextField, string>>;
export type ProfileEditResult =
  | { ok: true; update: ProfileEditUpdate }
  | { ok: false; field: NumericField | TextField; reason: "blank" | "number" };

export function prepareProfileEdit(original: ProfileEdit, current: ProfileEdit): ProfileEditResult {
  const update: ProfileEditUpdate = {};
  for (const field of TEXT_FIELDS) {
    if (current[field] === original[field]) continue;
    if (!current[field].trim()) return { ok: false, field, reason: "blank" };
    update[field] = current[field];
  }
  for (const field of NUMERIC_FIELDS) {
    if (current[field] === original[field]) continue;
    const text = current[field].trim();
    if (!text) return { ok: false, field, reason: "blank" };
    if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return { ok: false, field, reason: "number" };
    const value = Number(text);
    if (!Number.isFinite(value) || value <= 0) return { ok: false, field, reason: "number" };
    update[field] = value;
  }
  return { ok: true, update };
}
