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
import { moneyToString } from '../money';
import { sayAmount } from './bridge';
import { ZERO, Units } from '../decimal';
import { fieldError } from '../errors';
import { companyCurrency } from '../helpers';
import { ToolContext } from '../types';
import {
  creditBalance,
  money,
  Obligation,
  sum,
  obligation,
  obligationOut,
  countedOf,
  statusOf,
  u,
  unpaidOf,
} from './tax/common';
import {
  CountryAnswer,
  VatFrequency,
  vatPaidForWhat,
  vietnam,
  windowStart,
} from './tax/vn';
import { cashSetsOf } from './tax/cashSets';
import {
  SalesTaxFrequency,
  SalesTaxStatement,
  unitedStates,
  UsFacts,
} from './tax/us';
import { SgFacts, singapore } from './tax/sg';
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
  /** US (§5.2): the 941 deposit schedule where the books lack the lookback. */
  depositSchedule?: 'monthly' | 'semiweekly';
  /** US (§5.2): each sales tax account's filing frequency and due day. */
  salesTax?: {
    account: string;
    frequency: SalesTaxFrequency;
    /** "1"–"31" or "last". */
    dueDay: string;
  }[];
  /** US (§5.2): a C corporation's estimated tax and balance due. */
  corporateTax?: {
    annualEstimate?: string;
    balanceDue?: { amount: string; dueDate: string };
  };
  /** Singapore (§5.3): the GST period in months, aligned to the year's end. */
  gstPeriodMonths?: number;
  /** Singapore (§5.3): a Notice of Assessment date or a GIRO plan. */
  sgCit?: { noticeDate?: string; giro?: { date: string; amount: string }[] };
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
  const cashSets = await cashSetsOf(fyo, asOf, cash);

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
  else if (country === 'us') {
    ans = emptyAnswer();
    await unitedStates(ctx, asOf, await usFacts(ctx, args), cashSets, ans);
  } else if (country === 'sg') {
    ans = emptyAnswer();
    await singapore(ctx, asOf, sgFacts(args), cashSets, ans);
  } else ans = await noRules(ctx, asOf, country);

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

  // A union fee without a day is of before April 2026: its time has passed.
  const order = (o: Obligation) =>
    o.date.used ??
    (o.kind === 'trade-union fee' ? o.period?.to : null) ??
    '9999-99-99';
  const all = [...ans.obligations].sort(
    (a, b) =>
      order(a).localeCompare(order(b)) ||
      (a.period?.from ?? '').localeCompare(b.period?.from ?? '') ||
      a.id.localeCompare(b.id)
  );
  const sized = all.filter((o) => o.basis !== 'unknown');
  // By the amount: a credit can also be one to check.
  const isCredit = (o: Obligation) => o.amount !== null && o.amount < ZERO;
  const cashNow = u(moneyToString(cash.closingCash[0]));
  // Issue 393: in Vietnam, on books in another currency, what the returns give
  // is in đồng. The two are never added.
  const twoCurrencies = country === 'vn' && currency !== 'VND';
  const inBooks = sized.filter((o) => o.currency === currency);
  const inDong = sized.filter((o) => o.currency !== currency);
  const totalsOf = (its: Obligation[]) => ({
    unpaid: money(its.reduce((a, o) => a + countedOf(o), ZERO)),
    overdue: money(
      its
        .filter((o) => statusOf(o, asOf) === 'overdue')
        .reduce((a, o) => a + countedOf(o), ZERO)
    ),
  });
  const spendable = spendableOf(
    all,
    cashNow,
    asOf,
    ans.held.length > 0,
    twoCurrencies ? currency : null,
    // What is still to be booked is on no account: the final remainder.
    (o) =>
      o.kind !== 'CIT final' &&
      ans.ties.some(
        (t) =>
          t.balance !== ZERO && t.accounts.some((a) => o.accounts.includes(a))
      )
  );
  /** Paid beyond the listed periods, and the accounts show more to pay. */
  const moreToPay = new Set<string>();
  const ties = ans.ties.map((t) => {
    // §8.6: what was paid beyond every amount is a credit on the account.
    if (t.notCompared)
      return {
        queue: t.queue,
        accounts: t.accounts,
        balance: money(t.balance),
        compared: false,
        reason: t.notCompared,
      };
    const over = ans.overpaid
      .filter((x) => x.queue === t.queue)
      .reduce((a, x) => a + x.amount, ZERO);
    // K3: a CIT remainder not yet booked is owed but not on 3334.
    const notBooked = t.notBooked ?? ZERO;
    // Issue 298: on 1331, but no return deducts it.
    const contractorVat = t.contractorVat ?? ZERO;
    // Issue 381: to pay for a car, until its entry has posted.
    const carLimit = t.carLimit ?? ZERO;
    // Issue 403: the same as a contractor's, for VAT paid at customs.
    const importVat = t.importVat ?? ZERO;
    // Issue 403: what recorded returns were filed with, beyond the books.
    const filed = t.filed ?? ZERO;
    // Issue 455: in the owner's own [37] and [38], and on no account.
    const stated = t.stated ?? ZERO;
    // Issue 410: paid for one of two, or to come in from the insurer.
    const notPlaced = t.notPlaced ?? ZERO;
    const toComeIn = t.toComeIn ?? ZERO;
    const expected =
      t.unpaid -
      over -
      notBooked -
      contractorVat -
      carLimit -
      importVat -
      filed -
      stated -
      notPlaced -
      toComeIn;
    // Issue 419: a period that isn't known explains a difference by itself.
    const paidForWhat = all.some(
      (o) => o.queue === t.queue && o.basis === 'unknown'
    )
      ? null
      : vatPaidForWhat(t, t.balance - expected, over, money);
    if (paidForWhat) {
      ans.issues.push(paidForWhat);
      if (t.balance > expected) moreToPay.add(t.queue);
    }
    return {
      queue: t.queue,
      accounts: t.accounts,
      balance: money(t.balance),
      unpaid: money(t.unpaid),
      ...(over !== ZERO ? { overpaid: money(over) } : {}),
      ...(notBooked !== ZERO ? { notBooked: money(notBooked) } : {}),
      ...(contractorVat !== ZERO
        ? { contractorVat: money(contractorVat) }
        : {}),
      ...(carLimit !== ZERO ? { carLimit: money(carLimit) } : {}),
      ...(importVat !== ZERO ? { importVat: money(importVat) } : {}),
      ...(filed !== ZERO ? { filed: money(filed) } : {}),
      ...(stated !== ZERO ? { stated: money(stated) } : {}),
      ...(notPlaced !== ZERO ? { notPlaced: money(notPlaced) } : {}),
      ...(toComeIn !== ZERO ? { toComeIn: money(toComeIn) } : {}),
      difference: money(t.balance - expected),
      ties: t.balance === expected,
    };
  });
  return {
    preview:
      'A preview from the books: a person checks each amount and date before paying. Nothing is filed or paid here.',
    asOf,
    horizon: { kind: args.horizon, from: spans[0].fromDate, to: horizonEnd },
    currency,
    country: country || null,
    listedFrom: windowStart(asOf),
    obligations: sized
      .filter((o) => !isCredit(o))
      .map((o) => ({
        ...obligationOut(o, asOf),
        inHorizon: !!o.date.used && o.date.used <= horizonEnd,
      })),
    credits: sized.filter(isCredit).map((o) => obligationOut(o, asOf)),
    unknown: all
      .filter((o) => o.basis === 'unknown')
      .map((o) => obligationOut(o, asOf)),
    overpaid: ans.overpaid.map((x) => {
      // Issue 393: a payment can be for an amount that isn't known yet.
      const open = all.filter(
        (o) => o.basis === 'unknown' && o.queue === x.queue
      );
      return {
        queue: x.queue,
        amount: money(x.amount),
        ...(twoCurrencies ? { currency: x.currency ?? currency } : {}),
        ...(open.length ? { notKnown: open.map((o) => o.id) } : {}),
        note: moreToPay.has(x.queue)
          ? 'paid beyond the periods listed here, but no credit: the accounts show more to pay than those leave unpaid (issues, VAT_PAID_FOR_WHICH_PERIOD)'
          : open.length
          ? 'paid beyond the amounts that are known. It can be for one that isn’t known yet (notKnown), so nobody can say yet that too much was paid'
          : 'paid beyond every amount owed: a credit on the account, never cash',
      };
    }),
    // Issue 293: named by VAT period; in none of the amounts here.
    ...(ans.notByBank?.length
      ? {
          notByBank: {
            periods: ans.notByBank,
            note: 'Purchases of 5 million đồng or more, VAT included, not paid by bank: `off` is VAT that may not be deductible, `back` VAT that can be deducted again. No amount of this calendar counts them. get_vat_return lists the bills.',
          },
        }
      : {}),
    filingDates: ans.filingDates,
    // §4.5, §8.4: held tax by holding account; its amounts as money.
    held: ans.held.map((h) => ({
      ...h,
      held: money(h.held as Units),
      documents: ((h.documents ?? []) as { held: Units }[]).map((d) => ({
        ...d,
        held: money(d.held),
      })),
    })),
    citEightyPercent: ans.citLine,
    ties,
    totals: {
      ...totalsOf(inBooks),
      ...(twoCurrencies ? { inVnd: totalsOf(inDong) } : {}),
    },
    spendable,
    // Round 3: the accounts the calendar reads (the forecast's recurring
    // journal templates are matched against them, §4.6).
    coveredAccounts: [...new Set(ans.coveredAccounts)].sort(),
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

/** An empty country answer, for an engine to fill. */
function emptyAnswer(): CountryAnswer {
  return {
    obligations: [],
    filingDates: [],
    ties: [],
    overpaid: [],
    issues: [],
    choices: {},
    lateCharges: [],
    citLine: null,
    held: [],
    coveredAccounts: [],
    assumptions: [],
    cannotKnow: [],
  };
}

/** The US facts, checked (§5.2). */
async function usFacts(
  ctx: ToolContext,
  args: TaxCalendarArgs
): Promise<UsFacts> {
  const salesTax: SalesTaxStatement[] = [];
  for (const [i, st] of (args.salesTax ?? []).entries()) {
    const account = await resolveAccount(ctx, st.account);
    if (!account)
      throw fieldError(`salesTax[${i}].account`, `no account "${st.account}"`);
    if (salesTax.some((x) => x.account === account))
      throw fieldError(`salesTax[${i}].account`, `${account} is stated twice`);
    const day = st.dueDay === 'last' ? 'last' : Number(st.dueDay);
    if (day !== 'last' && !(Number.isInteger(day) && day >= 1 && day <= 31))
      throw fieldError(
        `salesTax[${i}].dueDay`,
        `"${String(st.dueDay)}" is not a day of the month (1 to 31, or "last")`
      );
    salesTax.push({ account, frequency: st.frequency, dueDay: day });
  }
  const ct = args.corporateTax;
  if (ct?.balanceDue && !isDate(ct.balanceDue.dueDate))
    throw fieldError(
      'corporateTax.balanceDue.dueDate',
      `"${ct.balanceDue.dueDate}" is not a date`
    );
  return {
    depositSchedule: args.depositSchedule,
    salesTax,
    corporateTax: ct
      ? {
          annualEstimate: amountOf(
            'corporateTax.annualEstimate',
            ct.annualEstimate
          ),
          ...(ct.balanceDue
            ? {
                balanceDue: {
                  amount: amountOf(
                    'corporateTax.balanceDue.amount',
                    ct.balanceDue.amount
                  ) as Units,
                  dueDate: ct.balanceDue.dueDate,
                },
              }
            : {}),
        }
      : undefined,
  };
}

/** The Singapore facts, checked (§5.3). */
function sgFacts(args: TaxCalendarArgs): SgFacts {
  const k = args.gstPeriodMonths;
  if (k !== undefined && ![1, 3, 6].includes(k))
    throw fieldError(
      'gstPeriodMonths',
      `${k} is not a GST period: 1, 3 or 6 months`
    );
  const c = args.sgCit;
  if (c?.noticeDate !== undefined && !isDate(c.noticeDate))
    throw fieldError('sgCit.noticeDate', `"${c.noticeDate}" is not a date`);
  const giro = (c?.giro ?? []).map((g, i) => {
    if (!isDate(g.date))
      throw fieldError(`sgCit.giro[${i}].date`, `"${g.date}" is not a date`);
    return {
      date: g.date,
      amount: amountOf(`sgCit.giro[${i}].amount`, g.amount) as Units,
    };
  });
  return {
    gstPeriodMonths: k as 1 | 3 | 6 | undefined,
    cit: c
      ? { noticeDate: c.noticeDate, ...(c.giro ? { giro } : {}) }
      : undefined,
  };
}

const LAYER_WORDS: Record<1 | 2 | 3, string> = {
  1: 'collected or withheld on trade (VAT, GST, sales tax, FCT withheld)',
  2: 'payroll taxes and contributions',
  3: 'tax on profit',
};

/**
 * §4.5: spendable cash. Cash (the forecast's opening cash at the end of
 * asOf) less three layers, each the unpaid amounts of its obligations with
 * an amount (owed, accruing, estimated, stated). Credits never reduce a
 * layer, unknown items are listed apart, and a future period's tax (marked
 * notInLayers) stays in the calendar only.
 */
function spendableOf(
  all: Obligation[],
  cashNow: Units,
  asOf: string,
  held: boolean,
  /** Issue 393: the books' currency, where other amounts are in đồng. */
  books: string | null,
  /** Whether the books have anything on the accounts of an unknown amount. */
  onAccount: (o: Obligation) => boolean
) {
  const in30 = addDaysIso(asOf, 30);
  const open = all.filter(
    (o) =>
      // unpaidOf is zero for a credit or an amount not known.
      o.layer !== null &&
      o.basis !== 'unknown' &&
      !o.extra?.notInLayers &&
      countedOf(o) > ZERO
  );
  const layered = open.filter((o) => !books || o.currency === books);
  const inDong = open.filter((o) => !layered.includes(o));
  const soon = (o: Obligation) => !!o.date.used && o.date.used <= in30;
  const dongTotal = sum(inDong.map(countedOf));
  const dongDue = inDong.filter(soon);
  const layers = ([1, 2, 3] as const).map((layer) => {
    const of = layered.filter((o) => o.layer === layer);
    return {
      layer,
      label: LAYER_WORDS[layer],
      amount: sum(of.map(countedOf)),
      obligations: of.map((o) => ({
        id: o.id,
        label: o.label,
        unpaid: money(countedOf(o)),
      })),
    };
  });
  const total = sum(layers.map((l) => l.amount));
  const due = layered.filter(soon);
  const dueWithin30 = sum(due.map(countedOf));
  const left = cashNow - total;
  const unknown = all.filter((o) => o.basis === 'unknown');
  const undated = open.filter((o) => !o.date.used);
  // Nor is tax in đồng free to spend while its amount isn't known.
  const inTwo =
    inDong.length > 0 ||
    unknown.some((o) => !!books && o.currency !== books && onAccount(o));
  return {
    cash: money(cashNow),
    layers: layers.map((l) => ({ ...l, amount: money(l.amount) })),
    total: money(total),
    // Null: dollars and đồng can't be taken off one another.
    spendable: inTwo ? null : money(left),
    ...(inTwo
      ? {
          why: inDong.length
            ? ('TAX_IN_VND' as const)
            : ('TAX_NOT_KNOWN' as const),
        }
      : {}),
    ...(books
      ? {
          inVnd: {
            total: money(dongTotal),
            obligations: inDong.map((o) => ({
              id: o.id,
              label: o.label,
              unpaid: money(countedOf(o)),
            })),
            dueWithin30: {
              amount: money(sum(dongDue.map(countedOf))),
              until: in30,
              obligations: dongDue.map((o) => o.id),
            },
          },
        }
      : {}),
    dueWithin30: {
      amount: money(dueWithin30),
      until: in30,
      obligations: due.map((o) => o.id),
    },
    undated: undated.map((o) => o.id),
    credits: all
      .filter((o) => o.amount !== null && o.amount < ZERO)
      .map((o) => ({
        id: o.id,
        amount: money(o.amount as Units),
        ...(books ? { currency: o.currency } : {}),
      })),
    unknown: unknown.map((o) => ({ id: o.id, fact: o.fact ?? null })),
    notInLayers: all
      .filter((o) => !!o.extra?.notInLayers && unpaidOf(o) > ZERO)
      .map((o) => ({ id: o.id, reason: String(o.extra?.notInLayers) })),
    ...(held
      ? {
          held: 'tax held until customers pay is not in the layers: in Vietnam it is already in the VAT return; in the United States and Singapore it becomes payable as customers pay (see held)',
        }
      : {}),
    sentence:
      books && inTwo
        ? sentenceInTwo(
            books,
            { cash: cashNow, tax: total, due: dueWithin30 },
            { tax: dongTotal, due: sum(dongDue.map(countedOf)) },
            unknown.length,
            unknown.every((o) => o.currency !== books)
          )
        : spendableSentence(cashNow, total, left, dueWithin30, unknown.length),
  };
}

/** The owner's sentence: {en, vi, parts}, the only place figures are grouped. */
export function spendableSentence(
  cashNow: Units,
  total: Units,
  left: Units,
  dueWithin30: Units,
  unknown: number
) {
  const parts = [
    { kind: 'cash', amount: money(cashNow) },
    { kind: 'tax', amount: money(total) },
    { kind: 'spendable', amount: money(left) },
    { kind: 'dueWithin30', amount: money(dueWithin30), days: '30' },
    ...(unknown ? [{ kind: 'unknown', count: String(unknown) }] : []),
  ];
  const say = (lang: 'en' | 'vi') => {
    const x = (v: Units) => sayAmount(v, lang);
    // #244: cash keeps its minus (U+2212, as bridge's `signed`); the other
    // figures are never negative, or ("short") the words say the direction.
    const cash = (v: Units) => (v < ZERO ? `−${x(v)}` : x(v));
    const en = lang === 'en';
    const head =
      left < ZERO
        ? en
          ? `Cash of ${cash(cashNow)} does not cover the ${x(
              total
            )} of tax already owed or building up: ${x(left)} short`
          : `Tiền hiện có ${cash(cashNow)} không đủ cho ${x(
              total
            )} thuế đã phải nộp hoặc đang phát sinh: thiếu ${x(left)}`
        : en
        ? `Of cash of ${cash(cashNow)}, ${x(
            total
          )} is tax already owed or building up, leaving ${x(left)} to spend`
        : `Trong ${cash(cashNow)} tiền hiện có, ${x(
            total
          )} là thuế đã phải nộp hoặc đang phát sinh, còn ${x(
            left
          )} có thể chi`;
    const soon = en
      ? `${x(dueWithin30)} of the tax is due within 30 days`
      : `${x(dueWithin30)} trong số thuế đó đến hạn trong 30 ngày tới`;
    const tail = unknown
      ? en
        ? ` ${unknown} tax item${unknown === 1 ? '' : 's'} can't be sized yet.`
        : ` ${unknown} khoản thuế chưa xác định được số tiền.`
      : '';
    return `${head}; ${soon}.${tail}`;
  };
  return { parts, en: say('en'), vi: say('vi') };
}

/** Issue 393: the same, where the tax is in two currencies: nothing is added. */
function sentenceInTwo(
  books: string,
  own: { cash: Units; tax: Units; due: Units },
  dong: { tax: Units; due: Units },
  unknown: number,
  unknownInDong: boolean
) {
  // Only amounts that aren't known: a zero would read as nothing to pay.
  if (own.tax === ZERO && dong.tax === ZERO) {
    const cash = (lang: 'en' | 'vi') =>
      `${own.cash < ZERO ? '−' : ''}${sayAmount(own.cash, lang)} ${books}`;
    return {
      parts: [
        { kind: 'cash', amount: money(own.cash), currency: books },
        { kind: 'unknown', count: String(unknown) },
      ],
      en: `Cash: ${cash(
        'en'
      )}. What is left to spend isn't worked out: ${unknown} tax item${
        unknown === 1 ? '' : 's'
      }${unknownInDong ? ' in đồng' : ''} can't be sized yet.`,
      vi: `Tiền hiện có: ${cash(
        'vi'
      )}. Chưa tính được số tiền còn có thể chi: ${unknown} khoản thuế ${
        unknownInDong ? 'tính bằng đồng ' : ''
      }chưa xác định được số tiền.`,
    };
  }
  const parts = [
    { kind: 'cash', amount: money(own.cash), currency: books },
    { kind: 'tax', amount: money(own.tax), currency: books },
    { kind: 'tax', amount: money(dong.tax), currency: 'VND' },
    {
      kind: 'dueWithin30',
      amount: money(own.due),
      currency: books,
      days: '30',
    },
    {
      kind: 'dueWithin30',
      amount: money(dong.due),
      currency: 'VND',
      days: '30',
    },
    ...(unknown ? [{ kind: 'unknown', count: String(unknown) }] : []),
  ];
  const say = (lang: 'en' | 'vi') => {
    const en = lang === 'en';
    const x = (v: Units) => `${sayAmount(v, lang)} ${books}`;
    const both = (o: Units, d: Units) =>
      [
        ...(d !== ZERO || o === ZERO ? [`${sayAmount(d, lang)} đồng`] : []),
        ...(o !== ZERO ? [x(o)] : []),
      ].join(en ? ' and ' : ' và ');
    const cash = `${own.cash < ZERO ? '−' : ''}${x(own.cash)}`;
    const tail = !unknown
      ? ''
      : en
      ? ` ${unknown} tax item${unknown === 1 ? '' : 's'} can't be sized yet.`
      : ` ${unknown} khoản thuế chưa xác định được số tiền.`;
    return en
      ? `Cash: ${cash}. Tax already owed or building up: ${both(
          own.tax,
          dong.tax
        )}, of which ${both(
          own.due,
          dong.due
        )} is due within 30 days. What is left to spend isn't worked out, as the tax is in đồng and the cash in ${books}.${tail}`
      : `Tiền hiện có: ${cash}. Thuế đã phải nộp hoặc đang phát sinh: ${both(
          own.tax,
          dong.tax
        )}, trong đó ${both(
          own.due,
          dong.due
        )} đến hạn trong 30 ngày tới. Chưa tính được số tiền còn có thể chi, vì thuế tính bằng đồng còn tiền theo ${books}.${tail}`;
  };
  return { parts, en: say('en'), vi: say('vi') };
}

const addDaysIso = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);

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
    held: [],
    coveredAccounts: accounts.map((a) => a.name),
    assumptions: [],
    cannotKnow: [
      `due dates: Pacioli holds no tax calendar for ${
        country || 'this country'
      }`,
    ],
  };
}
