/**
 * Issue 235 (tax cash planning, research/advisory/02-spec-tax-cash.md rev 3):
 * one engine, the tax calendar. Every tax and contribution payment the
 * company owes, with its amount and basis, due date and rule, what was paid
 * against it as at asOf, and its status; credits, unknowns with the fact
 * that would size them, per-account ties and the statutory late charges.
 *
 * Round 1: Vietnam (tax/vn.ts) and a country with no rules (§5.4). US and
 * Singapore come in round 2, `spendable` and the forecast option in round 3.
 *
 * Read-only: nothing is posted, drafted, saved or filed. Everything is as
 * at the end of asOf, read from calendar strings: nothing depends on today.
 */
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { statedFiscalYear } from 'models/fiscalYear';
import { cashFlowData } from 'reports/statements/cashFlow';
import { ZERO, Units } from '../decimal';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { ToolContext } from '../types';
import {
  creditBalance,
  money,
  Obligation,
  obligation,
  obligationOut,
  statusOf,
  u,
  unpaidOf,
} from './tax/common';
import { CountryAnswer, vietnam, VatFrequency, windowStart } from './tax/vn';
import type { Horizon } from './forecast';
import { rowsOf } from './forecast';

export interface StatedObligation {
  label: string;
  amount: string;
  dueDate?: string;
  layer: 1 | 2 | 3;
  account?: string;
}

export interface TaxCalendarArgs {
  asOf: string;
  horizon: Horizon;
  vatFrequency?: VatFrequency;
  annualEstimate?: string;
  annualFinalised?: string;
  insuranceAccounts?: { bhxh?: string; bhyt?: string; bhtn?: string };
  stated?: StatedObligation[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (d: string) => {
  if (!DATE.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
};

function amountOf(field: string, v: string | undefined): Units | undefined {
  if (v === undefined) return undefined;
  const x = u(v);
  if (!/^\d+(\.\d{1,2})?$/.test(v.trim()))
    throw fieldError(
      field,
      `"${v}" is not an amount (digits, up to 2 decimals)`
    );
  return x;
}

/** The calendar as the tool returns it (also what round 3 builds on). */
export async function taxCalendar(ctx: ToolContext, args: TaxCalendarArgs) {
  const { fyo } = ctx;
  const { asOf } = args;
  if (!isDate(asOf))
    throw fieldError('asOf', `"${asOf}" is not a date (YYYY-MM-DD)`);
  if (!(await statedFiscalYear(fyo)))
    throw fieldError(
      'asOf',
      'the company has no fiscal year set, so its books have no year to be read in; set it in the company settings first',
      'BUSINESS_RULE_VIOLATION',
      { sourceCode: 'NO_FISCAL_YEAR' }
    );
  const annualEstimate = amountOf('annualEstimate', args.annualEstimate);
  const annualFinalised = amountOf('annualFinalised', args.annualFinalised);
  const spans = rowsOf(asOf, args.horizon);
  const horizonEnd = spans[spans.length - 1].toDate;
  const currency = companyCurrency(fyo);

  // The cash forecast's cash accounts, so payments and cash agree (§4.4).
  const cash = await cashFlowData(fyo, [{ fromDate: asOf, toDate: asOf }]);
  const bankOrCash = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: ['in', ['Bank', 'Cash']] } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  const cashSets = { cash: new Set(cash.cashAccounts), bankOrCash };

  const country = String(fyo.singles.SystemSettings?.countryCode ?? '');
  let ans: CountryAnswer;
  if (country === 'vn')
    ans = await vietnam(
      ctx,
      asOf,
      {
        vatFrequency: args.vatFrequency,
        annualEstimate,
        annualFinalised,
        insuranceAccounts: args.insuranceAccounts,
      },
      cashSets
    );
  else ans = await noRules(ctx, asOf, country);

  // Stated obligations (§6): never on an account the calendar covers.
  for (const [i, st] of (args.stated ?? []).entries()) {
    if (st.account) {
      const acc = await resolveAccount(ctx, st.account);
      if (!acc)
        throw fieldError(`stated[${i}].account`, `no account "${st.account}"`);
      if (ans.coveredAccounts.includes(acc))
        throw fieldError(
          `stated[${i}].account`,
          `${st.account} is already read by the calendar: a stated obligation on it would count it twice`,
          'VALIDATION_ERROR',
          { reason: 'STATED_ACCOUNT_COVERED' }
        );
    }
    if (st.dueDate !== undefined && !isDate(st.dueDate))
      throw fieldError(`stated[${i}].dueDate`, `"${st.dueDate}" is not a date`);
    const amount = amountOf(`stated[${i}].amount`, st.amount) as Units;
    ans.obligations.push(
      obligation({
        id: `stated-${i + 1}`,
        kind: 'stated',
        label: st.label,
        country: null,
        period: null,
        accounts: st.account ? [st.account] : [],
        amount,
        currency,
        basis: 'stated',
        method: 'stated',
        source: `stated in the call (stated[${i}])`,
        date: st.dueDate
          ? {
              used: st.dueDate,
              basis: 'stated',
              source: `stated in the call (stated[${i}].dueDate)`,
            }
          : { used: null, basis: 'none', reason: 'no due date stated' },
        layer: st.layer,
        queue: null,
      })
    );
  }

  const order = (o: Obligation) => o.date.used ?? '9999-99-99';
  const all = [...ans.obligations].sort(
    (a, b) =>
      order(a).localeCompare(order(b)) ||
      (a.period?.from ?? '').localeCompare(b.period?.from ?? '') ||
      a.id.localeCompare(b.id)
  );
  const sized = all.filter((o) => o.basis !== 'unknown');
  return {
    preview:
      'A preview from the books: a person checks each amount and date before paying. Nothing is filed or paid here.',
    asOf,
    horizon: { kind: args.horizon, from: spans[0].fromDate, to: horizonEnd },
    currency,
    country: country || null,
    listedFrom: windowStart(asOf),
    obligations: sized
      .filter((o) => statusOf(o, asOf) !== 'credit')
      .map((o) => ({
        ...obligationOut(o, asOf),
        inHorizon: !!o.date.used && o.date.used <= horizonEnd,
      })),
    credits: sized
      .filter((o) => statusOf(o, asOf) === 'credit')
      .map((o) => obligationOut(o, asOf)),
    unknown: all
      .filter((o) => o.basis === 'unknown')
      .map((o) => obligationOut(o, asOf)),
    overpaid: ans.overpaid.map((x) => ({
      queue: x.queue,
      amount: money(x.amount),
      note: 'paid beyond every amount owed: a credit on the account, never cash',
    })),
    filingDates: ans.filingDates,
    citEightyPercent: ans.citLine,
    ties: ans.ties.map((t) => {
      // §8.6: what was paid beyond every amount is a credit on the account.
      const over = ans.overpaid
        .filter((x) => x.queue === t.queue)
        .reduce((a, x) => a + x.amount, ZERO);
      // K3: a CIT remainder not yet booked is owed but not on 3334.
      const notBooked = t.notBooked ?? ZERO;
      const expected = t.unpaid - over - notBooked;
      return {
        queue: t.queue,
        accounts: t.accounts,
        balance: money(t.balance),
        unpaid: money(t.unpaid),
        ...(over !== ZERO ? { overpaid: money(over) } : {}),
        ...(notBooked !== ZERO ? { notBooked: money(notBooked) } : {}),
        difference: money(t.balance - expected),
        ties: t.balance === expected,
      };
    }),
    totals: {
      unpaid: money(sized.reduce((a, o) => a + unpaidOf(o), ZERO)),
      overdue: money(
        sized
          .filter((o) => statusOf(o, asOf) === 'overdue')
          .reduce((a, o) => a + unpaidOf(o), ZERO)
      ),
    },
    lateCharges: ans.lateCharges,
    choices: ans.choices,
    issues: ans.issues,
    assumptions: [
      'Everything is as at the end of asOf: a payment counts only when dated on or before it, and every tool read is cut to it.',
      'The date used is the last day the payment can be made without a charge, never later; a weekend moves it only where the rule says so (onWeekend marks one that does not move).',
      ...ans.assumptions,
    ],
    cannotKnow: [
      'tax on sales, purchases and payroll after asOf',
      'late charges as amounts: only the rates and their sources are given',
      ...ans.cannotKnow,
    ],
  };
}

async function resolveAccount(ctx: ToolContext, ref: string) {
  const byCode = await getAccountByCode(ctx.fyo, ref);
  if (byCode) return byCode.name;
  return (await ctx.fyo.db.exists('Account', ref)) ? ref : null;
}

/**
 * §5.4: a country this calendar holds no rules for. Its liability tax
 * accounts (leaves, rootType Liability, accountType Tax) are listed with
 * their balance, undated. Input-tax assets are never read.
 */
async function noRules(
  ctx: ToolContext,
  asOf: string,
  country: string
): Promise<CountryAnswer> {
  const { fyo } = ctx;
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
    filters: {
      rootType: 'Liability',
      accountType: 'Tax',
      isGroup: false,
    } as never,
  })) as { name: string; accountNumber?: string }[];
  const obligations: Obligation[] = [];
  for (const a of accounts) {
    const b = await creditBalance(fyo, a.name, asOf);
    if (b === ZERO) continue;
    obligations.push(
      obligation({
        id: `tax-${a.name}`,
        kind: 'tax',
        label: a.name,
        country: country || null,
        period: null,
        accounts: [a.accountNumber || a.name],
        amount: b,
        currency: companyCurrency(fyo),
        basis: 'owed',
        method: 'ledgerMovement',
        source: `${a.name}: its balance at ${asOf}`,
        date: {
          used: null,
          basis: 'none',
          reason: `no tax calendar for ${country || 'this country'}`,
        },
        layer: null,
        queue: null,
      })
    );
  }
  return {
    obligations,
    filingDates: [],
    ties: [],
    overpaid: [],
    issues: [],
    choices: {},
    lateCharges: [],
    citLine: null,
    coveredAccounts: accounts.map((a) => a.name),
    assumptions: [],
    cannotKnow: [
      `due dates: Pacioli holds no tax calendar for ${
        country || 'this country'
      }`,
    ],
  };
}
