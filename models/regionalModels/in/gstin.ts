/**
 * Pacioli (#24): GSTIN (GST identification number) checks, India.
 *
 * 15 characters: the state code (2 digits, one of `codeStateMap`), the PAN
 * (5 letters, 4 digits, a letter), the entity number (1–9, A–Z), a letter
 * or digit (by default "Z"), and a check character: the mod-36 check of the
 * first 14 (each character's value 0–35, times 1 and 2 alternately, the
 * quotient and remainder by 36 added; the check is what brings the sum to a
 * multiple of 36).
 */
import { codeStateMap } from 'regional/in';

const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const SHAPE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z][0-9A-Z][0-9A-Z]$/;

/** The check character of a GSTIN's first 14 characters. */
export function gstinCheckCharacter(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const product = CHARS.indexOf(first14[i]) * ((i % 2) + 1);
    sum += Math.floor(product / 36) + (product % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
}

/** Why `gstin` is not a valid GSTIN, or null when it is. */
export function gstinProblem(gstin: string): string | null {
  const g = gstin.trim().toUpperCase();
  if (!SHAPE.test(g)) {
    return `"${gstin}" is not a GSTIN: 15 characters, the state code, the PAN (AAAAA9999A), the entity number, a letter or digit and the check character`;
  }
  if (!(g.slice(0, 2) in codeStateMap)) {
    return `"${gstin}" starts with ${g.slice(0, 2)}, which is no state code`;
  }
  const check = gstinCheckCharacter(g.slice(0, 14));
  if (g[14] !== check) {
    return `"${gstin}" has the check character ${g[14]}; it should be ${check}`;
  }
  return null;
}
