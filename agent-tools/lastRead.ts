/**
 * Issue 303: a company's file is read only by code that has its write queue,
 * since anybody else could see what is only tried or half posted. But who may
 * come in, a company's name, or whether it is a copy is asked for beside the
 * queue, and must not wait for a large batch. Such code gets what was last
 * read: at the opening, and at the end of each act that wrote something, from
 * the file and after its commit. So during an act it is the answer from before.
 */
import type { Fyo } from 'fyo';
import { CompanyContext, openCompanyOf, runInCompany } from './companyContext';
import { hasWriteQueue, serialized } from './writeQueue';

interface Kept {
  read: () => Promise<unknown>;
  value: unknown;
  /** What was written until it was read. */
  stamp: number;
  /** Only writes to these change it; none named: any write. */
  tables: string[];
}
const kept = new WeakMap<Fyo, Map<string, Kept>>();
let isKept = false;
/** A server does; a command or a spec without one reads the file each time. */
export function keepLastRead(): void {
  isKept = true;
}

/**
 * The company that `fyo` is, when this code may not read its file now; what it
 * gets can be old, so nothing may be written because of it.
 */
export function besideTheQueue(fyo: Fyo): CompanyContext | null {
  const company = isKept ? openCompanyOf(fyo) : undefined;
  return company && !hasWriteQueue(company.id) ? company : null;
}

const stampOf = (fyo: Fyo, tables: string[]) =>
  tables.length
    ? tables.reduce((n, table) => n + fyo.db.writesTo(table), 0)
    : fyo.db.writes;

/**
 * `read` now, for code that has the queue; else what it gave last. Only if
 * there is nothing yet does it wait for the queue, each for itself: one that
 * has the queue must never wait for one that is in line for it.
 */
export async function lastRead<T>(
  fyo: Fyo,
  key: string,
  read: () => Promise<T>,
  tables: string[] = []
): Promise<T> {
  if (!besideTheQueue(fyo)) return await read();
  const all = kept.get(fyo) ?? new Map<string, Kept>();
  kept.set(fyo, all);
  const last = all.get(key);
  if (last) return last.value as T;
  return await withTheQueue(fyo, async () => {
    const stamp = stampOf(fyo, tables);
    const value = await read();
    all.set(key, { read, value, stamp, tables });
    return value;
  });
}

/** `run` now, for code that has the queue; else as soon as it has it. */
export async function withTheQueue<T>(
  fyo: Fyo,
  run: () => Promise<T>
): Promise<T> {
  const company = besideTheQueue(fyo);
  return company
    ? await runInCompany(company, () => serialized(run))
    : await run();
}

/** At the end of an act, while it still has the queue. */
export async function readAgain(company: CompanyContext): Promise<void> {
  const fyo = company.fyo();
  const its = fyo && kept.get(fyo);
  if (!fyo || !its || !fyo.db.isConnected) return;
  for (const [key, last] of its) {
    const stamp = stampOf(fyo, last.tables);
    if (stamp === last.stamp) continue;
    try {
      its.set(key, { ...last, value: await last.read(), stamp });
    } catch (error) {
      // The last answer stays, and is read again after the next act: with none,
      // whoever asks beside the queue would have to wait for it.
      // eslint-disable-next-line no-console
      console.error(
        `[pacioli] ${company.id}: "${key}" could not be read again: ${
          (error as Error).message
        }`
      );
    }
  }
}
