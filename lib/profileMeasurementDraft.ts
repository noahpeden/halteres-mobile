import { editMeasurementDraft, makeMeasurementDraft, switchMeasurementDraft, type MeasurementDraft } from "./measurementDraft";
import type { MeasurementKind, UnitSystem } from "./measurements";
import type { ProfileEdit } from "./profileEdit";

export const PROFILE_MEASUREMENT_FIELDS = ["squat_1rm", "deadlift_1rm", "bench_1rm", "weight_kg", "height_cm"] as const;
export type ProfileMeasurementField = (typeof PROFILE_MEASUREMENT_FIELDS)[number];
type Entry = { baseline: MeasurementDraft; current: MeasurementDraft; dirty: boolean };
export type ProfileMeasurementDrafts = Record<ProfileMeasurementField, Entry>;

function kindFor(field: ProfileMeasurementField): MeasurementKind {
    return field === "height_cm" ? "height" : "weight";
}
export function makeProfileMeasurementDrafts(original: ProfileEdit, system: UnitSystem): ProfileMeasurementDrafts | null {
    const entries = {} as ProfileMeasurementDrafts;
    for (const field of PROFILE_MEASUREMENT_FIELDS) {
        const raw = original[field].trim();
        const value = raw === "" ? null : Number(raw);
        if (value !== null && (!Number.isFinite(value) || value <= 0)) return null;
        const baseline = makeMeasurementDraft(value, kindFor(field), system);
        if (!baseline.valid) return null;
        entries[field] = { baseline, current: baseline, dirty: false };
    }
    return entries;
}
export function editProfileMeasurementDraft(drafts: ProfileMeasurementDrafts, field: ProfileMeasurementField, text: string): ProfileMeasurementDrafts {
    const entry = drafts[field];
    const dirty = text !== entry.baseline.text;
    return { ...drafts, [field]: { ...entry, current: dirty ? editMeasurementDraft(entry.current, text) : entry.baseline, dirty } };
}
export function switchProfileMeasurementDrafts(drafts: ProfileMeasurementDrafts, system: UnitSystem): ProfileMeasurementDrafts | null {
    const result = {} as ProfileMeasurementDrafts;
    for (const field of PROFILE_MEASUREMENT_FIELDS) {
        const entry = drafts[field];
        const baseline = switchMeasurementDraft(entry.baseline, system);
        const current = switchMeasurementDraft(entry.current, system);
        if (baseline.system !== system || current.system !== system) return null;
        result[field] = { baseline, current, dirty: entry.dirty };
    }
    return result;
}

export type ProfileMeasurementResult = { ok: true; update: Partial<Record<ProfileMeasurementField, number>> } | { ok: false; field: ProfileMeasurementField; reason: "blank" | "number" };

export function prepareProfileMeasurementDrafts(drafts: ProfileMeasurementDrafts): ProfileMeasurementResult {
    const update: Partial<Record<ProfileMeasurementField, number>> = {};
    for (const field of PROFILE_MEASUREMENT_FIELDS) {
        const { current, dirty } = drafts[field];
        if (!dirty) continue;
        if (!current.valid || current.canonical === null) return { ok: false, field, reason: current.text.trim() === "" ? "blank" : "number" };
        update[field] = current.canonical;
    }
    return { ok: true, update };
}