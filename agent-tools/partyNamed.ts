/** Whose name a bank line gives: one for suggest_matches and issue 310. */
import type { Fyo } from 'fyo';
import { nameKey } from './imports/paymentApps';

/**
 * The Party whose name is `counterparty`, case, accents and punctuation
 * ignored (nameKey). #92 N3: first only the parties whose name contains the
 * counterparty's longest word (SQL LIKE, so case-blind for ASCII); every
 * party is read only when that finds none, so a name that differs by an
 * accent ("José" for "Jose") still matches.
 */
export async function partyNamed(
  fyo: Fyo,
  counterparty: string
): Promise<string | null> {
  const key = nameKey(counterparty);
  if (!key) return null;
  const word = key.split(' ').reduce((a, b) => (b.length > a.length ? b : a));
  const named = (rows: { name: string }[]) =>
    rows.find((p) => nameKey(p.name) === key)?.name ?? null;
  const near = (await fyo.db.getAllRaw('Party', {
    fields: ['name'],
    filters: { name: ['like', `%${word}%`] },
  })) as { name: string }[];
  return (
    named(near) ??
    named(
      (await fyo.db.getAllRaw('Party', { fields: ['name'] })) as {
        name: string;
      }[]
    )
  );
}
