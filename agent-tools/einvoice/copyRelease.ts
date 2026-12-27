/**
 * Issue 376: what a copy leaves when it is made the books.
 *
 * E-invoices would then go out by themselves: for what was posted while it was
 * a copy, and a second time for what was on its way when the copy was made. So
 * both are held, e-invoicing goes off, and the owner releases each one by the
 * retry, or doesn't.
 *
 * A file without a mark that is made the books where a copy was is an older
 * file of the books, or another one: what is on its way in it may have been
 * sent since. It is held as well, and nothing was posted as a copy.
 *
 * What was posted as a copy is in the record of the act. The sweep (issues.ts)
 * holds an invoice named there, whenever e-invoicing is turned on.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { CopyMark, postedBetween } from '../companyCopy';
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
  /** Documents posted or cancelled while it was a copy. */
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
  mark: Pick<CopyMark, 'at'> | null
): Promise<CopyLeaves> {
  const documents = mark ? await postedBetween(fyo, { from: mark.at }) : [];
  const dates = documents.map((d) => d.date).sort();
  return {
    posted: documents.length,
    lastDate: dates[dates.length - 1] || null,
    onTheirWay: (await onItsWay(fyo)).length,
    einvoicing: (await einvoiceSettings(fyo)) !== null,
  };
}

/** Holds them and turns e-invoicing off; what it answers is recorded. */
export async function releaseCopy(
  fyo: Fyo,
  mark: CopyMark | null
): Promise<CopyLeaves & { held: string[] }> {
  const leaves = await whatCopyLeaves(fyo, mark);
  for (const r of await onItsWay(fyo)) await holdIssue(fyo, r);
  const held = mark ? await invoicesSince(fyo, mark.at) : [];
  if (leaves.einvoicing) {
    await fyo.db.update(ModelNameEnum.AccountingSettings, {
      // Off; a setting's value can't be stored as null.
      einvoiceProvider: '',
    });
    await fyo.singles.AccountingSettings?.set('einvoiceProvider', null);
  }
  return { ...leaves, held };
}
