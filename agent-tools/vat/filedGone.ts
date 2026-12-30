/**
 * What a filed [37] or [38] without an answer can have had, and that is gone
 * since (issue 403): on its own period's return, recorded after that, or out
 * of the books. No filed return lacks it any more, so nothing else asks about
 * it; but if the figure was for it, it counts twice, or for nothing.
 *
 * Only what Pacioli named to that return then, and what the books have of it
 * now. Whether it was in the figure is for the owner to say.
 */
import type { Fyo } from 'fyo';
import { above, least } from '../contractorTaxPaid';
import { parseUnits, Units, ZERO } from '../decimal';
import { dateToISO } from '../money';
import {
  ASKED_LINES,
  AskedLine,
  lineOf,
  RATE_OF,
  vatOf,
  Way,
  wayOf,
} from './filedAnswers';
import {
  byPaper,
  enteredBetween,
  INVOICES,
  LateItem,
  onReturns,
  resetAfter,
  REST_OF,
  ROUNDING,
  stillNone,
  SUPPLEMENTARY_OF,
  told,
  twoWays,
  VatBooks,
} from './filedLater';
import {
  FiledReturn,
  FiledReturns,
  FiledRow,
  lineOr0,
  recordsOf,
} from './filedReturns';

const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;
const sum = (all: Units[]) => all.reduce((n, x) => n + x, ZERO);
const AT_ONCE = 500;

/**
 * `own`: its own period's return has it. `other`: it has no document, or it is
 * in the books, and something else there took it back, such as a credit note.
 */
export type GoneWhy = 'own' | 'cancelled' | 'other';
export interface GoneItem {
  of: string;
  period: string;
  way: Way;
  /** What Pacioli named of it then. */
  vat: Units;
  why: GoneWhy;
}
/** What one line of a return can have had of a period, for one reason. */
export interface GonePart {
  line: AskedLine;
  /** `net`: it can have been taken off the figure, as of a bill and a [37]. */
  why: GoneWhy | 'imports' | 'net';
  /** Empty for VAT on imports. */
  period: string;
  amount: Units;
  /** The documents, where they are the reason. */
  of: string[];
}
export interface Gone {
  period: string;
  /** All of it, for the list that the owner ticks. */
  items: GoneItem[];
  /** What is asked about, as long as the figure has no answer. */
  parts: GonePart[];
}

type Told = Omit<GoneItem, 'why'>;
const keyOf = (x: { of: string; period: string; way: string }) =>
  JSON.stringify([x.of, x.period, x.way]);
const isInvoice = (of: string) =>
  INVOICES.some((type) => of.startsWith(`${type}/`));

/**
 * A record of an earlier version kept the amounts, and not what they were made
 * of: the bills and sales that were entered then after their period's record.
 */
async function toldBefore(
  fyo: Fyo,
  filed: FiledReturns,
  row: FiledRow,
  named: { period: string; favour: string; against: string },
  books: VatBooks
): Promise<Told[]> {
  const { period } = named;
  const own = recordsOf(filed).find((r) => r.period === period);
  const then = own?.standing.filter((r) => r.root < row.root).pop();
  const papers =
    own && then && !books.foreign
      ? (
          await byPaper(
            fyo,
            onReturns(
              await enteredBetween(
                fyo,
                own,
                then.ledgerUpTo,
                row.ledgerUpTo,
                books
              ),
              books.billVatLeftOut
            )
          )
        ).papers
      : [];
  return (['favour', 'against'] as const).flatMap((way) => {
    let rest = u(named[way]);
    const its = papers.flatMap((x): Told[] => {
      const vat = least(rest, twoWays(x.input - x.output)[way]);
      rest -= vat;
      return vat > ZERO ? [{ of: x.of, period, way, vat }] : [];
    });
    return rest > ZERO
      ? [...its, { of: `${REST_OF}${period}`, period, way, vat: rest }]
      : its;
  });
}

/** An invoice in the books: its paper, and when it was entered. */
interface InBooks {
  paper: string;
  cancelled: boolean;
  /** The number of its first ledger entry. */
  entry: number;
}
async function invoicesOf(fyo: Fyo, all: string[]) {
  const found = new Map<string, InBooks>();
  const byPaperOf = new Map<string, string[]>();
  for (const type of INVOICES) {
    const names = all
      .filter((of) => of.startsWith(`${type}/`))
      .map((of) => of.slice(type.length + 1));
    if (!names.length) continue;
    const rows = async (filters: Record<string, unknown>) =>
      (await fyo.db.getAllRaw(type, {
        fields: [
          'name',
          'party',
          'date',
          'returnAgainst',
          'invoiceSeries',
          'invoiceNumber',
          'cancelled',
          'submitted',
        ],
        filters: filters as never,
      })) as Record<string, unknown>[];
    const read: Record<string, unknown>[] = [];
    for (let i = 0; i < names.length; i += AT_ONCE)
      read.push(...(await rows({ name: ['in', names.slice(i, i + AT_ONCE)] })));
    // One that was cancelled can have been entered again, by the same party.
    const parties = [
      ...new Set(
        read.filter((r) => Number(r.cancelled)).map((r) => String(r.party))
      ),
    ];
    for (let i = 0; i < parties.length; i += AT_ONCE)
      read.push(
        ...(await rows({
          party: ['in', parties.slice(i, i + AT_ONCE)],
          submitted: true,
          cancelled: false,
        }))
      );
    const entries = new Map<string, number>();
    const listed = [...new Set(read.map((r) => String(r.name)))];
    for (let i = 0; i < listed.length; i += AT_ONCE)
      for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['name', 'referenceName'],
        filters: {
          referenceType: type,
          referenceName: ['in', listed.slice(i, i + AT_ONCE)],
        },
      })) as Record<string, unknown>[]) {
        const name = String(r.referenceName);
        const entry = Number(r.name);
        if (entry < (entries.get(name) ?? Infinity)) entries.set(name, entry);
      }
    for (const r of read) {
      const of = `${type}/${String(r.name)}`;
      if (found.has(of)) continue;
      const no = String(r.invoiceNumber ?? '').trim();
      const paper = JSON.stringify([
        type,
        r.party,
        !!r.returnAgainst,
        no ? [String(r.invoiceSeries ?? '').trim(), no] : dateToISO(r.date),
      ]);
      const cancelled = !!Number(r.cancelled);
      found.set(of, {
        paper,
        cancelled,
        entry: entries.get(String(r.name)) ?? Infinity,
      });
      if (!cancelled && Number(r.submitted))
        byPaperOf.set(paper, [...(byPaperOf.get(paper) ?? []), of]);
    }
  }
  return { found, byPaperOf };
}

/**
 * For one filed return. `late` is every document of the periods before that
 * their filed returns lack, also where another return has it; and `unread` the
 * periods whose return can't be worked out now.
 */
export async function goneSince(
  fyo: Fyo,
  filed: FiledReturns,
  one: FiledReturn,
  books: VatBooks & { late: LateItem[] },
  unread: string[],
  /** VAT on imports that no filed return has, and that they have too much. */
  importsNow: (upTo: string) => { left: Units; over: Units } | null
): Promise<Gone> {
  const { period, last } = one;
  const out: Gone = { period, items: [], parts: [] };
  // Sent again with the same figure it was for the same as before.
  const rowsOf = (line?: AskedLine) =>
    one.standing.filter(
      (r) => r.snapshot && (!line || lineOr0(r, line) === lineOr0(last, line))
    );
  const byRow = new Map<FiledRow, Told[]>();
  for (const row of rowsOf()) {
    const its: Told[] = [];
    for (const n of row.snapshot?.named ?? [])
      if (unread.includes(n.period)) continue;
      else if (n.items)
        its.push(
          ...n.items.map(({ of, way, vat }) => ({
            of,
            period: n.period,
            way,
            vat: u(vat),
          }))
        );
      else its.push(...(await toldBefore(fyo, filed, row, n, books)));
    byRow.set(row, its);
  }
  const toldIn = (rows: FiledRow[]) => {
    const most = new Map<string, Told>();
    for (const x of rows.flatMap((r) => byRow.get(r) ?? []))
      if (x.vat > (most.get(keyOf(x))?.vat ?? ZERO)) most.set(keyOf(x), x);
    return [...most.values()];
  };
  // And what it is said to have had: an answer can be given again.
  const said = ASKED_LINES.flatMap((line) => last.answers?.[line] ?? [])
    .filter((x) => x.period)
    .map((x) => ({ ...x, vat: vatOf(x) }));
  const all = new Map(
    [...said, ...toldIn(rowsOf())].map((x) => [keyOf(x), x] as const)
  );
  const now = new Map(books.late.map((x) => [keyOf(x), x]));
  const { found, byPaperOf } = await invoicesOf(fyo, [
    ...new Set([...all.values()].map((x) => x.of).filter(isInvoice)),
  ]);
  /** Its period's return was recorded once this was in the books. */
  const onOwn = (x: Told, of = x.of) => {
    const own = recordsOf(filed).find((r) => r.period === x.period);
    return !!own && (found.get(of)?.entry ?? Infinity) <= own.last.ledgerUpTo;
  };
  const again = (x: Told) =>
    (byPaperOf.get(found.get(x.of)?.paper ?? '') ?? []).filter(
      (of) => of !== x.of
    );
  /** What of it is gone, and why; null: it isn't. */
  const goneOf = (x: Told): (Told & { why: GoneWhy }) | null => {
    if (now.has(keyOf(x))) return null;
    const its = found.get(x.of);
    if (!its?.cancelled) return { ...x, why: onOwn(x) ? 'own' : 'other' };
    // Entered again, it is asked about by its new name.
    const same = again(x);
    const still = sum(
      same.map((of) => now.get(keyOf({ ...x, of }))?.vat ?? ZERO)
    );
    const vat = above(x.vat - still);
    if (vat === ZERO) return null;
    const why = same.some((of) => onOwn(x, of)) ? 'own' : 'cancelled';
    return { ...x, vat, why };
  };
  for (const x of all.values()) {
    if (now.has(keyOf(x))) continue;
    const g = isInvoice(x.of) ? goneOf(x) : { why: 'other' as const };
    // Entered again, the new one is on the list; but not in an old answer.
    if (g || said.some((s) => keyOf(s) === keyOf(x)))
      out.items.push({
        ...{ of: x.of, period: x.period, way: x.way, vat: x.vat },
        why: g?.why ?? 'other',
      });
  }
  // A [22] from the books took in all that was in them, and named nothing.
  if (resetAfter(recordsOf(filed), one.to) || last.snapshot?.booksAt)
    return out;
  const by = told(one);
  const ticked = [...filed.all.filter((r) => r !== one), one].flatMap((r) =>
    ASKED_LINES.flatMap((l) => r.last.answers?.[l] ?? [])
  );
  /** The owner has said where it is, and that isn't this figure. */
  const elsewhere = (x: Told): Units => {
    const place = (filed.places ?? []).find(
      (p) => p.of === x.of && p.way === x.way
    );
    const line = lineOf(x.way);
    if (
      place &&
      (place.at !== 'none' ||
        stillNone(place, [{ line, period, amount: x.vat }], filed))
    )
      return x.vat;
    return sum(ticked.filter((t) => keyOf(t) === keyOf(x)).map(vatOf));
  };
  /** By period, of what was told of `way`; and how much of it was renamed. */
  const goneOn = (line: AskedLine, way: Way) => {
    const parts: GonePart[] = [];
    const its = toldIn(rowsOf(line)).filter((x) => x.way === way);
    const periods = new Set(its.map((x) => x.period));
    // Where nothing but imports was late then, no month was named: what its
    // supplementary return changed is asked about by itself there too.
    let changed = sum(
      books.late
        .filter(
          (x) =>
            x.way === way &&
            !periods.has(x.period) &&
            x.of.startsWith(SUPPLEMENTARY_OF)
        )
        .map((x) => x.vat)
    );
    for (const of of periods) {
      const here = its.filter((x) => x.period === of);
      // A rate that changed is named by itself, not in what was told then.
      const today = books.late.filter(
        (x) => x.period === of && x.way === way && !x.of.startsWith(RATE_OF)
      );
      const bare = <T extends { of: string }>(xs: T[]) =>
        xs.filter((x) => !isInvoice(x.of));
      const vat = (xs: { vat: Units }[]) => sum(xs.map((x) => x.vat));
      // What has no document can be the same under another name: such as what
      // a supplementary return changed. It is asked about by itself.
      const more = vat(bare(today)) - vat(bare(here));
      const known = new Set(
        here.flatMap((x) => [x.of, ...(isInvoice(x.of) ? again(x) : [])])
      );
      const since = vat(
        today.filter((x) => isInvoice(x.of) && !known.has(x.of))
      );
      const part = (why: GoneWhy, all: Told[], less: Units) => {
        const amount = above(vat(all) - less);
        if (amount >= ROUNDING)
          parts.push({
            ...{ line, why, period: of, amount },
            of: why === 'other' ? [] : all.map((x) => x.of).sort(),
          });
        return above(less - vat(all));
      };
      const gone = here.flatMap((x) => {
        const g = isInvoice(x.of) ? goneOf(x) : null;
        const left = g ? above(g.vat - elsewhere(x)) : ZERO;
        return g && left > ZERO ? [{ ...g, vat: left }] : [];
      });
      const by = (why: GoneWhy) => gone.filter((x) => x.why === why);
      const grown = part('own', by('own'), above(more));
      // A bill entered since for the same period can be the cancelled one.
      const free = part('cancelled', by('cancelled'), grown + since);
      const rest: Told[] = by('other');
      if (more < ZERO) rest.push({ of: '', period: of, way, vat: -more });
      part('other', rest, free);
      changed += grown;
    }
    return { parts, changed };
  };
  const isOpen = (line: AskedLine) => by[wayOf(line)].open >= ROUNDING;
  for (const line of ASKED_LINES) {
    if (!isOpen(line)) continue;
    const { parts, changed } = goneOn(line, wayOf(line));
    out.parts.push(...parts);
    // Too little tax where a bill was taken off [37]; less in a [38] only
    // costs the owner. In an open [38] of the same return it is asked about.
    if (line === '37' && !isOpen('38'))
      out.parts.push(
        ...goneOn(line, 'favour')
          .parts.filter((x) => x.of.length)
          .map((x) => ({ ...x, why: 'net' as const }))
      );
    // On imports, no return says of which period its part is.
    const most = rowsOf(line)
      .map(({ snapshot: s }) =>
        line === '38'
          ? u(s?.imports) +
            u(s?.importsAsked) +
            u(s?.slipsAsked) +
            sum((s?.importsLeft ?? []).map((x) => u(x.vat)))
          : u(s?.importsBack) + u(s?.importsBackAsked)
      )
      .reduce((a, b) => (a > b ? a : b), ZERO);
    const today = most >= ROUNDING ? importsNow(one.to) : null;
    if (!today) continue;
    const amount = above(
      most - (line === '38' ? today.left : today.over) - changed
    );
    if (amount >= ROUNDING)
      out.parts.push({ line, why: 'imports', period: '', amount, of: [] });
  }
  return out;
}
