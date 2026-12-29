/**
 * What each document on 33311 pays of whose VAT (Vietnam, §4.4 and issue 390):
 * one reading for the tax calendar and for the VAT return, so that the two
 * can't differ on whether a month is paid (issue 403). Never imported from
 * vn.ts, which reads the return.
 */
import type { Fyo } from 'fyo';
import type { TaxPart } from '../../contractorTaxPaid';
import { Units, ZERO } from '../../decimal';
import { LedgerDoc, netCredit, payPartWith } from './common';

type Paid = { pay: Units; correction: Units };

export interface VatEntry {
  doc: LedgerDoc;
  /** It names a foreign contractor, by its lines or its links. */
  fct: boolean;
  /** VAT put on 33311; below zero: taken off. */
  net: Units;
  /** Taken off for the company's own VAT, and for contractors'. */
  own: Paid;
  theirs: Paid;
  /** Set off against input VAT in the entry. */
  offset: Units;
  /** All of it that isn't a payment, whosever VAT it is. */
  correction: Units;
  /** What a correction was debited against. */
  why: string;
}

/** Of what an entry pays, a part: its payment first. */
const split = (p: Paid, part: Units): Paid => {
  const pay = part < p.pay ? part : p.pay;
  return { pay, correction: part - pay };
};
const rest = (p: Paid, part: Paid): Paid => ({
  pay: p.pay - part.pay,
  correction: p.correction - part.correction,
});
const NONE: Paid = { pay: ZERO, correction: ZERO };

export async function vatEntriesOf(
  docs: LedgerDoc[],
  by: {
    out: string[];
    inputs: string[];
    /** The parts that count otherwise than their entry says (issue 390). */
    parts: { own: TaxPart[]; theirs: TaxPart[] };
    isFct: (doc: LedgerDoc) => Promise<boolean>;
    /** Held tax: never a payment. */
    isHeld: (doc: LedgerDoc) => Promise<boolean>;
    payPart: ReturnType<typeof payPartWith>;
  }
): Promise<VatEntry[]> {
  const partOf = (parts: TaxPart[], doc: LedgerDoc) =>
    parts.find((x) => x.name === doc.name)?.amount ?? ZERO;
  const entries: VatEntry[] = [];
  for (const doc of docs) {
    const net = netCredit(doc, by.out);
    const fct = await by.isFct(doc);
    if (net >= ZERO) {
      // A contractor's: withheld. The company's own is in its return.
      if (fct && net > ZERO)
        entries.push({
          doc,
          fct,
          net,
          own: NONE,
          theirs: NONE,
          offset: ZERO,
          correction: ZERO,
          why: '',
        });
      continue;
    }
    // Inside a return, or held tax: never a payment (§4.4).
    if (
      !fct &&
      (['SalesInvoice', 'PurchaseInvoice', 'Payment'].includes(
        doc.schemaName
      ) ||
        (await by.isHeld(doc)))
    )
      continue;
    const p = by.payPart(doc, by.out, fct ? null : by.inputs);
    // An offset alone: inside [40].
    if (!fct && p.pay === ZERO && p.correction === ZERO) continue;
    const other = split(p, partOf(fct ? by.parts.own : by.parts.theirs, doc));
    entries.push({
      doc,
      fct,
      net,
      own: fct ? other : rest(p, other),
      theirs: fct ? rest(p, other) : other,
      offset: fct ? ZERO : p.offset,
      correction: p.correction,
      why: `debited against ${p.mixed.join(', ') || 'other accounts'}`,
    });
  }
  return entries;
}

/** A journal entry's held-tax lines on `accounts` (issue 229): not payments. */
export async function heldTaxLines(fyo: Fyo, name: string, accounts: string[]) {
  const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['account', 'heldTaxOf'],
    filters: { parent: name },
  })) as { account: string; heldTaxOf?: string | null }[];
  return rows.some((r) => accounts.includes(r.account) && !!r.heldTaxOf);
}
