/**
 * The order in which rows of one autoincrement table were saved. Not by
 * `created`: that is the computer's clock, which can go back, and then the
 * last choice wouldn't be the one that counts.
 */
export const byRowNumber = (
  a: Record<string, unknown>,
  b: Record<string, unknown>
): number => Number(a.name) - Number(b.name);
