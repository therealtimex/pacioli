/**
 * Pacioli (#105 piece 105-3a; plan-105 §3): `get_investment_values`, a
 * private foundation's investment values at each month end of a fiscal
 * year, as the approver recorded them (models/foundation/valuations.ts),
 * and the year's investment income by the custodian account it came into.
 *
 * - Months: each month end of the year up to today. An investment account
 *   (a leaf under 1400 but 1490) held investments that month when its
 *   balance at the month end isn't 0 or it moved in the month. A month is
 *   `valued` when every such account has a value; else `missing` names
 *   them. The latest row for an account and month is read (a correction
 *   wins).
 * - Income by account: dividends and interest (4911) and realized gains
 *   (4941) grouped by the investment account the same entry touches; an
 *   entry that touches none is `notTied`.
 * Read only; the values are written by the approver (POST
 * /api/approvals/settings `investmentValuation`), never by an agent.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import {
  AccountRow,
  accountRows,
  investmentAccounts,
  isUnder,
  latestValues,
  monthEnds,
  valuationRows,
} from 'models/foundation/valuations';
import {
  organizationTypeOn,
  PRIVATE_FOUNDATION,
} from 'models/organizationType';
import { ModelNameEnum } from 'models/types';
import { formatOwnerAmount, fromCents, toCents } from 'regional/forms/us990';
import { storedCalendarDate } from 'utils/dates';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { monthWords } from '../investmentValuation';
import { AgentToolError } from '../errors';
import { typeWords } from '../shareholding';
import { InferShape, s } from '../spec';
import { ReadTool, ToolContext } from '../types';
import { fiscalYearRange } from './us990';

const INCOME_ACCOUNTS = ['4911', '4941'];

/** "X", "X and Y", "X, Y and Z" (Product/UX on 105-3a as built). */
export function listWords(names: string[]): string {
  if (names.length < 2) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

interface Ledger {
  account: string;
  debit: bigint;
  credit: bigint;
  voucher: string;
  date: string;
}

async function ledgerRows(fyo: Fyo): Promise<Ledger[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: [
      'account',
      'debit',
      'credit',
      'referenceType',
      'referenceName',
      'date',
    ],
    filters: { reverted: false },
  })) as Record<string, unknown>[];
  // r185 S2-1 (verifier-2): a year's close moves income to net assets; it
  // isn't income, tied or not (as reports/LedgerReport.ts
  // excludeClosingEntries and us990pf.ts leave it out).
  const closing = await closingEntryNamesForStatements(fyo);
  const cents = (v: unknown) => toCents(fyo.pesa((v ?? 0) as number).round(2));
  return rows
    .filter(
      (r) =>
        !(
          r.referenceType === ModelNameEnum.JournalEntry &&
          closing.has(String(r.referenceName))
        )
    )
    .map((r) => ({
      account: String(r.account),
      debit: cents(r.debit),
      credit: cents(r.credit),
      voucher: `${String(r.referenceType)}\u0000${String(r.referenceName)}`,
      date:
        r.date instanceof Date
          ? storedCalendarDate(r.date) ?? ''
          : String(r.date ?? '').slice(0, 10),
    }));
}

export interface InvestmentMonth {
  asOf: string;
  month: string;
  valued: boolean;
  accounts: {
    account: string;
    held: boolean;
    fairValue: string | null;
    source: string | null;
    recordedBy: string | null;
  }[];
  total: string | null;
  missing: string[];
  /** Accounts with no balance that month but a value in another. */
  noBalance: string[];
  words: string;
}

export async function investmentValuesOf(
  ctx: ToolContext,
  fiscalYear: string,
  // #105-5: the minimum distribution's year and day (its specs give a day).
  given: { range?: { fromDate: string; toDate: string }; today?: string } = {}
) {
  const { fyo } = ctx;
  const range = given.range ?? (await fiscalYearRange(fyo, Number(fiscalYear)));
  const first = await organizationTypeOn(fyo, range.fromDate);
  const last = await organizationTypeOn(fyo, range.toDate);
  if (first !== PRIVATE_FOUNDATION && last !== PRIVATE_FOUNDATION)
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `Investment values are recorded for a private foundation, and this company is ${
        first === 'nonprofit' ? 'a nonprofit' : typeWords(first)
      } for all of ${fiscalYear}.`,
      { reason: 'VALUATION_NOT_A_FOUNDATION', organizationType: first }
    );
  const today = given.today ?? (await companyToday(fyo));
  const rows = await accountRows(fyo);
  const invest = investmentAccounts(rows);
  const latest = latestValues(await valuationRows(fyo));
  const ledger = await ledgerRows(fyo);
  const ends = monthEnds(range.fromDate, range.toDate).filter(
    (d) => d <= today
  );

  const months: InvestmentMonth[] = ends.map((asOf) => {
    const accounts = invest.map((a) => {
      const own = ledger.filter((l) => l.account === a.name);
      const balance = own
        .filter((l) => l.date <= asOf)
        .reduce((x, l) => x + l.debit - l.credit, 0n);
      const v = latest.get(`${a.name}\u0000${asOf}`) ?? null;
      return {
        account: a.name,
        // Sweep 12-12 (verifier-2 r185 Q1, Product/UX words-sweep-1212 #4):
        // held by the balance at the month's end only, the consistent
        // valuation day of Treas. Reg. §53.4942(a)-2(c)(4).
        held: balance !== 0n,
        fairValue: v?.fairValue ?? null,
        source: v?.source ?? null,
        recordedBy: v?.approverId ?? null,
      };
    });
    const missing = accounts
      .filter((a) => a.held && a.fairValue === null)
      .map((a) => a.account);
    const valuedAccounts = accounts.filter((a) => a.fairValue !== null);
    const total = valuedAccounts.reduce(
      (x, a) => x + toCents(a.fairValue!),
      0n
    );
    const anyValue = valuedAccounts.length > 0;
    const month = monthWords(asOf);
    // Product/UX words-105-3a Q3: an account with no balance this month
    // isn't a gap; said once, only if it has a value in another month.
    const empty = accounts
      .filter(
        (a) =>
          !a.held &&
          a.fairValue === null &&
          ends.some(
            (other) =>
              other !== asOf && latest.has(`${a.account}\u0000${other}`)
          )
      )
      .map((a) => a.account);
    const emptyNote = empty.length
      ? ` ${listWords(empty)} had no balance in the books that month, so ${
          empty.length === 1 ? 'it needs' : 'they need'
        } none.`
      : '';
    const words =
      (missing.length
        ? !anyValue
          ? `No value recorded for ${month}. The minimum distribution needs every month's value.`
          : `${month}: no value recorded for ${missing.join(', ')}, which ${
              missing.length === 1 ? 'held' : 'each held'
            } investments that month. The minimum distribution needs every account's value for every month.`
        : valuedAccounts.length === 0
        ? // Sweep 12-12 (verifier-2 r185 S4-3; Product/UX #3).
          `${month}: no investment account held anything, so no value is needed.`
        : `${month}: every investment account has a value (${
            valuedAccounts.length
          } account${
            valuedAccounts.length === 1 ? '' : 's'
          }, ${formatOwnerAmount(total)}).`) + emptyNote;
    return {
      asOf,
      month,
      valued: missing.length === 0,
      accounts,
      total: anyValue ? fromCents(total) : null,
      missing,
      noBalance: empty,
      words,
    };
  });

  // Income by the investment account its entry touches.
  const investNames = new Set(invest.map((a) => a.name));
  const incomeOf = (r: AccountRow) =>
    INCOME_ACCOUNTS.find((c) => isUnder(rows, r.name, c)) ?? null;
  const byVoucher = new Map<string, Ledger[]>();
  for (const l of ledger) {
    if (l.date < range.fromDate || l.date > range.toDate) continue;
    const list = byVoucher.get(l.voucher) ?? [];
    list.push(l);
    byVoucher.set(l.voucher, list);
  }
  const tied = new Map<string, { dividends: bigint; gains: bigint }>();
  const notTied: {
    entry: string;
    date: string;
    account: string;
    amount: string;
    words: string;
    /** Sweep 12-12: the investment accounts, when the entry touches more than one. */
    investmentAccounts?: string[];
  }[] = [];
  for (const lines of byVoucher.values()) {
    // Sweep 12-12 (verifier-2 r185 Q2; Product/UX words-sweep-1212 #5): an
    // entry that touches more than one investment account isn't tied to
    // the first; it's listed.
    const touched = [
      ...new Set(
        lines.filter((l) => investNames.has(l.account)).map((l) => l.account)
      ),
    ].sort();
    const into = touched.length === 1 ? touched[0] : null;
    for (const l of lines) {
      const row = rows.find((r) => r.name === l.account);
      const kind = row ? incomeOf(row) : null;
      if (!kind) continue;
      const amount = l.credit - l.debit;
      if (amount === 0n) continue;
      if (into) {
        const t = tied.get(into) ?? { dividends: 0n, gains: 0n };
        if (kind === '4911') t.dividends += amount;
        else t.gains += amount;
        tied.set(into, t);
      } else if (touched.length > 1) {
        const entry = l.voucher.split('\u0000')[1];
        notTied.push({
          entry,
          date: l.date,
          account: l.account,
          amount: fromCents(amount),
          investmentAccounts: touched,
          words: `${
            kind === '4911'
              ? 'Dividends and interest'
              : 'Gains on investments sold'
          } of ${formatOwnerAmount(amount)} on ${l.date} (${entry}) touch ${
            touched.length === 2 ? 'two' : touched.length
          } investment accounts, ${listWords(
            touched
          )}, so the income by investment account leaves the entry out; the totals still count it. Ask your agent to split ${entry} into one entry per investment account.`,
        });
      } else
        notTied.push({
          entry: l.voucher.split('\u0000')[1],
          date: l.date,
          account: l.account,
          amount: fromCents(amount),
          words: `${
            kind === '4911'
              ? 'Dividends and interest'
              : 'Gains on investments sold'
          } of ${formatOwnerAmount(amount)} on ${l.date} (${
            l.voucher.split('\u0000')[1]
          }) aren't tied to an investment account, so the income by investment account leaves them out. Ask your agent to correct ${
            l.voucher.split('\u0000')[1]
          } with the custodian account they came into, or ask your accountant.`,
        });
    }
  }
  return {
    fiscalYear,
    fromDate: range.fromDate,
    toDate: range.toDate,
    accounts: invest.map((a) => a.name),
    months,
    allValued: months.length > 0 && months.every((m) => m.valued),
    missingMonths: months
      .filter((m) => !m.valued)
      .map((m) => m.asOf.slice(0, 7)),
    incomeByAccount: [...tied.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([account, t]) => ({
        account,
        dividendsAndInterest: fromCents(t.dividends),
        realizedGains: fromCents(t.gains),
      })),
    notTied,
  };
}

const valuesInput = s.object({
  fiscalYear: s.string({
    pattern: /^\d{4}$/,
    patternHint: 'the calendar year the fiscal year begins in, e.g. 2026',
    description: 'The fiscal year, by the calendar year it begins in.',
  }),
});

export const getInvestmentValues: ReadTool = {
  name: 'get_investment_values',
  kind: 'read',
  description:
    '#105 (US private foundations, preview): the investment values at each month end of a fiscal year (up to today), as the approver recorded them from the custodian statements (POST /api/approvals/settings investmentValuation; an agent never writes one: it reads the statement and fills the card for the owner). Per month: each investment account (a leaf under 1400 but 1490), whether it held investments that month (a balance at the month end), its latest recorded value (a correction wins) with source and recordedBy, the total, `missing` (accounts that held investments but have no value), `valued` and `words`. `allValued` and `missingMonths` for the year: the minimum distribution needs every month. `incomeByAccount`: dividends and interest (4911) and realized gains (4941) by the investment account the same entry touches; `notTied`: such income in an entry that touches none, or more than one (`investmentAccounts`, listed rather than tied to one), with the entry and words. Per month, `noBalance`: accounts with no balance then but a value in another month (they need none). Refused (BUSINESS_RULE_VIOLATION, VALUATION_NOT_A_FOUNDATION) for a year the company is a private foundation on neither its first nor its last day.',
  input: valuesInput,
  async run(ctx, input: InferShape<typeof valuesInput.shape>) {
    return investmentValuesOf(ctx, input.fiscalYear);
  },
};
