/**
 * Pacioli (Spike 06 WP10): a journal-entry line can settle an invoice
 * (ERPNext's "journal entry against invoice").
 *
 * A line names a submitted SalesInvoice or PurchaseInvoice in
 * `referenceType` / `referenceName`. It posts exactly as without the
 * reference: the reference changes no ledger row. On submit the line lowers
 * the invoice's `outstandingAmount`, and cancelling the entry restores it,
 * the same way a payment's `for` rows do (Payment.updateReferenceDocOutstanding
 * and _revertReferenceOutstanding).
 *
 * The party's outstanding stays equal to its ledger balance: a referenced
 * line is held by the invoice, so `journalOutstanding` leaves it out
 * (`referencedJournalAmounts`).
 *
 * Pacioli (#5): a foreign-currency invoice is settled the same way, by a line
 * on its (company-currency) receivable or payable account that carries the
 * amount in the invoice's currency (`foreignCredit` for a sales invoice,
 * `foreignDebit` for a purchase invoice) and the payment's `exchangeRate`.
 * foreignCurrency.ts posts it at the invoice's book value and puts the
 * difference on the exchange gain or loss line; the amounts are checked in
 * the invoice's currency against what it still owes
 * (Invoice/foreignInvoice.ts foreignInvoicePosition).
 *
 * Issue 229: an invoice whose tax is held until payment (a tax template
 * row with a payment account) is settled too: the entry gets generated
 * lines that move its part of the held tax, as a payment does
 * (heldTaxLines.ts). They were refused before
 * (`JOURNAL_REFERENCE_PAYMENT_ACCOUNT_TAX`), so a foreign-currency one,
 * which a payment can't settle, couldn't be settled at all.
 *
 * Issue 317: a credit or debit note takes a line in two cases only, a tie of
 * a refund posted on account and a refund that moves the money itself. Its
 * outstanding is below zero, so its line is on the other side and its amounts
 * are judged by rules of their own (`assertNoteSettled`, journalRefunds.ts).
 *
 * Refused, with a code (no Payment references):
 * - `JOURNAL_REFERENCE_INCOMPLETE`: only one of the two fields is set;
 * - `JOURNAL_REFERENCE_TYPE`: not a SalesInvoice or PurchaseInvoice;
 * - `JOURNAL_REFERENCE_FOREIGN_CURRENCY`: a line on a foreign-currency
 *   account, or a line in a currency other than its invoice's;
 * - `JOURNAL_REFERENCE_FOREIGN_AMOUNT`: a line against a foreign invoice
 *   without its amount in that currency on the settling side, or without
 *   the payment's rate;
 * - `JOURNAL_REFERENCE_NOT_FOUND`: no such invoice;
 * - `JOURNAL_REFERENCE_NOT_POSTED`: a draft or cancelled invoice;
 * - `JOURNAL_REFERENCE_RETURN`: a return (credit or debit note), in an entry
 *   that is neither a tie nor its refund, or one in a foreign currency;
 * - `JOURNAL_REFUND_*`: the refund a tie names isn't posted, is another
 *   party's or on another account, moved no money or the other way, has less
 *   left than the tie takes, or is dated after the tie;
 * - `JOURNAL_REFERENCE_ACCOUNT` / `JOURNAL_REFERENCE_PARTY`: the line is not
 *   on the invoice's receivable or payable account with the invoice's party;
 * - `JOURNAL_REFERENCE_SIDE`: the line does not lower the outstanding (a
 *   sales invoice takes a credit, a purchase invoice a debit);
 * - `JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING`: the entry's lines against one
 *   invoice add up to more than its live outstanding;
 * - `JOURNAL_REFERENCE_PARTIAL`: partial payments are off and they add up to
 *   less than the outstanding (the same rule as a payment).
 *
 * The amounts are checked against the invoice's stored outstanding at save
 * and again at submit (validate runs in submit's sync, before the posting
 * gate), so an invoice paid in between refuses the settlement and the entry
 * stays a draft. An entry stored as submitted is not re-checked (cancel).
 *
 * A submitted, not cancelled invoice that a live entry settles cannot be
 * cancelled (`INVOICE_SETTLED_BY_JOURNAL_ENTRY`): cancel the entry first.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { calendarDateString } from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { foreignInvoicePosition } from '../Invoice/foreignInvoice';
import {
  leftBesideOldPayments,
  paidByOld,
} from '../Invoice/oldForeignPayments';
import {
  ExceedsOutstanding,
  outstandingKey,
  PendingOutstanding,
} from '../Payment/pendingOutstanding';
import { foreignCurrencyOf, pendingSettlements } from './foreignCurrency';
import {
  cashRefundProblem,
  isRefundProblem,
  movesCash,
  PostedRefund,
  RefundProblem,
  tiedRefund,
} from './journalRefunds';

export class JournalReferenceError extends ValidationError {
  code: string;
  exceeds?: ExceedsOutstanding;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'JournalReferenceError';
  }
}

export const JOURNAL_REFERENCE_SCHEMAS: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

/**
 * The amount a referenced line settles, net: a sales invoice's credit −
 * debit, a purchase invoice's debit − credit. A settlement is positive; a
 * year-end revaluation line (isRevaluationLine) is either sign, so a gain
 * on a receivable raises what the invoice holds in the company currency.
 */
function settledAmount(fyo: Fyo, schemaName: string, line: Doc): Money {
  const m = (v: unknown) => (v as Money | undefined) ?? fyo.pesa(0);
  return schemaName === ModelNameEnum.SalesInvoice
    ? m(line.credit).sub(m(line.debit))
    : m(line.debit).sub(m(line.credit));
}

/**
 * Pacioli (#5, year-end revaluation): a line of a revaluation
 * (`revaluationBasis` on the entry, models/baseModels/JournalEntry/
 * foreignCurrency.ts buildRevaluation) on a foreign invoice: its company
 * amount only (`fxAdjustment`), either side. Only a revaluation may write
 * one, and it is rebuilt and compared at submit (assertRevaluationCurrent),
 * so a hand-made base-only line on a foreign invoice stays refused.
 */
function isRevaluationLine(entry: Doc, line: Doc): boolean {
  return Boolean(entry.revaluationBasis) && Boolean(line.fxAdjustment);
}

function lineLabel(entry: Doc, line: Doc) {
  return `${entry.name ?? 'Journal entry'} row ${
    typeof line.idx === 'number' ? line.idx + 1 : '?'
  } (${String(line.account)})`;
}

/** Σ settled amount per invoice of the entry's referenced lines. */
export function journalReferences(
  entry: Doc
): { schemaName: string; name: string; amount: Money }[] {
  const totals = new Map<
    string,
    { schemaName: string; name: string; amount: Money }
  >();
  for (const line of (entry.accounts ?? []) as Doc[]) {
    const schemaName = line.referenceType as string | undefined;
    const name = line.referenceName as string | undefined;
    if (!schemaName || !name) {
      continue;
    }

    const key = `${schemaName}:${name}`;
    const amount = settledAmount(entry.fyo, schemaName, line);
    const prev = totals.get(key);
    totals.set(key, {
      schemaName,
      name,
      amount: prev ? prev.amount.add(amount) : amount,
    });
  }

  return [...totals.values()];
}

type RawInvoice = {
  name: string;
  date?: string;
  party?: string;
  account?: string;
  currency?: string;
  returnAgainst?: string;
  submitted?: unknown;
  cancelled?: unknown;
  outstandingAmount?: string | number;
};

async function loadInvoice(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<RawInvoice | undefined> {
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: [
      'name',
      'date',
      'party',
      'account',
      'currency',
      'returnAgainst',
      'submitted',
      'cancelled',
      'outstandingAmount',
    ],
    filters: { name },
  })) as RawInvoice[];
  return row;
}

/** Issue 317: a line against a credit or debit note, by itself. */
function assertNoteLine(
  entry: Doc,
  line: Doc,
  schemaName: string,
  note: RawInvoice
) {
  const fyo = entry.fyo;
  const label = lineLabel(entry, line);
  const company = fyo.singles.SystemSettings?.currency;
  if (
    line.currency ||
    (note.currency && company && note.currency !== company)
  ) {
    throw new JournalReferenceError(
      'JOURNAL_REFERENCE_RETURN',
      `${label}: ${note.name} is a return of ${String(note.returnAgainst)} ` +
        `in ${String(line.currency || note.currency)}. An invoice in a ` +
        `foreign currency is returned before any payment, so nothing is ` +
        `owed back on it.`
    );
  }
  if (line.account !== note.account) {
    throw new JournalReferenceError(
      'JOURNAL_REFERENCE_ACCOUNT',
      `${label}: ${note.name} is on ${String(note.account)}; the line must ` +
        `be on that account.`
    );
  }
  if ((line.party ?? null) !== (note.party ?? null)) {
    throw new JournalReferenceError(
      'JOURNAL_REFERENCE_PARTY',
      `${label}: ${note.name} is ${String(note.party)}'s; the line must ` +
        `name that party.`
    );
  }

  const sales = schemaName === ModelNameEnum.SalesInvoice;
  const settles = settledAmount(fyo, schemaName, line);
  const other =
    ((sales ? line.credit : line.debit) as Money | undefined) ?? fyo.pesa(0);
  if (!settles.isNegative() || !other.isZero()) {
    throw new JournalReferenceError(
      'JOURNAL_REFERENCE_SIDE',
      `${label}: a line against a ${sales ? 'credit' : 'debit'} note lowers ` +
        `what is still to be ${sales ? 'paid back' : 'got back'}, so it ` +
        `takes a ${sales ? 'debit' : 'credit'} only.`
    );
  }
}

/**
 * Issue 317: what the entry's lines take of a note, against what it still
 * owes, and the entry around them. `pending`: what the note will owe after
 * the documents before this one in a batch; null when that isn't known.
 */
async function assertNoteSettled(
  entry: Doc,
  ref: { schemaName: string; name: string; amount: Money },
  note: RawInvoice,
  notes: Set<string>,
  pending: Money | null | undefined
) {
  const fyo = entry.fyo;
  const zero = fyo.pesa(0);
  const sales = ref.schemaName === ModelNameEnum.SalesInvoice;
  const name = entry.name ?? 'Journal entry';
  const back = sales ? 'pay back' : 'get back';
  const takes = ref.amount.neg();
  const amount = fyo.format(takes, 'Currency');
  const refuse = (problem: RefundProblem) => {
    const error = new JournalReferenceError(
      problem.code,
      `${name}: ${problem.message}`
    );
    if (problem.left) {
      const left = problem.left.amount;
      error.exceeds = {
        invoice: problem.left.refund,
        amount,
        owes: fyo.format(left, 'Currency'),
        nothingLeft: left.isZero(),
        currency: String(fyo.singles.SystemSettings?.currency ?? ''),
        takes: takes.store,
        left: left.store,
        refund: true,
      };
    }
    throw error;
  };

  if (pending !== null) {
    const stored = pending ?? fyo.pesa(note.outstandingAmount ?? 0);
    const owed = stored.isNegative() ? stored.neg() : zero;
    if (takes.gt(owed)) {
      const left = fyo.format(owed, 'Currency');
      const error = new JournalReferenceError(
        'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING',
        owed.isZero()
          ? `${name}: ${ref.name} has nothing left to ${back}.`
          : `${name}: ${amount} is more than the ${left} still to ${back} ` +
            `on ${ref.name}.`
      );
      error.exceeds = {
        invoice: ref.name,
        amount,
        owes: left,
        nothingLeft: owed.isZero(),
        currency: String(fyo.singles.SystemSettings?.currency ?? ''),
        takes: takes.store,
        left: owed.store,
      };
      throw error;
    }
  }

  let refund: PostedRefund | null = null;
  if (await movesCash(entry)) {
    const problem = await cashRefundProblem(entry, notes, {
      name: ref.name,
      sales,
    });
    if (problem) refuse(problem);
  } else {
    const tied = await tiedRefund(
      entry,
      {
        name: ref.name,
        date: calendarDateString(note.date) ?? '',
        account: String(note.account),
        party: String(note.party),
        sales,
      },
      takes
    );
    if (isRefundProblem(tied)) return refuse(tied);
    refund = tied;
  }

  if (pending === null || fyo.singles.AccountingSettings?.enablePartialPayment)
    return;
  const owed = (pending ?? fyo.pesa(note.outstandingAmount ?? 0)).neg();
  // The setting is for money still to move. A tied refund has moved already:
  // one that is used up here may cover a part, or it could never be tied.
  if (takes.lt(owed) && !refund?.left.eq(takes)) {
    throw new JournalReferenceError(
      'JOURNAL_REFERENCE_PARTIAL',
      `${name}: ${amount} is only part of the ` +
        `${fyo.format(owed, 'Currency')} on ${ref.name}, and partial ` +
        `payments are off. Take the whole amount, or enable partial payments.`
    );
  }
}

/**
 * Validates the entry's references against the stored invoices. The caller
 * runs it only for an entry not stored as submitted.
 */
export async function validateJournalReferences(
  entry: Doc,
  before?: PendingOutstanding
) {
  const fyo = entry.fyo;
  const companyCurrency = fyo.singles.SystemSettings?.currency;
  const invoices = new Map<string, RawInvoice>();
  /** Issue 317: the notes among them, judged by their own rules. */
  const notes = new Set<string>();

  for (const line of (entry.accounts ?? []) as Doc[]) {
    const schemaName = line.referenceType as string | undefined;
    const name = line.referenceName as string | undefined;
    if (!schemaName && !name) {
      continue;
    }

    const label = lineLabel(entry, line);
    if (!schemaName || !name) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_INCOMPLETE',
        `${label}: a line against an invoice needs both the invoice type ` +
          `and its name.`
      );
    }

    if (!JOURNAL_REFERENCE_SCHEMAS.includes(schemaName)) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_TYPE',
        `${label}: a line can settle a SalesInvoice or a PurchaseInvoice, ` +
          `not a ${schemaName}.`
      );
    }

    if (
      line.isExchangeDifference ||
      (await foreignCurrencyOf(fyo, line.account as string))
    ) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_FOREIGN_CURRENCY',
        `${label}: a line on a foreign-currency account cannot settle an ` +
          `invoice; settle it on the invoice's receivable or payable ` +
          `account, with the amount in the invoice's currency.`
      );
    }

    const key = `${schemaName}:${name}`;
    let invoice = invoices.get(key);
    if (!invoice) {
      invoice = await loadInvoice(fyo, schemaName, name);
      if (!invoice) {
        throw new JournalReferenceError(
          'JOURNAL_REFERENCE_NOT_FOUND',
          `${label}: ${schemaName} ${name} does not exist.`
        );
      }
      invoices.set(key, invoice);
    }

    if (!invoice.submitted || invoice.cancelled) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_NOT_POSTED',
        `${label}: ${name} is ${
          invoice.cancelled ? 'cancelled' : 'a draft'
        }; only a submitted invoice can be settled.`
      );
    }

    if (invoice.returnAgainst) {
      assertNoteLine(entry, line, schemaName, invoice);
      notes.add(key);
      continue;
    }

    const foreignInvoice = Boolean(
      invoice.currency &&
        companyCurrency &&
        invoice.currency !== companyCurrency
    );
    if (
      (line.currency || null) !== (foreignInvoice ? invoice.currency : null)
    ) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_FOREIGN_CURRENCY',
        `${label}: ${name} is in ${String(
          invoice.currency || companyCurrency
        )}; the line is in ${String(line.currency || companyCurrency)}.`
      );
    }

    const revaluing = isRevaluationLine(entry, line);
    if (revaluing && !foreignInvoice) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_FOREIGN_AMOUNT',
        `${label}: a revaluation line can name only a foreign-currency ` +
          `invoice; ${name} is in ${String(companyCurrency)}.`
      );
    }

    if (foreignInvoice && !revaluing) {
      const sales = schemaName === ModelNameEnum.SalesInvoice;
      const settling = Number(
        (sales ? line.foreignCredit : line.foreignDebit) ?? 0
      );
      const opposite = Number(
        (sales ? line.foreignDebit : line.foreignCredit) ?? 0
      );
      if (
        !(settling > 0) ||
        opposite !== 0 ||
        !(Number(line.exchangeRate ?? 0) > 0)
      ) {
        throw new JournalReferenceError(
          'JOURNAL_REFERENCE_FOREIGN_AMOUNT',
          `${label}: ${name} is in ${String(invoice.currency)}; the line ` +
            `settles it with ${sales ? 'foreignCredit' : 'foreignDebit'} ` +
            `(the amount in ${String(invoice.currency)}) and exchangeRate ` +
            `(the payment's rate).`
        );
      }
    }

    if (line.account !== invoice.account) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_ACCOUNT',
        `${label}: ${name} is on ${String(invoice.account)}; the line must ` +
          `be on that account.`
      );
    }

    if ((line.party ?? null) !== (invoice.party ?? null)) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_PARTY',
        `${label}: ${name} is ${String(invoice.party)}'s; the line must ` +
          `name that party.`
      );
    }

    if (revaluing) {
      continue;
    }

    const sales = schemaName === ModelNameEnum.SalesInvoice;
    const settles = settledAmount(fyo, schemaName, line);
    const other =
      ((sales ? line.debit : line.credit) as Money | undefined) ?? fyo.pesa(0);
    if (!settles.isPositive() || !other.isZero()) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_SIDE',
        `${label}: a line against ${sales ? 'a sales' : 'a purchase'} ` +
          `invoice lowers what is ${sales ? 'owed by' : 'owed to'} the ` +
          `party, so it takes a ${sales ? 'credit' : 'debit'} only.`
      );
    }
  }

  const partial = !!fyo.singles.AccountingSettings?.enablePartialPayment;
  // Pacioli (#5): a foreign invoice's settlement is checked in its currency.
  const foreignRefs = new Map<string, Money>();
  // A revaluation moves an invoice's book value, not what it owes: its
  // lines are not settlements to check against the outstanding.
  const revalued = new Set<string>();
  for (const line of (entry.accounts ?? []) as Doc[]) {
    if (line.referenceName && isRevaluationLine(entry, line)) {
      revalued.add(
        `${String(line.referenceType)}:${String(line.referenceName)}`
      );
    }
  }
  for (const line of (entry.accounts ?? []) as Doc[]) {
    if (
      !line.referenceName ||
      !line.currency ||
      isRevaluationLine(entry, line)
    ) {
      continue;
    }
    const key = `${String(line.referenceType)}:${String(line.referenceName)}`;
    const sales = line.referenceType === ModelNameEnum.SalesInvoice;
    const amount = fyo.pesa(
      String((sales ? line.foreignCredit : line.foreignDebit) ?? 0)
    );
    foreignRefs.set(key, (foreignRefs.get(key) ?? fyo.pesa(0)).add(amount));
  }
  for (const [key, amount] of foreignRefs) {
    const [schemaName, name] = [
      key.slice(0, key.indexOf(':')),
      key.slice(key.indexOf(':') + 1),
    ];
    const position = await foreignInvoicePosition(
      fyo,
      schemaName,
      name,
      entry.name,
      pendingSettlements(fyo)
    );
    // Issue 432: what is left beside a payment that Frappe Books recorded is an
    // estimate, so it is no limit; only one with nothing left is refused.
    const owed =
      position?.old?.before.foreign ?? position?.foreign ?? fyo.pesa(0);
    const label = `${entry.name ?? 'Journal entry'}: its lines against ${name}`;
    const currency = position?.currency ?? '';
    const old = await leftBesideOldPayments(fyo, schemaName, name, position);
    if (owed.isPositive() && old?.foreign.isZero()) {
      const error = new JournalReferenceError(
        'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING',
        `${label} settle ${currency} ${amount.round(2)}, but ` +
          `${paidByOld(fyo, name, old)}.`
      );
      error.exceeds = {
        invoice: name,
        amount: `${currency} ${amount.round(2)}`,
        owes: `${currency} ${old.foreign.round(2)}`,
        nothingLeft: true,
        oldPayments: old.payments,
        currency,
        takes: amount.store,
        left: old.foreign.store,
      };
      throw error;
    }
    if (!owed.isPositive() || amount.gt(owed)) {
      const error = new JournalReferenceError(
        'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING',
        `${label} settle ${currency} ${amount.round(2)}, more than its ` +
          `outstanding ${currency} ${owed.round(2)}.`
      );
      error.exceeds = {
        invoice: name,
        amount: `${currency} ${amount.round(2)}`,
        owes: `${currency} ${owed.round(2)}`,
        nothingLeft: !owed.isPositive(),
        currency,
        takes: amount.store,
        left: owed.store,
      };
      throw error;
    }
    // What is left beside old payments settles it too.
    if (!partial && amount.lt(old?.foreign ?? owed)) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_PARTIAL',
        `${label} settle ${currency} ${amount.round(2)}, less than its ` +
          `outstanding ${currency} ${(old?.foreign ?? owed).round(
            2
          )}, and partial payments ` +
          `are off. Settle the outstanding exactly, or enable partial payments.`
      );
    }
  }

  for (const ref of journalReferences(entry)) {
    const refKey = `${ref.schemaName}:${ref.name}`;
    if (foreignRefs.has(refKey) || revalued.has(refKey)) {
      continue;
    }
    const invoice = invoices.get(`${ref.schemaName}:${ref.name}`)!;
    const pending = before?.get(outstandingKey(ref.schemaName, ref.name));
    if (notes.has(refKey)) {
      await assertNoteSettled(entry, ref, invoice, notes, pending);
      continue;
    }
    if (pending === null) continue;
    const outstanding = pending ?? fyo.pesa(invoice.outstandingAmount ?? 0);
    const amount = fyo.format(ref.amount, 'Currency');
    const left = fyo.format(outstanding, 'Currency');
    if (!outstanding.isPositive() || ref.amount.gt(outstanding)) {
      const error = new JournalReferenceError(
        'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING',
        `${entry.name ?? 'Journal entry'}: its lines against ${ref.name} ` +
          `settle ${amount}, more than its outstanding ${left}.`
      );
      error.exceeds = {
        invoice: ref.name,
        amount,
        owes: left,
        nothingLeft: !outstanding.isPositive(),
        currency: String(fyo.singles.SystemSettings?.currency ?? ''),
        takes: ref.amount.store,
        left: outstanding.store,
      };
      throw error;
    }

    if (!partial && ref.amount.lt(outstanding)) {
      throw new JournalReferenceError(
        'JOURNAL_REFERENCE_PARTIAL',
        `${entry.name ?? 'Journal entry'}: its lines against ${ref.name} ` +
          `settle ${amount}, less than its outstanding ${left}, and ` +
          `partial payments are off. Settle the outstanding exactly, or ` +
          `enable partial payments.`
      );
    }
  }
}

/**
 * After submit (`sign` −1) or cancel (`sign` +1): moves each referenced
 * invoice's outstanding by the entry's settled amount. The invoice is loaded
 * from the database (and replaces the cached instance), so a stale cached
 * outstanding is never written back.
 */
export async function updateReferencedInvoices(entry: Doc, sign: 1 | -1) {
  for (const ref of journalReferences(entry)) {
    const invoice = await entry.fyo.doc.getDoc(ref.schemaName, ref.name, {
      skipDocumentCache: true,
    });
    const outstanding = invoice.outstandingAmount as Money;
    await invoice.setAndSync({
      outstandingAmount:
        sign < 0 ? outstanding.sub(ref.amount) : outstanding.add(ref.amount),
    });
  }
}

/**
 * The live (submitted, not cancelled) journal lines of a party that settle an
 * invoice, as debit − credit per account. `journalOutstanding` subtracts
 * them from the party's journal ledger rows, because the invoice's
 * outstanding holds them.
 */
export async function referencedJournalAmounts(
  fyo: Fyo,
  party: string
): Promise<Map<string, Money>> {
  const out = new Map<string, Money>();
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'account', 'debit', 'credit', 'referenceName'],
    filters: { party },
  })) as {
    parent: string;
    account: string;
    debit?: string;
    credit?: string;
    referenceName?: string;
  }[];
  const referenced = lines.filter((l) => !!l.referenceName);
  if (!referenced.length) {
    return out;
  }

  const live = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
        fields: ['name'],
        filters: {
          name: ['in', [...new Set(referenced.map((l) => l.parent))]],
          submitted: true,
          cancelled: false,
        },
      })) as { name: string }[]
    ).map((e) => e.name)
  );

  for (const line of referenced) {
    if (!live.has(line.parent)) {
      continue;
    }

    const net = fyo.pesa(line.debit ?? 0).sub(line.credit ?? 0);
    out.set(line.account, (out.get(line.account) ?? fyo.pesa(0)).add(net));
  }

  return out;
}

/**
 * Σ settled amounts of live journal entries against an invoice, for code
 * that rebuilds an invoice's outstanding from what settled it
 * (models/posting/returnRepair.ts).
 */
export async function journalSettlements(
  fyo: Fyo,
  referenceType: string,
  referenceName: string
): Promise<Money> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'debit', 'credit'],
    filters: { referenceType, referenceName },
  })) as { parent: string; debit?: string; credit?: string }[];

  let total = fyo.pesa(0);
  for (const line of lines) {
    const [entry] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['submitted', 'cancelled'],
      filters: { name: line.parent },
    })) as { submitted?: unknown; cancelled?: unknown }[];
    if (!entry?.submitted || entry.cancelled) {
      continue;
    }

    // Net, as settledAmount: a revaluation line can be on either side.
    const debit = fyo.pesa(line.debit ?? 0);
    const credit = fyo.pesa(line.credit ?? 0);
    total = total.add(
      referenceType === ModelNameEnum.SalesInvoice
        ? credit.sub(debit)
        : debit.sub(credit)
    );
  }

  return total;
}

/** Live journal entries that settle the invoice (names, sorted). */
export async function settlingJournalEntries(
  fyo: Fyo,
  referenceType: string,
  referenceName: string
): Promise<string[]> {
  const parents = [
    ...new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
          fields: ['parent'],
          filters: { referenceType, referenceName },
        })) as { parent: string }[]
      ).map((l) => l.parent)
    ),
  ];
  if (!parents.length) {
    return [];
  }

  return (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name'],
      filters: { name: ['in', parents], submitted: true, cancelled: false },
    })) as { name: string }[]
  )
    .map((e) => e.name)
    .sort();
}

/** Refuses cancelling an invoice that a live journal entry settles. */
export async function assertNotSettledByJournalEntry(invoice: Doc) {
  if (!invoice.name) {
    return;
  }

  const entries = await settlingJournalEntries(
    invoice.fyo,
    invoice.schemaName,
    invoice.name
  );
  if (!entries.length) {
    return;
  }

  throw new JournalReferenceError(
    'INVOICE_SETTLED_BY_JOURNAL_ENTRY',
    `Cannot cancel ${invoice.name}: it is settled by ${entries.join(
      ', '
    )}. Cancel ${entries.length === 1 ? 'that entry' : 'those entries'} ` +
      `first.`
  );
}
