/**
 * Pacioli (#20): where each batch and serial number is, as core reads for
 * the agent tools and views, from the stock ledger (its stored values,
 * models/inventory/valuation.ts) as at a calendar date.
 *
 * - batchWhere: a batch's quantity and value per location, and its
 *   movements (date, document, location, quantity).
 * - serialWhere: the location a serial number is at by the ledger (where
 *   its entries net to 1), its stored status, whether the two agree
 *   (Active ⇔ in stock), and its movements.
 * - batchesOf / serialsOf: every batch or serial number of an item, with
 *   where it is.
 */
import { companyTodaySync } from 'models/companyTimeZone';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { toCalendarDate } from 'utils/dates';
import { ValuedEntry, valuedEntries } from './valuation';

export interface Movement {
  date: string;
  referenceType: string;
  referenceName: string;
  location: string;
  quantity: number;
  value: Money;
}

const movement = (e: ValuedEntry): Movement => ({
  date: e.date,
  referenceType: e.referenceType,
  referenceName: e.referenceName,
  location: e.location,
  quantity: e.quantity,
  value: e.value,
});

export interface BatchWhere {
  batch: string;
  item: string | null;
  expiryDate: string | null;
  manufactureDate: string | null;
  asOf: string;
  locations: { location: string; quantity: number; value: Money }[];
  quantity: number;
  value: Money;
  movements: Movement[];
}

export async function batchWhere(
  fyo: Fyo,
  input: { batch: string; asOf?: string }
): Promise<BatchWhere | null> {
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.Batch, {
      fields: ['name', 'item', 'expiryDate', 'manufactureDate'],
      filters: { name: input.batch },
    })) as Record<string, unknown>[]
  )[0];
  if (!row) {
    return null;
  }
  const asOf = input.asOf ?? '9999-12-31';
  const entries = (await valuedEntries(fyo, asOf)).filter(
    (e) => e.batch === input.batch
  );
  const byLocation = new Map<string, { quantity: number; value: Money }>();
  for (const e of entries) {
    const l = byLocation.get(e.location) ?? {
      quantity: 0,
      value: fyo.pesa(0),
    };
    l.quantity += e.quantity;
    l.value = l.value.add(e.value);
    byLocation.set(e.location, l);
  }
  const locations = [...byLocation.entries()]
    .filter(([, l]) => l.quantity !== 0 || !l.value.isZero())
    .map(([location, l]) => ({ location, ...l }))
    .sort((a, b) => (a.location < b.location ? -1 : 1));
  return {
    batch: input.batch,
    item: (row.item as string) ?? null,
    expiryDate: row.expiryDate
      ? toCalendarDate(row.expiryDate as string) ?? null
      : null,
    manufactureDate: row.manufactureDate
      ? toCalendarDate(row.manufactureDate as string) ?? null
      : null,
    asOf: input.asOf ?? companyTodaySync(fyo),
    locations,
    quantity: locations.reduce((a, l) => a + l.quantity, 0),
    value: locations.reduce((a, l) => a.add(l.value), fyo.pesa(0)),
    movements: entries.map(movement),
  };
}

export interface SerialWhere {
  serialNumber: string;
  item: string | null;
  /** The stored status (Active, Delivered, Inactive). */
  status: string | null;
  /** Where the ledger has it: the location its entries net to 1, or null. */
  location: string | null;
  inStock: boolean;
  /** Active ⇔ in stock (a mismatch means the status and ledger disagree). */
  consistent: boolean;
  asOf: string;
  movements: Movement[];
}

export async function serialWhere(
  fyo: Fyo,
  input: { serialNumber: string; asOf?: string }
): Promise<SerialWhere | null> {
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.SerialNumber, {
      fields: ['name', 'item', 'status'],
      filters: { name: input.serialNumber },
    })) as Record<string, unknown>[]
  )[0];
  if (!row) {
    return null;
  }
  const asOf = input.asOf ?? '9999-12-31';
  const entries = (await valuedEntries(fyo, asOf)).filter(
    (e) => e.serialNumber === input.serialNumber
  );
  const net = new Map<string, number>();
  for (const e of entries) {
    net.set(e.location, (net.get(e.location) ?? 0) + e.quantity);
  }
  const location = [...net.entries()].find(([, q]) => q > 0)?.[0] ?? null;
  const status = (row.status as string) ?? null;
  const inStock = location !== null;
  return {
    serialNumber: input.serialNumber,
    item: (row.item as string) ?? null,
    status,
    location,
    inStock,
    // The status is the latest; compare it with the ledger only as at now.
    consistent: input.asOf ? true : (status === 'Active') === inStock,
    asOf: input.asOf ?? companyTodaySync(fyo),
    movements: entries.map(movement),
  };
}

/** Every batch of an item, with where it is. */
export async function batchesOf(
  fyo: Fyo,
  input: { item: string; asOf?: string }
): Promise<BatchWhere[]> {
  const names = (
    (await fyo.db.getAllRaw(ModelNameEnum.Batch, {
      fields: ['name'],
      filters: { item: input.item },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  const out: BatchWhere[] = [];
  for (const batch of names) {
    const w = await batchWhere(fyo, { batch, asOf: input.asOf });
    if (w) out.push(w);
  }
  return out;
}

/** Every serial number of an item, with where it is. */
export async function serialsOf(
  fyo: Fyo,
  input: { item: string; asOf?: string }
): Promise<SerialWhere[]> {
  const names = (
    (await fyo.db.getAllRaw(ModelNameEnum.SerialNumber, {
      fields: ['name'],
      filters: { item: input.item },
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
  const out: SerialWhere[] = [];
  for (const serialNumber of names) {
    const w = await serialWhere(fyo, { serialNumber, asOf: input.asOf });
    if (w) out.push(w);
  }
  return out;
}
