/**
 * Issue 253: a payment that a person drafts in the UI. create_draft_payment
 * does more than the form shows: for a foreign contractor it drafts a journal
 * entry with the tax, for another currency one at a rate. The person would
 * save what they didn't see, so these are refused here, by what the invoice
 * is. Every other rule (more than is open, a part, the write-off account, the
 * date) is the tool's own.
 */
import type { Fyo } from 'fyo';
import { companyCopy } from './companyCopy';
import { validationError } from './errors';
import { fctDefaultsFor } from 'models/regionalModels/vn/fctParty';
import { loadRaw, PURCHASE_INVOICE, SALES_INVOICE } from './helpers';
import { wholeAmountsFor } from 'models/baseModels/Payment/paidInFull';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import type { Money } from 'pesa';
import { moneyToString } from './money';
import type { PayHereView } from './viewTypes';

const FORM = [
  ...['invoiceType', 'invoice', 'amount', 'writeoff', 'date'],
  ...['cashAccount', 'paymentMethod', 'referenceId', 'clearanceDate'],
  // The route's own.
  ...['idempotencyKey', 'agentId', 'reason'],
];

/**
 * Refuses what the form can't show; `open`, what the form said was open, is
 * taken out of the input: not a tool's field.
 */
export async function onlyWhatTheFormShows(
  fyo: Fyo,
  input: Record<string, unknown>
): Promise<void> {
  const { open } = input;
  delete input.open;
  const others = Object.keys(input).filter((k) => !FORM.includes(k));
  if (others.length)
    throw validationError(
      others.map((field) => ({
        field,
        message: 'not on this form; your agent can draft such a payment',
      }))
    );
  const { invoiceType, invoice } = input;
  // Not an invoice's name at all: the tool says so.
  if (
    (invoiceType !== SALES_INVOICE && invoiceType !== PURCHASE_INVOICE) ||
    typeof invoice !== 'string'
  )
    return;
  const stored = await loadRaw(fyo, invoiceType, invoice);
  if (!stored) return;
  const message = await whyNotHere(fyo, invoice, stored);
  if (message) throw validationError([{ field: 'invoice', message }]);
  // What a supplier lets go is other income: not the write-off account.
  if (invoiceType === PURCHASE_INVOICE && input.writeoff !== undefined)
    throw validationError([
      {
        field: 'writeoff',
        message:
          'not on this form for a bill; ask your agent, and your accountant for the account. Nothing was saved.',
      },
    ]);
  // Paid in part meanwhile: the rest the person decided on is another one.
  const now = stored.outstandingAmount as Money;
  if (open === undefined)
    throw validationError([
      {
        field: 'open',
        message:
          'is required: what the form showed as open. Nothing was saved.',
      },
    ]);
  if (isAmount(open, now, fyo)) return;
  throw validationError([
    {
      field: 'invoice',
      message: `${moneyToString(now)} is open on ${invoice} now, not ${String(
        open
      )}. Nothing was saved.`,
      code: 'OPEN_AMOUNT_CHANGED',
      params: { open: moneyToString(now) },
    },
  ]);
}

const isAmount = (text: unknown, m: Money, fyo: Fyo) =>
  typeof text === 'string' &&
  /^\d+(\.\d+)?$/.test(text) &&
  fyo.pesa(text).eq(m);

/**
 * For the invoice's page: the accounts the money can go through, or null where
 * the route would refuse, so that the page offers no payment there.
 */
export async function payHere(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<PayHereView | null> {
  const stored = await loadRaw(fyo, schemaName, name);
  if (!stored || (await whyNotHere(fyo, name, stored))) return null;
  // A copy that is only read refuses every draft (server/copyGuard.ts).
  if ((await companyCopy(fyo)).readOnly) return null;
  const books = companyCurrency(fyo);
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'currency', 'disabled'],
    filters: { isGroup: false, accountType: ['in', ['Cash', 'Bank']] },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; currency?: string; disabled?: boolean }[];
  return {
    open: moneyToString(stored.outstandingAmount as Money),
    accounts: rows
      .filter((a) => !a.disabled && (!a.currency || a.currency === books))
      .map((a) => a.name),
  };
}

async function whyNotHere(
  fyo: Fyo,
  name: string,
  stored: Record<string, unknown>
): Promise<string | null> {
  if (stored.cancelled) return `${name} is cancelled. Nothing was saved.`;
  if (!stored.submitted)
    return `${name} is a draft: post it first. Nothing was saved.`;
  if (stored.returnAgainst)
    return `${name} is a credit or debit note. Ask your agent to draft its refund. Nothing was saved.`;
  const books = companyCurrency(fyo);
  if (stored.currency && stored.currency !== books)
    return `${name} is in ${String(
      stored.currency
    )}, and your books are in ${books}. Ask your agent to draft its payment, with the rate on the bank advice. Nothing was saved.`;
  const party = String(stored.party ?? '');
  if ((await fctDefaultsFor(fyo, party))?.foreignContractor)
    return `${party} is a foreign contractor: tax is withheld when you pay. Ask your agent to draft the payment together with the tax. Nothing was saved.`;
  const open = stored.outstandingAmount as Money | null;
  if (!open || open.isZero())
    return `${name} has nothing open. Nothing was saved.`;
  // Issue 420: an old file's fraction of a cent, which no money can pay.
  if (wholeAmountsFor(fyo, open).every((whole) => whole.isZero()))
    return `${name} is open by ${moneyToString(
      open
    )}, less than any payment can be. Nothing was saved.`;
  return null;
}
