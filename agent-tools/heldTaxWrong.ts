/**
 * Issue 353, Vietnam: invoices settled in full whose payments moved something
 * else than their held VAT to the VAT account. Versions before the correction
 * split what was held in proportion, which goes wrong when a charge below zero
 * on the same account leaves nothing or next to nothing there. Read only.
 *
 * Or whose accountant's entry moved it: one that is linked to the invoice, by
 * hand, where the payments were right.
 *
 * What was moved is every live settlement's part and every linked correcting
 * entry's (models/baseModels/Invoice/heldTaxRows.ts), so an invoice leaves the
 * list once either is put right. An invoice with a credit note isn't listed:
 * its settlements keep their share, and no one amount is right for them.
 *
 * It reads the books as they are now: `toDate` only leaves out later invoices.
 * An earlier month doesn't name one that was put right since.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  hasReturns,
  heldTaxMoved,
  heldTaxMovesOf,
} from 'models/baseModels/Invoice/heldTax';
import { heldTaxRows } from 'models/baseModels/Invoice/heldTaxRows';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { moneyToString } from './money';

export interface HeldTaxWrong {
  schemaName: string;
  name: string;
  /** Accounts, by name: where the VAT was held, and where it belongs. */
  held: string;
  account: string;
  /** What the settlements moved, and what is right. */
  moved: string;
  right: string;
  /** The entry that puts it right instead, when no payment can. */
  amount: string;
  debit: string;
  credit: string;
  /** What moved it, oldest first. */
  settledBy: { schemaName: string; name: string; date: string }[];
}

export async function heldTaxWrong(
  fyo: Fyo,
  toDate: string
): Promise<HeldTaxWrong[]> {
  if (!isVietnamCompany(fyo)) return [];
  const rows = await heldTaxRows(fyo);
  const settlements = rows.filter(
    (r) =>
      r.schemaName !== ModelNameEnum.SalesInvoice &&
      r.schemaName !== ModelNameEnum.PurchaseInvoice
  );
  const out: HeldTaxWrong[] = [];
  for (const row of rows) {
    if (
      row.schemaName !== ModelNameEnum.SalesInvoice &&
      row.schemaName !== ModelNameEnum.PurchaseInvoice
    )
      continue;
    if (row.invoice !== row.name || row.date > toDate) continue;
    const by = settlements.filter(
      (s) =>
        s.invoice === row.name &&
        s.holding === row.holding &&
        s.releasedTo === row.releasedTo
    );
    // Debit less credit on the holding account: nothing is left when right.
    const left = by.reduce((a, s) => a.add(s.amount), row.amount);
    if (left.isZero()) continue;
    const invoice = (await fyo.doc.getDoc(row.schemaName, row.name)) as Invoice;
    if (
      !invoice.outstandingAmount?.isZero() ||
      (await hasReturns(fyo, invoice)) ||
      !(
        by.some((s) => s.correction) ||
        (await splitDiffers(fyo, invoice, row.holding, row.releasedTo))
      ) ||
      // A payment of several invoices from before issue 229: not known.
      !(await heldTaxMoved(fyo, row, { schemaName: '', name: '' }, []))
    )
      continue;
    const sale = row.schemaName === ModelNameEnum.SalesInvoice;
    const right = sale ? row.amount.neg() : row.amount;
    const toMove = sale ? left.neg() : left;
    // A sale's VAT leaves the holding account by a debit, a bill's by a credit.
    const [debit, credit] =
      toMove.isPositive() === sale
        ? [row.holding, row.releasedTo]
        : [row.releasedTo, row.holding];
    out.push({
      schemaName: row.schemaName,
      name: row.name,
      held: row.holding,
      account: row.releasedTo,
      moved: moneyToString(right.sub(toMove)),
      right: moneyToString(right),
      amount: moneyToString(toMove.abs()),
      debit,
      credit,
      settledBy: by.map(({ schemaName, name, date }) => ({
        schemaName,
        name,
        date,
      })),
    });
  }
  return out;
}

/** Whether versions before issue 353 moved another part of it. */
async function splitDiffers(
  fyo: Fyo,
  invoice: Invoice,
  account: string,
  to: string
): Promise<boolean> {
  const at = async (inProportion: boolean) =>
    (await heldTaxMovesOf(fyo, invoice, inProportion)).find(
      (m) => m.account === account && m.payment_account === to
    )?.amount;
  const [now, before] = [await at(false), await at(true)];
  return !!now && !!before && !now.eq(before);
}
