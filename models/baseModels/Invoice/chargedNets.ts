/**
 * Issue 384: what each line of a posted invoice charged, less its discounts
 * and before tax, where an earlier version changed its lines after it posted.
 *
 * Where a line's discount posts on the line's own account (a Vietnam company,
 * before tax), the ledger has that sum per account. The lines that nobody
 * changed still say theirs; what is left on the account is the changed ones'.
 * Taken only if the invoice's own tax agrees with it.
 */
import { isVietnamCompany } from './vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { movedInvoice } from './approvedLines';
import type { InvoiceItem } from '../InvoiceItem/InvoiceItem';
import type { Invoice } from './Invoice';

/** Magnitudes, a line each. Null where its lines are right, or it can't be told. */
export async function chargedNets(original: Invoice): Promise<Money[] | null> {
  const { fyo } = original;
  if (
    !isVietnamCompany(fyo) ||
    original.discountAfterTax ||
    original.isMultiCurrency ||
    original.redeemLoyaltyPoints
  )
    return null;
  const moved = await movedInvoice(original);
  if (!moved || typeof moved === 'string' || !moved.money) return null;

  const none = fyo.pesa(0);
  const items = original.items ?? [];
  const changed = new Set(moved.lines.map(({ at }) => at));
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      referenceType: original.schemaName,
      referenceName: original.name!,
      reverted: false,
    },
  })) as { account: string; debit: string; credit: string }[];

  const postedOn = (accounts: (string | undefined)[]) =>
    rows
      .filter(({ account }) => accounts.includes(account))
      .reduce((sum, row) => sum.add(row.debit).sub(row.credit), none)
      .abs();
  // One that posted its whole discount on an account of its own: not on lines.
  const own = original.discountAccount;
  if (own && rows.some(({ account }) => account === own)) return null;
  // A discount on the whole invoice takes the same part of every line. By what
  // posted, not by the lines: the changed one's price is no longer the one.
  const income = postedOn(items.map((item) => item.account as string));
  const whole = original.setDiscountAmount
    ? (original.discountAmount ?? none).abs()
    : none;
  const before = income.add(whole);
  const net = (item: InvoiceItem) => {
    const its = (item.amount ?? none)
      .abs()
      .sub(original.getDiscountAmount(item).abs());
    if (!original.setDiscountAmount)
      return its.sub(its.percent(original.discountPercent ?? 0));
    return before.isZero() ? its : its.mul(income).div(before);
  };
  const nets = items.map((item) => original.roundToMinorUnit(net(item)));

  for (const account of new Set(items.map((item) => item.account))) {
    const its = items.flatMap((item, i) =>
      item.account === account ? [i] : []
    );
    const those = its.filter((i) => changed.has(i));
    if (!those.length) continue;
    const posted = postedOn([account]);
    const rest = its
      .filter((i) => !changed.has(i))
      .reduce((sum, i) => sum.sub(nets[i]), posted);
    const amounts = those.map((i) => (items[i].amount ?? none).abs());
    const all = amounts.reduce((a, b) => a.add(b), none);
    if (rest.isNegative() || rest.gt(all) || all.isZero()) return null;
    let left = rest;
    those.forEach((i, k) => {
      nets[i] =
        k === those.length - 1
          ? left
          : original.roundToMinorUnit(rest.mul(amounts[k]).div(all));
      left = left.sub(nets[i]);
    });
  }
  return (await taxAgrees(original, nets)) ? nets : null;
}

/** Whether these sums, at their lines' rates, come to the tax that posted. */
async function taxAgrees(original: Invoice, nets: Money[]): Promise<boolean> {
  const none = original.fyo.pesa(0);
  let tax = none;
  for (const [i, item] of (original.items ?? []).entries())
    tax = tax.add(nets[i].percent(await original.lineTaxRate(item)));
  const posted = (original.taxes ?? []).reduce(
    (sum, row) => sum.add(row.amount ?? none),
    none
  );
  const most = original.minorUnit.mul(nets.length + 1);
  return !tax.sub(posted.abs()).abs().gt(most);
}
