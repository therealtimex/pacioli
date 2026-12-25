/**
 * Issue 384: the posted invoices whose lines a version up to 0.4.57 changed
 * after they had posted. The owner puts them back (../linesPutBack.ts); the
 * agent names them.
 */
import { listMovedInvoices } from '../linesPutBack';
import { InferShape, s, writeFields } from '../spec';
import type { ReadTool } from '../types';

export const listChangedInvoicesTool: ReadTool = {
  name: 'list_changed_invoices',
  kind: 'read',
  description:
    "The posted invoices whose lines aren't as they were approved, newest first. Versions up to 0.4.57 worked a posted invoice's lines out again when its goods were sent or received; the total and the ledger stayed right, but a return for a part of it would give back a wrong amount, and a changed tax also stands in the VAT list. `lines`: each field that differs, as `approved` and as it is `now` (money in the invoice's currency; itemDiscountPercent and tax as they are). `canPutBack`: the owner can put the lines back on the page Changed invoices; you can't, and you tell them. Otherwise `why`: notGenuine (the approval record doesn't match what was signed: tell the owner exactly that), keyReplaced (it was approved with an approver key replaced since, so its signature can't be checked), passkeysDamaged (a passkey approved it, and the company's passkeys have to be repaired first), otherAmounts (its lines, amounts or ledger differ in more than that), discountUnclear, tillOpen (not yet: the till paid out a return of it by the changed line, and that session has to post first). `notes`: returns that posted since, which may have given back a wrong amount: compare them with what was charged. `vatMonth`: the month (YYYY-MM) whose VAT list and return show other figures once the line is put back, only where a tax differs; if that month's VAT return is filed, the Human asks their accountant first. While an invoice can be put back, a return of its changed lines is refused, also of everything; only the till can take everything back. Where nobody can put it back, a part can still be returned outside the till: its approval shows what was charged (`returnNote`). The way that is left is to return all that is left, then make a new invoice for what is kept at the price, discount and tax that were charged; compare all returns together with the invoice's total. The Human decides, and asks their accountant first if an e-invoice was issued. An invoice that posted without an approval in Pacioli isn't listed.",
  input: s.object({}),
  async run({ fyo }) {
    const list = await listMovedInvoices(fyo);
    return {
      count: list.length,
      canPutBack: list.filter(({ why }) => !why).length,
      invoices: list.map(({ why, ...invoice }) => ({
        ...invoice,
        canPutBack: !why,
        ...(why ? { why } : {}),
        ...(invoice.lines.some(({ field }) => field === 'tax')
          ? { vatMonth: invoice.date.slice(0, 7) }
          : {}),
      })),
    };
  },
};
