import type { BatterHandedness, PitchLength } from "../types/cricket";

export const PITCH_LENGTHS: readonly PitchLength[] = ["FT", "Y", "F", "G", "SG", "S"];
export const HANDEDNESS: readonly BatterHandedness[] = ["RHB", "LHB"];

export function formatOvers(legalBalls: number): string {
  const safe = Number.isFinite(legalBalls) ? Math.max(0, Math.trunc(legalBalls)) : 0;
  return `${Math.floor(safe / 6)}.${safe % 6}`;
}

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function strikeRate(runs: number, balls: number): number {
  return balls === 0 ? 0 : round2((runs / balls) * 100);
}

export function economy(runs: number, legalBalls: number): number {
  return legalBalls === 0 ? 0 : round2(runs / (legalBalls / 6));
}

export function runRate(runs: number, legalBalls: number): number {
  return economy(runs, legalBalls);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function seededUnit(seed: string): number {
  return hashString(seed) / 4294967295;
}

export function seededPick<T>(seed: string, values: readonly T[]): T {
  const index = Math.floor(seededUnit(seed) * values.length) % values.length;
  return values[index]!;
}

export function emptyExtras() {
  return { wides: 0, noBalls: 0, byes: 0, legByes: 0, penalties: 0, total: 0 };
}
