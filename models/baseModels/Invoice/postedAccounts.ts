/**
 * Pacioli (shape 3, lead's decision after agent-dev's r6 review): the
 * accounts an invoice posts to that come from master data, kept on the
 * invoice so the approval signs them and the posting uses what was signed.
 *
 * - `discountAccount`: AccountingSettings' discount account, when the
 *   invoice posts a discount to it (getPostedLineAmounts().discount);
 *   null otherwise.
 * - `loyaltyExpenseAccount`: the loyalty program's expense account, when the
 *   invoice redeems points; null otherwise.
 *
 * Read-only fields, re-read on every save of a draft (the posting's own
 * included), fixed once stored as submitted, as the addresses are
 * (addressSnapshot.ts). Both are in the invoice's posting content: a change
 * to either account after approval makes the approval stale, and the
 * posting (SalesInvoice / PurchaseInvoice getPosting) posts to the stored
 * account. An invoice posted before this change has neither stored; its
 * posting reads the master data, as before.
 *
 * Not kept for a new invoice: the round-off account
 * (AccountingSettings.roundOffAccount), which LedgerPosting.makeRoundOffEntry
 * posts any imbalance to. A return of a legacy invoice that put its discount
 * there uses that account when the original's scoped ledger rows prove it.
 * An invoice
 * posting is balanced by construction (each row rounded on its own, #5; a
 * discount needs a discount account), and run-month's invariant 6 checks
 * that no submitted document has a Round Off row. A posting that can be
 * unbalanced must not rely on it: keep and sign that account here first.
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isStoredSubmitted } from './addressSnapshot';

interface InvoiceLike extends Doc {
  discountAccount?: string | null;
  getPostedLineAmounts(): { lines: Money[]; discount: Money };
  loadTaxBase(): Promise<unknown>;
}

export async function discountAccountFormula(
  doc: InvoiceLike
): Promise<string | null | undefined> {
  if (await isStoredSubmitted(doc)) {
    return undefined;
  }
  // #122: the posted discount reads the tax base (Vietnam nets an invoice
  // discount's shares into the lines), so load it first: else the account
  // follows whichever state an earlier formula left, and an approved draft
  // went stale at submit with nothing edited.
  await doc.loadTaxBase();
  if (doc.getPostedLineAmounts().discount.isZero()) {
    return null;
  }
  // #181: an older invoice with no saved discount account could have put its
  // discount on Round Off. A full note must reverse that actual account even
  // if the owner has since selected a different discount account.
  if (doc.isReturn && doc.returnAgainst) {
    const original = (await doc.fyo.doc.getDoc(
      doc.schemaName,
      doc.returnAgainst as string
    )) as InvoiceLike;
    if (
      typeof original.discountAccount === 'string' &&
      original.discountAccount
    )
      return original.discountAccount;
    const roundOff = doc.fyo.singles.AccountingSettings?.roundOffAccount;
    if (!original.discountAccount && typeof roundOff === 'string') {
      await original.loadTaxBase();
      const discount = original.getPostedLineAmounts().discount.abs();
      if (!discount.isZero()) {
        const rows = await doc.fyo.db.getAllRaw(
          ModelNameEnum.AccountingLedgerEntry,
          {
            fields: ['debit', 'credit', 'reverts'],
            filters: {
              referenceType: doc.schemaName,
              referenceName: doc.returnAgainst as string,
              account: roundOff,
            },
          }
        );
        const posted = rows.reduce((sum, row) => {
          if (row.reverts) return sum;
          return sum
            .add(doc.fyo.pesa(String(row.debit ?? 0)))
            .sub(doc.fyo.pesa(String(row.credit ?? 0)));
        }, doc.fyo.pesa(0));
        if (posted.abs().eq(discount)) return roundOff;
      }
    }
  }
  const account = doc.fyo.singles.AccountingSettings?.discountAccount;
  return typeof account === 'string' && account ? account : null;
}

export async function loyaltyExpenseAccountFormula(
  doc: Doc
): Promise<string | null | undefined> {
  if (await isStoredSubmitted(doc)) {
    return undefined;
  }
  if (!doc.redeemLoyaltyPoints || !doc.loyaltyProgram) {
    return null;
  }
  // Issue 201: a return gives back to the account its sale posted to.
  if (doc.isReturn && doc.returnAgainst) {
    const posted = await doc.fyo.getValue(
      doc.schemaName,
      doc.returnAgainst as string,
      'loyaltyExpenseAccount'
    );
    if (typeof posted === 'string' && posted) return posted;
  }
  const account = await doc.fyo.getValue(
    ModelNameEnum.LoyaltyProgram,
    doc.loyaltyProgram as string,
    'expenseAccount'
  );
  return typeof account === 'string' && account ? account : null;
}
