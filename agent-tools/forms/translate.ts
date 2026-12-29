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
import { quantityText } from 'models/inventory/quantities';
import { AgentToolError } from '../errors';
import { addDays, ledgerDateToISO, moneyToString } from '../money';
import type { ColumnSpan, TbRow } from './engine';
import { fiscalYearOf } from './fiscalYear';

/** The forms Pacioli translates (Circular 99's annual B01-DN and B02-DN). */
export const TRANSLATABLE_FORMS = ['VN-B01-DN', 'VN-B02-DN', 'VN-B03-DN'];

/** The synthetic row the difference sits on, under 413 (B01-DN's 417). */
export const TRANSLATION_DIFFERENCE_ACCOUNT = 'Translation difference (VND)';

/** B01-DN's "of which" line under 417 (Product/UX's words-111 PU1). */
export const TRANSLATION_DIFFERENCE_LINE = '417a';
export const TRANSLATION_DIFFERENCE_LABEL = {
  local: 'Trong đó: chênh lệch tỷ giá do chuyển đổi báo cáo tài chính',
  en: 'of which: translation difference',
};

/** B03-DN's 61a: only the cash's share, so its own label (Product/UX r177). */
export const CASH_TRANSLATION_LABEL = {
  local: 'Trong đó: do chuyển đổi báo cáo tài chính',
  en: 'of which: from translating the statements',
};

/**
 * core2 r177 (Product/UX's S3): whether the books have a live entry before
 * `date`. With none, the year before's columns are empty and its rates
 * aren't asked for.
 */
async function entriesBefore(fyo: Fyo, date: string): Promise<boolean> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name'],
    filters: { reverted: false, date: ['<', date] },
    limit: 1,
  })) as unknown[];
  return rows.length > 0;
}

/** The same day a year earlier (the comparative period's start). */
const yearBefore = (date: string) =>
  `${Number(date.slice(0, 4)) - 1}${date.slice(4)}`;

/** 25450 → "25,450"; 25450.5 → "25,450.5". */
export function formatRate(rate: string): string {
  const [int, frac] = rate.trim().split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const f = (frac ?? '').replace(/0+$/, '');
  return f ? `${grouped}.${f}` : grouped;
}

/** #111 C2 (Product/UX 18 S3-7): 25450.5 → "25.450,5", as Vietnamese writes it. */
export function formatRateVi(rate: string): string {
  return formatRate(rate).replace(/[.,]/g, (m) => (m === ',' ? '.' : ','));
}
/** #111 C2: the header in Vietnamese, beside the English one. */
const headerVi = (from: string) =>
  `Trình bày bằng VND, chuyển đổi từ sổ sách ghi bằng ${from}.`;

/** A translated form's header and rates line, as the server words them. */
export interface TranslationWords {
  header: string;
  rates: string;
  local?: { header: string; rates: string };
}
/**
 * #111 C2 (Product/UX 18 S3-7): the lines a CSV or PDF prints for a form
 * in VND: the Vietnamese first, as the form's own lines, then the English.
 */
export const translationLines = (t: TranslationWords | undefined) =>
  t
    ? [...(t.local ? [t.local.header, t.local.rates] : []), t.header, t.rates]
    : [];

export interface TranslationInput {
  closingRate?: string;
  openingRate?: string;
  averageRate?: string;
  comparativeAverageRate?: string;
  /** B03-DN: the rate at the comparative column's start (its 60). */
  comparativeOpeningRate?: string;
  spotRates?: { date: string; rate: string }[];
  /**
   * #111 C (task vn11): `books`, the books' amount at the year's start the
   * VND was saved against; when the books now say otherwise, the account is
   * missing again (Product/UX PRODUCTUX-18 S3-5). Saved rates only.
   */
  equityAtStart?: { account: string; amount: string; books?: string }[];
  /**
   * #111 C (Product/UX PRODUCTUX-18 S2-2): the year's saved rates. A
   * movement takes the rate saved for its own day, never an earlier day's;
   * a day without one is missing. Not an agent input.
   */
  exactSpotDays?: boolean;
}

export interface Translator {
  translate(span: ColumnSpan, rows: TbRow[], byParty: boolean): TbRow[];
  /** The difference per column, as a credit (the sign 417 reads). */
  differences: Map<FormColumn, Money>;
  /** The answer's `translation`: the header, the rates line, the rates. */
  summary(): Record<string, unknown>;
  /**
   * core2 r177 (B03-DN): the form reads the cash flow statement, not the
   * trial balance, so each line's figure is translated, not the rows.
   */
  /**
   * #111 C3 (LEAD-OK-C3): B01-DN's equity in VND at its date, per account
   * by number, as a credit in whole đồng: its VND at the year's start plus
   * each movement at its rate. The next year's equity at the start.
   */
  equityAtEnd?(): { account: string; amount: string }[];
  values?: {
    line(
      code: string,
      span: ColumnSpan,
      total: Money,
      valueOf: (code: string) => Promise<Money>
    ): Promise<{ value: Money; trace: Record<string, unknown> }>;
  };
}

/** B03-DN's lines at another rate than the average, and its 61. */
const B03_AT_START = ['60', 'K60'];
const B03_AT_END = ['K110'];
/** 61 = 70's cash at the end (B01-DN's 110) − 50 − 60, in VND. */
const B03_EXCHANGE = '61';

interface Missing {
  input: string;
  words: string;
  /** #111 C: a movement's day (spotRates). */
  date?: string;
  /** #111 C: an equity account, by number (equityAtStart). */
  account?: string;
  /**
   * #111 C2: the books' figure the rate applies to, credit positive: an
   * equity account's balance at the start, or a day's movements on it (the
   * page's read-back).
   */
  usd?: string;
}

/** The refusal's `missing`, each with its day or account when it has one. */
const missingDetail = (missing: Missing[]) =>
  missing.map((m) => ({
    input: m.input,
    words: m.words,
    ...(m.date ? { date: m.date } : {}),
    ...(m.account ? { account: m.account } : {}),
    ...(m.usd !== undefined ? { usd: m.usd } : {}),
  }));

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
  // core2 r180 (verifier-2's r177 S3-1; Product/UX words-core2-r180):
  // B02-DN and B03-DN are annual, their comparative a year earlier, so they
  // are translated for a whole fiscal year only.
  if (def.kind === 'period') {
    const fromDate = args.fromDate ?? '';
    const toDate = args.toDate ?? '';
    const fy = await fiscalYearOf(fyo, fromDate);
    if (fromDate !== fy.start || toDate !== fy.end)
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `${def.id.replace(
          /^VN-/,
          ''
        )} in VND is for a whole fiscal year, and ${fromDate} – ${toDate} is only part of the fiscal year ${
          fy.start
        } – ${
          fy.end
        }. Give that year's dates, or leave translation out to read the period in ${from}.`,
        {
          field: 'translation',
          reason: 'TRANSLATION_NOT_WHOLE_YEAR',
          fiscalYear: { fromDate: fy.start, toDate: fy.end },
        }
      );
  }
  if (def.id === 'VN-B03-DN')
    return cashFlowTranslator(fyo, def, args, input, from);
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
  const startDay = position ? yearStart : args.fromDate ?? '';
  const prior = await entriesBefore(fyo, startDay);
  const priorFrom = yearBefore(startDay);
  const priorTo = addDays(startDay, -1);
  if (position) {
    need('closingRate', `the closing rate at ${asOf}`);
    if (prior) need('openingRate', `the closing rate at ${priorTo}`);
    need('averageRate', `the average rate for ${yearStart} – ${asOf}`);
  } else {
    need(
      'averageRate',
      `the average rate for ${args.fromDate ?? ''} – ${args.toDate ?? ''}`
    );
    if (prior)
      need(
        'comparativeAverageRate',
        `the average rate for ${priorFrom} – ${priorTo}`
      );
  }

  // Equity: its VND at the year's start, and each movement since.
  const spot = [...(input.spotRates ?? [])].sort((a, b) =>
    a.date.localeCompare(b.date)
  );
  const spotOn = (date: string) => {
    if (input.exactSpotDays)
      return spot.find((s) => s.date === date)?.rate ?? null;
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
    (input.equityAtStart ?? []).map((e) => [e.account, e])
  );
  const atStartRow = (account: string) =>
    atStartGiven.get(codeOf.get(account) ?? '') ?? atStartGiven.get(account);
  const atStartOf = (account: string) => atStartRow(account)?.amount;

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
    const missingDates = new Map<string, Missing>();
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
        if (!rate) {
          const words = input.exactSpotDays
            ? `the rate on ${date} for the movement on ${code || r.account}`
            : `a rate on or before ${date} for the movement on ${
                code || r.account
              }`;
          const had = missingDates.get(words)?.usd;
          missingDates.set(words, {
            input: 'spotRates',
            words,
            date,
            usd: p(had ?? 0)
              .add(amount.neg())
              .round(2),
          });
        }
      }
      moves.push({
        account: r.account,
        party: r.party ?? '',
        date,
        net: amount,
        rate,
      });
    }
    for (const words of [...missingDates.keys()].sort())
      missing.push(missingDates.get(words)!);
    for (const [account, usd] of usdAtStart) {
      if (usd.isZero()) continue;
      const code = codeOf.get(account) || account;
      const given = atStartRow(account);
      if (given === undefined)
        missing.push({
          input: 'equityAtStart',
          words: `${code}'s VND at ${yearStart}`,
          account: code,
          usd: usd.neg().round(2),
        });
      // #111 C (S3-5): saved against other books at the start.
      else if (given.books !== undefined && !p(given.books).eq(usd.neg()))
        missing.push({
          input: 'equityAtStart',
          words: `${code}'s VND at ${yearStart}, saved when the books said ${formatRate(
            given.books
          )} ${from} there; they now say ${formatRate(
            usd.neg().round(2)
          )} ${from}`,
          account: code,
          usd: usd.neg().round(2),
        });
    }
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
        missing: missingDetail(missing),
      }
    );

  const rateFor = (span: ColumnSpan, r: TbRow): string => {
    const pl = r.rootType === 'Income' || r.rootType === 'Expense';
    if (position) {
      if (!pl)
        return span.key === 'opening'
          ? input.openingRate ?? '1'
          : input.closingRate!;
      if (span.key !== 'opening') return input.averageRate!;
      // Last year's income or expense not closed at the year's start: at
      // last year's average.
      if (input.comparativeAverageRate) return input.comparativeAverageRate;
      throw new AgentToolError(
        'VALIDATION_ERROR',
        `The books are in ${from}, so ${formName} in VND needs the average rate for ${priorFrom} – ${priorTo}: ${
          r.accountNumber || r.account
        } has a balance at the year's start. Give comparativeAverageRate.`,
        {
          field: 'translation',
          reason: 'TRANSLATION_RATES_MISSING',
          missing: [
            {
              input: 'comparativeAverageRate',
              words: `the average rate for ${priorFrom} – ${priorTo}`,
            },
          ],
        }
      );
    }
    // With no entries before the period, the comparative is empty.
    return span.key === 'comparative'
      ? input.comparativeAverageRate ?? '1'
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
      start = start.mul(quantityText(usdClosing.float / usdAccount.float));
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
  // Product/UX r177 S3: the year before's rates are named too, so a
  // mistyped one is caught; not when the books have nothing before.
  const ratesWords = position
    ? `Rates (VND per ${from}): assets and liabilities ${formatRate(
        input.closingRate!
      )}, at ${asOf}; income and expenses ${formatRate(
        input.averageRate!
      )}, the year's average; capital at the rate on each contribution's date.${
        prior && input.openingRate
          ? ` The year's start: assets and liabilities ${formatRate(
              input.openingRate
            )}, at ${priorTo}${
              input.comparativeAverageRate
                ? `; income and expenses not yet closed ${formatRate(
                    input.comparativeAverageRate
                  )}, the year before's average`
                : ''
            }.`
          : ''
      }`
    : `Rates (VND per ${from}): income and expenses ${formatRate(
        input.averageRate!
      )}, the period's average.${
        prior && input.comparativeAverageRate
          ? ` The year before: income and expenses ${formatRate(
              input.comparativeAverageRate
            )}, its average.`
          : ''
      }`;
  // #111 C2 (S3-7): the same rates line in Vietnamese, for the CSV and PDF.
  const v = formatRateVi;
  const ratesWordsVi = position
    ? `Tỷ giá (VND/${from}): tài sản và nợ phải trả ${v(
        input.closingRate!
      )}, tại ngày ${asOf}; doanh thu và chi phí ${v(
        input.averageRate!
      )}, tỷ giá bình quân năm; vốn góp theo tỷ giá ngày góp vốn.${
        prior && input.openingRate
          ? ` Đầu năm: tài sản và nợ phải trả ${v(
              input.openingRate
            )}, tại ngày ${priorTo}${
              input.comparativeAverageRate
                ? `; doanh thu và chi phí chưa kết chuyển ${v(
                    input.comparativeAverageRate
                  )}, tỷ giá bình quân năm trước`
                : ''
            }.`
          : ''
      }`
    : `Tỷ giá (VND/${from}): doanh thu và chi phí ${v(
        input.averageRate!
      )}, tỷ giá bình quân kỳ.${
        prior && input.comparativeAverageRate
          ? ` Năm trước: doanh thu và chi phí ${v(
              input.comparativeAverageRate
            )}, tỷ giá bình quân năm đó.`
          : ''
      }`;
  const equityAtEnd = () => {
    const end: ColumnSpan = { key: 'current', fromDate: asOf, toDate: asOf };
    const accounts = new Set([
      ...usdAtStart.keys(),
      ...moves.map((m) => m.account),
    ]);
    return [...accounts]
      .map((account) => ({
        account: codeOf.get(account) || account,
        amount: moneyToString(
          roundHalfAwayFromZero(
            equityVnd(end, account, '', p(0), p(0)).neg(),
            0
          )
        ).replace(/\.0+$/, ''),
      }))
      .sort((a, b) => a.account.localeCompare(b.account));
  };
  return {
    differences,
    ...(position ? { equityAtEnd } : {}),
    summary: () => ({
      from,
      to: 'VND',
      header: `Presented in VND, translated from the books in ${from}.`,
      rates: ratesWords,
      local: { header: headerVi(from), rates: ratesWordsVi },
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

/**
 * core2 r177 (#111 P1, B03-DN): the cash flows at the period's average;
 * cash at the start (60) at the rate on the day before it, cash at the end
 * (B01-DN's 110, the check line K110) at the rate on its last day; and 61,
 * the effect of exchange rate changes, is what makes 70 the end's cash in
 * VND: the books' own 61, translated, with the translation difference
 * (shown under it as 61a, "of which").
 */
async function cashFlowTranslator(
  fyo: Fyo,
  def: FormDefinition,
  args: { fromDate?: string; toDate?: string },
  input: TranslationInput,
  from: string
): Promise<Translator> {
  const formName = def.id.replace(/^VN-/, '');
  const fromDate = args.fromDate ?? '';
  const toDate = args.toDate ?? '';
  const dayBefore = addDays(fromDate, -1);
  const priorFrom = yearBefore(fromDate);
  const priorStart = addDays(priorFrom, -1);
  const prior = await entriesBefore(fyo, fromDate);
  const missing: Missing[] = [];
  const need = (key: keyof TranslationInput, words: string) => {
    if (!input[key]) missing.push({ input: key, words });
  };
  need('averageRate', `the average rate for ${fromDate} – ${toDate}`);
  if (prior) need('openingRate', `the closing rate at ${dayBefore}`);
  need('closingRate', `the closing rate at ${toDate}`);
  // Product/UX r177 (Q2): dates, not "the year before".
  if (prior) {
    need(
      'comparativeAverageRate',
      `the average rate for ${priorFrom} – ${dayBefore}`
    );
    need('comparativeOpeningRate', `the closing rate at ${priorStart}`);
  }
  // With nothing before the period, its start and the year before are 0
  // at any rate.
  const at = (v: string | undefined) => v ?? '1';
  if (missing.length)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `The books are in ${from}, so ${formName} in VND needs ${andList(
        missing.map((m) => m.words)
      )}. Give ${andList(missing.map((m) => m.input))}.`,
      {
        field: 'translation',
        reason: 'TRANSLATION_RATES_MISSING',
        missing: missingDetail(missing),
      }
    );
  const comparative = (span: ColumnSpan) => span.key === 'comparative';
  // The comparative period ends the day before this one starts: its end's
  // rate is this one's start.
  const rateOf = (code: string, span: ColumnSpan): [string, string] => {
    if (B03_AT_END.includes(code))
      return comparative(span)
        ? [at(input.openingRate), "openingRate (the year before's end)"]
        : [input.closingRate!, 'closingRate'];
    if (B03_AT_START.includes(code))
      return comparative(span)
        ? [at(input.comparativeOpeningRate), 'comparativeOpeningRate']
        : [at(input.openingRate), 'openingRate'];
    return comparative(span)
      ? [at(input.comparativeAverageRate), 'comparativeAverageRate']
      : [input.averageRate!, 'averageRate'];
  };
  const differences = new Map<FormColumn, Money>();
  const rates = Object.fromEntries(
    (
      [
        'averageRate',
        'openingRate',
        'closingRate',
        'comparativeAverageRate',
        'comparativeOpeningRate',
      ] as const
    )
      .filter((k) => input[k])
      .map((k) => [k, input[k]])
  );
  return {
    differences,
    translate: (_span, rows) => rows,
    summary: () => ({
      from,
      to: 'VND',
      header: `Presented in VND, translated from the books in ${from}.`,
      rates: `Rates (VND per ${from}): cash flows ${formatRate(
        input.averageRate!
      )}, the year's average; ${
        input.openingRate
          ? `cash at the start ${formatRate(
              input.openingRate
            )}, at ${dayBefore}; `
          : ''
      }cash at the end ${formatRate(input.closingRate!)}, at ${toDate}.${
        prior && input.comparativeAverageRate && input.comparativeOpeningRate
          ? ` The year before: cash flows ${formatRate(
              input.comparativeAverageRate
            )}, its average; cash at its start ${formatRate(
              input.comparativeOpeningRate
            )}, at ${priorStart}.`
          : ''
      }`,
      local: {
        header: headerVi(from),
        rates: `Tỷ giá (VND/${from}): lưu chuyển tiền ${formatRateVi(
          input.averageRate!
        )}, tỷ giá bình quân năm; ${
          input.openingRate
            ? `tiền đầu năm ${formatRateVi(
                input.openingRate
              )}, tại ngày ${dayBefore}; `
            : ''
        }tiền cuối năm ${formatRateVi(
          input.closingRate!
        )}, tại ngày ${toDate}.${
          prior && input.comparativeAverageRate && input.comparativeOpeningRate
            ? ` Năm trước: lưu chuyển tiền ${formatRateVi(
                input.comparativeAverageRate
              )}, tỷ giá bình quân năm đó; tiền đầu năm ${formatRateVi(
                input.comparativeOpeningRate
              )}, tại ngày ${priorStart}.`
            : ''
        }`,
      },
      input: rates,
      basis: 'Circular 99/2025/TT-BTC, Art. 6.3',
    }),
    values: {
      async line(code, span, total, valueOf) {
        if (code !== B03_EXCHANGE) {
          const [rate, input] = rateOf(code, span);
          return {
            value: toVnd(total.mul(rate)),
            trace: { rate, input },
          };
        }
        // 61: the cash at the end in VND, less the flows and the start.
        const [rate, name] = rateOf(code, span);
        const own = toVnd(total.mul(rate));
        const end = await valueOf('K110');
        const value = end.sub(await valueOf('50')).sub(await valueOf('60'));
        differences.set(span.key, value.sub(own));
        return {
          value,
          trace: {
            rate,
            input: name,
            own: moneyToString(own),
            translationDifference: moneyToString(value.sub(own)),
            rule: '61 = K110 − 50 − 60, in VND',
          },
        };
      },
    },
  };
}
