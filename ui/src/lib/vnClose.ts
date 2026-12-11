/**
 * ui r168 (core2 r167, issue 117 and issue 118; Product/UX words-r167 and
 * PRODUCTUX-words-r167): why a Vietnamese (TT133, TT99) year-end close is
 * out of date, worded in the page's language from `closingStale.facts`.
 * English keeps the server's own clause (`since`); a close without facts
 * (any US close, an older server), or one whose unusual side can't be told
 * (a 'both' entry with a negative and no `kind`), keeps it too: then this
 * answers null.
 *
 * Amounts are whole đồng as decimal strings on the account's usual side (a
 * revenue account's credit, a cost's debit); a negative is the other side,
 * said after the size (W4, on every amount). A result is positive for a
 * profit.
 */
import { amt } from './format';
import { t, tn } from './session';

export interface VnAccountName {
  number: string | null;
  name: string;
}

export interface VnCloseAccount extends VnAccountName {
  now: string;
  moved: string;
  /** core2 r167b: from the account's root type; the side's one rule. */
  kind?: 'income' | 'expense';
}

export interface VnCloseFacts {
  entry: 'income' | 'expense' | 'both' | 'result';
  fromDate: string;
  toDate: string;
  accounts?: VnCloseAccount[];
  result?: {
    now: string;
    moved: string;
    from: VnAccountName;
    to: VnAccountName;
  };
}

/** The reason: a sentence, and for several accounts its list (W5). */
export interface VnCloseWords {
  /** The opening and the clause; ends with ":" when `lines` follow. */
  lead: string;
  /** One line per account, five at most (Product/UX Q2). */
  lines: string[];
  /** "and N more accounts." past five, else null. */
  more: string | null;
}

/** Q2: the list's cap, so the way out stays near on a phone. */
export const VN_CLOSE_LINES = 5;

const named = (a: VnAccountName) =>
  a.number ? `${a.number} ${a.name}` : a.name;

const isNum = (v: unknown): v is string =>
  typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v);

const size = (v: string) => amt(v.replace(/^-/, ''), 'VND');

/**
 * W4: an amount, its side named only when unusual (negative). Null when
 * the side can't be told.
 */
function sided(v: string, kind: 'income' | 'expense' | undefined) {
  if (!v.startsWith('-') || Number(v) === 0) return size(v);
  if (!kind) return null;
  // A revenue account's usual side is credit, a cost's debit.
  return t(kind === 'income' ? 'vnClose.side.debit' : 'vnClose.side.credit', {
    amount: size(v),
  });
}

/** W6: a result: 0, a profit, or a loss (pl's case by where it stands). */
function result(v: string, moved: boolean) {
  if (Number(v) === 0) return size('0');
  if (!v.startsWith('-')) return t('vnClose.profit', { amount: size(v) });
  return t(moved ? 'vnClose.lossMoved' : 'vnClose.lossNow', {
    amount: size(v),
  });
}

export function vnCloseFacts(c: unknown): VnCloseFacts | null {
  const f = (c as { facts?: unknown } | null | undefined)?.facts as
    | VnCloseFacts
    | undefined;
  return f && typeof f === 'object' && typeof f.entry === 'string' ? f : null;
}

/**
 * ui r170 (Product/UX words-r170 Q1): under "from the same close, … is out
 * of date:" the reason is another entry's, so it names that entry where it
 * said "this entry" (the opening, the amount clause), and starts lowercase
 * after the colon.
 */
export interface VnCloseOpts {
  /** The other entry's name (closingStale.otherEntry.name). */
  named?: string;
}

export function vnCloseWords(
  facts: VnCloseFacts | null | undefined,
  opts: VnCloseOpts = {}
): VnCloseWords | null {
  if (!facts) return null;
  const who = opts.named
    ? {
        entry: t('vnClose.namedEntry', { name: opts.named }),
        entryOf: t('vnClose.namedEntryOf', { name: opts.named }),
      }
    : { entry: t('vnClose.thisEntry'), entryOf: t('vnClose.thisEntryOf') };
  const raw = t('vnClose.opening', {
    from: facts.fromDate,
    to: facts.toDate,
    entryOf: who.entryOf,
  });
  const opening = opts.named
    ? `${raw.charAt(0).toLocaleLowerCase()}${raw.slice(1)}`
    : raw;
  const done = (clause: string): VnCloseWords => ({
    lead: `${opening} ${clause}`,
    lines: [],
    more: null,
  });
  if (facts.entry === 'result') {
    const r = facts.result;
    if (!r || !isNum(r.now) || !isNum(r.moved)) return null;
    return done(
      t('vnClose.result', {
        entry: who.entry,
        now: result(r.now, false),
        moved: result(r.moved, true),
        from: named(r.from),
        to: named(r.to),
      })
    );
  }
  const accounts = facts.accounts ?? [];
  if (
    !accounts.length ||
    accounts.some((a) => !isNum(a.now) || !isNum(a.moved))
  )
    return null;
  const kindOf = (a: VnCloseAccount) =>
    a.kind ??
    (facts.entry === 'income'
      ? 'income'
      : facts.entry === 'expense'
      ? 'expense'
      : undefined);
  const sides = accounts.map((a) => ({
    a,
    now: sided(a.now, kindOf(a)),
    moved: sided(a.moved, kindOf(a)),
  }));
  // Product/UX Q1: a side we can't tell keeps the English clause.
  if (sides.some((s) => s.now === null || s.moved === null)) return null;
  if (sides.length === 1) {
    const [{ a, now, moved }] = sides;
    return done(
      Number(a.moved) === 0
        ? t('vnClose.notMoved', {
            account: named(a),
            now: now!,
            entry: who.entry,
          })
        : t('vnClose.moved', {
            entry: who.entry,
            account: named(a),
            now: now!,
            moved: moved!,
          })
    );
  }
  const shown = sides.slice(0, VN_CLOSE_LINES);
  const rest = sides.length - shown.length;
  return {
    lead: `${opening} ${tn('vnClose.several', sides.length, {
      entry: who.entry,
    })}`,
    lines: shown.map(({ a, now, moved }) =>
      t('vnClose.line', { account: named(a), now: now!, moved: moved! })
    ),
    more: rest > 0 ? tn('vnClose.more', rest) : null,
  };
}

/** The reason as one plain sentence (a refusal's text). */
export function vnCloseText(w: VnCloseWords): string {
  if (!w.lines.length) return w.lead;
  return `${w.lead} ${w.lines.join('; ')}${w.more ? `; ${w.more}` : '.'}`;
}

/**
 * ui r170 (core2 r170; Product/UX words-r170): a Vietnamese close is one
 * unit. `otherEntry`: the entry of the same close that is really out of
 * date (its `facts` and `since` are the reason); `closeApprovals`: every
 * pending approval of the year's close, this one included, in the close's
 * order.
 */
export type CloseEntry = 'income' | 'expense' | 'both' | 'result' | 'yearStart';
export interface OtherEntry {
  name: string;
  entry: CloseEntry;
}
export interface CloseApproval {
  id: string;
  name: string;
  entry: CloseEntry;
}

/** W0: an entry's name ("costs to 911"); a word it doesn't know as is. */
export function closeEntryWords(entry: string): string {
  const key = `closeUnit.entry.${entry}`;
  const w = t(key);
  return w === key ? entry : w;
}

/**
 * Items as the language lists them ("A, B and C", "A, B và C", "A, B i
 * C"), in pieces, so each item can be a link.
 */
export function andParts(
  items: string[],
  lang: string
): { item?: string; text?: string }[] {
  type Part = { type: string; value: string };
  const List = (
    Intl as unknown as {
      ListFormat?: new (l: string, o: { type: 'conjunction' }) => {
        formatToParts(names: string[]): Part[];
      };
    }
  ).ListFormat;
  try {
    if (List)
      // en: "A, B and C", as Product/UX writes it (en-GB's list, no
      // serial comma).
      return new List(lang === 'en' ? 'en-GB' : lang, { type: 'conjunction' })
        .formatToParts(items)
        .map((p) =>
          p.type === 'element' ? { item: p.value } : { text: p.value }
        );
  } catch {
    /* an unknown language: the plain list below */
  }
  return items.flatMap((item, i) =>
    i ? [{ text: ', ' }, { item }] : [{ item }]
  );
}

/** The same list as plain text. */
export const andText = (items: string[], lang: string) =>
  andParts(items, lang)
    .map((p) => p.item ?? p.text)
    .join('');
