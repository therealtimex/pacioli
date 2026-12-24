/**
 * Issue 293, part 2: the answers in force about posted purchase bills
 * (PurchasePaymentAnswer): the due date by contract, per bill, and how a
 * payment was made, per bill and payment. The latest row of each key counts,
 * and only for the very documents it was given for: one cancelled, deleted
 * and entered again under its name is another (`postedMoments`).
 */
import type { Fyo } from 'fyo';
import {
  PURCHASE_PAYMENT_ANSWER,
  PurchaseAnswer,
} from 'models/regionalModels/vn/PurchasePaymentAnswer';
import { ModelNameEnum } from 'models/types';
import { dateToISO } from './money';

type Raw = Record<string, unknown>;
const str = (v: unknown) => String(v ?? '');

export interface InForce {
  answer: PurchaseAnswer;
  /** With `agreed`. */
  dueDate: string | null;
  /** The day a payment counts from, where it isn't the payment's own. */
  day: string | null;
  papers: string | null;
  by: string;
  kind: 'human' | 'delegate';
  at: string | null;
}
export interface BillAnswers {
  dueDate?: InForce;
  /** By `documentKey`. */
  payments: Map<string, InForce>;
}

export const documentKey = (d: { schemaName: string; name: string }) =>
  `${d.schemaName}:${d.name}`;

/**
 * When each of these documents posted: the `created` of its first ledger
 * row. A cancel keeps it; one entered again under a name has a later one.
 */
export async function postedMoments(
  fyo: Fyo,
  documents: { schemaName: string; name: string }[]
): Promise<Map<string, string>> {
  const names = new Map<string, Set<string>>();
  for (const d of documents)
    names.set(
      d.schemaName,
      (names.get(d.schemaName) ?? new Set<string>()).add(d.name)
    );
  const moments = new Map<string, string>();
  for (const [schemaName, of] of names) {
    const all = [...of];
    for (let i = 0; i < all.length; i += 500)
      for (const r of (await fyo.db.getAllRaw(
        ModelNameEnum.AccountingLedgerEntry,
        {
          fields: ['referenceName', 'created'],
          filters: {
            referenceType: schemaName,
            referenceName: ['in', all.slice(i, i + 500)],
          },
        }
      )) as Raw[]) {
        const key = documentKey({ schemaName, name: str(r.referenceName) });
        const at = str(r.created);
        const first = moments.get(key);
        if (at && (!first || at < first)) moments.set(key, at);
      }
  }
  return moments;
}

/** The number of an answer: `PINV-1001-0002` is the bill's second. */
const numberOf = (name: unknown) => Number(str(name).split('-').pop());

/**
 * The answers in force by bill; `invoice` for one bill only. Each only for
 * the very documents it was given for. A cancel keeps their moment, so the
 * caller keeps to the posted ones, as the lists do.
 */
export async function purchaseAnswers(
  fyo: Fyo,
  invoice?: string
): Promise<Map<string, BillAnswers>> {
  const out = new Map<string, BillAnswers>();
  if (!fyo.schemaMap[PURCHASE_PAYMENT_ANSWER]) return out;
  const rows = (await fyo.db.getAllRaw(PURCHASE_PAYMENT_ANSWER, {
    fields: [
      'name',
      'invoice',
      'invoicePosted',
      'about',
      'answer',
      'dueDate',
      'day',
      'referenceType',
      'referenceName',
      'referencePosted',
      'papers',
      'approverId',
      'approverKind',
      'created',
    ],
    ...(invoice ? { filters: { invoice } } : {}),
  })) as Raw[];
  if (!rows.length) return out;
  rows.sort((a, b) => numberOf(a.name) - numberOf(b.name));
  const latest = new Map<string, Raw>();
  const paid = (r: Raw) => ({
    schemaName: str(r.referenceType),
    name: str(r.referenceName),
  });
  for (const r of rows)
    latest.set(
      [
        str(r.invoice),
        str(r.about),
        ...(r.about === 'payment' ? [documentKey(paid(r))] : []),
      ].join('\n'),
      r
    );
  const kept = [...latest.values()].filter((r) => r.answer !== 'undone');
  const bill = (r: Raw) => ({
    schemaName: ModelNameEnum.PurchaseInvoice as string,
    name: str(r.invoice),
  });
  const moments = await postedMoments(
    fyo,
    kept.flatMap((r) => [bill(r), ...(r.about === 'payment' ? [paid(r)] : [])])
  );
  for (const r of kept) {
    if (moments.get(documentKey(bill(r))) !== str(r.invoicePosted)) continue;
    const payment = r.about === 'payment' ? documentKey(paid(r)) : null;
    if (payment && moments.get(payment) !== str(r.referencePosted)) continue;
    const of: BillAnswers = out.get(str(r.invoice)) ?? { payments: new Map() };
    out.set(str(r.invoice), of);
    const inForce: InForce = {
      answer: r.answer as PurchaseAnswer,
      dueDate: r.dueDate ? dateToISO(r.dueDate) : null,
      day: r.day ? dateToISO(r.day) : null,
      papers: str(r.papers) || null,
      by: str(r.approverId),
      kind: r.approverKind === 'delegate' ? 'delegate' : 'human',
      at: r.created ? new Date(r.created as string).toISOString() : null,
    };
    if (payment) of.payments.set(payment, inForce);
    else of.dueDate = inForce;
  }
  return out;
}

/**
 * Whether a bill may be due on another day than the one it has. A date taken
 * back counts too: it costs one more reading, never a wrong list.
 */
export async function anyAgreedDueDate(fyo: Fyo): Promise<boolean> {
  if (!fyo.schemaMap[PURCHASE_PAYMENT_ANSWER]) return false;
  const rows = await fyo.db.getAllRaw(PURCHASE_PAYMENT_ANSWER, {
    fields: ['name'],
    filters: { answer: 'agreed' },
    limit: 1,
  });
  return rows.length > 0;
}
