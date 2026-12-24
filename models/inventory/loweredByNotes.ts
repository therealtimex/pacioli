/**
 * Issue 343: where the debit notes of a receipt took their units' VAT or
 * discount from. A supplier's new bill for those units puts it back there: by
 * today's stock history it could be another account, as goods were used or
 * sold since. Read-only.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { PostedNotes, postedAt } from './receiptBilling';
import { receiptDiscountParts } from './receiptDiscount';
import { unitsGone } from './receiptUnits';
import type { IssuedAmount, IssuedTo, UnitsGone } from './receiptUnits';
import { valuedEntries } from './valuation';

const type = ModelNameEnum.PurchaseInvoice;
const round = (n: number) => Math.round(n * 1e6) / 1e6;
type Units = IssuedTo & { units: number };

/**
 * `gone`, with only the units that the notes took off: those on each account,
 * less what later bills put back, and no more used in production than were
 * when the last note posted. Null when the receipt has no note.
 */
export async function loweredByNotes(
  fyo: Fyo,
  receipt: string,
  items: string[],
  gone: UnitsGone,
  except?: string,
  notesRead = new PostedNotes(fyo)
): Promise<UnitsGone | null> {
  const standing = { submitted: true, cancelled: false };
  const bills = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name', 'returnAgainst'],
      filters: { backReference: receipt, ...standing },
    })) as { name: string; returnAgainst: string | null }[]
  )
    .filter((b) => !b.returnAgainst && b.name !== except)
    .map((b) => b.name);
  if (!bills.length) return null;
  const notes = (
    (await fyo.db.getAllRaw(type, {
      fields: ['name'],
      filters: { returnAgainst: ['in', bills], ...standing },
    })) as { name: string }[]
  ).map((n) => n.name);
  if (!notes.length) return null;
  const times = await postedAt(fyo, [...bills, ...notes]);
  const at = (name: string) => times.get(name) ?? '';
  const first = notes.map(at).sort()[0];
  const last = notes.map(at).sort()[notes.length - 1];

  const issued = new Map<string, Units[]>();
  const add = (key: string, x: IssuedAmount, units: number) => {
    const list = issued.get(key) ?? [];
    issued.set(key, list);
    const same = list.find(
      (y) =>
        y.account === x.account &&
        y.costCenter === x.costCenter &&
        y.project === x.project
    );
    if (same) same.units = round(same.units + units);
    else {
      const { account, costCenter, project } = x;
      list.push({ account, costCenter, project, units });
    }
  };
  const read = async (name: string) =>
    (await fyo.doc.getDoc(type, name)) as Invoice;
  const keyOf = (doc: Invoice, index: number) => {
    const l = doc.items?.[index];
    return `${String(l?.item ?? '')}\u0000${(l?.batch as string) || ''}`;
  };
  for (const name of notes) {
    const note = await read(name);
    for (const p of await notesRead.parts(note))
      for (const x of p.issued ?? [])
        if (!p.extra.isZero())
          add(
            keyOf(note, p.index),
            x,
            (p.rated * x.amount.float) / p.extra.float
          );
  }
  for (const name of bills.filter((b) => at(b) > first)) {
    const bill = await read(name);
    for (const p of await receiptDiscountParts(bill))
      for (const x of p.issued ?? [])
        if (!p.discount.isZero())
          add(
            keyOf(bill, p.index),
            x,
            (-p.units * x.amount.float) / p.discount.float
          );
  }
  for (const list of issued.values())
    for (const x of list) x.units = Math.max(0, x.units);

  const made: UnitsGone['made'] = new Map();
  if ([...gone.made.values()].some((l) => l.length)) {
    const then = await unitsGone(fyo, receipt, items, undefined, async (its) =>
      (
        await valuedEntries(fyo, '9999-12-31', its)
      ).filter((e) => e.created < last)
    );
    for (const [key, list] of gone.made) {
      let most = (then.made.get(key) ?? []).reduce((a, x) => a + x.units, 0);
      made.set(
        key,
        list.map((x) => {
          const units = Math.min(x.units, most);
          most = round(most - units);
          return { ...x, units };
        })
      );
    }
  }
  return { ...gone, issued, made };
}

/** `gone` without the units in `lowered`: those that left since the notes. */
export function goneSince(gone: UnitsGone, lowered: UnitsGone): UnitsGone {
  const issued: UnitsGone['issued'] = new Map();
  for (const [key, list] of gone.issued)
    issued.set(
      key,
      list.map((x) => {
        const before = lowered.issued
          .get(key)
          ?.find(
            (y) =>
              y.account === x.account &&
              y.costCenter === x.costCenter &&
              y.project === x.project
          );
        const units = Math.max(0, round(x.units - (before?.units ?? 0)));
        return { ...x, units };
      })
    );
  const made: UnitsGone['made'] = new Map();
  for (const [key, list] of gone.made)
    made.set(
      key,
      list.map((x, i) => ({
        ...x,
        units: round(x.units - (lowered.made.get(key)?.[i]?.units ?? 0)),
      }))
    );
  return { ...gone, issued, made };
}
