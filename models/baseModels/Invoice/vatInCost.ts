/**
 * Pacioli (issue 287): the input VAT of a company that can't deduct it.
 *
 * A micro-enterprise paying VAT as a percentage of revenue (Circular 58/2026,
 * tax groups 1 and 2), a household business, an individual landlord and a
 * company on the direct method don't deduct the VAT on what they buy (VAT Law
 * 48/2024, Art. 11 and 12): it is part of the cost. Their bill keeps its lines, tax rows and total as the
 * supplier printed them; only the posting differs. Each line is debited with
 * its share of the VAT, and no row goes to 133, nor is held for it until the
 * bill is paid: paying it moves none (heldTax.ts).
 *
 * - **The day** is when the VAT arose: the bill's own invoice date, else its
 *   date.
 * - **What a bill did is stored on it** (`vatPostedTo`), set by its submit
 *   and never changed. Empty is "posted as before": to 133. A return follows its
 *   bill, whatever the company is by then.
 * - **A company whose method isn't known** posts as before: a
 *   micro-enterprise with no group in force on the day, or another company
 *   that hasn't saved its VAT method (models/vatMethod.ts decides).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { whoCannotDeductOn } from 'models/vatMethod';
import type { Money } from 'pesa';
import { roundHalfAwayFromZero } from 'utils/currency';
import { storedCalendarDate } from 'utils/dates';
import { decimalsOf } from 'models/inventory/valuation';
import { foreignBaseAmounts } from './foreignInvoice';
import type { Invoice } from './Invoice';
import { isVietnamCompany } from './vietnamInvoice';

/** True when the company is known not to deduct input VAT on the day. */
export const cannotDeductVatOn = async (
  fyo: Fyo,
  day: string
): Promise<boolean> => !!(await whoCannotDeductOn(fyo, day));

/** The day the bill's VAT arose. */
export const vatDayOf = (invoice: Doc): string | null =>
  storedCalendarDate(
    ((invoice.invoiceDate as Date | string | undefined) || invoice.date) as
      | Date
      | string
  ) ?? null;

/** Whether a posted bill's stored `vatPostedTo` is the cost. */
async function storedVatInCost(fyo: Fyo, name: string): Promise<boolean> {
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['vatPostedTo'],
      filters: { name },
    })) as { vatPostedTo?: unknown }[]
  )[0];
  return row?.vatPostedTo === 'Cost';
}

/**
 * Whether the purchase invoice's VAT is posted to its lines: as stored once
 * posted, as its bill's for a return, else by the rule on its day.
 */
export async function vatGoesToCost(invoice: Invoice): Promise<boolean> {
  const { fyo } = invoice;
  if (
    invoice.schemaName !== ModelNameEnum.PurchaseInvoice ||
    !isVietnamCompany(fyo)
  )
    return false;
  if (invoice.keepsStoredAmounts && invoice.name)
    return await storedVatInCost(fyo, invoice.name);
  if (invoice.isReturn)
    return await storedVatInCost(fyo, String(invoice.returnAgainst));
  const day = vatDayOf(invoice);
  return !!day && (await cannotDeductVatOn(fyo, day));
}

/** The company's accounts under 133, by their number. */
async function under133(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber'],
  })) as { name: string; accountNumber?: string | null }[];
  return new Set(
    rows
      .filter((r) => String(r.accountNumber ?? '').startsWith('133'))
      .map((r) => r.name)
  );
}

type TaxTarget = { parent: string; account: string; payment_account?: unknown };

/** Whether a template's row holds its tax until payment, for one of `on`. */
const heldFor = (d: TaxTarget, on: Set<string>) =>
  !!d.payment_account &&
  d.payment_account !== d.account &&
  on.has(String(d.payment_account));

/**
 * The tax rows with input VAT, by index: on an account under 133, or held on
 * another one until the bill is paid, to go there then (issue 191). One whose
 * account also holds or takes another tax of this bill is left as it is.
 */
async function deductibleRows(invoice: Invoice): Promise<Set<number>> {
  const { fyo } = invoice;
  const taxes = invoice.taxes ?? [];
  if (!taxes.length) return new Set();
  const ours = await under133(fyo);
  const used = [
    ...new Set((invoice.items ?? []).map((i) => i.tax).filter(Boolean)),
  ] as string[];
  const targets = used.length
    ? ((await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
        fields: ['parent', 'account', 'payment_account'],
        filters: { parent: ['in', used] },
      })) as TaxTarget[])
    : [];
  const held = (account: string) => {
    const at = targets.filter((d) => d.account === account);
    return at.length > 0 && at.every((d) => heldFor(d, ours));
  };
  return new Set(
    taxes.flatMap((r, i) =>
      ours.has(String(r.account)) || held(String(r.account)) ? [i] : []
    )
  );
}

/** The accounts under 133, and those that hold VAT for one until payment. */
export async function inputVatOn(fyo: Fyo) {
  const ours = await under133(fyo);
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['parent', 'account', 'payment_account'],
  })) as TaxTarget[];
  const holding = rows.filter((d) => heldFor(d, ours)).map((d) => d.account);
  return { ours, holding: new Set(holding) };
}

export interface VatInCost {
  /** Each line's share, by the line's index; signed as the document is. */
  shares: Map<number, Money>;
  /** The tax rows that are in the lines, by index: not posted themselves. */
  rows: Set<number>;
}

/**
 * The shares, in the company's currency: each tax row over the lines that
 * carry its tax, by their posted amounts, the last line taking what rounding
 * leaves, so that they add up to the row. Null when the VAT posts as before.
 */
export async function vatInCostOf(invoice: Invoice): Promise<VatInCost | null> {
  if (!(await vatGoesToCost(invoice))) return null;
  const rows = await deductibleRows(invoice);
  return rows.size ? await taxRowShares(invoice, rows) : null;
}

/**
 * The shares of these tax rows (by index), as above; also a sale's (issue
 * 321). Null when none of them can be shared.
 */
export async function taxRowShares(
  invoice: Invoice,
  rows: Set<number>
): Promise<VatInCost | null> {
  // What the lines and the tax rows post, in the company's currency
  // (PurchaseInvoice.buildPosting).
  await invoice.loadTaxBase();
  const fx = invoice.isMultiCurrency ? foreignBaseAmounts(invoice) : null;
  const rate = invoice.exchangeRate ?? 1;
  const decimals = decimalsOf(invoice.fyo);
  const posted = {
    lines: invoice
      .getPostedLineAmounts()
      .lines.map((l, i) => fx?.lines[i] ?? l.mul(rate)),
    taxes: (invoice.taxes ?? []).map(
      (r, j) => fx?.taxes[j] ?? r.amount!.mul(rate)
    ),
  };
  const { fyo } = invoice;
  const zero = fyo.pesa(0);
  const items = invoice.items ?? [];
  const taxes = [...new Set(items.map((i) => i.tax).filter(Boolean))];
  const details = taxes.length
    ? ((await fyo.db.getAllRaw('TaxDetail', {
        fields: ['parent', 'account', 'rate'],
        filters: { parent: ['in', taxes as string[]] },
      })) as { parent: string; account: string; rate: unknown }[])
    : [];
  const shares = new Map<number, Money>();
  for (const j of rows) {
    const row = invoice.taxes![j];
    const amount = posted.taxes[j];
    if (amount.isZero()) continue;
    const carries = (tax: unknown, sameRate: boolean) =>
      details.some(
        (d) =>
          d.parent === tax &&
          d.account === row.account &&
          (!sameRate || Number(d.rate) === Number(row.rate))
      );
    const all = items.map((_, i) => i);
    const pick = (test: (i: number) => boolean) =>
      all.filter((i) => test(i) && !posted.lines[i].isZero());
    // A stated amount's row may hold a rate no line has: its account then,
    // and with none of that either, every line.
    const lines = [
      pick((i) => carries(items[i].tax, true)),
      pick((i) => carries(items[i].tax, false)),
      pick(() => true),
    ].find((l) => l.length);
    if (!lines) {
      rows.delete(j);
      continue;
    }
    const whole = lines.reduce((a, i) => a.add(posted.lines[i]), zero);
    let given = zero;
    lines.forEach((i, n) => {
      const share =
        n === lines.length - 1 || whole.isZero()
          ? amount.sub(given)
          : roundHalfAwayFromZero(
              amount.mul(posted.lines[i]).div(whole),
              decimals
            );
      given = given.add(share);
      shares.set(i, (shares.get(i) ?? zero).add(share));
    });
  }
  return rows.size ? { shares, rows } : null;
}

/**
 * An older Pacioli has no `vatPostedTo`, and drops the column when it opens a
 * file. The ledger still says what each bill did: one with VAT on 133 in its
 * tax rows, or held for it, and no entry there has it in its lines. Finds those posted bills
 * and fills the field; one with an entry on 133 stays empty, "as before".
 * No figure and no ledger row changes. Returns the bills filled.
 */
export async function restoreVatInCost(fyo: Fyo): Promise<string[]> {
  if (!isVietnamCompany(fyo)) return [];
  const { PurchaseInvoice, TaxSummary, AccountingLedgerEntry } = ModelNameEnum;
  const { ours, holding } = await inputVatOn(fyo);
  const accounts = [...new Set([...ours, ...holding])];
  const empty = (
    (await fyo.db.getAllRaw(PurchaseInvoice, {
      fields: ['name'],
      filters: { submitted: true, vatPostedTo: null },
    })) as { name: string }[]
  ).map((r) => r.name);
  if (!accounts.length || !empty.length) return [];
  const account = ['in', accounts] as [string, string[]];
  const onLedger = new Set(
    (
      (await fyo.db.getAllRaw(AccountingLedgerEntry, {
        fields: ['referenceName'],
        filters: { referenceType: PurchaseInvoice, account },
      })) as { referenceName: string }[]
    ).map((r) => r.referenceName)
  );
  const vat = new Map<string, Money>();
  for (const r of (await fyo.db.getAllRaw(TaxSummary, {
    fields: ['parent', 'amount'],
    filters: { parentSchemaName: PurchaseInvoice, account },
  })) as { parent: string; amount?: string | null }[])
    vat.set(
      r.parent,
      (vat.get(r.parent) ?? fyo.pesa(0)).add(fyo.pesa(String(r.amount ?? 0)))
    );
  const found = empty
    .filter((n) => !onLedger.has(n) && !(vat.get(n)?.isZero() ?? true))
    .sort();
  if (found.length)
    await withDbTransaction(fyo, async () => {
      for (const name of found)
        await fyo.db.update(PurchaseInvoice, { name, vatPostedTo: 'Cost' });
    });
  return found;
}
