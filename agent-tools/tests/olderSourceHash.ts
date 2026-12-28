import { createHash } from 'crypto';
import type { Fyo } from 'fyo';
import { isPesa } from 'fyo/utils';
import { canonical } from '../store';

const SAVE_TIMES = ['created', 'createdBy', 'modified', 'modifiedBy'];

/**
 * The rows hash as versions up to v0.4.77 stored it with a batch: every
 * column, also the empty ones. `missing` are columns that version didn't have.
 */
export async function olderSourceHash(
  fyo: Fyo,
  schemaName: string,
  name: string,
  missing: string[] = []
): Promise<string> {
  const plain = (value: unknown): unknown => {
    if (isPesa(value)) return value.store;
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map(plain);
    if (value && typeof value === 'object')
      return Object.fromEntries(
        Object.entries(value)
          .filter(([k]) => ![...SAVE_TIMES, ...missing].includes(k))
          .map(([k, v]) => [k, plain(v)])
      );
    return value ?? null;
  };
  const rows = plain(await fyo.db.get(schemaName, name));
  return createHash('sha256')
    .update(canonical({ schemaName, rows }))
    .digest('hex');
}
