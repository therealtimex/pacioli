/**
 * Pacioli #104 P3a (core-dev; team/core-dev/plan-104.md §P3a, the contract
 * agreed with agent-dev 12-11): a homeowners' association's units and their
 * owners, as P3b's assessment drafts (models/hoa/split.ts) and P5's homes
 * test read them.
 *
 * - `activeUnitsOn(fyo, date)`: every unit not disabled, in plain
 *   code-unit name order (a < b, not localeCompare), with its share as a
 *   4-decimal string (null when it has none) and its owner on the date
 *   (null when it has none yet).
 * - `unitOwnerOn(fyo, unit, date)`: the owners row with the latest
 *   `fromDate` on or before the date; null before the first.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';

export interface ActiveUnit {
  name: string;
  /** Percent of interest, 4 decimals ("2.5000"); null when none. */
  share: string | null;
  owner: string | null;
}

export interface UnitOwnerRow {
  party: string;
  fromDate: string;
}

const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * A calendar date as stored or as a document holds it, as YYYY-MM-DD, in
 * any time zone (utils/dates storedCalendarDate); '' when empty.
 */
export function isoDay(v: unknown): string {
  return storedCalendarDate(v as Date | string | null | undefined) ?? '';
}

/** A share as stored (a number) → its 4-decimal string; null when empty. */
export function shareString(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n.toFixed(4) : null;
}

/**
 * Every unit's owner rows, oldest first. core r140 (#104 follow-up): a
 * withdrawn row stays in the history and is left out here, unless asked.
 */
async function ownerRows(
  fyo: Fyo,
  withdrawn = false
): Promise<Map<string, UnitOwnerRow[]>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.PropertyUnitOwner, {
    fields: ['parent', 'party', 'fromDate', 'withdrawn'],
  })) as {
    parent: string;
    party: string;
    fromDate: unknown;
    withdrawn: unknown;
  }[];
  const out = new Map<string, UnitOwnerRow[]>();
  for (const r of rows) {
    if (Boolean(r.withdrawn) !== withdrawn) continue;
    const list = out.get(r.parent) ?? [];
    list.push({ party: r.party, fromDate: isoDay(r.fromDate) });
    out.set(r.parent, list);
  }
  for (const list of out.values())
    list.sort((a, b) => byCodeUnit(a.fromDate, b.fromDate));
  return out;
}

/** The owner on `date` from a unit's rows (oldest first). */
export function ownerOn(rows: UnitOwnerRow[], date: string): string | null {
  let owner: string | null = null;
  for (const r of rows) if (r.fromDate <= date) owner = r.party;
  return owner;
}

export async function unitOwnerOn(
  fyo: Fyo,
  unit: string,
  date: string
): Promise<string | null> {
  return ownerOn((await ownerRows(fyo)).get(unit) ?? [], isoDay(date));
}

export async function unitOwners(
  fyo: Fyo,
  unit: string
): Promise<UnitOwnerRow[]> {
  return (await ownerRows(fyo)).get(unit) ?? [];
}

/** core r140: a unit's withdrawn owner rows, oldest first. */
export async function withdrawnUnitOwners(
  fyo: Fyo,
  unit: string
): Promise<UnitOwnerRow[]> {
  return (await ownerRows(fyo, true)).get(unit) ?? [];
}

export async function activeUnitsOn(
  fyo: Fyo,
  date: string
): Promise<ActiveUnit[]> {
  const units = (await fyo.db.getAllRaw(ModelNameEnum.PropertyUnit, {
    fields: ['name', 'share', 'disabled'],
  })) as { name: string; share: unknown; disabled: unknown }[];
  const owners = await ownerRows(fyo);
  const day = isoDay(date);
  return units
    .filter((u) => !u.disabled)
    .map((u) => ({
      name: u.name,
      share: shareString(u.share),
      owner: ownerOn(owners.get(u.name) ?? [], day),
    }))
    .sort((a, b) => byCodeUnit(a.name, b.name));
}
