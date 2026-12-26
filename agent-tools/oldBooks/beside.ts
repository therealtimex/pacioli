/**
 * Issue 309: one figure of the old books beside Pacioli's, account by
 * account, when the two charts don't divide an account alike. It is used for
 * the opening, debit, credit and closing in the same way.
 */
import { Units, ZERO } from '../decimal';
import type { OldFile } from './file';

/** An account in Pacioli, with all below it. Debit positive. */
export interface Balance {
  code: string;
  name: string;
  parent: string | null;
  net: Units;
}
export interface Line {
  code: string;
  name: string;
  /** Null: this side doesn't have the account. */
  old: Units | null;
  pacioli: Units | null;
  /** Pacioli less old, and its two parts. */
  by: Units;
  rounding: Units;
  /** What the old software rounded, where that is shown (./oldRounding.ts). */
  oldRounding?: Units;
  rest: Units;
  /** The nearest account above it that agrees as a whole. */
  within: string | null;
}

export const isMemo = (code: string) => code.startsWith('0');

export function beside({
  file,
  old,
  imported,
  pacioli,
}: {
  file: OldFile;
  /** By account of the old books: as they are, and as the import posts them. */
  old: Map<string, Units>;
  imported: Map<string, Units>;
  pacioli: Balance[];
}) {
  const names = new Map(file.rows.map((r) => [r.code, r.name]));
  const here = new Map(pacioli.map((b) => [b.code, b]));
  const parentOf = (code: string) =>
    here.get(code)?.parent ?? file.hierarchy.parentOf.get(code) ?? null;
  /** From the nearest up, each once. */
  const above = (code: string) => {
    const out: string[] = [];
    for (let p = parentOf(code); p && !out.includes(p); p = parentOf(p))
      out.push(p);
    return out;
  };
  // An account that the old books don't divide: all that is below it here.
  const own = new Map<string, Units>();
  for (const code of old.keys()) own.set(code, here.get(code)?.net ?? ZERO);
  for (const code of old.keys()) {
    const over = above(code).find((p) => old.has(p));
    if (over) own.set(over, own.get(over)! - (here.get(code)?.net ?? ZERO));
  }
  const agrees = (code: string) => {
    const under = [...old.keys()].filter((c) =>
      [c, ...above(c)].includes(code)
    );
    const sum = under.reduce((n, c) => n + (imported.get(c) ?? ZERO), ZERO);
    return here.has(code) && here.get(code)!.net === sum;
  };
  // Without what is below it: an account can have got sub-accounts later.
  const alone = new Map(pacioli.map((b) => [b.code, b.net]));
  for (const b of pacioli)
    if (b.parent && alone.has(b.parent))
      alone.set(b.parent, alone.get(b.parent)! - b.net);
  /** Accounts with an amount that the old books have nowhere. */
  const only = pacioli
    .filter(
      (b) =>
        !isMemo(b.code) &&
        alone.get(b.code) !== ZERO &&
        ![b.code, ...above(b.code)].some((c) => old.has(c)) &&
        // Only the old books divide it: the accounts below it say so.
        !agrees(b.code)
    )
    .map((b) => b.code);

  const line = (code: string): Line => {
    const was = old.get(code) ?? ZERO;
    const now = own.get(code) ?? alone.get(code) ?? ZERO;
    const rounding = (imported.get(code) ?? ZERO) - was;
    return {
      code,
      name: here.get(code)?.name ?? names.get(code) ?? '',
      old: old.has(code) ? was : null,
      pacioli: here.has(code) ? now : null,
      by: now - was,
      rounding,
      rest: now - was - rounding,
      within: above(code).find(agrees) ?? null,
    };
  };
  return { own, only, above, agrees, line, codes: [...old.keys(), ...only] };
}
