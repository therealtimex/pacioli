/**
 * Issue 378 (part C): what one request read, kept for the rest of it.
 *
 * Asking for, approving and posting 100 foreign entries built each entry
 * several times, and each time read every ledger row of its account: 1,100
 * reads of 10,000 rows. `inOneRequest` runs a request (an agent's tool call,
 * an approver's decision); within it `keptInRequest` gives what an earlier
 * read of the same key gave, while nothing has been written since.
 *
 * - **A write ends what was kept:** `DatabaseHandler.writes` counts every
 *   insert, update (a cancel's `reverted`), delete, `deleteAll` and rollback,
 *   at its start and at its end (issue 371). A read that names its tables
 *   ends only with a write to one of them, or a rollback (`writesTo`).
 * - **Nothing outlives the request**, and outside one nothing is kept: the
 *   count doesn't see another process or a write past `fyo.db`, so a request
 *   is as long as a read may be trusted. Requests of one company run one at a
 *   time (`serialized`); requests of another company have another fyo.
 * - **Nothing is kept while a write is under way** (the count is odd then).
 * - **A read that fails isn't kept:** the next one tries again.
 *
 * It is the same short life as `models/inventory/readOnce.ts`, keyed by a
 * string instead of a document, for reads that aren't of one document.
 */
import type { Fyo } from 'fyo';

interface Request {
  /** Requests running: one can call another. */
  running: number;
  kept: Map<string, { stamp: number; reading: Promise<unknown> }>;
}

const requests = new WeakMap<Fyo, Request>();

export async function inOneRequest<T>(
  fyo: Fyo,
  run: () => Promise<T>
): Promise<T> {
  const own = requests.get(fyo) ?? { running: 0, kept: new Map() };
  requests.set(fyo, own);
  own.running++;
  try {
    return await run();
  } finally {
    own.running--;
    if (!own.running) requests.delete(fyo);
  }
}

/**
 * `read`, once per `key` in one request while nothing is written: to the
 * `tables` it reads, if it names them, else to any table.
 */
export function keptInRequest<T>(
  fyo: Fyo,
  key: string,
  read: () => Promise<T>,
  tables?: readonly string[]
): Promise<T> {
  const own = requests.get(fyo);
  // An odd count is a write under way: what is read now may miss it. Two
  // writes at once can leave it even, but their ends raise it again, so what
  // was read in between is not served after them.
  if (!own || fyo.db.writes % 2) return read();
  const stamp = tables
    ? tables.reduce((n, table) => n + fyo.db.writesTo(table), 0)
    : fyo.db.writes;
  const known = own.kept.get(key);
  if (known && known.stamp === stamp) return known.reading as Promise<T>;
  const reading = read();
  own.kept.set(key, { stamp, reading });
  reading.catch(() => {
    if (own.kept.get(key)?.reading === reading) own.kept.delete(key);
  });
  return reading;
}

/** Whether a request is open for `fyo`. */
export function inRequest(fyo: Fyo): boolean {
  return requests.has(fyo);
}
