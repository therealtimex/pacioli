/**
 * Pacioli (issue 277): losses of earlier years that the books show, beside a
 * year with a profit on 03/TNDN. The return takes none of them off, and
 * without this it doesn't say so.
 *
 * - A debit balance on 421 (4211 and 4212 together) on 1 January, and the
 *   years with a loss before tax among the five before. Both: a loss in 2024
 *   and a larger profit in 2025 leave no debit balance, and a loss that nobody
 *   has closed isn't on 421.
 * - Never what can be taken off: the loss for tax isn't the loss in the books,
 *   and part of it may be used up or too old. The returns filed for those
 *   years say it (C3a, appendix 03-2). finance-architect's words.
 *
 * Read-only: no figure of the return changes.
 */
import type { Fyo } from 'fyo';
import { loadClassification } from 'models/statements/classification';
import { closingEntriesOf } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import { OPENING_ENTRY_TYPE } from 'reports/statements/ledger';
import type { QueryFilter } from 'utils/db/types';
import { fillReturnWords } from 'regional/vnHouseholdReturns';
import type { HouseholdWords } from 'regional/vnHouseholdTax';
import type { Money } from 'pesa';
import { amountIn, joinWords } from './lateBills';
import { moneyToString } from './money';

/** A loss can be taken off in the five years after it. */
const YEARS = 5;

const BALANCE: HouseholdWords = {
  en: 'Your books show a loss from earlier years: {amount} on {account} on {date}.',
  vi: 'Sổ sách còn lỗ của các năm trước: {amount} trên {account} vào ngày {date}.',
  pl: 'W księgach jest strata z lat ubiegłych: {amount} na {account} na {date}.',
};
const LESS_PROFIT: HouseholdWords = {
  en: 'Your books show a loss from earlier years: {amount} on {date}. That is the balance on {account} less the profits that aren’t closed to it yet.',
  vi: 'Sổ sách còn lỗ của các năm trước: {amount} vào ngày {date}. Đó là số dư nợ trên {account} trừ đi lợi nhuận chưa kết chuyển sang tài khoản này.',
  pl: 'W księgach jest strata z lat ubiegłych: {amount} na {date}. To saldo konta {account} pomniejszone o zyski jeszcze na nie nieprzeniesione.',
};
const BY_YEAR: HouseholdWords = {
  en: 'Losses before tax by year in the books: {years}. The amount on {account} can already hold these losses, so don’t add it to them.',
  vi: 'Lỗ trước thuế theo từng năm trên sổ sách: {years}. Số tiền trên {account} có thể đã gồm các khoản lỗ này, đừng cộng thêm vào.',
  pl: 'Straty przed opodatkowaniem według lat w księgach: {years}. Kwota na {account} może już zawierać te straty, więc nie dodawaj jej do nich.',
};
const ASK: HouseholdWords = {
  en: 'This return takes none of it off. Before you pay, ask your accountant how much can still be taken off ([C3a], appendix 03-2). What counts is the returns you filed for those years, {not}.',
  vi: 'Tờ khai này chưa trừ khoản lỗ nào. Trước khi nộp thuế, hãy hỏi kế toán còn được chuyển bao nhiêu ([C3a], phụ lục 03-2). Số lỗ được chuyển tính theo tờ khai đã nộp của các năm đó, {not}.',
  pl: 'Ta deklaracja nie odlicza żadnej straty z lat ubiegłych. Zanim zapłacisz, zapytaj księgowego, ile można jeszcze odliczyć ([C3a], załącznik 03-2). Liczą się deklaracje złożone za tamte lata, {not}.',
};
const NOT_THIS: HouseholdWords = {
  en: 'not this amount',
  vi: 'không theo số tiền này',
  pl: 'a nie ta kwota',
};
const NOT_THESE: HouseholdWords = {
  en: 'not these amounts',
  vi: 'không theo các số tiền này',
  pl: 'a nie te kwoty',
};
const IN_YEARS: HouseholdWords = {
  en: 'Your books show a loss in earlier years: {years}. This return takes none of it off. Before you pay, ask your accountant whether some of it can still be taken off ([C3a], appendix 03-2). What counts is the returns you filed for those years, not what the books show.',
  vi: 'Sổ sách có lỗ ở các năm trước: {years}. Tờ khai này chưa trừ khoản lỗ nào. Trước khi nộp thuế, hãy hỏi kế toán còn được chuyển lỗ không ([C3a], phụ lục 03-2). Số lỗ được chuyển tính theo tờ khai đã nộp của các năm đó, không theo số trên sổ sách.',
  pl: 'W księgach jest strata z lat ubiegłych: {years}. Ta deklaracja nie odlicza żadnej straty z lat ubiegłych. Zanim zapłacisz, zapytaj księgowego, czy można jeszcze coś odliczyć ([C3a], załącznik 03-2). Liczą się deklaracje złożone za tamte lata, a nie to, co pokazują księgi.',
};
/** What the law asks, beside the losses: finance-architect's reading. */
const RULES: HouseholdWords[] = [
  {
    en: 'The amount isn’t yours to choose. Each year with a profit has to take off all that its profit allows, for up to five years after the loss. The oldest loss usually goes first.',
    vi: 'Doanh nghiệp không tự chọn số lỗ được chuyển. Mỗi năm có lãi phải chuyển hết số lỗ mà thu nhập năm đó cho phép, tối đa 5 năm kể từ năm sau năm phát sinh lỗ. Thông thường, lỗ của năm cũ nhất được chuyển trước.',
    pl: 'Kwoty nie wybiera się dowolnie. W każdym roku z zyskiem trzeba odliczyć tyle, na ile pozwala dochód, najdłużej przez pięć lat po roku straty. Zwykle najpierw odlicza się najstarszą stratę.',
  },
  {
    en: 'Did you file a loss for {last}? This is the last return that can use it. What is left of it after that is gone.',
    vi: 'Tờ khai quyết toán năm {last} có lỗ không? Đây là tờ khai cuối cùng được chuyển khoản lỗ đó. Phần còn lại sau tờ khai này không được chuyển nữa.',
    pl: 'Czy zeznanie za {last} rok wykazało stratę? To ostatnia deklaracja, w której można ją odliczyć. To, co z niej potem zostanie, przepada.',
  },
  {
    en: 'Did the return of a year after the loss show a profit, and take off less than it could? That part belongs to that year, not to this return. Ask your accountant about correcting that year’s return before you file this one.',
    vi: 'Sau năm lỗ, có tờ khai quyết toán năm nào có lãi mà chuyển lỗ ít hơn mức được chuyển không? Phần đó thuộc về năm ấy, không thuộc tờ khai này. Trước khi nộp tờ khai này, hãy hỏi kế toán về việc khai bổ sung cho năm ấy.',
    pl: 'Czy deklaracja za któryś rok po stracie wykazała zysk, a odliczono w niej mniej, niż było można? Ta część należy do tamtego roku, a nie do tej deklaracji. Zanim złożysz tę deklarację, zapytaj księgowego o korektę tamtej.',
  },
];

/**
 * Said last while the return warns that the year may be exempt: whether an
 * exempt year uses up losses, or its own loss can be carried, isn't settled.
 */
export const LOSSES_IF_EXEMPT: HouseholdWords = {
  en: 'If this year is exempt from the tax, this may not hold: ask your accountant before you use it.',
  vi: 'Nếu năm nay được miễn thuế, những điều trên có thể không áp dụng: hãy hỏi kế toán trước khi dùng.',
  pl: 'Jeśli ten rok jest zwolniony z podatku, może to nie obowiązywać: najpierw zapytaj księgowego.',
};

export interface EarlierLosses {
  /**
   * Net on 421 on 1 January, or on the later day the books begin, less
   * `openProfit`: earlier years' profit, after tax, not closed to it yet.
   */
  balance?: {
    amount: string;
    openProfit?: string;
    accounts: string[];
    date: string;
  };
  /** Years with a loss before tax in the books; may be the same loss. */
  years?: { year: number; loss: string }[];
  words: HouseholdWords;
  /** What the law asks: all of it, five years, a skipped year. */
  rules: HouseholdWords[];
}

type Row = Record<string, unknown>;
interface Line {
  account: string;
  date: string;
  debit: Money;
  credit: Money;
  referenceType: string;
  referenceName: string;
}
const FIELDS = [
  'account',
  'date',
  'debit',
  'credit',
  'referenceType',
  'referenceName',
];
/** SQLite takes a limited number of values in one query. */
const PART = 500;

/** The day as the statements read it. */
const dayOf = (date: unknown) =>
  new Date(String(date)).toISOString().slice(0, 10);

/** Live ledger rows, by calendar day as the statements read them. */
async function linesOf(fyo: Fyo, filters: QueryFilter): Promise<Line[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: FIELDS,
    filters: { ...filters, reverted: false },
  })) as Row[];
  return rows.map((r) => ({
    account: String(r.account),
    date: dayOf(r.date),
    debit: fyo.pesa(String(r.debit ?? 0)),
    credit: fyo.pesa(String(r.credit ?? 0)),
    referenceType: String(r.referenceType),
    referenceName: String(r.referenceName),
  }));
}
const netOf = (fyo: Fyo, lines: Line[]) =>
  lines.reduce((sum, l) => sum.add(l.debit).sub(l.credit), fyo.pesa(0));
const isDebit = (m: Money) => m.isPositive() && !m.isZero();

/**
 * The opening entries, by name, with their day. By their type alone: a late
 * bill or an open invoice can be dated before them.
 */
async function openingDays(fyo: Fyo): Promise<Map<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'date'],
    filters: {
      entryType: OPENING_ENTRY_TYPE,
      submitted: true,
      cancelled: false,
    },
  })) as { name: string; date: string }[];
  return new Map(rows.map((r) => [r.name, dayOf(r.date)] as const));
}

/**
 * The debit balance on 421 when the year begins, or null. Books that begin
 * later in the year: what they began with, but not 4212, the year's own result.
 * Profits of the years before that nobody has closed to 421 come off it, after
 * tax: else a profit paid out reads as a loss. A close changes nothing here.
 */
async function balanceOf(
  fyo: Fyo,
  numbers: Map<string, string>,
  year: number
): Promise<{
  amount: Money;
  openProfit: Money | null;
  accounts: string[];
  date: string;
} | null> {
  const first = `${year}-01-01`;
  const openers = await openingDays(fyo);
  const start = [...openers.values()].sort()[0] ?? first;
  const isLater = start > first && start.startsWith(String(year));
  const day = isLater ? start : first;
  const names = [...numbers].flatMap(([n, code]) =>
    code.startsWith('421') && !(isLater && code.startsWith('4212')) ? [n] : []
  );
  if (!names.length) return null;
  const lines = (
    await linesOf(fyo, { account: ['in', names], date: ['<=', `${day}T23:59`] })
  ).filter(
    (l) =>
      l.date < day ||
      (l.referenceType === 'JournalEntry' && openers.has(l.referenceName))
  );
  const balance = netOf(fyo, lines);
  if (!isDebit(balance)) return null;
  const { accounts: all } = await loadClassification(fyo);
  const results = [...numbers].flatMap(([n, code]) =>
    code.startsWith('911') ||
    ['Income', 'Expense'].includes(all.get(n)?.rootType ?? '')
      ? [n]
      : []
  );
  const open = netOf(
    fyo,
    (
      await linesOf(fyo, {
        account: ['in', results],
        date: ['<=', `${first}T23:59`],
      })
    ).filter(
      (l) =>
        l.date < first ||
        (l.referenceType === 'JournalEntry' && openers.has(l.referenceName))
    )
  );
  const isProfit = isDebit(open.neg());
  const amount = isProfit ? balance.add(open) : balance;
  if (!isDebit(amount)) return null;
  const accounts = names.filter(
    (n) =>
      !netOf(
        fyo,
        lines.filter((l) => l.account === n)
      ).isZero()
  );
  return {
    amount,
    openProfit: isProfit ? open.neg() : null,
    accounts: accounts.map((n) => numbers.get(n)!).sort(),
    date: day,
  };
}

/**
 * The losses before tax in the years before, closed or not: the entries that
 * close a year are left out by the statements' own rule (closingEntriesOf),
 * and any through 911.
 */
async function lossesBefore(
  fyo: Fyo,
  numbers: Map<string, string>,
  year: number
): Promise<{ year: number; loss: Money }[]> {
  const classes = await loadClassification(fyo);
  const isResult = (account: string) =>
    ['Income', 'Expense'].includes(
      classes.accounts.get(account)?.rootType ?? ''
    );
  const isEquity = (account: string) =>
    ['retainedEarnings', 'capital'].includes(
      classes.accounts.get(account)?.equity?.component ?? ''
    );
  const names = [...numbers.keys()].filter((n) => isResult(n) || isEquity(n));
  if (!names.length) return [];
  const lines = await linesOf(fyo, {
    account: ['in', names],
    date: ['>=', `${year - YEARS}-01-01`, '<', `${year}-01-01`],
  });
  // What may close a year is judged by all its rows.
  const maybe = new Set(
    lines
      .filter((l) => l.referenceType === 'JournalEntry' && isEquity(l.account))
      .map((l) => l.referenceName)
  );
  const whole: Line[] = [];
  const entries = [...maybe];
  for (let i = 0; i < entries.length; i += PART)
    whole.push(
      ...(
        await linesOf(fyo, {
          referenceType: 'JournalEntry',
          referenceName: ['in', entries.slice(i, i + PART)],
        })
      ).filter((l) => !isResult(l.account) && !isEquity(l.account))
    );
  const left = new Set(
    (await closingEntriesOf(fyo, [...lines, ...whole], classes)).map(
      (c) => c.name
    )
  );
  for (const l of lines)
    if (numbers.get(l.account)?.startsWith('911')) left.add(l.referenceName);
  // What the books began with isn't the year's own, as in its statements.
  for (const [name, day] of await openingDays(fyo))
    if (day.endsWith('-01-01')) left.add(name);
  const byYear = new Map<number, Money>();
  for (const l of lines) {
    if (!isResult(l.account) || numbers.get(l.account)?.startsWith('821'))
      continue;
    if (l.referenceType === 'JournalEntry' && left.has(l.referenceName))
      continue;
    const y = Number(l.date.slice(0, 4));
    byYear.set(y, (byYear.get(y) ?? fyo.pesa(0)).add(l.debit).sub(l.credit));
  }
  return [...byYear]
    .filter(([, loss]) => isDebit(loss))
    .map(([y, loss]) => ({ year: y, loss }))
    .sort((a, b) => a.year - b.year);
}

/** What the books show of earlier losses for the return of `year`, or null. */
export async function earlierLosses(
  fyo: Fyo,
  year: number
): Promise<EarlierLosses | null> {
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber'],
    filters: { isGroup: false },
  })) as Row[];
  const numbers = new Map(
    accounts.map((a) => [String(a.name), String(a.accountNumber ?? '')])
  );
  const balance = await balanceOf(fyo, numbers, year);
  const losses = await lossesBefore(fyo, numbers, year);
  if (!balance && !losses.length) return null;
  const said = losses.map((y) => ({ ...y, words: amountIn(fyo, y.loss) }));
  const list = (lang: keyof HouseholdWords) =>
    said.map((y) => `${y.year} (${y.words[lang]})`).join(', ');
  const years = { en: list('en'), vi: list('vi'), pl: list('pl') };
  const account = balance?.accounts.join(' + ') ?? '';
  return {
    ...(balance
      ? {
          balance: {
            amount: moneyToString(balance.amount),
            ...(balance.openProfit
              ? { openProfit: moneyToString(balance.openProfit) }
              : {}),
            accounts: balance.accounts,
            date: balance.date,
          },
        }
      : {}),
    ...(losses.length
      ? {
          years: losses.map((y) => ({
            year: y.year,
            loss: moneyToString(y.loss),
          })),
        }
      : {}),
    words: balance
      ? joinWords([
          fillReturnWords(balance.openProfit ? LESS_PROFIT : BALANCE, {
            amount: amountIn(fyo, balance.amount),
            account,
            date: dayWords(balance.date),
          }),
          ...(losses.length
            ? [fillReturnWords(BY_YEAR, { years, account })]
            : []),
          fillReturnWords(ASK, { not: losses.length ? NOT_THESE : NOT_THIS }),
        ])
      : fillReturnWords(IN_YEARS, { years }),
    rules: RULES.map((w) => fillReturnWords(w, { last: String(year - YEARS) })),
  };
}

/** "1 January", "01/01", "1 stycznia": the year is the return's. */
function dayWords(date: string): HouseholdWords {
  const of = (lang: string) =>
    new Date(`${date}T00:00:00Z`).toLocaleDateString(lang, {
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    });
  return {
    en: of('en-GB'),
    vi: `${date.slice(8, 10)}/${date.slice(5, 7)}`,
    pl: of('pl'),
  };
}
