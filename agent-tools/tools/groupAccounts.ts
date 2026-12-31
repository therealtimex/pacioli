/**
 * lead (core2 r9 follow-ups): two read-only tools over core-dev-2's r9.
 *
 * - list_group_account_references: the settings and masters that name a
 *   group account (models/Transactional/groupAccounts.ts
 *   groupAccountReferences). A posting that takes one is refused
 *   (GROUP_ACCOUNT_POSTING), so these are what to point at one of the
 *   group's accounts. With the count of live ledger entries already on a
 *   group (entriesOnGroupAccounts), which nothing changes.
 * - get_received_not_billed: goods received not yet invoiced (Inventory
 *   Settings' stockReceivedButNotBilled; Vietnam 3389) by receipt as at a
 *   date (models/inventory/receivedNotBilled.ts), with the price
 *   differences, what isn't put to a receipt, and whether they tie to the
 *   account's balance.
 *
 * Amounts are decimal strings at the currency's minor unit.
 */
import {
  entriesOnGroupAccounts,
  groupAccountReferences,
} from 'models/Transactional/groupAccounts';
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import {
  discountLeftByOrders,
  vatLeftByOrders,
} from 'models/inventory/otherPrice';
import { receivedNotBilled } from 'models/inventory/receivedNotBilled';
import { moneyToString } from '../money';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';

/** How each kind of reference is pointed at a leaf through the tools. */
function fixFor(schemaName: string, fieldname: string): string {
  if (schemaName === 'Item') return `update_item ${fieldname}`;
  if (schemaName === 'InventorySettings')
    return `update_inventory_settings ${fieldname}`;
  if (schemaName === 'AccountingSettings' || schemaName === 'Party')
    return 'not through the tools yet: tell the person';
  if (schemaName === 'Tax')
    return "update_tax_template (the row's account); a template posted documents used is frozen: create_tax_template a new one";
  return 'not through the tools yet: tell the person';
}

export const listGroupAccountReferencesTool: ReadTool = {
  name: 'list_group_account_references',
  kind: 'read',
  description:
    "The settings and masters that name a group account (a group holds accounts, not entries; a posting that takes one is refused with details.coreCode GROUP_ACCOUNT_POSTING): each with schemaName, name, fieldname, the account, and `fix` (the tool that points it at one of the group's accounts, where there is one). `entriesOnGroups` counts the live ledger entries already on accounts that are groups now (nothing changes them; `entries` lists them by document). Read-only.",
  input: s.object({}),
  async run(ctx) {
    const refs = await groupAccountReferences(ctx.fyo);
    const entries = await entriesOnGroupAccounts(ctx.fyo);
    return {
      references: refs.map((r) => ({
        schemaName: r.schemaName,
        name: r.name,
        fieldname: r.fieldname,
        account: r.account,
        fix: fixFor(r.schemaName, r.fieldname),
      })),
      entriesOnGroups: entries.length,
      entries: entries.map((e) => ({
        account: e.account,
        referenceType: e.referenceType,
        referenceName: e.referenceName,
        debit: moneyToString(ctx.fyo.pesa(e.debit)),
        credit: moneyToString(ctx.fyo.pesa(e.credit)),
      })),
    };
  },
};

const rnbInput = s.object({
  asOf: s.date('As at, YYYY-MM-DD (inclusive).'),
});

export const getReceivedNotBilledTool: ReadTool = {
  name: 'get_received_not_billed',
  kind: 'read',
  description:
    "Goods received not yet invoiced as at asOf (Inventory Settings' stockReceivedButNotBilled; Vietnam 3389), by receipt: each receipt's date, party, linked invoices, received, billed and `open` (received − billed + corrected), and `priceDifferences` (the units billed at another rate than they came at, by item: receiptRate, invoiceRate, quantity, difference; at `open` 0 each of those items still has a wrong value), and `discountsNotCleared` (Vietnam, issue 221: linked invoices posted before Pacioli took a discount before tax off the goods' cost, whose discount is still on the account; `draft` names a correction not posted yet, and `stale` is true when it can't post as it stands (the goods moved since it was drafted: discard it and draft it again); draft_receipt_discount_correction clears one, a preview with VN-Q12 open; a posted correction counts as billed for its receipt). `vatLeft` (Vietnam, issue 474, only where there is some) is VAT that isn't in the goods' cost, as the goods receipt and the bill were both made from the order: `open` can be 0 with it. Cancel and correct nothing yet: get_period_close_check, with `toDate` the same day, says what to do, in `orderVatLeft` or in another list that names this goods receipt. If none names it, ask the Human to show it to their accountant. No `vatLeft` doesn't mean that there is none: it is left out where the amount can't be told, and for a bill in another currency or with a discount. `discountLeft` (Vietnam, issue 379, only where there is some) is a bill's discount that isn't in the goods' cost, as they came with a goods receipt made from the order; with VAT that is part of the cost, it is what is left of both. `open` isn't goods without a bill then: ask for no bill, and cancel and correct nothing. get_period_close_check, with `toDate` the same day, has it in `orderDiscountLeft` or in another list that names this goods receipt. If none names it, ask the Human to show it to their accountant. It is left out where the amount can't be told, while something is still to come or to be billed, and for a bill in another currency: compare the units and prices with the bill before you call `open` goods without a bill. Goods receipts whose bills belong together are one entry: `receipt` is the oldest, `receipts` names them all, from `date` to `lastDate`. `correctedBy` names the posted entries that brought it to exactly 0, `corrected` their amount: don't correct it again. An entry is known by the goods receipt's number, so give a journal entry that corrects one its number as referenceNumber. Before you correct one, look in `unattributed` for entries that name its goods receipt: they may be part of the correction already, and then only the rest is left. A correction without the number, only by stock movements, or of two items that even out isn't seen: ask whether it is done. `unattributed` lists entries on the account no receipt explains (an invoice with no receipt, a journal entry). `balance` is the account's balance (credit − debit), and `ties` is true when the open amounts and the unattributed add up to it. Read-only.",
  input: rnbInput,
  async run(ctx, input: InferShape<typeof rnbInput.shape>) {
    const r = await receivedNotBilled(ctx.fyo, input.asOf);
    const m = moneyToString;
    // As Month end has it: without what an entry has put right since.
    const read = (fyo: Fyo, day: string) =>
      day === input.asOf ? Promise.resolve(r) : receivedNotBilled(fyo, day);
    const left = await vatLeftByOrders(ctx.fyo, input.asOf, read);
    const vat = new Map<string, Money>();
    for (const x of left?.receipts ?? [])
      if (!x.isUnsure) vat.set(x.receipt.receipt, x.amount.abs());
    const discount = new Map<string, Money>();
    const off = await discountLeftByOrders(ctx.fyo, input.asOf, read);
    for (const x of off?.receipts ?? [])
      if (!x.isUnsure) discount.set(x.receipt.receipt, x.amount.abs());
    const isShown = (x: typeof r.receipts[number]) =>
      vat.has(x.receipt) ||
      !x.open.isZero() ||
      !!x.priceDifferences.length ||
      !!x.correctedBy.length ||
      !!x.discountsNotCleared.length;
    return {
      asOf: r.asOf,
      account: r.account,
      receipts: r.receipts.filter(isShown).map((x) => ({
        receipt: x.receipt,
        receipts: x.receipts,
        date: x.date,
        lastDate: x.lastDate,
        party: x.party,
        invoices: x.invoices,
        received: m(x.received),
        billed: m(x.billed),
        corrected: m(x.corrected),
        correctedBy: x.correctedBy,
        open: m(x.open),
        ...(vat.has(x.receipt) ? { vatLeft: m(vat.get(x.receipt)!) } : {}),
        ...(discount.has(x.receipt)
          ? { discountLeft: m(discount.get(x.receipt)!) }
          : {}),
        priceDifferences: x.priceDifferences.map((p) => ({
          item: p.item,
          invoice: p.invoice,
          receiptRate: m(p.receiptRate),
          invoiceRate: m(p.invoiceRate),
          quantity: p.quantity,
          difference: m(p.difference),
        })),
        discountsNotCleared: x.discountsNotCleared.map((d) => ({
          invoice: d.invoice,
          discount: m(d.discount),
          draft: d.draft,
          stale: d.stale,
        })),
      })),
      unattributed: r.unattributed.map((u) => ({
        referenceType: u.referenceType,
        referenceName: u.referenceName,
        amount: m(u.amount),
      })),
      balance: m(r.balance),
      ties: r.ties,
    };
  },
};
