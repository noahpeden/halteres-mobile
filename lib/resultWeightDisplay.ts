import { fromMetric, type UnitSystem } from "./measurements";

export function formatWeightForSystem(value: unknown, system: UnitSystem | null, fallback: string): string {
  if (system !== "imperial" || typeof value !== "number" || !Number.isFinite(value)) return fallback;
  const pounds = fromMetric(value, "weight", "imperial");
  if (!Number.isFinite(pounds)) return fallback;
  const displayed = Math.abs(pounds) < 0.01 ? pounds : Number(pounds.toFixed(2));
  return `${displayed} lb`;
}
