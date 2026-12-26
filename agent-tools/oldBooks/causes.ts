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
  /** A journal entry's own voucher number and text. */
  number?: string;
  text?: string;
}
type EntryHead = Omit<PostedEntry, 'lines' | 'rounding' | 'number' | 'text'>;

export type CauseKind =
  /** In the old journal; in Pacioli not posted in these days. */
  | 'notPosted'
  /** Posted on another day, outside the period. */
  | 'otherPeriod'
  /** Posted in these days; the old journal has it on a day outside them. */
  | 'fromOtherPeriod'
  /** The same accounts and amounts, on another day of these. */
  | 'otherDay'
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
  entry: EntryHead | null;
  /** Its accounts, as each side has them; null: not there. */
  lines: { code: string; old: Sides | null; pacioli: Sides | null }[];
  /** The old trial balance has it too: the journal may not be complete. */
  inOldBalance?: boolean;
  /**
   * Not imported, no document of these days has its number or its amount, a
   * draft neither, and none that is left over is of its day.
   */
  nothingLikeIt?: boolean;
}
export interface AccountCauses {
  code: string;
  /** What `causes` explain of Pacioli less old; a `sameChange` counts too. */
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
  /** Vouchers that no import made an entry of, on days that agree. */
  sameFigures: number;
}

/** To the list of `key`, which is made with its first one. */
export function addTo<K, V>(lists: Map<K, V[]>, key: K, value: V) {
  const its = lists.get(key);
  if (its) its.push(value);
  else lists.set(key, [value]);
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
const figuresKey = (date: string, compared: Lines) =>
  JSON.stringify([
    date,
    ...[...compared]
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

/** A spreadsheet can write "ề" as three characters, and a person as one. */
const oneLine = (text: string) =>
  text.normalize('NFC').replace(/\s+/g, ' ').trim();
/** What it comes to: its debits, or its credits where these are more. */
const sumOf = (sides: (Sides | null)[]) =>
  size(sides.reduce<Sides>((n, s) => (s ? add(n, s) : n), NONE));

/** Its lines before the import's rounding: that one isn't a difference. */
function givenOf({ lines, rounding }: PostedEntry): Lines {
  const out: Lines = new Map(lines);
  for (const [code, s] of rounding)
    out.set(code, add(out.get(code) ?? NONE, s, -1n));
  return out;
}

export function findCauses({
  vouchers,
  entries,
  elsewhere,
  old,
  codeOf,
  changes = [],
  outside = [],
  among,
}: {
  /** The old journal's, of these days. */
  vouchers: OldVoucher[];
  /** All that is posted in these days, but the opening. */
  entries: PostedEntry[];
  /** Posted entries of other days that an import made of `vouchers`. */
  elsewhere: Map<string, EntryHead>;
  /** The old trial balance's movements, by the account that is compared. */
  old: { debit: Map<string, Units>; credit: Map<string, Units> };
  /** The compared account on which a code counts. */
  codeOf: (code: string) => string;
  /** Changes that one book has as an entry and the other from the start. */
  changes?: CodeChange[][];
  /** The journal's vouchers of other days. */
  outside?: OldVoucher[];
  /** What the documents of these days have, drafts and cancelled ones too. */
  among?: { numbers: Set<string>; amounts: Set<Units> };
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
    e: PostedEntry | EntryHead | null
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
  // it from there. Those are compared by what they come to.
  const made = new Set([...vouchers, ...outside].map((v) => v.document));
  const agreed = new Set<OldVoucher>();
  const otherDays = new Map<OldVoucher, PostedEntry>();
  let byHand = entries.filter((e) => !made.has(e.document));
  let open = vouchers.filter(
    ({ document: d }) => d === null || !(here.has(d) || elsewhere.has(d))
  );
  const settle = (v: OldVoucher, e: PostedEntry) => {
    agreed.add(v);
    inJournal.add(e.document);
  };
  const next = () => {
    open = open.filter((v) => !agreed.has(v));
    byHand = byHand.filter((e) => !inJournal.has(e.document));
  };
  const keyOf = (date: string, lines: Lines) => {
    const compared: Lines = new Map();
    count(compared, lines);
    return figuresKey(date, compared);
  };
  // An entry with a voucher's own number, day and text is that voucher, also
  // when the import doesn't know it any more: it was changed since. Only where
  // there is one of each, and an account or the sum is the same: a number can
  // start again each month, and "Chi tiền mặt" is on many of them. Found once,
  // before anything is paired: one that is alone only later says less.
  // Pacioli's numbers can also run on their own: where an entry of that day and
  // text is another number's voucher to the unit, they say nothing there.
  const numbered = new Map<OldVoucher, PostedEntry>();
  const tiedAtFirst = () => {
    const by = new Map<string, { vs: OldVoucher[]; es: PostedEntry[] }>();
    const at = (date: string, no: string, text: string) => {
      const key = JSON.stringify([date, no, text].map(oneLine));
      const its = by.get(key) ?? { vs: [], es: [] };
      by.set(key, its);
      return its;
    };
    for (const v of open)
      if (!isChange(v.lines)) at(v.date, v.no, v.description).vs.push(v);
    for (const e of byHand)
      if (e.number?.trim() && !isChange(e.lines))
        at(e.date, e.number, e.text ?? '').es.push(e);
    const ofText = (date: string, text: string) =>
      JSON.stringify([date, oneLine(text)]);
    const figures = new Map<string, Set<string>>();
    for (const v of open) {
      const key = ofText(v.date, v.description) + keyOf(v.date, v.lines);
      figures.set(key, (figures.get(key) ?? new Set()).add(oneLine(v.no)));
    }
    const ownNumbers = new Set<string>();
    for (const e of byHand) {
      const text = ofText(e.date, e.text ?? '');
      const nos = figures.get(text + keyOf(e.date, givenOf(e)));
      if (nos && !nos.has(oneLine(e.number ?? ''))) ownNumbers.add(text);
    }
    return new Map(
      [...by.values()]
        .filter(({ vs, es }) => vs.length === 1 && es.length === 1)
        .map(({ vs, es }): [PostedEntry, OldVoucher] => [es[0], vs[0]])
        .filter(([e, v]) => {
          if (ownNumbers.has(ofText(v.date, v.description))) return false;
          const [is, was] = [new Map(), new Map()] as Lines[];
          count(is, givenOf(e));
          count(was, v.lines);
          return (
            [...was.keys()].some((code) => is.has(code)) ||
            sumOf([...is.values()]) === sumOf([...was.values()])
          );
        })
    );
  };
  const tied = tiedAtFirst();
  const pair = (
    dayFor: (date: string) => string,
    found?: (v: OldVoucher, e: PostedEntry) => void,
    ofOthers = new Map<PostedEntry, OldVoucher>()
  ) => {
    const same = new Map<string, PostedEntry[]>();
    // The last is taken first: so the earliest goes with the earliest.
    for (const e of [...byHand].reverse())
      addTo(same, keyOf(dayFor(e.date), givenOf(e)), e);
    for (const v of open) {
      const its = same.get(keyOf(dayFor(v.date), v.lines)) ?? [];
      // Its own first, and none that is another voucher's.
      let i = its.findIndex((e) => ofOthers.get(e) === v);
      for (let n = its.length - 1; i < 0 && n >= 0; n--)
        if (!ofOthers.has(its[n])) i = n;
      if (i < 0) continue;
      const [e] = its.splice(i, 1);
      settle(v, e);
      found?.(v, e);
    }
    next();
  };
  // One and the same: nothing differs.
  pair((date) => date, undefined, tied);
  // A sale is one voucher there and two entries here, the invoice and its
  // goods. A day that comes to the same on every account differs in nothing.
  const days = new Map<string, { vs: OldVoucher[]; es: PostedEntry[] }>();
  const dayAt = (date: string) => {
    const its = days.get(date) ?? { vs: [], es: [] };
    days.set(date, its);
    return its;
  };
  for (const v of open) if (!isChange(v.lines)) dayAt(v.date).vs.push(v);
  for (const e of byHand) if (!isChange(e.lines)) dayAt(e.date).es.push(e);
  for (const { vs, es } of days.values()) {
    if (!vs.length || !es.length) continue;
    const left: Lines = new Map();
    vs.forEach((v) => count(left, v.lines, -1n));
    es.forEach((e) => count(left, givenOf(e)));
    if (![...left.values()].every(isNothing)) continue;
    vs.forEach((v) => agreed.add(v));
    es.forEach((e) => inJournal.add(e.document));
  }
  next();
  for (const [e, v] of tied) {
    if (!open.includes(v) || !byHand.includes(e)) continue;
    numbered.set(v, e);
    inJournal.add(e.document);
  }
  open = open.filter((v) => !numbered.has(v));
  next();
  pair((date) => date);
  const sameFigures = agreed.size;
  // In a year it can move VAT to another month, so these are told.
  // The rent of the same month first, so that the one that is missing is left.
  for (const dayFor of [(date: string) => date.slice(0, 7), () => ''])
    pair(dayFor, (v, e) => otherDays.set(v, e));

  for (const v of vouchers) {
    count(journal, v.lines);
    const e =
      numbered.get(v) ??
      (v.document === null ? undefined : here.get(v.document));
    const later = otherDays.get(v);
    if (later) cause('otherDay', v, later);
    if (agreed.has(v)) continue;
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
    const by = givenOf(e);
    for (const [code, s] of v.lines)
      by.set(code, add(by.get(code) ?? NONE, s, -1n));
    const off = [...by].filter(([code, s]) => !isMemo(code) && !isNothing(s));
    if (!off.length) {
      if (v.date !== e.date) cause('otherDay', v, e);
      continue;
    }
    count(explained, new Map(off));
    const total = off.reduce((n, [, s]) => add(n, s), NONE);
    // Swapped or split otherwise on the same accounts: these are amounts.
    const has = (of: Lines, code: string) => !isNothing(of.get(code) ?? NONE);
    const isMoved = off.some(([c]) => has(v.lines, c) !== has(e.lines, c));
    cause(isNothing(total) && isMoved ? 'otherAccount' : 'otherAmount', v, e);
  }
  const fromOutside = new Map(outside.map((v) => [v.document, v]));
  for (const e of entries) {
    if (inJournal.has(e.document)) continue;
    count(explained, givenOf(e));
    const from = fromOutside.get(e.document);
    if (from) cause('fromOtherPeriod', { ...from, lines: new Map() }, e);
    else cause(isChange(e.lines) ? 'sameChange' : 'onlyInPacioli', null, e);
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
  const alone = new Set<string>();
  const numbers = new Set([...(among?.numbers ?? [])].map(oneLine));
  const amounts = new Set(among?.amounts);
  for (const e of entries) {
    if (!inJournal.has(e.document)) alone.add(e.date);
    for (const no of [e.document, e.number ?? '']) numbers.add(oneLine(no));
    for (const by of [e.lines, givenOf(e)]) {
      amounts.add(sumOf([...by.values()]));
      for (const s of by.values()) amounts.add(s.debit).add(s.credit);
    }
  }
  numbers.delete('');
  for (const c of causes) {
    const v = c.voucher;
    if (c.kind !== 'notPosted' || !v || v.state !== 'notImported') continue;
    c.nothingLikeIt =
      !alone.has(v.date) &&
      !numbers.has(oneLine(v.no)) &&
      !amounts.has(sumOf(c.lines.map((l) => l.old)));
  }
  // What Pacioli has more, the old trial balance has more too. Where causes
  // only cancel each other out, the account isn't listed at all.
  const at = new Map(accounts.map((a) => [a.code, a]));
  for (const c of causes) {
    if (c.kind !== 'onlyInPacioli') continue;
    const its = c.lines.filter((l) => !isMemo(l.code));
    c.inOldBalance =
      its.length > 0 &&
      its.every((l) => {
        const a = at.get(codeOf(l.code));
        return a && isNothing(add(a.explained, a.rest));
      });
  }
  // Only the day differs: last.
  const amount = (c: Cause) =>
    c.kind === 'otherDay'
      ? -1n
      : c.lines
          .map((l) => size(add(l.pacioli ?? NONE, l.old ?? NONE, -1n)))
          .reduce((a, b) => (a > b ? a : b), ZERO);
  const others = new Set(outside.map((v) => v.no.trim()));
  const by = new Map(causes.map((c) => [c, amount(c)]));
  causes.sort((a, b) =>
    by.get(a)! === by.get(b)! ? 0 : by.get(a)! > by.get(b)! ? -1 : 1
  );
  return {
    causes,
    accounts,
    gaps: gapsIn(vouchers.map((v) => v.no)).filter((no) => !others.has(no)),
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
    addTo(shapes, shape, p);
  }
  const out: string[] = [];
  for (const its of shapes.values()) {
    let best: Map<string, string[][]> | null = null;
    // From the last digits on: "PC01-014" counts by the 014.
    for (let at = its[0].length - 2; at > 0; at -= 2) {
      const series = new Map<string, string[][]>();
      for (const p of its) {
        const rest = p.map((x, i) => (i === at ? '#' : x)).join('\u0000');
        addTo(series, rest, p);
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
