/**
 * Pacioli (#111 P3, core2 r184): the interest cap for a company with
 * related-party transactions, a block on get_cit_return's preview.
 *
 * Law, read in the signed text (Official Gazette No. 410, 18 July 2026;
 * task vn11): Decree 255/2026/NĐ-CP Art. 16(3), from the 2026 CIT period.
 * Total interest expense, after deducting interest on deposits and loans,
 * is deductible up to 30% of (net profit from business activities + net
 * interest expense + depreciation); the excess carries forward,
 * continuously, for no more than 5 years. Art. 16(3)(c) leaves out credit
 * institutions, insurers and some loans (INTEREST_CAP_HELP). It is for a
 * company with related-party transactions; Pacioli shows it once a party is
 * related in the year, since it can't see every transaction.
 *
 * The owner names the accounts (the lead's L3; Product/UX words-core2-r184):
 * `interestAccounts` under 635, `interestIncomeAccounts` under 515 (no
 * income is netted until some are named: the safe side, it never hides an
 * excess). A base of 0 or below: cap 0 (the lead's call, H-111-2).
 * A preview: **no figure on the form moves**; where the excess goes on
 * 03/TNDN is the accountant's (H-111-2).
 *
 * Task fx111 (#111 follow-up): the exchange differences Pacioli posted
 * itself on the ticked accounts are left out of the interest, and shown as
 * their own rows: the generated line of a foreign-currency journal entry
 * (`isExchangeDifference`, set by the core only) and a revaluation's lines
 * (`revaluationBasis` on the entry, set by revalueForeignCurrencyAccounts
 * only). Lines of submitted, not cancelled entries dated in the year. One
 * entered by hand can't be told from interest: it still counts.
 * A foreign-currency loan's difference is left out too, pending the
 * accountant (Q-FX-1).
 */
import type { Fyo } from 'fyo';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { relatedInPeriod } from 'models/regionalModels/vn/relatedParties';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';
import { ledgerDateToISO } from '../money';
import { parseUnits, roundHalfAwayFromZero, Units, ZERO } from '../decimal';
import { fieldError } from '../errors';
import { taxMoney as money } from './taxLedger';

const u = (v: unknown): Units => parseUnits(v) ?? ZERO;

export interface TbRow {
  accountNumber?: unknown;
  debit?: unknown;
  credit?: unknown;
}

export const INTEREST_CAP_TITLE = 'Interest cap (Decree 255/2026, Art. 16(3))';
export const INTEREST_CAP_WHY =
  "Shown because a party was related to the company in the year. The cap is for a company with related-party transactions: with none in the year, it doesn't apply.";
export const INTEREST_CAP_HELP =
  "Not for credit institutions or insurers, nor for ODA loans, preferential loans the Government borrowed abroad and lends on, and loans for national target programmes or the State's social welfare projects (such as resettlement, worker, student and social housing).";
export const INTEREST_CAP_TICK =
  'Tick the accounts that hold loan interest above to see the cap.';
export const exchangeLeftOutNote = (entries: number) =>
  `Exchange differences Pacioli posted on payments, transfers and revaluations (${entries} ${
    entries === 1 ? 'entry' : 'entries'
  }) are left out: they aren't interest. One on a foreign-currency loan may count as interest: ask your accountant.`;

/**
 * Whether a recorded party (#111 P2) was related on at least one day from
 * `from` to `to`, the return's fiscal year (task vn11, the lead's call): one
 * related only before or after it brings no cap to that year's return.
 */
export async function hasRelatedParty(
  fyo: Fyo,
  from: string,
  to: string
): Promise<boolean> {
  if (!fyo.schemaMap.Party?.fields.some((f) => f.fieldname === 'relatedParty'))
    return false;
  const rows = await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['relatedParty', 'relatedSince', 'relatedUntil'],
    filters: { relatedParty: ['not in', ['']] },
  });
  const day = (v: unknown) =>
    storedCalendarDate(v as Date | string | null | undefined) || null;
  return rows.some(
    (r) =>
      r.relatedParty &&
      relatedInPeriod(
        { since: day(r.relatedSince), until: day(r.relatedUntil) },
        from,
        to
      )
  );
}

/**
 * #130 (task set2): one named code, checked as the read checks it: in the
 * chart, and under `parent` (635 or 515). The CIT page's save checks the
 * same way, so a saved list can't be one the read refuses.
 */
export async function checkCodeUnder(
  fyo: Fyo,
  code: string,
  parent: string,
  field: string,
  what: string
) {
  const acc = await getAccountByCode(fyo, code);
  if (!acc)
    throw fieldError(
      field,
      `no account ${code} in this company's chart`,
      'NOT_FOUND'
    );
  if (!code.startsWith(parent)) {
    const parentAcc = await getAccountByCode(fyo, parent);
    throw fieldError(
      field,
      `${acc.name} isn't under ${
        parentAcc?.name ?? parent
      }. Name the ${parent} sub-accounts that hold ${what}.`
    );
  }
  return acc;
}

/** What each list's accounts hold, for the refusal's way out. */
export const INTEREST_WHAT = {
  interestAccounts: 'loan interest',
  interestIncomeAccounts: 'interest on deposits and loans',
} as const;

/**
 * The named codes' accounts under `parent` (a code takes its sub-accounts;
 * each account once), refused when a code isn't under it.
 */
async function under(
  fyo: Fyo,
  rows: TbRow[],
  codes: string[],
  parent: string,
  field: string,
  what: string
) {
  const counted = new Set<string>();
  for (const [i, code] of codes.entries()) {
    await checkCodeUnder(fyo, code, parent, `${field}[${i}]`, what);
    for (const r of rows) {
      const n = String(r.accountNumber ?? '');
      if (n && n.startsWith(code)) counted.add(n);
    }
  }
  return rows.filter((r) => counted.has(String(r.accountNumber ?? '')));
}

/**
 * fx111: Pacioli's own exchange differences in [from, to] on the accounts
 * numbered `numbers`, signed as `side` reads them (expense: debit − credit;
 * income: credit − debit), and the entries they're on.
 */
async function ownExchangeDifferences(
  fyo: Fyo,
  numbers: string[],
  side: 'expense' | 'income',
  from: string,
  to: string
): Promise<{ amount: Units; entries: Set<string> }> {
  const entries = new Set<string>();
  if (!numbers.length) return { amount: ZERO, entries };
  const accounts = (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountNumber: ['in', numbers] },
    })) as { name: string }[]
  ).map((a) => a.name);
  if (!accounts.length) return { amount: ZERO, entries };
  type Line = {
    parent: string;
    debit?: unknown;
    credit?: unknown;
    isExchangeDifference?: unknown;
  };
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['parent', 'debit', 'credit', 'isExchangeDifference'],
    filters: { account: ['in', accounts] },
  })) as Line[];
  const parents = [...new Set(lines.map((l) => String(l.parent)))];
  // Each posted entry in the year: whether it's a revaluation.
  const revaluation = new Map<string, boolean>();
  for (let i = 0; i < parents.length; i += 500) {
    for (const e of (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name', 'date', 'revaluationBasis'],
      filters: {
        name: ['in', parents.slice(i, i + 500)],
        submitted: true,
        cancelled: false,
      },
    })) as { name: string; date: unknown; revaluationBasis?: unknown }[]) {
      const d = ledgerDateToISO(e.date) ?? '';
      if (d < from || d > to) continue;
      revaluation.set(e.name, !!e.revaluationBasis);
    }
  }
  let amount = ZERO;
  for (const l of lines) {
    const isRevaluation = revaluation.get(String(l.parent));
    if (isRevaluation === undefined) continue; // a draft, cancelled, or another year
    if (!isRevaluation && !l.isExchangeDifference) continue;
    const net = u(l.debit) - u(l.credit);
    amount += side === 'expense' ? net : -net;
    entries.add(String(l.parent));
  }
  return { amount, entries };
}

export interface InterestCapBlock {
  title: string;
  why: string;
  help: string;
  /** Until any interest account is named: the prompt, and no rows. */
  prompt?: string;
  rows?: { id: string; label: string; value: string; accounts?: string[] }[];
  over?: string;
  note?: string;
  /**
   * fx111: the exchange differences Pacioli posted itself on the ticked
   * accounts, left out of the interest; only when some were found.
   */
  exchangeDifferences?: { losses: string; gains: string; entries: string[] };
  /** fx111: says what was left out, and the foreign-currency loan case. */
  exchangeNote?: string;
  /** Always: the form's figures don't apply the cap. */
  formUnchanged: true;
}

export async function interestCapBlock(
  fyo: Fyo,
  args: {
    tb: TbRow[];
    profit: Units;
    /** The return's fiscal year: the cap is for one with a related party. */
    year: { from: string; to: string };
    /** fx111: the year, for Pacioli's own exchange differences. */
    from?: string;
    to?: string;
    interestAccounts?: string[];
    interestIncomeAccounts?: string[];
  }
): Promise<InterestCapBlock | null> {
  if (!(await hasRelatedParty(fyo, args.year.from, args.year.to))) return null;
  const head = {
    title: INTEREST_CAP_TITLE,
    why: INTEREST_CAP_WHY,
    help: INTEREST_CAP_HELP,
    formUnchanged: true as const,
  };
  const expenseCodes = [...new Set(args.interestAccounts ?? [])];
  const incomeCodes = [...new Set(args.interestIncomeAccounts ?? [])];
  const expenseRows = await under(
    fyo,
    args.tb,
    expenseCodes,
    '635',
    'interestAccounts',
    INTEREST_WHAT.interestAccounts
  );
  const incomeRows = await under(
    fyo,
    args.tb,
    incomeCodes,
    '515',
    'interestIncomeAccounts',
    INTEREST_WHAT.interestIncomeAccounts
  );
  if (!expenseCodes.length) return { ...head, prompt: INTEREST_CAP_TICK };

  const expenseTotal = expenseRows.reduce(
    (a, r) => a + u(r.debit) - u(r.credit),
    ZERO
  );
  const incomeTotal = incomeRows.reduce(
    (a, r) => a + u(r.credit) - u(r.debit),
    ZERO
  );
  const list = (rows: TbRow[]) => rows.map((r) => String(r.accountNumber));
  const own = async (rows: TbRow[], side: 'expense' | 'income') =>
    args.from && args.to
      ? ownExchangeDifferences(fyo, list(rows), side, args.from, args.to)
      : { amount: ZERO, entries: new Set<string>() };
  const losses = await own(expenseRows, 'expense');
  const gains = await own(incomeRows, 'income');
  const expense = expenseTotal - losses.amount;
  const income = incomeTotal - gains.amount;
  const leftOutEntries = [
    ...new Set([...losses.entries, ...gains.entries]),
  ].sort();
  const net = expense - income;
  // Depreciation: the year's credits to 214 (accumulated depreciation).
  const depreciationRows = args.tb.filter((r) =>
    String(r.accountNumber ?? '').startsWith('214')
  );
  const depreciation = depreciationRows.reduce((a, r) => a + u(r.credit), ZERO);
  const base = args.profit + net + depreciation;
  const cap = base > ZERO ? roundHalfAwayFromZero((base * 3n) / 10n, 0) : ZERO;
  const over = net > cap ? net - cap : ZERO;

  let note: string;
  if (over > ZERO)
    note = `${
      base > ZERO
        ? ''
        : 'The base is 0 or below, so the cap is 0. Ask your accountant how Art. 16(3) applies. '
    }By law, the ${money(
      over
    )} over the cap isn't deductible this year; it can be carried forward for up to 5 years. The form above still deducts it: where it goes on 03/TNDN is for your accountant.`;
  else note = "This year's net interest expense is within the cap.";

  return {
    ...head,
    rows: [
      {
        id: 'profit',
        label: 'Net profit from business activities',
        value: money(args.profit),
      },
      ...(losses.amount !== ZERO
        ? [
            {
              id: 'interestAccountsTotal',
              label: 'On the ticked 635 accounts',
              value: money(expenseTotal),
            },
            {
              id: 'exchangeLosses',
              label: 'less exchange losses Pacioli posted',
              value: money(losses.amount),
            },
          ]
        : []),
      {
        id: 'interestExpense',
        label: 'Interest expense',
        value: money(expense),
        accounts: list(expenseRows),
      },
      ...(gains.amount !== ZERO
        ? [
            {
              id: 'interestIncomeAccountsTotal',
              label: 'On the ticked 515 accounts',
              value: money(incomeTotal),
            },
            {
              id: 'exchangeGains',
              label: 'less exchange gains Pacioli posted',
              value: money(gains.amount),
            },
          ]
        : []),
      {
        id: 'interestIncome',
        label: 'less interest income from deposits and loans',
        value: money(income),
        accounts: list(incomeRows),
      },
      { id: 'netInterest', label: 'Net interest expense', value: money(net) },
      {
        id: 'depreciation',
        label: 'Depreciation',
        value: money(depreciation),
        accounts: list(depreciationRows),
      },
      {
        id: 'base',
        label: 'Base: profit + net interest expense + depreciation',
        value: money(base),
      },
      { id: 'cap', label: 'Cap: 30% of the base', value: money(cap) },
      { id: 'over', label: 'Over the cap', value: money(over) },
    ],
    over: money(over),
    note,
    ...(leftOutEntries.length
      ? {
          exchangeDifferences: {
            losses: money(losses.amount),
            gains: money(gains.amount),
            entries: leftOutEntries,
          },
          exchangeNote: exchangeLeftOutNote(leftOutEntries.length),
        }
      : {}),
  };
}
