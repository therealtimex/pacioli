/**
 * #111 P1 (core2 r176): a Circular 99 statement presented in VND for a
 * company keeping its books in another currency (Circular 99/2025/TT-BTC
 * Art. 6.3, as plan-111 §P1 reads it). Art. 6.3(a)'s
 * rates, account by account, on the trial balance the form reads, so every
 * line and check is the form's own:
 * - assets and liabilities at the column date's closing rate;
 * - income and expenses (and the year's profit on 4212 and 911 from the
 *   year-end close) at the period's average rate;
 * - equity at its VND at the year's start (last year's translated
 *   statement: Art. 6.3(a)'s historical and book rates), plus each
 *   movement since at the spot rate of its date; the year start's move of
 *   last year's profit (4212 → 4211) at 4212's own book rate.
 * Art. 6.3(b): what's left is the translation difference, on the equity
 * line for exchange differences (B01-DN 417), shown as "of which".
 *
 * Rates come with the read (the lead's L1, as create_draft_revaluation's
 * closing rates do). Preview: a Vietnamese accountant reviews it.
 */
import type { Fyo } from 'fyo';
import type { Money } from 'pesa';
import { CLOSING_ENTRY_TYPE } from 'models/closing/yearEnd';
import { ModelNameEnum } from 'models/types';
import type { FormColumn, FormDefinition } from 'regional/forms/types';
import { roundHalfAwayFromZero } from 'utils/currency';
import { AgentToolError } from '../errors';
import { addDays, ledgerDateToISO, moneyToString } from '../money';
import type { ColumnSpan, TbRow } from './engine';
import { fiscalYearOf } from './fiscalYear';

/** The forms Pacioli translates (Circular 99's annual B01-DN and B02-DN). */
export const TRANSLATABLE_FORMS = ['VN-B01-DN', 'VN-B02-DN'];

/** The synthetic row the difference sits on, under 413 (B01-DN's 417). */
export const TRANSLATION_DIFFERENCE_ACCOUNT = 'Translation difference (VND)';

/** B01-DN's "of which" line under 417 (Product/UX's words-111 PU1). */
export const TRANSLATION_DIFFERENCE_LINE = '417a';
export const TRANSLATION_DIFFERENCE_LABEL = {
  local: 'Trong đó: chênh lệch tỷ giá do chuyển đổi báo cáo tài chính',
  en: 'of which: translation difference',
};

/** 25450 → "25,450"; 25450.5 → "25,450.5". */
export function formatRate(rate: string): string {
  const [int, frac] = rate.trim().split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const f = (frac ?? '').replace(/0+$/, '');
  return f ? `${grouped}.${f}` : grouped;
}

export interface TranslationInput {
  closingRate?: string;
  openingRate?: string;
  averageRate?: string;
  comparativeAverageRate?: string;
  spotRates?: { date: string; rate: string }[];
  equityAtStart?: { account: string; amount: string }[];
}

export interface Translator {
  translate(span: ColumnSpan, rows: TbRow[], byParty: boolean): TbRow[];
  /** The difference per column, as a credit (the sign 417 reads). */
  differences: Map<FormColumn, Money>;
  /** The answer's `translation`: the header, the rates line, the rates. */
  summary(): Record<string, unknown>;
}

interface Missing {
  input: string;
  words: string;
}

const net = (fyo: Fyo, r: TbRow, which: 'opening' | 'closing') =>
  fyo
    .pesa(which === 'opening' ? r.openingDebit : r.closingDebit)
    .sub(which === 'opening' ? r.openingCredit : r.closingCredit);

const andList = (xs: string[]) =>
  xs.length <= 1
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

const toVnd = (m: Money) => roundHalfAwayFromZero(m, 0);

/** A net amount as a row's debit and credit strings. */
function sides(m: Money): [string, string] {
  return m.isNegative()
    ? ['0.00', moneyToString(m.neg())]
    : [moneyToString(m), '0.00'];
}

export async function makeTranslator(
  fyo: Fyo,
  def: FormDefinition,
  args: { asOf?: string; fromDate?: string; toDate?: string },
  input: TranslationInput,
  from: string
): Promise<Translator> {
  const p = (v: string | number) => fyo.pesa(v);
  const missing: Missing[] = [];
  const need = (key: keyof TranslationInput, words: string) => {
    if (!input[key]) missing.push({ input: key, words });
  };
  const position = def.kind === 'position';
  const formName = def.id.replace(/^VN-/, '');
  const asOf = args.asOf ?? args.toDate ?? '';
  const year = await fiscalYearOf(fyo, position ? asOf : args.fromDate ?? '');
  const yearStart = year.start;
  if (position) {
    need('closingRate', `the closing rate at ${asOf}`);
    need('openingRate', `the closing rate at ${addDays(yearStart, -1)}`);
    need('averageRate', `the average rate for ${yearStart} – ${asOf}`);
  } else {
    need(
      'averageRate',
      `the average rate for ${args.fromDate ?? ''} – ${args.toDate ?? ''}`
    );
    need('comparativeAverageRate', `the average rate for the year before`);
  }

  // Equity: its VND at the year's start, and each movement since.
  const spot = [...(input.spotRates ?? [])].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  const spotOn = (date: string) => {
    let rate: string | null = null;
    for (const s of spot) if (s.date <= date) rate = s.rate;
    return rate;
  };
  const equity = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber'],
    filters: { rootType: 'Equity', isGroup: false },
  })) as { name: string; accountNumber: string | null }[];
  const codeOf = new Map(equity.map((a) => [a.name, a.accountNumber ?? '']));
  const atStartGiven = new Map(
    (input.equityAtStart ?? []).map((e) => [e.account, e.amount])
  );
  const atStartOf = (account: string) =>
    atStartGiven.get(codeOf.get(account) ?? '') ?? atStartGiven.get(account);

  interface Move {
    account: string;
    party: string;
    date: string;
    net: Money;
    rate: string | null;
  }
  const moves: Move[] = [];
  const usdAtStart = new Map<string, Money>();
  if (position && equity.length) {
    const names = equity.map((a) => a.name);
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: [
        'account',
        'party',
        'date',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
      ],
      filters: {
        account: ['in', names],
        reverted: false,
        date: ['<=', `${asOf}T23:59:59.999Z`],
      },
    })) as {
      account: string;
      party: string | null;
      date: string;
      debit: string;
      credit: string;
      referenceType: string;
      referenceName: string;
    }[];
    const jeNames = [
      ...new Set(
        rows
          .filter((r) => r.referenceType === ModelNameEnum.JournalEntry)
          .map((r) => r.referenceName)
      ),
    ];
    const closing = new Set(
      jeNames.length
        ? (
            (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
              fields: ['name'],
              filters: {
                name: ['in', jeNames],
                entryType: CLOSING_ENTRY_TYPE,
              },
            })) as { name: string }[]
          ).map((r) => r.name)
        : []
    );
    const before: typeof rows = [];
    const inYear: typeof rows = [];
    for (const r of rows) {
      const d = ledgerDateToISO(r.date) ?? '';
      (d < yearStart ? before : inYear).push(r);
    }
    for (const r of before)
      usdAtStart.set(
        r.account,
        (usdAtStart.get(r.account) ?? p(0)).add(p(r.debit).sub(r.credit))
      );
    // 4212's own book rate, for the year start's move of last year's profit.
    const code4212 = equity.find((a) => a.accountNumber === '4212')?.name;
    const usd4212 = code4212 ? usdAtStart.get(code4212) ?? p(0) : p(0);
    const vnd4212 = code4212 ? atStartOf(code4212) : undefined;
    const bookRate4212 =
      !usd4212.isZero() && vnd4212 !== undefined
        ? p(vnd4212).div(usd4212.neg())
        : null;
    const missingDates = new Set<string>();
    for (const r of inYear) {
      const date = ledgerDateToISO(r.date) ?? '';
      const amount = p(r.debit).sub(r.credit);
      const isClosing =
        r.referenceType === ModelNameEnum.JournalEntry &&
        closing.has(r.referenceName);
      const code = codeOf.get(r.account) ?? '';
      let rate: string | null;
      if (isClosing && date === yearStart && /^421[12]/.test(code)) {
        rate = bookRate4212 ? bookRate4212.round(6) : input.averageRate ?? null;
      } else if (isClosing) {
        rate = input.averageRate ?? null;
      } else {
        rate = spotOn(date);
        if (!rate)
          missingDates.add(
            `a rate on or before ${date} for the movement on ${
              code || r.account
            }`
          );
      }
      moves.push({
        account: r.account,
        party: r.party ?? '',
        date,
        net: amount,
        rate,
      });
    }
    for (const words of [...missingDates].sort())
      missing.push({ input: 'spotRates', words });
    for (const [account, usd] of usdAtStart)
      if (!usd.isZero() && atStartOf(account) === undefined)
        missing.push({
          input: 'equityAtStart',
          words: `${codeOf.get(account) || account}'s VND at ${yearStart}`,
        });
  }

  if (missing.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `The books are in ${from}, so ${formName} in VND needs ${andList(
        missing.map((m) => m.words)
      )}. Give ${andList([...new Set(missing.map((m) => m.input))])}.`,
      {
        field: 'translation',
        reason: 'TRANSLATION_RATES_MISSING',
        missing: missing.map((m) => ({ input: m.input, words: m.words })),
      }
    );

  const rateFor = (span: ColumnSpan, r: TbRow): string => {
    const pl = r.rootType === 'Income' || r.rootType === 'Expense';
    if (position) {
      if (!pl)
        return span.key === 'opening' ? input.openingRate! : input.closingRate!;
      if (span.key !== 'opening') return input.averageRate!;
      // Last year's income or expense not closed at the year's start: at
      // last year's average.
      if (input.comparativeAverageRate) return input.comparativeAverageRate;
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `The books are in ${from}, so ${formName} in VND needs the average rate for the year before ${yearStart}: ${
          r.accountNumber || r.account
        } has a balance at the year's start. Give comparativeAverageRate.`,
        {
          field: 'translation',
          reason: 'TRANSLATION_RATES_MISSING',
          missing: [
            {
              input: 'comparativeAverageRate',
              words: `the average rate for the year before ${yearStart}`,
            },
          ],
        }
      );
    }
    return span.key === 'comparative'
      ? input.comparativeAverageRate!
      : input.averageRate!;
  };

  const differences = new Map<FormColumn, Money>();

  /** Equity's VND at the span's date, per account (and party). */
  const equityVnd = (
    span: ColumnSpan,
    account: string,
    party: string,
    usdClosing: Money,
    usdAccount: Money
  ) => {
    // Given as a credit balance (positive), as B01-DN shows equity.
    let start = p(atStartOf(account) ?? 0);
    // By party: the account's start split by each party's share of it.
    if (party !== '' && !usdAccount.isZero())
      start = start.mul(usdClosing.float / usdAccount.float);
    let total = start.neg();
    for (const m of moves)
      if (
        m.account === account &&
        (party === '' || m.party === party) &&
        m.date <= span.toDate
      )
        total = total.add(m.net.mul(m.rate ?? '0'));
    return total;
  };

  const rates = {
    ...(input.closingRate ? { closingRate: input.closingRate } : {}),
    ...(input.openingRate ? { openingRate: input.openingRate } : {}),
    ...(input.averageRate ? { averageRate: input.averageRate } : {}),
    ...(input.comparativeAverageRate
      ? { comparativeAverageRate: input.comparativeAverageRate }
      : {}),
    ...(spot.length ? { spotRates: spot } : {}),
    ...(input.equityAtStart?.length
      ? { equityAtStart: input.equityAtStart }
      : {}),
  };
  const ratesWords = position
    ? `Rates (VND per ${from}): assets and liabilities ${formatRate(
        input.closingRate!
      )}, at ${asOf}; income and expenses ${formatRate(
        input.averageRate!
      )}, the year's average; capital at the rate on each contribution's date.`
    : `Rates (VND per ${from}): income and expenses ${formatRate(
        input.averageRate!
      )}, the period's average.`;
  return {
    differences,
    summary: () => ({
      from,
      to: 'VND',
      header: `Presented in VND, translated from the books in ${from}.`,
      rates: ratesWords,
      input: rates,
      basis: 'Circular 99/2025/TT-BTC, Art. 6.3',
    }),
    translate(span, rows, byParty) {
      // An account's USD closing over its parties, for the split above.
      const usdByAccount = new Map<string, Money>();
      for (const r of rows)
        usdByAccount.set(
          r.account,
          (usdByAccount.get(r.account) ?? p(0)).add(net(fyo, r, 'closing'))
        );
      let sum = p(0);
      const out = rows.map((r) => {
        let opening: Money;
        let closing: Money;
        let debit: Money;
        let credit: Money;
        if (position && r.rootType === 'Equity') {
          closing = toVnd(
            equityVnd(
              span,
              r.account,
              byParty ? r.party ?? '' : '',
              net(fyo, r, 'closing'),
              usdByAccount.get(r.account) ?? p(0)
            )
          );
          opening = closing;
          debit = p(0);
          credit = p(0);
        } else {
          if (
            r.openingDebit === r.openingCredit &&
            r.closingDebit === r.closingCredit &&
            r.debit === r.credit &&
            p(r.debit).isZero()
          )
            return r;
          const rate = rateFor(span, r);
          opening = toVnd(net(fyo, r, 'opening').mul(rate));
          closing = toVnd(net(fyo, r, 'closing').mul(rate));
          debit = toVnd(p(r.debit).mul(rate));
          credit = toVnd(p(r.credit).mul(rate));
        }
        sum = sum.add(closing);
        const [od, oc] = sides(opening);
        const [cd, cc] = sides(closing);
        return {
          ...r,
          openingDebit: od,
          openingCredit: oc,
          debit: moneyToString(debit),
          credit: moneyToString(credit),
          closingDebit: cd,
          closingCredit: cc,
        };
      });
      if (!position) return out;
      // Art. 6.3(b): what makes the statement balance, on 413 (417).
      if (!differences.has(span.key)) differences.set(span.key, sum);
      if (sum.isZero()) return out;
      const [cd, cc] = sides(sum.neg());
      return [
        ...out,
        {
          account: TRANSLATION_DIFFERENCE_ACCOUNT,
          label: TRANSLATION_DIFFERENCE_ACCOUNT,
          party: null,
          accountNumber: '413',
          rootType: 'Equity',
          openingDebit: '0.00',
          openingCredit: '0.00',
          debit: '0.00',
          credit: '0.00',
          closingDebit: cd,
          closingCredit: cc,
        },
      ];
    },
  };
}
