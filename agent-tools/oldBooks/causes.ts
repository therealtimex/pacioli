/**
 * Issue 309, third step: what makes a period differ, from the old journal.
 *
 * Pacioli less the old trial balance is two parts, account by account:
 * Pacioli less the old journal, which is known voucher by voucher, and the
 * old journal less the old trial balance, which only the old books can
 * explain. So the causes add up, and what is left is named as such. Each
 * cause is a fact about an entry; none says which of the two books is right.
 */
import { Units, ZERO, abs } from '../decimal';
import { isMemo } from './beside';

/** Each on its own side, zero or more; as a difference also less. */
export interface Sides {
  debit: Units;
  credit: Units;
}
export type Lines = Map<string, Sides>;

export type VoucherState =
  | 'posted'
  | 'draft'
  | 'cancelled'
  /** Its entry was discarded. */
  | 'gone'
  /** No import made an entry of it. */
  | 'notImported';

export interface OldVoucher {
  no: string;
  date: string;
  description: string;
  /** Rows of the file, for one without a number. */
  rows: number[];
  lines: Lines;
  /** Why an import can't take it; null: it can. */
  refusal: string | null;
  state: VoucherState;
  /** The entry that an import made of it. */
  document: string | null;
}
export interface PostedEntry {
  document: string;
  schema: string;
  date: string;
  lines: Lines;
  /** What the import changed by rounding: posted less given. */
  rounding: Lines;
}

export type CauseKind =
  /** In the old journal; in Pacioli not posted in these days. */
  | 'notPosted'
  /** Posted on another day, outside the period. */
  | 'otherPeriod'
  /** The same amounts on another account. */
  | 'otherAccount'
  | 'otherAmount'
  /** Posted in these days; the old journal doesn't have it. */
  | 'onlyInPacioli'
  /** Only moves a balance to a code where the other book already has it. */
  | 'sameChange';

export interface Cause {
  kind: CauseKind;
  voucher: Omit<OldVoucher, 'lines'> | null;
  entry: Omit<PostedEntry, 'lines' | 'rounding'> | null;
  /** Its accounts, as each side has them; null: not there. */
  lines: { code: string; old: Sides | null; pacioli: Sides | null }[];
}
export interface AccountCauses {
  code: string;
  /** What `causes` explain of Pacioli less old. */
  explained: Sides;
  /** What the old journal has more than the old trial balance. */
  rest: Sides;
}
export interface Causes {
  causes: Cause[];
  /** Accounts with either part, the largest rest first. */
  accounts: AccountCauses[];
  /** Numbers that a series of vouchers skips. */
  gaps: string[];
  /** Vouchers that no import made an entry of, found by day and figures. */
  sameFigures: number;
}

const NONE: Sides = { debit: ZERO, credit: ZERO };
const add = (a: Sides, b: Sides, by: 1n | -1n = 1n): Sides => ({
  debit: a.debit + by * b.debit,
  credit: a.credit + by * b.credit,
});
const isNothing = (s: Sides) => s.debit === ZERO && s.credit === ZERO;
const size = (s: Sides) =>
  abs(s.debit) > abs(s.credit) ? abs(s.debit) : abs(s.credit);

/** A balance that goes from one code to another; less than zero is credit. */
export interface CodeChange {
  from: string;
  to: string;
  amount: Units;
}
/** As an entry's lines, all of them together. */
const linesOf = (changes: CodeChange[]): Lines => {
  const out: Lines = new Map();
  for (const { from, to, amount } of changes) {
    const [debit, credit] = amount < ZERO ? [from, to] : [to, from];
    const n = abs(amount);
    out.set(debit, add(out.get(debit) ?? NONE, { debit: n, credit: ZERO }));
    out.set(credit, add(out.get(credit) ?? NONE, { debit: ZERO, credit: n }));
  }
  return out;
};
/** Its day, accounts and amounts: what an entry made by hand has too. */
const figuresKey = ({ date, lines }: { date: string; lines: Lines }) =>
  JSON.stringify([
    date,
    ...[...lines]
      .filter(([, s]) => !isNothing(s))
      .map(([code, s]) => [code, String(s.debit), String(s.credit)].join(' '))
      .sort(),
  ]);
const isSame = (a: Lines, b: Lines) =>
  a.size === b.size &&
  [...a].every(([code, s]) => {
    const other = b.get(code);
    return other && isNothing(add(s, other, -1n));
  });

export function findCauses({
  vouchers,
  entries,
  elsewhere,
  old,
  codeOf,
  changes = [],
  otherNumbers = [],
}: {
  /** The old journal's, of these days. */
  vouchers: OldVoucher[];
  /** All that is posted in these days, but the opening. */
  entries: PostedEntry[];
  /** Posted entries of other days that an import made of `vouchers`. */
  elsewhere: Map<string, Omit<PostedEntry, 'lines' | 'rounding'>>;
  /** The old trial balance's movements, by the account that is compared. */
  old: { debit: Map<string, Units>; credit: Map<string, Units> };
  /** The compared account on which a code counts. */
  codeOf: (code: string) => string;
  /** Changes that one book has as an entry and the other from the start. */
  changes?: CodeChange[][];
  /** Numbers of the journal's vouchers of other days. */
  otherNumbers?: string[];
}): Causes {
  const same = changes.flatMap((g) => [
    linesOf(g),
    ...g.map((x) => linesOf([x])),
  ]);
  const isChange = (lines: Lines) => same.some((x) => isSame(x, lines));
  const here = new Map(entries.map((e) => [e.document, e]));
  const inJournal = new Set<string>();
  const explained: Lines = new Map();
  const journal: Lines = new Map();
  const count = (to: Lines, lines: Lines, by: 1n | -1n = 1n) => {
    for (const [code, s] of lines) {
      if (isMemo(code)) continue;
      const at = codeOf(code);
      to.set(at, add(to.get(at) ?? NONE, s, by));
    }
  };

  const causes: Cause[] = [];
  const cause = (
    kind: CauseKind,
    v: OldVoucher | null,
    e: PostedEntry | Omit<PostedEntry, 'lines' | 'rounding'> | null
  ) => {
    const is = e && 'lines' in e ? e.lines : new Map<string, Sides>();
    const was = v?.lines ?? new Map<string, Sides>();
    causes.push({
      kind,
      voucher: v && {
        no: v.no,
        date: v.date,
        description: v.description,
        rows: v.rows,
        refusal: v.refusal,
        state: v.state,
        document: v.document,
      },
      entry: e && { document: e.document, schema: e.schema, date: e.date },
      lines: [...new Set([...was.keys(), ...is.keys()])].sort().map((code) => ({
        code,
        old: was.get(code) ?? null,
        pacioli: is.get(code) ?? null,
      })),
    });
  };

  // An invoice entered in Pacioli is in the old journal too, and no import made
  // it from there. With the same day, accounts and amounts nothing differs.
  const made = new Set(vouchers.map((v) => v.document));
  const byHand = new Map<string, PostedEntry[]>();
  for (const e of entries)
    if (!made.has(e.document))
      byHand.set(figuresKey(e), [...(byHand.get(figuresKey(e)) ?? []), e]);
  let sameFigures = 0;

  for (const v of vouchers) {
    count(journal, v.lines);
    const e = v.document === null ? undefined : here.get(v.document);
    if (!e && !elsewhere.has(v.document ?? '')) {
      const same = byHand.get(figuresKey(v))?.pop();
      if (same) {
        inJournal.add(same.document);
        sameFigures += 1;
        continue;
      }
    }
    if (!e) {
      count(explained, v.lines, -1n);
      const other = v.document === null ? null : elsewhere.get(v.document);
      cause(
        other ? 'otherPeriod' : isChange(v.lines) ? 'sameChange' : 'notPosted',
        v,
        other ?? null
      );
      continue;
    }
    inJournal.add(e.document);
    const by: Lines = new Map(e.lines);
    for (const [code, s] of [...e.rounding, ...v.lines])
      by.set(code, add(by.get(code) ?? NONE, s, -1n));
    const off = [...by].filter(([code, s]) => !isMemo(code) && !isNothing(s));
    if (!off.length) continue;
    count(explained, new Map(off));
    const total = off.reduce((n, [, s]) => add(n, s), NONE);
    cause(isNothing(total) ? 'otherAccount' : 'otherAmount', v, e);
  }
  for (const e of entries) {
    if (inJournal.has(e.document)) continue;
    count(explained, e.lines);
    cause(isChange(e.lines) ? 'sameChange' : 'onlyInPacioli', null, e);
  }

  const accounts = [
    ...new Set([
      ...explained.keys(),
      ...journal.keys(),
      ...old.debit.keys(),
      ...old.credit.keys(),
    ]),
  ]
    .map((code) => {
      const is = journal.get(code) ?? NONE;
      return {
        code,
        explained: explained.get(code) ?? NONE,
        rest: {
          debit: is.debit - (old.debit.get(code) ?? ZERO),
          credit: is.credit - (old.credit.get(code) ?? ZERO),
        },
      };
    })
    .filter((a) => !isNothing(a.explained) || !isNothing(a.rest))
    .sort((a, b) =>
      size(a.rest) === size(b.rest)
        ? a.code < b.code
          ? -1
          : 1
        : size(a.rest) > size(b.rest)
        ? -1
        : 1
    );
  const amount = (c: Cause) =>
    c.lines
      .map((l) => size(add(l.pacioli ?? NONE, l.old ?? NONE, -1n)))
      .reduce((a, b) => (a > b ? a : b), ZERO);
  const by = new Map(causes.map((c) => [c, amount(c)]));
  causes.sort((a, b) =>
    by.get(a)! === by.get(b)! ? 0 : by.get(a)! > by.get(b)! ? -1 : 1
  );
  return {
    causes,
    accounts,
    gaps: gapsIn(vouchers.map((v) => v.no)).filter(
      (no) => !otherNumbers.includes(no)
    ),
    sameFigures,
  };
}

/** Fewer numbers, or more gaps than numbers: not a series that runs on. */
const LEAST = 3;
/**
 * Numbers that a series skips: PC-015 between PC-014 and PC-016. A number can
 * have other digits too (PC-014/01, PC27-014): the running ones are those that
 * make the longest series.
 */
export function gapsIn(numbers: string[]): string[] {
  const all = [...new Set(numbers.map((n) => n.trim()).filter(Boolean))];
  const parts = all.map((n) => n.split(/(\d{1,9})/));
  const shapes = new Map<string, string[][]>();
  for (const p of parts) {
    const shape = p.map((x, i) => (i % 2 ? '#' : x)).join('');
    shapes.set(shape, [...(shapes.get(shape) ?? []), p]);
  }
  const out: string[] = [];
  for (const its of shapes.values()) {
    let best: Map<string, string[][]> | null = null;
    // From the last digits on: "PC01-014" counts by the 014.
    for (let at = its[0].length - 2; at > 0; at -= 2) {
      const series = new Map<string, string[][]>();
      for (const p of its) {
        const rest = p.map((x, i) => (i === at ? '#' : x)).join('\u0000');
        series.set(rest, [...(series.get(rest) ?? []), p]);
      }
      if (!best || series.size < best.size) best = series;
    }
    for (const [rest, series] of best ?? []) {
      const at = rest.split('\u0000').indexOf('#');
      const given = new Map(series.map((p) => [Number(p[at]), p[at].length]));
      const sorted = [...given.keys()].sort((a, b) => a - b);
      const [first, last] = [sorted[0], sorted[sorted.length - 1]];
      const missing = last - first + 1 - sorted.length;
      if (sorted.length < LEAST || missing > sorted.length) continue;
      const width = Math.min(...given.values());
      for (let n = first; n < last; n++)
        if (!given.has(n))
          out.push(
            series[0]
              .map((x, i) => (i === at ? String(n).padStart(width, '0') : x))
              .join('')
          );
    }
  }
  return out;
}
