/**
 * Issue 317: why a credit or debit note can't be refunded as asked, or a
 * refund not tied to it, in the agent's words. Used by create_draft_payment,
 * create_draft_settlement and create_draft_from_bank_line, so the three say
 * the same and carry the same codes:
 *
 * - `NOTE_NOTHING_LEFT`: it was refunded, or all taken off its invoice;
 * - `NOTE_AMOUNT_TOO_HIGH`: more than is still owed back;
 * - `NOTE_PART_NOT_ALLOWED`: a part, while partial payments are off;
 * - `NOTE_FOREIGN`: a note in a foreign currency, which never owes any back;
 * - `NOTE_NOT_POSTED`: a draft or cancelled note;
 * - `NOTE_NEEDS_REFUND`: a note given where only an invoice can be settled;
 * - `NOT_A_NOTE`: an invoice given where only a note can be.
 *
 * What a note owes is stored below zero; every figure here is above it.
 */
import type { Fyo } from 'fyo';
import { fctDefaultsFor } from 'models/regionalModels/vn/fctParty';
import { formatUnits, parseUnits, Units, ZERO } from './decimal';
import type { FieldIssue } from './errors';
import { refundsOf } from './refunds';

const SALES = 'SalesInvoice';

/** "credit note" (a customer's) or "debit note" (a supplier's). */
export const noteWord = (schemaName: string) =>
  schemaName === SALES ? 'credit note' : 'debit note';

/** What a note still owes, above zero; from its stored outstanding. */
export function noteOwes(outstanding: unknown): Units {
  const stored = parseUnits(String(outstanding ?? '0') || '0') ?? ZERO;
  return stored < ZERO ? -stored : ZERO;
}

const back = (schemaName: string) =>
  schemaName === SALES ? 'pay back' : 'get back';

/** The two whole calls that settle a note. */
export const howToRefund = (schemaName: string, name: string) =>
  `To tie a refund already posted: create_draft_settlement { refund: { schemaName: "Payment" or "JournalEntry", name }, invoices: [{ schemaName: "${schemaName}", name: "${name}" }] }. To ${
    schemaName === SALES ? 'pay it back' : 'record the money you get back'
  }: create_draft_payment { invoiceType: "${schemaName}", invoice: "${name}", amount }.`;

export const noteNeedsRefund = (
  field: string,
  schemaName: string,
  name: string
): FieldIssue => ({
  field,
  code: 'NOTE_NEEDS_REFUND',
  message: `${name} is a ${noteWord(schemaName)}. ${howToRefund(
    schemaName,
    name
  )}`,
  params: { note: name },
});

export const noteForeign = (field: string, name: string): FieldIssue => ({
  field,
  code: 'NOTE_FOREIGN',
  message: `${name} is on a foreign invoice returned before any payment, so nothing is owed back on it.`,
  params: { note: name },
});

export const noteNotPosted = (
  field: string,
  schemaName: string,
  name: string,
  cancelled: boolean
): FieldIssue => ({
  field,
  code: 'NOTE_NOT_POSTED',
  message: `${name} is ${
    cancelled ? 'cancelled' : 'a draft'
  }; only a posted ${noteWord(schemaName)} can be refunded`,
  params: { note: name },
});

/** Why nothing is owed back on a note: its refunds, the till, or its invoice. */
export async function noteNothingLeft(
  fyo: Fyo,
  field: string,
  schemaName: string,
  name: string,
  original: string
): Promise<FieldIssue> {
  const refunds = await refundsOf(fyo, schemaName, name);
  const till =
    !!fyo.schemaMap.Payment?.fields.some(
      (f) => f.fieldname === 'tillSession'
    ) &&
    refunds.length === 1 &&
    refunds[0].schemaName === 'Payment' &&
    !!(await fyo.getValue('Payment', refunds[0].name, 'tillSession'));
  const by = refunds
    .map((r) => (r.tiedBy ? `${r.name} (tied by ${r.tiedBy})` : r.name))
    .join(', ');
  return {
    field,
    code: 'NOTE_NOTHING_LEFT',
    message: till
      ? `${name} was paid back at the till with the return (${by}), so nothing is left to pay back.`
      : `${name} has nothing left to ${back(schemaName)}: ${
          by
            ? `it was refunded by ${by}`
            : `all of it was taken off ${original}`
        }.`,
    params: { note: name, refundedBy: by || null },
  };
}

/**
 * An amount against what the note still owes: too much, or a part while
 * partial payments are off (`part`: a part is allowed all the same).
 */
export async function noteAmountIssue(
  fyo: Fyo,
  note: { schemaName: string; name: string; party: string; owed: Units },
  amount: Units,
  { field = 'amount', part = false } = {}
): Promise<FieldIssue | null> {
  const [asked, owed] = [formatUnits(amount), formatUnits(note.owed)];
  const params = { note: note.name, amount: asked, owed };
  if (amount > note.owed)
    return {
      field,
      code: 'NOTE_AMOUNT_TOO_HIGH',
      message: `${asked} is more than the ${owed} still to ${back(
        note.schemaName
      )} on ${note.name}.`,
      params,
    };
  if (
    amount < note.owed &&
    !part &&
    !fyo.singles.AccountingSettings?.enablePartialPayment
  ) {
    const tax = await withheldTaxWords(fyo, note.schemaName, note.party);
    return {
      field,
      code: 'NOTE_PART_NOT_ALLOWED',
      message: `${asked} is only part of the ${owed} on ${
        note.name
      }, and partial payments are off. Give the whole amount, or ask the owner to turn them on in the accounting settings (update_accounting_settings { enablePartialPayment: true }).${
        tax ? ` ${tax}` : ''
      }`,
      params,
    };
  }
  return null;
}

/**
 * A foreign contractor pays back only what it received; the rest of the note
 * may be the tax withheld from it and paid to the State. Null for others.
 */
export async function withheldTaxWords(
  fyo: Fyo,
  schemaName: string,
  party: string
): Promise<string | null> {
  if (schemaName === SALES) return null;
  const fct = await fctDefaultsFor(fyo, party);
  return fct?.foreignContractor
    ? `${party} is a foreign contractor: what is left on the debit note may be the tax you withheld. Don't ask the contractor for it and don't write it off: ask your accountant.`
    : null;
}
