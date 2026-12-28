/**
 * Issue 420: a payment or an entry that pays an invoice of an old file with
 * the nearest whole amount (177.87 for 177.8725), so that a rounding
 * difference goes to the round-off account. Said beside the draft and its
 * approval, as the posting shows that row as 0.00 only. Read live, for display
 * only: not in what is signed, never a refusal.
 */
import type { Fyo } from 'fyo';
import { inexactAt } from 'models/baseModels/Payment/moneyPrecision';
import {
  atMostHalfAUnit,
  heldTaxBelowZero,
  heldTaxPairKey,
} from 'models/baseModels/Invoice/heldTax';
import { alreadyNeeds, WHOLE_CENT_NEED } from 'models/needVersion';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { AgentToolError } from './errors';
import { dateToISO, moneyToString } from './money';
import { companyDecimals } from './tools/imports';
import type { CountsAsPaidView } from './viewTypes';

type Row = Record<string, unknown>;

const noteOf = (v: Omit<CountsAsPaidView, 'note'>) =>
  [
    `${v.invoices.join(', ')} ${
      v.invoices.length > 1 ? 'count' : 'counts'
    } as paid in full. ${v.more ? 'The extra' : 'The rest of'} ${
      v.amount
    } is a rounding difference and goes to ${v.account}.`,
    ...v.tax.map(({ amount, from, to, back }) =>
      back
        ? `Earlier payments moved too much tax, so this also moves ${amount} back, from ${from} to ${to}, on ${v.date}.`
        : `This settles the last of it, so it also moves ${amount} of tax that was still waiting, from ${from} to ${to}, on ${v.date}.`
    ),
    ...(v.earlierMonth
      ? [
          'The last payment was in an earlier month. If a tax return has been filed for it, ask your accountant first.',
        ]
      : []),
    ...(v.needs
      ? [
          `Once it is posted, this company file opens only in Pacioli ${v.needs} or later.`,
        ]
      : []),
  ].join(' ');

/** The company's round-off account, for a draft that needs it. */
export function requireRoundOffAccount(fyo: Fyo): string {
  const account = fyo.singles.AccountingSettings?.roundOffAccount;
  if (account) return String(account);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    'The company has no round-off account, which takes the rounding difference. Ask the Human which expense or income account their accountant names, set it with update_accounting_settings { roundOffAccount }, then draft this again. Nothing was drafted.',
    { field: 'roundOffAccount', settingCode: 'NO_ROUND_OFF_ACCOUNT' }
  );
}

/** What this unposted document leaves to rounding, or null. */
export async function countsAsPaid(
  fyo: Fyo,
  { schemaName, name }: { schemaName: string; name: string }
): Promise<CountsAsPaidView | null> {
  const account = String(fyo.singles.AccountingSettings?.roundOffAccount ?? '');
  const payment = schemaName === ModelNameEnum.Payment;
  if (!account || !(payment || schemaName === ModelNameEnum.JournalEntry))
    return null;
  const money = (value: unknown) => fyo.pesa(String(value || 0));
  const [doc] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['date', ...(payment ? ['roundOff'] : [])],
    filters: { name, submitted: false, cancelled: false },
  })) as Row[];
  if (!doc) return null;
  const rows = (await fyo.db.getAllRaw(
    payment ? ModelNameEnum.PaymentFor : ModelNameEnum.JournalEntryAccount,
    {
      fields: payment
        ? ['referenceName', 'amount']
        : [
            ...['account', 'debit', 'credit', 'referenceName', 'party'],
            ...['heldTaxOf', 'heldTaxOfType', 'heldTaxFrom'],
          ],
      filters: { parent: name },
      orderBy: 'idx',
      order: 'asc',
    }
  )) as Row[];
  const finer = (amount: Money) =>
    !!inexactAt(amount.store, companyDecimals(fyo));
  /** Each invoice can be paid half a unit beside what is open. */
  const isRounding = (rest: Money, count: number) =>
    count > 0 && atMostHalfAUnit(fyo, rest.div(count));
  const net = (row: Row) => money(row.debit).sub(money(row.credit));

  let difference: Money;
  let settled: { name: string; amount: Money }[];
  const tax: CountsAsPaidView['tax'] = [];
  if (payment) {
    difference = money(doc.roundOff);
    settled = rows.map((row) => ({
      name: String(row.referenceName),
      amount: money(row.amount),
    }));
  } else {
    const own = rows.filter((row) => !row.heldTaxOf);
    settled = own
      .filter((row) => row.referenceName)
      .map((row) => ({ name: String(row.referenceName), amount: net(row) }));
    const sum = settled.reduce((all, x) => all.add(x.amount), fyo.pesa(0));
    const off = own
      .filter((row) => row.account === account && !row.referenceName)
      .reduce((all, row) => all.add(net(row)), fyo.pesa(0));
    // What comes off the account: all but the invoices and the round-off.
    const moved = sum.add(off).abs();
    difference = moved.sub(sum.abs());
    const only = moved.isZero();
    // Only the entry's own round-off line, no other money that uses it.
    if (
      off.isZero() ||
      !(only
        ? settled.every(({ amount }) => finer(amount))
        : isRounding(difference, settled.filter((x) => finer(x.amount)).length))
    )
      return null;
    // Without money nobody expects it to move tax.
    // Its generated lines come in pairs that are equal, so each is used once.
    const left = only ? rows.filter((row) => row.heldTaxOf) : [];
    for (const row of [...left].filter((x) => net(x).isPositive())) {
      const at = left.findIndex(
        (x) =>
          x.heldTaxOf === row.heldTaxOf &&
          x.heldTaxFrom === row.heldTaxFrom &&
          net(x).eq(net(row).neg())
      );
      if (at < 0) continue;
      const [other] = left.splice(at, 1);
      tax.push({
        amount: moneyToString(net(row)),
        from: String(row.account),
        to: String(other.account),
        // A sale's tax leaves the account it waits on by a debit, a bill's by
        // a credit. A tax below zero goes the other way (heldTaxNotes.ts).
        back:
          ((row.heldTaxOfType === ModelNameEnum.SalesInvoice) !==
            (row.account === row.heldTaxFrom)) !==
          (
            await heldTaxBelowZero(fyo, {
              schemaName: String(row.heldTaxOfType),
              name: String(row.heldTaxOf),
            })
          ).has(
            heldTaxPairKey(
              String(
                row.account === row.heldTaxFrom ? other.account : row.account
              ),
              String(row.heldTaxFrom)
            )
          ),
      });
    }
  }
  const invoices = [
    ...new Set(
      settled.filter(({ amount }) => finer(amount)).map((one) => one.name)
    ),
  ];
  if (difference.isZero() || !invoices.length) return null;
  const date = dateToISO(doc.date) ?? '';
  const view = {
    invoices,
    amount: moneyToString(difference.abs()),
    more: difference.isPositive(),
    account,
    tax,
    date,
    earlierMonth:
      tax.length > 0 &&
      (await lastSettled(fyo, invoices)).slice(0, 7) < date.slice(0, 7),
    needs:
      payment && !(await alreadyNeeds(fyo, WHOLE_CENT_NEED))
        ? WHOLE_CENT_NEED
        : null,
  };
  return { ...view, note: noteOf(view) };
}

/** The day of the last payment or entry that settled any of these. */
async function lastSettled(fyo: Fyo, invoices: string[]): Promise<string> {
  let last = '';
  for (const [schemaName, table] of [
    [ModelNameEnum.Payment, ModelNameEnum.PaymentFor],
    [ModelNameEnum.JournalEntry, ModelNameEnum.JournalEntryAccount],
  ]) {
    const parents = (await fyo.db.getAllRaw(table, {
      fields: ['parent'],
      filters: { referenceName: ['in', invoices] },
    })) as { parent: string }[];
    if (!parents.length) continue;
    for (const { date } of (await fyo.db.getAllRaw(schemaName, {
      fields: ['date'],
      filters: {
        name: ['in', [...new Set(parents.map(({ parent }) => parent))]],
        submitted: true,
        cancelled: false,
      },
    })) as Row[]) {
      const day = dateToISO(date) ?? '';
      if (day > last) last = day;
    }
  }
  return last || '9999-12';
}

/** Beside one draft or its approval to post. */
export async function withCountsAsPaid(
  fyo: Fyo,
  doc: { schemaName: string; name: string; action?: string }
): Promise<{ countsAsPaid?: CountsAsPaidView }> {
  if (doc.action && doc.action !== 'submit') return {};
  const found = await countsAsPaid(fyo, doc);
  return found ? { countsAsPaid: found } : {};
}

/** Beside a batch of approvals, until it is decided. */
export async function batchCountAsPaid(
  fyo: Fyo,
  items: { schemaName: string; name: string }[],
  status?: string
) {
  if (status !== 'pending') return {};
  // Few of a batch touch the round-off account, if any: only those are read.
  const account = String(fyo.singles.AccountingSettings?.roundOffAccount ?? '');
  if (!account) return {};
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent'],
    filters: { account },
  })) as { parent: string }[];
  const payments = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'roundOff'],
    filters: { submitted: false, cancelled: false },
  })) as Row[];
  const maybe = new Set([
    ...entries.map((x) => `${ModelNameEnum.JournalEntry} ${x.parent}`),
    ...payments
      .filter((x) => Number(x.roundOff))
      .map((x) => `${ModelNameEnum.Payment} ${String(x.name)}`),
  ]);
  const countAsPaid = [];
  for (const { schemaName, name } of items) {
    if (!maybe.has(`${schemaName} ${name}`)) continue;
    const found = await countsAsPaid(fyo, { schemaName, name });
    if (found) countAsPaid.push({ schemaName, name, countsAsPaid: found });
  }
  return countAsPaid.length ? { countAsPaid } : {};
}
