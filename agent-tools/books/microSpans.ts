/**
 * #116 round 116-2 (lead core2-task r126): a micro-enterprise's books
 * (Circular 58/2026) over the days its tax group keeps them.
 *
 * The group is dated to any day (TT58 Art. 4(1)) and the books switch on
 * that day, each carrying the last one's closing balance (Art. 11(2)).
 * Because every book is a view over one ledger, the carry needs nothing:
 * a book read from the day its group starts keeping it opens at the
 * ledger's balance on that day.
 *
 * - `microBook`: the period cut into the days the book is kept (the
 *   company is micro, and its group in force lists the book, or the book
 *   is optional, S4a–S4d); each span read on its own, its sections'
 *   headings dated when the book is kept for part of the period. A book
 *   kept on no day of the period is refused, with the groups that keep it.
 *   A span in a fiscal year on Circular 132 (Q-116-2) carries the note:
 *   the figures are shown; printing is the print tool's to refuse.
 * - `microBooksCoverage`: #116's "done when": for each span of one group,
 *   the group's books (which are built), and every entry of the period
 *   that none of them takes (no row of it in any of the group's books).
 */
import { Fyo } from 'fyo';
import { Money } from 'pesa';
import {
  organizationTypeHistory,
  organizationTypeOn,
} from 'models/organizationType';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { findBook } from 'regional/books';
import type { AccountingBookDefinition } from 'regional/books/types';
import type { Label } from 'regional/forms/types';
import {
  MICRO_GROUPS,
  microGroupMissingWords,
  MICRO_OPTIONAL_BOOKS,
  MicroGroup,
  MicroWords,
} from 'regional/vnMicro';
import {
  booksStartDate,
  bookStartOpeningRowsOn,
} from 'reports/statements/ledger';
import { AgentToolError } from '../errors';
import {
  microRegimeOn,
  microTaxGroupHistory,
  microTaxGroupOn,
  tt132YearsIn,
} from '../micro';
import { addDays, moneyToString } from '../money';
import { ledgerRows } from '../tools/statements';
import type { ToolContext } from '../types';
import type { BookArgs, BookCheck, EvaluatedBook } from './engine';
// A cycle (engine reads microBook): used only inside functions, at call time.
import { evaluateBook } from './engine';

const MICRO_BOOKS: ReadonlySet<string> = new Set([
  ...MICRO_GROUPS.flatMap((g) => g.books),
  ...MICRO_OPTIONAL_BOOKS,
]);

export function isMicroBook(id: string): boolean {
  return MICRO_BOOKS.has(id);
}

/** The groups that keep a book (all four for an optional one). */
export function groupsKeeping(id: string): MicroGroup[] {
  return MICRO_GROUPS.filter(
    (g) => g.books.includes(id) || MICRO_OPTIONAL_BOOKS.includes(id)
  ).map((g) => g.group);
}

export interface MicroSpan {
  fromDate: string;
  toDate: string;
  /**
   * The group in force; null on days the company is not micro, or is
   * micro with no group set (then `missing` says so).
   */
  group: MicroGroup | null;
  /**
   * 116-4 (verifier-2 r145 S3 1): a micro period with no tax group set:
   * tools-dev's words asking for one (micro.ts, microGroupMissingWords),
   * so the company is not told it isn't micro.
   */
  missing?: MicroWords;
}

export interface MicroBookScope {
  /** The days the book is kept, each with the group(s) in force then. */
  spans: {
    fromDate: string;
    toDate: string;
    groups: MicroGroup[];
    regime: 'TT132' | 'TT58';
    /** A TT132 year's note (Q-116-2); null on TT58. */
    regimeNote: MicroWords | null;
  }[];
  /** Said when the book is kept for part of the period only. */
  note: Label | null;
  /**
   * tools r150 (lead): the days of the period the company is micro on in a
   * fiscal year still on Circular 132 (begun before 2026-07-01, Q-116-2),
   * which no Circular 58 book holds, and words saying so from the book's
   * first kept day; null when there are none. The printed book (PDF, CSV)
   * says it on its face.
   */
  tt132: {
    days: { fromDate: string; toDate: string }[];
    note: MicroWords;
  } | null;
}

/**
 * The days of fromDate..toDate a company is micro on (a tax group set or
 * not) that fall in a fiscal year still on Circular 132 (begun before
 * 2026-07-01, Q-116-2); none set a group (tools r147c), so no Circular 58
 * book is kept on them (tools r150).
 */
export async function tt132MicroDays(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<{ fromDate: string; toDate: string }[]> {
  const years = await tt132YearsIn(fyo, fromDate, toDate);
  if (!years.length) return [];
  const out: { fromDate: string; toDate: string }[] = [];
  for (const m of await microSpans(fyo, fromDate, toDate)) {
    if (m.group === null && !m.missing) continue;
    for (const y of years) {
      const from =
        m.fromDate > y.fiscalYearStart ? m.fromDate : y.fiscalYearStart;
      const to = m.toDate < y.fiscalYearEnd ? m.toDate : y.fiscalYearEnd;
      if (from > to) continue;
      const last = out[out.length - 1];
      if (last && addDays(last.toDate, 1) === from) last.toDate = to;
      else out.push({ fromDate: from, toDate: to });
    }
  }
  return out;
}

/** The period cut where the organization type or the tax group changes. */
export async function microSpans(
  fyo: Fyo,
  fromDate: string,
  toDate: string
): Promise<MicroSpan[]> {
  const changes = new Set<string>();
  for (const h of await organizationTypeHistory(fyo))
    if (h.effectiveFrom > fromDate && h.effectiveFrom <= toDate)
      changes.add(h.effectiveFrom);
  // tools r147c: a group changes on the day it applies from (a row
  // recorded before the first day a group may apply applies from then).
  for (const h of await microTaxGroupHistory(fyo))
    if (h.appliesFrom > fromDate && h.appliesFrom <= toDate)
      changes.add(h.appliesFrom);
  const starts = [fromDate, ...[...changes].sort()];
  const spans: MicroSpan[] = [];
  for (let i = 0; i < starts.length; i++) {
    const end = i + 1 < starts.length ? addDays(starts[i + 1], -1) : toDate;
    const on = await microTaxGroupOn(fyo, starts[i]);
    const group = on.group?.group ?? null;
    // Micro, with no group in force (the stretch's start is null for a
    // company micro since before every change recorded).
    const missing =
      group === null && (await organizationTypeOn(fyo, starts[i])) === 'micro'
        ? microGroupMissingWords(on.stretchFrom)
        : undefined;
    const last = spans[spans.length - 1];
    if (last && last.group === group && last.missing?.en === missing?.en)
      last.toDate = end;
    else
      spans.push({
        fromDate: starts[i],
        toDate: end,
        group,
        ...(missing ? { missing } : {}),
      });
  }
  return spans;
}

type Body = Pick<EvaluatedBook, 'sections' | 'totals' | 'checks' | 'tie'>;

export async function microBook(
  ctx: ToolContext,
  def: AccountingBookDefinition,
  args: BookArgs,
  read: (a: BookArgs) => Promise<Body>
): Promise<Body & { micro: MicroBookScope }> {
  const { fyo } = ctx;
  const keeping = groupsKeeping(def.id);
  const kept: { fromDate: string; toDate: string; groups: MicroGroup[] }[] = [];
  const spans = await microSpans(fyo, args.fromDate, args.toDate);
  for (const s of spans) {
    if (s.group === null || !keeping.includes(s.group)) continue;
    const last = kept[kept.length - 1];
    if (last && addDays(last.toDate, 1) === s.fromDate) {
      last.toDate = s.toDate;
      if (!last.groups.includes(s.group)) last.groups.push(s.group);
    } else
      kept.push({ fromDate: s.fromDate, toDate: s.toDate, groups: [s.group] });
  }
  if (!kept.length) {
    const inForce = spans
      .map(
        (s) =>
          `${s.fromDate}..${s.toDate}: ${
            s.missing
              ? `a micro-enterprise with no tax group set (${s.missing.en})`
              : s.group === null
              ? 'not a micro-enterprise'
              : `group ${s.group}`
          }`
      )
      .join('; ');
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      `${def.id} is kept by a micro-enterprise in group ${keeping.join(
        ' or '
      )} (Circular 58/2026); from ${args.fromDate} to ${
        args.toDate
      } this company is ${inForce}. Nothing was read.`,
      {
        reason: 'BOOK_NOT_KEPT',
        book: def.id,
        groups: keeping,
        spans,
      }
    );
  }

  const whole =
    kept.length === 1 &&
    kept[0].fromDate === args.fromDate &&
    kept[0].toDate === args.toDate;
  const out: Body = {
    sections: [],
    totals: { debit: '0', credit: '0' },
    checks: [],
  };
  const scope: MicroBookScope = { spans: [], note: null, tt132: null };
  let debit = fyo.pesa(0);
  let credit = fyo.pesa(0);
  // A revenue book's tie (#112), summed over the spans.
  let tie: { till: Money; other: Money; total: Money } | null = null;
  const checks = new Map<string, BookCheck>();
  for (const k of kept) {
    const regime = await microRegimeOn(fyo, k.fromDate);
    scope.spans.push({
      ...k,
      regime: regime.regime,
      regimeNote: regime.regime === 'TT132' ? regime.note : null,
    });
    const body = await read({
      ...args,
      fromDate: k.fromDate,
      toDate: k.toDate,
    });
    const dated = (s: string) =>
      whole
        ? s
        : [`Từ ngày ${k.fromDate} đến ngày ${k.toDate}`, s]
            .filter(Boolean)
            .join('; ');
    for (const s of body.sections)
      out.sections.push({
        ...s,
        key: whole ? s.key : `${k.fromDate}|${s.key}`,
        heading: dated(s.heading),
      });
    if (body.tie) {
      const z: { till: Money; other: Money; total: Money } = tie ?? {
        till: fyo.pesa(0),
        other: fyo.pesa(0),
        total: fyo.pesa(0),
      };
      tie = {
        till: z.till.add(body.tie.till),
        other: z.other.add(body.tie.other),
        total: z.total.add(body.tie.total),
      };
    }
    debit = debit.add(body.totals.debit);
    credit = credit.add(body.totals.credit);
    for (const c of body.checks) {
      const had = checks.get(c.id);
      const differences = c.differences.map((d) =>
        whole ? d : `${k.fromDate}..${k.toDate}: ${d}`
      );
      if (!had) checks.set(c.id, { ...c, differences });
      else {
        had.ties = had.ties && c.ties;
        had.differences.push(...differences);
      }
    }
  }
  out.totals = { debit: moneyToString(debit), credit: moneyToString(credit) };
  out.checks = [...checks.values()];
  if (tie)
    out.tie = {
      till: moneyToString(tie.till),
      other: moneyToString(tie.other),
      total: moneyToString(tie.total),
    };
  if (!whole) {
    const days = kept.map((k) => `${k.fromDate} – ${k.toDate}`).join(', ');
    scope.note = {
      local: `Sổ này chỉ mở cho những ngày doanh nghiệp thuộc nhóm ${keeping.join(
        ' hoặc '
      )} (Thông tư 58/2026 Điều 4 khoản 1): ${days}. Số dư đầu kỳ của mỗi giai đoạn là số dư chuyển sang (Điều 11 khoản 2).`,
      en: `This book is kept only on the days the company is in group ${keeping.join(
        ' or '
      )} (Circular 58/2026 Art. 4(1)): ${days}. Each span opens at the balance carried in (Art. 11(2)).`,
    };
  }
  // tools r150 (lead): the micro days in a Circular 132 year, left out.
  const tt132 = (await tt132MicroDays(fyo, args.fromDate, args.toDate)).filter(
    (d) => !kept.some((k) => k.fromDate <= d.toDate && d.fromDate <= k.toDate)
  );
  if (tt132.length) {
    const first = kept[0].fromDate;
    const days = tt132.map((d) => `${d.fromDate} – ${d.toDate}`).join(', ');
    scope.tt132 = {
      days: tt132,
      note: {
        // tools r151 (Product/UX r150b S4s): a sentence of its own, and
        // one date form (ISO) in every language.
        en: `This book starts on ${first}. The days before it (${days}) are in a fiscal year still on Circular 132 (it began before 2026-07-01), so they are not in this book.`,
        vi: `Sổ này bắt đầu từ ngày ${first}. Những ngày trước đó (${days}) thuộc năm tài chính vẫn áp dụng Thông tư 132 (bắt đầu trước ngày 2026-07-01), nên không có trong sổ này.`,
        pl: `Ta księga zaczyna się ${first}. Dni wcześniejsze (${days}) należą do roku obrotowego wciąż objętego okólnikiem 132 (rozpoczętego przed 2026-07-01), więc nie ma ich w tej księdze.`,
      },
    };
  }
  return { ...out, micro: scope };
}

/* ------------------------------------------------------------------ */

export interface MicroCoverage {
  fromDate: string;
  toDate: string;
  spans: (MicroSpan & {
    books: { id: string; built: boolean }[];
    /** The entries none of the group's built books takes. */
    untaken: {
      date: string;
      referenceType: string;
      referenceName: string;
      accounts: string[];
      /** The entry's debits in all, in the company currency. */
      amount: string;
      party: string | null;
      /**
       * Task vn12 (#116 piece 3): the optional books (S4a–S4d, Art. 9) that
       * take it, which the company may keep too; none: no DNSN book does.
       */
      optional: string[];
    }[];
  })[];
}

/**
 * #116's "done when": per span of one group, the entries that none of the
 * group's books takes. An opening that starts the books (#85) is a
 * balance carried in, not an entry, and is not listed; nor is a closing
 * entry (task vn12: it moves the year's result, no book of Circular 58
 * records it). Days the company is not micro list nothing.
 */
export async function microBooksCoverage(
  ctx: ToolContext,
  args: { fromDate: string; toDate: string }
): Promise<MicroCoverage> {
  const { fyo } = ctx;
  const spans = await microSpans(fyo, args.fromDate, args.toDate);
  const all = await ledgerRows(fyo, {}, undefined, args.toDate);
  const booksStart = await booksStartDate(fyo);
  const starters = booksStart
    ? new Set(
        (await bookStartOpeningRowsOn(fyo, booksStart)).map(
          (r) => r.referenceName
        )
      )
    : new Set<string>();
  const closes = new Set(await closingEntryNamesForStatements(fyo));
  const out: MicroCoverage = { ...args, spans: [] };
  for (const s of spans) {
    const group = MICRO_GROUPS.find((g) => g.group === s.group);
    const ids = group?.books ?? [];
    const books = ids.map((id) => ({ id, built: !!findBook(id) }));
    /** The entries a book takes over the span. */
    const takenBy = async (id: string) => {
      const refs = new Set<string>();
      const body = await evaluateBook(ctx, findBook(id)!, {
        fromDate: s.fromDate,
        toDate: s.toDate,
      });
      for (const sec of body.sections)
        for (const ref of [
          ...sec.rows.map((r) => r.reference),
          ...(sec.alsoReads ?? []),
        ])
          if (ref) refs.add(`${ref.referenceType}\u0000${ref.referenceName}`);
      return refs;
    };
    const taken = new Set<string>();
    for (const b of books)
      if (b.built) for (const ref of await takenBy(b.id)) taken.add(ref);
    const untaken = new Map<
      string,
      MicroCoverage['spans'][number]['untaken'][number]
    >();
    if (group)
      for (const e of all) {
        const d = e.date!.toISOString().slice(0, 10);
        if (d < s.fromDate || d > s.toDate) continue;
        if (
          d === booksStart &&
          e.referenceType === 'JournalEntry' &&
          starters.has(e.referenceName)
        )
          continue;
        const k = `${e.referenceType}\u0000${e.referenceName}`;
        if (taken.has(k)) continue;
        if (e.referenceType === 'JournalEntry' && closes.has(e.referenceName))
          continue;
        const u = untaken.get(k) ?? {
          date: d,
          referenceType: e.referenceType,
          referenceName: e.referenceName,
          accounts: [],
          amount: '0',
          party: null,
          optional: [],
        };
        if (!u.accounts.includes(e.account)) u.accounts.push(e.account);
        u.amount = moneyToString(fyo.pesa(u.amount).add(e.debit ?? 0));
        if (!u.party && e.party) u.party = e.party;
        untaken.set(k, u);
      }
    if (untaken.size)
      for (const id of MICRO_OPTIONAL_BOOKS) {
        if (!findBook(id)) continue;
        for (const ref of await takenBy(id))
          untaken.get(ref)?.optional.push(id);
      }
    out.spans.push({ ...s, books, untaken: [...untaken.values()] });
  }
  return out;
}
