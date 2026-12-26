/**
 * Issue 376: what a copy leaves when it is made the books.
 *
 * E-invoices would then go out by themselves: for what was posted while it was
 * a copy, and a second time for what was on its way when the copy was made. So
 * both are held, e-invoicing goes off, and the owner releases each one by the
 * retry, or doesn't.
 *
 * What was posted as a copy is in the record of the act. The sweep (issues.ts)
 * holds an invoice named there, whenever e-invoicing is turned on.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import type { CopyMark } from '../companyCopy';
import { einvoiceSettings } from './request';
import { holdIssue, listIssues } from './issues';

/** Final for Pacioli: nothing more goes out or is asked. */
const ENDED = ['issued', 'refused', 'held'];

const onItsWay = async (fyo: Fyo) =>
  (await listIssues(fyo, {})).filter((r) => !ENDED.includes(r.status));

/** Changed since it was marked: more than was posted then, never less. */
async function invoicesSince(fyo: Fyo, at: string): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name'],
    filters: { submitted: true, modified: ['>=', at] },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  return rows.map((r) => r.name);
}

export interface CopyLeaves {
  /** Documents with ledger entries made while it was a copy. */
  posted: number;
  /** The latest date among them, YYYY-MM-DD. */
  lastDate: string | null;
  /** E-invoice records that were on their way. */
  onTheirWay: number;
  einvoicing: boolean;
}

/** What the owner reads before deciding. */
export async function whatCopyLeaves(
  fyo: Fyo,
  mark: Pick<CopyMark, 'at'>
): Promise<CopyLeaves> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceType', 'referenceName', 'date'],
    filters: { created: ['>=', mark.at] },
  })) as { referenceType: string; referenceName: string; date: unknown }[];
  const dates = rows
    .map((r) =>
      r.date instanceof Date
        ? r.date.toISOString().slice(0, 10)
        : String(r.date).slice(0, 10)
    )
    .sort();
  return {
    posted: new Set(rows.map((r) => `${r.referenceType}\0${r.referenceName}`))
      .size,
    lastDate: dates[dates.length - 1] ?? null,
    onTheirWay: (await onItsWay(fyo)).length,
    einvoicing: (await einvoiceSettings(fyo)) !== null,
  };
}

/** Holds them and turns e-invoicing off; what it answers is recorded. */
export async function releaseCopy(
  fyo: Fyo,
  mark: CopyMark
): Promise<CopyLeaves & { held: string[] }> {
  const leaves = await whatCopyLeaves(fyo, mark);
  for (const r of await onItsWay(fyo)) await holdIssue(fyo, r);
  const held = await invoicesSince(fyo, mark.at);
  if (leaves.einvoicing) {
    await fyo.db.update(ModelNameEnum.AccountingSettings, {
      // Off; a setting's value can't be stored as null.
      einvoiceProvider: '',
    });
    await fyo.singles.AccountingSettings?.set('einvoiceProvider', null);
  }
  return { ...leaves, held };
}
