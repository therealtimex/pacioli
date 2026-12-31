/**
 * Issue 235 (tax cash planning): the pieces every country's tax calendar
 * shares (research/advisory/02-spec-tax-cash.md rev 3, §4): an obligation,
 * the queue that allocates payments to it oldest first, its status, and the
 * documents read off the ledger. Read-only: nothing here writes.
 */
import type { Fyo } from 'fyo';
import { formatUnits, parseUnits, Units, ZERO } from '../../decimal';
import { AgentToolError } from '../../errors';
import { ledgerDateToISO } from '../../money';

export const money = (x: Units) => formatUnits(x, 2);
export const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;
export const sum = (xs: Units[]) => xs.reduce((a, b) => a + b, ZERO);

/** §4.2. */
export type AmountBasis =
  | 'owed'
  | 'accruing'
  | 'estimated'
  | 'stated'
  | 'unknown';
/** §4.1: a return or schedule tool's figure, or an account's movement. */
export type AmountMethod =
  | 'returnTool'
  | 'ledgerMovement'
  | 'stated'
  /** A return as the owner recorded that it was filed (issue 403). */
  | 'filedReturn';
/** §4.3. */
export type DateBasis = 'rule' | 'stated' | 'none';
/** §4.4. */
export type ObligationStatus =
  | 'paid'
  | 'partlyPaid'
  | 'unpaid'
  | 'overdue'
  | 'credit'
  /** Nothing is left to pay of it, but the return asks about an amount. */
  | 'toCheck'
  | 'notSized';
/** §4.5's layers: 1 on trade, 2 payroll, 3 profit. */
export type Layer = 1 | 2 | 3;

export interface DateUsed {
  /** The last day it can be paid without a charge; null: no date. */
  used: string | null;
  basis: DateBasis;
  /** The rule's source text (basis rule), or where a stated day came from. */
  source?: string;
  /** The law's own day, where the day used differs from it. */
  lawDay?: string;
  /** The day used is a Saturday or Sunday and no rule moves it. */
  onWeekend?: boolean;
  /** VN: the law's day is 30 April (vnTaxDeadlines.ts). */
  onHoliday?: boolean;
  note?: string;
  /** basis none: why. */
  reason?: string;
}

export interface Payment {
  schemaName: string;
  name: string;
  date: string;
  amount: Units;
  /** VAT/GST: the same return's input tax set off in the same entry. */
  offset?: Units;
  /** Its issue-231 links name the entry that booked this obligation. */
  linked?: boolean;
  /** What the books can't tell of it (issue 393). */
  note?: string;
  /** Issue 410: nothing but its amount says what it was for. */
  counted?: 'by its amount';
}

export interface Correction {
  schemaName: string;
  name: string;
  date: string;
  amount: Units;
  why: string;
  /** What the books can't tell of it (issue 393). */
  note?: string;
}

export interface Obligation {
  id: string;
  kind: string;
  label: string;
  country: string | null;
  period: { from: string; to: string } | null;
  /** Account codes (or names where the chart has no codes). */
  accounts: string[];
  /** Positive: owed; negative: a credit (§4.2). null: unknown. */
  amount: Units | null;
  currency: string;
  basis: AmountBasis;
  method: AmountMethod | null;
  source: string;
  date: DateUsed;
  layer: Layer | null;
  /** The queue that allocates its payments. */
  queue: string | null;
  /** Filled by the queue. */
  paid: Units;
  corrected: Units;
  payments: {
    schemaName: string;
    name: string;
    date: string;
    amount: Units;
    offset?: Units;
    linked?: boolean;
    counted?: 'by its amount';
  }[];
  corrections: {
    schemaName: string;
    name: string;
    date: string;
    amount: Units;
    why: string;
  }[];
  /** basis unknown: the reason, and the fact that would size it. */
  reason?: string;
  fact?: string;
  code?: string;
  /** Anything else to show with it. */
  extra?: Record<string, unknown>;
  /**
   * Issue 410: so much of what is unpaid stands in another item too, as the
   * books don't say which of the two a payment was for. Sums leave it out here.
   */
  elsewhere?: Units;
  /**
   * Issue 427: so much of `amount`, its last part, is on no return that was
   * filed as far as the books know. A payment is hardly meant for that.
   */
  unfiled?: Units;
  /** Issue 410: not overdue before this day has passed, whatever it is. */
  overdueAfter?: string;
  /**
   * The VAT return asks about an amount for [37] or [38] that isn't in
   * `amount`: with nothing left to pay it reads "to check", never "paid" or
   * "credit".
   */
  toCheck?: {
    lines: ('37' | '38')[];
    period: string;
    page: string;
    /** Lines for which the owner stated more than is named now. */
    overStated: ('37' | '38')[];
    /**
     * More tax can be owed, so interest can run: with what is left out of
     * [37], or as too much was stated for [38].
     */
    mayOwe: { left: boolean; stated: boolean };
  };
  /**
   * Issue 482: what the VAT return's page names beside the figures that
   * `amount` comes from. None of it is in `amount`. Without `flags` it says only
   * what the return can't see.
   */
  toReview?: {
    flags: boolean;
    /** Only the return of this earlier period names something. */
    onlyBefore?: string;
    period: string;
    page: string;
    documents: string[];
    words: { en: string; vi: string; pl: string };
  };
}

export function obligation(
  o: Omit<Obligation, 'paid' | 'corrected' | 'payments' | 'corrections'>
): Obligation {
  return { ...o, paid: ZERO, corrected: ZERO, payments: [], corrections: [] };
}

/** §4.4's status, at the end of asOf. */
export function statusOf(o: Obligation, asOf: string): ObligationStatus {
  if (o.basis === 'unknown' || o.amount === null) return 'notSized';
  const settled = o.paid + o.corrected;
  const asks =
    o.toCheck || (o.toReview && (o.toReview.flags || o.amount === ZERO));
  if (asks && settled >= o.amount) return 'toCheck';
  if (o.amount < ZERO) return 'credit';
  if (settled >= o.amount) return 'paid';
  const last = o.overdueAfter ?? o.date.used;
  if (last !== null && last < asOf) return 'overdue';
  return settled > ZERO ? 'partlyPaid' : 'unpaid';
}

/** What is still to pay (0 for a credit, a paid or an unknown item). */
export function unpaidOf(o: Obligation): Units {
  if (o.amount === null || o.amount <= ZERO) return ZERO;
  const left = o.amount - o.paid - o.corrected;
  return left > ZERO ? left : ZERO;
}

/** Its part of any sum: what stands in two items counts in one of them. */
export const countedOf = (o: Obligation): Units =>
  unpaidOf(o) - (o.elsewhere ?? ZERO);

/**
 * §4.4's allocation: one queue, an opening item first ("opening before
 * <first listed period>", the account's credit balance on the day before),
 * then its obligations in period order. Payments and corrections, oldest
 * first, settle the oldest amount still open. What is paid beyond every
 * amount is `overpaid` (a credit, never cash).
 *
 * Issue 427: what is on no filed return comes after what is, and neither gets
 * a payment made before its period was over, while there is another. Only an
 * amount that is exactly what is open there, of that or of the whole period,
 * and on no filed return, is for it. So it is too while a period that was over
 * by then has no amount: the payment can be for that one.
 */
export function allocate(
  opening: Obligation | null,
  items: Obligation[],
  payments: Payment[],
  corrections: Correction[],
  /** Issue 427: the last days of periods without an amount that have no item. */
  unknown: string[] = []
): { overpaid: Units } {
  const open = [opening, ...items]
    .filter((o): o is Obligation => !!o && o.amount !== null && o.amount > ZERO)
    .sort(
      (a, b) =>
        (a === opening ? -1 : b === opening ? 1 : 0) ||
        (a.period?.from ?? '').localeCompare(b.period?.from ?? '') ||
        a.id.localeCompare(b.id)
    );
  const events = [
    ...payments.map((p) => ({ ...p, kind: 'payment' as const, why: '' })),
    ...corrections.map((c) => ({ ...c, kind: 'correction' as const })),
  ].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
  /** What is open of the part that no filed return has. */
  const unfiledOf = (o: Obligation) => {
    const part = o.unfiled ?? ZERO;
    const rest = unpaidOf(o);
    return part < rest ? part : rest;
  };
  const filedOf = (o: Obligation) => unpaidOf(o) - unfiledOf(o);
  type Turn = { o: Obligation; roomOf: (o: Obligation) => Units };
  const isApart = open.some((o) => o.unfiled);
  const turnsOf = (e: { amount: Units; date: string }): Turn[] => {
    if (!isApart) return open.map((o) => ({ o, roomOf: unpaidOf }));
    const wasOver = (o: Obligation) => !o.period || o.period.to < e.date;
    const over = open.filter(wasOver);
    const later = open.filter((o) => !wasOver(o));
    const isFiled = open.some((o) => filedOf(o) === e.amount);
    // A period without an amount can be what this was paid for: what is on no
    // filed return would look paid, and isn't.
    const isUnsure =
      unknown.some((to) => to < e.date) ||
      items.some((o) => o.amount === null && !!o.period && wasOver(o));
    const exactly =
      !isFiled &&
      [unfiledOf, unpaidOf].flatMap((roomOf) => {
        const o = open.find(
          (x) =>
            x.unfiled &&
            roomOf(x) === e.amount &&
            (roomOf === unfiledOf || wasOver(x))
        );
        return o ? [{ o, roomOf }] : [];
      })[0];
    return [
      ...(exactly ? [exactly] : []),
      ...[over, later].flatMap((some) => [
        ...some.map((o) => ({ o, roomOf: filedOf })),
        ...(isUnsure ? [] : some.map((o) => ({ o, roomOf: unfiledOf }))),
      ]),
    ];
  };
  let overpaid = ZERO;
  for (const e of events) {
    let left = e.amount;
    for (const { o, roomOf } of turnsOf(e)) {
      if (left <= ZERO) break;
      const room = roomOf(o);
      if (room <= ZERO) continue;
      const take = left < room ? left : room;
      left -= take;
      if (e.kind === 'payment') {
        o.paid += take;
        o.payments.push({
          schemaName: e.schemaName,
          name: e.name,
          date: e.date,
          amount: take,
          ...(e.offset ? { offset: e.offset } : {}),
          ...(e.counted ? { counted: e.counted } : {}),
        });
      } else {
        o.corrected += take;
        o.corrections.push({
          schemaName: e.schemaName,
          name: e.name,
          date: e.date,
          amount: take,
          why: e.why,
        });
      }
    }
    if (left > ZERO) overpaid += left;
  }
  return { overpaid };
}

/** One posted document's ledger rows (not reverted). */
export interface LedgerDoc {
  schemaName: string;
  name: string;
  date: string;
  rows: {
    account: string;
    party: string | null;
    debit: Units;
    credit: Units;
  }[];
  /** By account, credit less debit of the core's exchange difference lines. */
  exchange?: Map<string, Units>;
}

interface RawRow {
  account: string;
  party?: string | null;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

/**
 * The exchange difference lines that Pacioli itself put on these entries: by
 * entry and account, credit less debit.
 */
export async function exchangeLinesOf(
  fyo: Fyo,
  names: string[]
): Promise<Map<string, Map<string, Units>>> {
  const ans = new Map<string, Map<string, Units>>();
  for (let i = 0; i < names.length; i += 500)
    for (const l of (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['parent', 'account', 'debit', 'credit'],
      filters: {
        parent: ['in', names.slice(i, i + 500)],
        isExchangeDifference: true,
      } as never,
    })) as {
      parent: string;
      account: string;
      debit: string;
      credit: string;
    }[]) {
      const its = ans.get(l.parent) ?? new Map<string, Units>();
      its.set(
        l.account,
        (its.get(l.account) ?? ZERO) + u(l.credit) - u(l.debit)
      );
      ans.set(l.parent, its);
    }
  return ans;
}

/**
 * The accounts of a document on which nothing but that difference is. It goes
 * with the money: a bank account in đồng leaves at its own rate, not at the
 * tax's.
 */
export function onlyExchange(
  rows: { account: string; debit: Units; credit: Units }[],
  exchange: Map<string, Units> | undefined
): Set<string> {
  const net = new Map<string, Units>();
  if (exchange?.size)
    for (const r of rows)
      net.set(r.account, (net.get(r.account) ?? ZERO) + r.credit - r.debit);
  return new Set(
    [...(exchange ?? [])]
      .filter(([account, x]) => x !== ZERO && net.get(account) === x)
      .map(([account]) => account)
  );
}

/**
 * The documents with an entry on any of `accounts` dated from `fromDate` to
 * `toDate` (inclusive), each with all its rows, oldest first.
 */
export async function ledgerDocs(
  fyo: Fyo,
  accounts: string[],
  fromDate: string,
  toDate: string
): Promise<LedgerDoc[]> {
  if (!accounts.length) return [];
  const keys = new Map<string, LedgerDoc>();
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['referenceType', 'referenceName', 'date'],
    filters: { account: ['in', accounts], reverted: false } as never,
  })) as unknown as RawRow[]) {
    const date = ledgerDateToISO(r.date) ?? '';
    if (date < fromDate || date > toDate) continue;
    const key = `${r.referenceType}\u0000${r.referenceName}`;
    if (!keys.has(key))
      keys.set(key, {
        schemaName: r.referenceType,
        name: r.referenceName,
        date,
        rows: [],
      });
  }
  for (const doc of keys.values()) {
    for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'party', 'debit', 'credit'],
      filters: {
        referenceType: doc.schemaName,
        referenceName: doc.name,
        reverted: false,
      },
    })) as unknown as RawRow[])
      doc.rows.push({
        account: r.account,
        party: r.party ?? null,
        debit: u(r.debit),
        credit: u(r.credit),
      });
  }
  const entries = [...keys.values()].filter(
    (d) => d.schemaName === 'JournalEntry'
  );
  const exchange = await exchangeLinesOf(
    fyo,
    entries.map((d) => d.name)
  );
  for (const doc of entries) {
    const its = exchange.get(doc.name);
    if (its) doc.exchange = its;
  }
  return [...keys.values()].sort(
    (a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)
  );
}

/** Credit − debit of the document on `account`. */
export const netCredit = (
  doc: LedgerDoc,
  account: string | readonly string[]
) =>
  sum(
    doc.rows
      .filter((r) =>
        typeof account === 'string'
          ? r.account === account
          : account.includes(r.account)
      )
      .map((r) => r.credit - r.debit)
  );

/** The credit balance of an account, or of several, at the end of `date` (credit − debit). */
export async function creditBalance(
  fyo: Fyo,
  account: string | string[],
  date: string
): Promise<Units> {
  let b = ZERO;
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'date'],
    filters: {
      account: typeof account === 'string' ? account : ['in', account],
      reverted: false,
    } as never,
  })) as unknown as RawRow[]) {
    if ((ledgerDateToISO(r.date) ?? '') > date) continue;
    b += u(r.credit) - u(r.debit);
  }
  return b;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const monthOf = (date: string) => date.slice(0, 7);
/** The first day of the month `n` months after `month` (YYYY-MM). */
export function addMonths(month: string, n: number): string {
  const y = +month.slice(0, 4);
  const m = +month.slice(5, 7) - 1 + n;
  const yy = y + Math.floor(m / 12);
  return `${yy}-${pad((((m % 12) + 12) % 12) + 1)}`;
}
export const monthEnd = (month: string) =>
  new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0))
    .toISOString()
    .slice(0, 10);
export const dayBefore = (date: string) =>
  new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000)
    .toISOString()
    .slice(0, 10);
export const isWeekend = (date: string) => {
  const d = new Date(`${date}T00:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
};
export const quarterOf = (month: string) =>
  `${month.slice(0, 4)}-Q${Math.floor((+month.slice(5, 7) - 1) / 3) + 1}`;
export function quarterSpan(q: string): { from: string; to: string } {
  const y = q.slice(0, 4);
  const n = +q.slice(6);
  const first = `${y}-${pad(n * 3 - 2)}`;
  return { from: `${first}-01`, to: monthEnd(`${y}-${pad(n * 3)}`) };
}

/**
 * What "to check" says to the owner (finance-architect's and Product/UX's
 * words). Never that the amount is owed: nobody has said so.
 */
function toCheckWords(o: Obligation, asOf: string) {
  const last = o.date.used;
  const isPast = last !== null && last < asOf;
  const dayIn = (locale: string) =>
    new Date(`${last ?? ''}T00:00:00Z`).toLocaleDateString(locale, {
      ...{ day: 'numeric', month: 'long', year: 'numeric' },
      timeZone: 'UTC',
    });
  const [y, m, d] = (last ?? '').split('-');
  const { lines = [], period = '', overStated = [], mayOwe } = o.toCheck ?? {};
  const names = (its: string[], and: string) =>
    its.map((l) => `[${l}]`).join(` ${and} `);
  const left = lines.filter((l) => !overStated.includes(l));
  const isLeft = isPast && !!mayOwe?.left;
  const isStated = isPast && !!mayOwe?.stated;
  const say = (...parts: (string | false)[]) =>
    parts.filter((x) => x !== false).join(' ');
  const [leftEn, overEn] = [names(left, 'and'), names(overStated, 'and')];
  const [leftVi, overVi] = [names(left, 'và'), names(overStated, 'và')];
  const [leftPl, overPl] = [names(left, 'i'), names(overStated, 'i')];
  return {
    en: say(
      'VAT return needs review. Nothing is left to pay of the amount shown.',
      !!leftEn &&
        `But it leaves out an amount that the return asks about: see ${leftEn} on the VAT return for ${period}.`,
      !!overEn &&
        `But the owner stated an amount for ${overEn}, and Pacioli names less for it now, or nothing: see ${overEn} on the VAT return for ${period}.`,
      (isLeft || isStated) && `The last day to pay was ${dayIn('en-GB')}.`,
      isLeft &&
        'If the amount belongs in this period, interest may be running: answer it soon.',
      isStated &&
        'If the stated amount is too high, interest may be running: answer it soon.'
    ),
    vi: say(
      'Cần xem lại tờ khai GTGT. Theo số tiền hiển thị thì không còn phải nộp.',
      !!leftVi &&
        `Nhưng số này chưa gồm một khoản mà tờ khai đang hỏi: xem ${leftVi} trên tờ khai GTGT kỳ ${period}.`,
      !!overVi &&
        `Nhưng chủ doanh nghiệp đã khai một số tiền cho ${overVi}, và nay Pacioli nêu số thấp hơn hoặc không còn nêu số nào: xem ${overVi} trên tờ khai GTGT kỳ ${period}.`,
      (isLeft || isStated) && `Hạn nộp là ngày ${d}/${m}/${y}.`,
      isLeft &&
        'Nếu khoản này thuộc kỳ đó, tiền chậm nộp có thể đang được tính: hãy trả lời sớm.',
      isStated &&
        'Nếu số đã khai quá cao, tiền chậm nộp có thể đang được tính: hãy trả lời sớm.'
    ),
    pl: say(
      'Deklaracja VAT wymaga sprawdzenia. Z pokazanej kwoty nie zostało nic do zapłaty.',
      !!leftPl &&
        `Nie ma w niej jednak kwoty, o którą pyta deklaracja: zobacz ${leftPl} w deklaracji VAT za ${period}.`,
      !!overPl &&
        `Właściciel podał jednak kwotę dla ${overPl}, a Pacioli wskazuje teraz mniejszą albo żadnej: zobacz ${overPl} w deklaracji VAT za ${period}.`,
      (isLeft || isStated) && `Ostatni dzień zapłaty: ${dayIn('pl')}.`,
      isLeft &&
        'Jeśli ta kwota należy do tego okresu, mogą narastać odsetki: odpowiedz jak najszybciej.',
      isStated &&
        'Jeśli podana kwota jest za wysoka, mogą narastać odsetki: odpowiedz jak najszybciej.'
    ),
  };
}

/** An obligation as it is returned: amounts as exact strings. */
export function obligationOut(o: Obligation, asOf: string) {
  const status = statusOf(o, asOf);
  return {
    id: o.id,
    kind: o.kind,
    label: o.label,
    country: o.country,
    period: o.period,
    accounts: o.accounts,
    amount: o.amount === null ? null : money(o.amount),
    currency: o.currency,
    basis: o.basis,
    method: o.method,
    source: o.source,
    date: o.date,
    layer: o.layer,
    queue: o.queue,
    paid: money(o.paid),
    ...(o.corrected !== ZERO ? { corrected: money(o.corrected) } : {}),
    unpaid: money(unpaidOf(o)),
    ...(o.elsewhere ? { countedElsewhere: money(o.elsewhere) } : {}),
    status,
    ...(status === 'toCheck' && o.toCheck
      ? {
          toCheck: {
            lines: o.toCheck.lines,
            period: o.toCheck.period,
            page: o.toCheck.page,
            words: toCheckWords(o, asOf),
          },
        }
      : {}),
    ...(o.toReview ? { toReview: o.toReview } : {}),
    ...(status === 'overdue' && o.date.used
      ? { overdueSince: o.overdueAfter ?? o.date.used }
      : {}),
    payments: o.payments.map((p) => ({
      ...p,
      amount: money(p.amount),
      ...(p.offset ? { offset: money(p.offset) } : {}),
    })),
    corrections: o.corrections.map((c) => ({ ...c, amount: money(c.amount) })),
    ...(o.reason ? { reason: o.reason } : {}),
    ...(o.fact ? { fact: o.fact } : {}),
    ...(o.code ? { code: o.code } : {}),
    ...Object.fromEntries(
      Object.entries(o.extra ?? {}).map(([k, v]) => [
        k,
        typeof v === 'bigint' ? money(v) : v,
      ])
    ),
  };
}

/**
 * Held tax (issues 191, 229; spec 02 §4.5, §8.4): a tax template row with
 * a payment account posts the invoice's tax on its own account (held), and
 * each settlement moves its part to the payment account. The pairs, by
 * the account the tax is released to.
 */
export async function heldTaxPairs(
  fyo: Fyo
): Promise<{ holding: string; releasedTo: string }[]> {
  const rows = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['account', 'payment_account'],
  })) as { account?: string | null; payment_account?: string | null }[];
  const seen = new Map<string, string>();
  for (const r of rows)
    if (r.account && r.payment_account && r.account !== r.payment_account)
      seen.set(r.account, r.payment_account);
  return [...seen.entries()]
    .map(([holding, releasedTo]) => ({ holding, releasedTo }))
    .sort((a, b) => a.holding.localeCompare(b.holding));
}

/** Credit − debit on `account` from `from` to `to`, both inclusive. */
export async function creditMovement(
  fyo: Fyo,
  account: string,
  from: string,
  to: string
): Promise<Units> {
  let b = ZERO;
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'date'],
    filters: { account, reverted: false },
  })) as unknown as RawRow[]) {
    const d = ledgerDateToISO(r.date) ?? '';
    if (d < from || d > to) continue;
    b += u(r.credit) - u(r.debit);
  }
  return b;
}

/**
 * A holding account's tax still held at `asOf`, by the document that
 * posted it (credit − debit; a settlement's release names its invoice in
 * `heldTaxOf` on a Payment's tax row or a journal line, so it is matched
 * to it). Documents with nothing left are left out.
 */
export async function heldByDocument(
  fyo: Fyo,
  holding: string,
  asOf: string
): Promise<{ schemaName: string; name: string; held: Units }[]> {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['debit', 'credit', 'date', 'referenceType', 'referenceName'],
    filters: { account: holding, reverted: false },
  })) as unknown as (RawRow & {
    referenceType: string;
    referenceName: string;
  })[];
  const byDoc = new Map<string, Units>();
  const key = (t: string, n: string) => `${t}\u0000${n}`;
  const releasedFor = async (t: string, n: string) => {
    if (t === 'Payment') {
      const tax = (await fyo.db
        .getAllRaw('TaxSummary', {
          fields: ['heldTaxOf'],
          filters: { parent: n },
        })
        .catch(() => [])) as { heldTaxOf?: string | null }[];
      const of = tax.map((x) => x.heldTaxOf).filter((x): x is string => !!x);
      return of.length === 1 ? of[0] : null;
    }
    if (t === 'JournalEntry') {
      const lines = (await fyo.db.getAllRaw('JournalEntryAccount', {
        fields: ['account', 'heldTaxOf'],
        filters: { parent: n },
      })) as { account: string; heldTaxOf?: string | null }[];
      const of = [
        ...new Set(
          lines
            .filter((l) => l.account === holding && l.heldTaxOf)
            .map((l) => l.heldTaxOf as string)
        ),
      ];
      return of.length === 1 ? of[0] : null;
    }
    return null;
  };
  const invoiceType = new Map<string, string>();
  for (const r of rows) {
    if ((ledgerDateToISO(r.date) ?? '') > asOf) continue;
    const amt = u(r.credit) - u(r.debit);
    if (
      r.referenceType === 'SalesInvoice' ||
      r.referenceType === 'PurchaseInvoice'
    )
      invoiceType.set(r.referenceName, r.referenceType);
    const of =
      r.referenceType === 'SalesInvoice' ||
      r.referenceType === 'PurchaseInvoice'
        ? null
        : await releasedFor(r.referenceType, r.referenceName);
    const k = of ? key('?', of) : key(r.referenceType, r.referenceName);
    byDoc.set(k, (byDoc.get(k) ?? ZERO) + amt);
  }
  const out = new Map<
    string,
    { schemaName: string; name: string; held: Units }
  >();
  for (const [k, held] of byDoc) {
    const [t, n] = k.split('\u0000');
    const schemaName = t === '?' ? invoiceType.get(n) ?? 'SalesInvoice' : t;
    const k2 = key(schemaName, n);
    const prev = out.get(k2);
    out.set(k2, { schemaName, name: n, held: (prev?.held ?? ZERO) + held });
  }
  return [...out.values()]
    .filter((d) => d.held !== ZERO)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The forecast's cash accounts, and the chart's Bank/Cash accounts. */
export interface CashSets {
  cash: Set<string>;
  bankOrCash: Set<string>;
}

/** A sub-tool's refusal code (details.reason, else sourceCode, else the code). */
export function refusalCode(e: unknown): string | null {
  if (!(e instanceof AgentToolError)) return null;
  const d = e.details ?? {};
  return String(d.reason ?? d.sourceCode ?? e.code);
}

/**
 * §4.4: a document's part that pays `accounts`: its cash credit (the
 * forecast's cash set), less the same return's `input` set off in it
 * (`offset`); any other line and nothing of it is a payment (a correction).
 * The exchange difference that Pacioli itself puts on an entry goes with the
 * money (`onlyExchange`).
 */
export function payPartWith(cash: CashSets, issues: Record<string, unknown>[]) {
  const ans = { issues };
  return function payPart(
    doc: LedgerDoc,
    accounts: string[],
    input: string | readonly string[] | null
  ): { pay: Units; offset: Units; correction: Units; mixed: string[] } {
    const debit = -sum(accounts.map((a) => netCredit(doc, a)));
    const inputs = new Set(typeof input === 'string' ? [input] : input ?? []);
    let cashCr = ZERO;
    let offset = ZERO;
    const mixed: string[] = [];
    const exchange = onlyExchange(doc.rows, doc.exchange);
    for (const r of doc.rows) {
      if (accounts.includes(r.account)) continue;
      if (cash.cash.has(r.account)) cashCr += r.credit - r.debit;
      else if (exchange.has(r.account)) cashCr += r.credit - r.debit;
      else if (inputs.has(r.account)) offset += r.credit - r.debit;
      else if (r.debit !== r.credit) mixed.push(r.account);
      if (cash.cash.has(r.account) !== cash.bankOrCash.has(r.account))
        ans.issues.push({
          code: 'TAX_CASH_SET_DIFFERS',
          entry: doc.name,
          account: r.account,
          message: `${doc.name} uses ${r.account}, which the cash forecast ${
            cash.cash.has(r.account)
              ? 'counts as cash although its account type is not Bank or Cash'
              : 'does not count as cash although its account type is Bank or Cash'
          }: it is read as the forecast reads it.`,
        });
    }
    // §4.4: a payment's other lines are all money (VAT: or the same
    // return's input). Anything else and nothing of it is a payment.
    if (offset < ZERO) offset = ZERO;
    if (mixed.length)
      return {
        pay: ZERO,
        offset,
        correction: debit > offset ? debit - offset : ZERO,
        mixed,
      };
    if (cashCr < ZERO) cashCr = ZERO;
    const pay =
      cashCr < debit - offset
        ? cashCr
        : debit - offset > ZERO
        ? debit - offset
        : ZERO;
    const rest = debit - pay - offset;
    return { pay, offset, correction: rest > ZERO ? rest : ZERO, mixed };
  };
}
