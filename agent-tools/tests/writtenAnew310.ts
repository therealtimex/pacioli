import type { Fyo } from 'fyo';

/**
 * Issue 310: which tables `run` had written anew. That nothing can be read in
 * them then is the matter of testTableAnew310; that a row was moved before is
 * rare, so the bytes alone don't show that an act forgot it.
 */
export async function writtenAnew(
  fyo: Fyo,
  run: () => Promise<unknown>
): Promise<string[]> {
  const { db } = fyo;
  const all: string[] = [];
  const real = db.writeAnew.bind(db);
  db.writeAnew = async (tables) => {
    all.push(...tables);
    await real(tables);
  };
  try {
    await run();
  } finally {
    db.writeAnew = real;
  }
  return all.sort();
}
