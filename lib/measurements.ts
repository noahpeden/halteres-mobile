// Canonical values remain kilograms, centimetres and metres.
// Imperial display/input values are pounds, inches and feet respectively.
export type UnitSystem = "metric" | "imperial";
export type MeasurementKind = "weight" | "height" | "distance";

const metricPerImperial: Record<MeasurementKind, number> = {
  weight: 0.45359237,
  height: 2.54,
  distance: 0.3048,
};

const labels: Record<UnitSystem, Record<MeasurementKind, string>> = {
  metric: { weight: "kg", height: "cm", distance: "m" },
  imperial: { weight: "lb", height: "in", distance: "ft" },
};

export function measurementLabel(kind: MeasurementKind, system: UnitSystem): string {
  return labels[system][kind];
}

export function fromMetric(value: number, kind: MeasurementKind, system: UnitSystem): number {
  return system === "metric" ? value : value / metricPerImperial[kind];
}

export function toMetric(value: number, kind: MeasurementKind, system: UnitSystem): number {
  return system === "metric" ? value : value * metricPerImperial[kind];
}
