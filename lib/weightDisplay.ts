import { fromMetric, type UnitSystem } from './measurements';

// Return the existing label for unknown units or values rather than inventing a conversion.
export function formatWeightDisplay(value: unknown, fallback: string, system: UnitSystem | null): string {
  if (system !== 'imperial' || typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const pounds = fromMetric(value, 'weight', 'imperial');
  if (!Number.isFinite(pounds)) return fallback;
  const displayed = Math.abs(pounds) < 0.01 ? pounds : Number(pounds.toFixed(2));
  return `${displayed} lb`;
}

