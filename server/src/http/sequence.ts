import { HttpError } from "./errors.js";

export const maximumSequence = 2_147_483_647;

export function parseSince(value: unknown): number {
  if (value === undefined) {
    return 0;
  }

  if (typeof value !== "string" || !/^(0|[1-9]\d*)$/.test(value)) {
    throw new HttpError(400, "since must be a non-negative integer.");
  }

  const sequence = Number(value);
  if (!Number.isSafeInteger(sequence) || sequence > maximumSequence) {
    throw new HttpError(400, "since is outside the supported sequence range.");
  }

  return sequence;
}
