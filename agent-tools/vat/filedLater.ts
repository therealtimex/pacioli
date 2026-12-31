/**
 * Nothing falls off every VAT return (issue 403). With [22] from the filed
 * [43], a bill entered late for a filed month would reach no return. So for
 * each period before, what is on no filed return is named on the one being
 * made, until a filed return has it:
 *
 * - `favour`: more input VAT or less output VAT, [38] of a later return;
 * - `against`: the other way, for which too little was paid;
 * - `other`: the return reads otherwise, and no such document says why, such as
 *   after an update of Pacioli. That is nobody's [38].
 *
 * What there is to name, by period: documents posted or cancelled since its
 * record, and what a supplementary return changed in [43], as the next [22]
 * stays the first one's. For a period without a record, the documents entered
 * since the next one that has one. Less what later returns took in: their [37]
 * and [38] as far as they go, the oldest first; and all of it where a later
 * return took its [22] from the books. If they took more, it is on two returns.
 *
 * The two directions are never set off against each other, but for a bill that
 * was cancelled and entered again.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { dayBefore } from 'models/vatMethod';
import { vatPeriod } from '../tools/taxPeriod';
import { above, least } from '../contractorTaxPaid';
import { abs, formatUnits, parseUnits, Units, WHOLE, ZERO } from '../decimal';
import { dongFigures } from '../finance/tax/dong';
import { addDays, dateToISO, ledgerDateToISO } from '../money';
import {
  filedBeside,
  filedDifference,
  filedNet,
  FiledReturn,
  FiledReturns,
  FiledRow,
  FiledSnapshot,
  filedLine,
  lineOr0,
  pacioliNet,
  recordsOf,
} from './filedReturns';
import type { High, Unanswered } from './filedHigh';
import { BELOW, SaleBelow33311, vatBelow } from './below33311';
import { IN22_OF, someOf, TRIED, unexplainedBefore } from './filedBelow';
import type { AskedSale, FiledBelow, FiledBelowOf } from './filedBelow';
import { namedInFiled } from './filedNamed';
import { importVatOf } from './importVat';
import {
  AnswerPart,
  HeldPlace,
  ASKED_LINES,
  AskedLine,
  ELSE,
  IMPORTS,
  lineOf,
  SLIPS,
  sumOf,
  vatOf,
  Way,
  wayOf,
  RATE_OF,
} from './filedAnswers';
import type { LateBeforeChange } from './lateBeforeChange';

const WAYS: Way[] = ['favour', 'against'];
const otherWay = (way: Way): Way => (way === 'favour' ? 'against' : 'favour');
type Both = Record<Way, Units>;

/** Why an amount is named, each with its own sentence. */
export interface Cause {
  /**
   * - `entered`: documents, or what a supplementary return left out;
   * - `supplementary`: it changed [43]; with `record`, against what was in the
   *   books when that later return took its [22] from them;
   * - `rest`: named for a return before, and only a part was filed there;
   * - `gone`: a filed return took it in, and the books don't have it any more;
   * - `twice`: a filed return took it in, and the period's own, recorded after
   *   that, has at least that much less tax than its first (or more);
   * - `both`: the owner says that two returns have the same document.
   */
  kind: 'entered' | 'supplementary' | 'rest' | 'gone' | 'twice' | 'both';
  way: Way;
  amount: Units;
  /** The later return that was told, or that took it in. */
  record?: string;
  /** For `both`: the document, and the return that had it before `record`. */
  document?: string;
  first?: string;
  /** What it was told, and what it has of that. */
  all?: Units;
  had?: Units;
  /** For `rest`: of what it was told, what the owner says is elsewhere. */
  elsewhere?: Units;
  /** Of it, VAT withheld for contractors; not there where nobody can tell. */
  theirs?: Units;
  /** [43] of `record`: whether its credit was too high, or its tax too low. */
  credit?: Units;
  /** What a filed return has more on its line than it was told: it can be this. */
  high?: High;
  /** An amount on the other line without an answer: it can be filed net. */
  net?: Unanswered[];
}

export interface FiledLater {
  period: string;
  favour: Units;
  against: Units;
  /**
   * For [38], but a filed one without an answer can have it: not in `favour`,
   * and not offered until the owner says what that was for.
   */
  waiting: Units;
  /** In no document: how much more tax the return has now. */
  other: Units;
  documents: string[];
  /** Lines of the form that read otherwise now. */
  lines: string[];
  causes: Cause[];
  /** [43] as filed first and last, and the credit that goes on from it. */
  v43: { first: Units; last: Units };
  /** Something was entered, and the return can't be worked out any more. */
  unread?: true;
  /** It has no record: the next period that has one. */
  unrecorded?: string;
  /** Their VAT isn't known in đồng, so it is in no amount here. */
  noDong?: string[];
  /** Of `items`, from before the change to deduction (lateBeforeChange.ts). */
  beforeChange?: LateBeforeChange[];
  /** What `favour` and `against` are made of, for the owner to tick. */
  items: LateItem[];
  /**
   * Issue 465: VAT invoices on several bills with something left here. `all`:
   * the period's one amount is just what these bills come to.
   */
  bills?: (InvoiceBills & { all: boolean })[];
  /**
   * Issue 427: the VAT below 33311 that its return is without: what a
   * supplementary return has to pay, and by what its credit was too high, for
   * [37]. Together they are `vat`, less what is on a return by now. With more
   * on credit notes than on sales it goes the other way: what was declared too
   * much as payable, which is for no line, and the credit missing, for [38].
   */
  below?: {
    way: Way;
    vat: Units;
    left: Units;
    toPay: Units;
    in37: Units;
    lessToPay: Units;
    in38: Units;
    /** A credit note that corrects a wrong invoice belongs to its period. */
    hasNote: boolean;
    hasSale: boolean;
    /** The owner said so of each: it isn't read from the figures. */
    isTold?: true;
    /** A later record has more tax than Pacioli can say why. */
    maybeLater?: true;
  };
  /**
   * Issue 427: nobody can tell from the record how much of this VAT it has. No
   * amount is to pay or for a line until the owner says it of each sale.
   */
  asks?: { vat: Units; without: Units; with: Units; open: number; of: number };
  /** Issue 454: what the first return was off by already. */
  part?: OffPart;
  /**
   * It comes from the supplementary return itself. `changed`: beside what the
   * first was off by; `has`: all it is off by; `both`: and from documents.
   */
  byReturn?: 'changed' | 'has' | 'both';
}

/** What a period's returns are off by, that none of its amounts has. */
export interface OffPart {
  /** Above zero: too much VAT was filed; below zero: too little. */
  amount: Units;
  /**
   * With all that is named: what is left to put right today, the same way.
   * None where a further return changed [43]: what is named for that is for
   * [37] or [38], as [22] went on with the first, and not for this period.
   */
  left?: Units;
  /** There was a further return, and it still has that. */
  isKept: boolean;
  /** Later [37] or [38] for something that isn't in Pacioli: maybe for this. */
  others: OpenFigure[];
}

/** One thing that a line of a later return can be for. */
export interface LateItem {
  /** `PurchaseInvoice/PI-0001`, or `rest/2026-08` for what has no document. */
  of: string;
  period: string;
  way: Way;
  /** What it counts on the return, and what of it no filed return has. */
  vat: Units;
  left: Units;
  /**
   * The filed returns that it counts on; not said where none can tell. With
   * `at`, by which return has it as the owner says (filedAnswers.ts).
   */
  on: { period: string; way: Way; vat: Units; at?: string }[];
  /** On none of the returns recorded when the owner said so. */
  none?: true;
  /** Issue 427: the record that the owner says it beside; on no line. */
  beside?: number;
  /** For a filed [22]: the two figures it can have had. */
  in22?: { shown: Units; filed: Units };
  /** The owner alone knows how much: no amount is named, and none is the most. */
  asks?: true;
}
/** What of a period no document says: a supplementary return, a rounding. */
export const REST_OF = 'rest/';
/** What a supplementary return changed in [43], by its period. */
export const SUPPLEMENTARY_OF = 'supplementary/';
/** What a [22] from the books had too low or too high, by its return. */
const BOOKS_OF = 'books/';
/** VAT on sales below 33311, which counts since issue 427, by its period. */
export const BELOW_OF = 'below33311/';
/** A line of the owner's list that isn't a document, nor a contractor's. */
export const isNoDocument = (of: string) =>
  [REST_OF, SUPPLEMENTARY_OF, BOOKS_OF, BELOW_OF, RATE_OF].some((x) =>
    of.startsWith(x)
  );

/** The indicators of a return, by line. */
export type ReturnLines = Record<string, string>;
/** Beside the form's lines: the part of [24] that was withheld for contractors. */
const CONTRACTORS = 'contractors';

/** The parts of get_vat_return's answer that are compared. */
export interface ReturnRead {
  indicators: { id: string; value: unknown }[];
  /** `billVatLeftOut`: contractors whose bills' own VAT isn't in [24]. */
  fctInput: {
    vat24: string;
    billVatLeftOut: string[];
    /** By contractor and month. */
    rows?: Record<string, unknown>[];
  } | null;
  /** The part of [28] on accounts below 33311 (issue 427). */
  below33311?: { vat: string };
}
/** One contractor's part of it, as a line's name and as an answer's. */
const CONTRACTOR_OF = 'contractor/';
export const returnLines = (ret: ReturnRead): ReturnLines => ({
  ...Object.fromEntries(
    ret.indicators.map((x) => [x.id, String(x.value ?? '')])
  ),
  [CONTRACTORS]: ret.fctInput?.vat24 ?? '0',
  ...(ret.below33311 ? { [BELOW]: ret.below33311.vat } : {}),
  ...(ret.fctInput?.rows ?? []).reduce((all: ReturnLines, x) => {
    const key = `${CONTRACTOR_OF}${String(x.party)}`;
    return { ...all, [key]: formatUnits(u(all[key]) + u(x.vat)) };
  }, {}),
});

/** More to pay by [37], less [38], and the returns that have it. */
export interface RateHad {
  net: Units;
  on: {
    period: string;
    net: Units;
    /** The first record that has this amount: one after it only keeps it. */
    by: FiledRow;
    /** Recorded before the period's own last one: its record of then. */
    before?: FiledRow;
    /** And that last one has the changed rate as well (filedRates.ts). */
    twice?: boolean;
  }[];
}

export interface VatBooks {
  output: string[];
  inputs: string[];
  /** Its ledger isn't in đồng, so its amounts can't be compared. */
  foreign: boolean;
  /** Contractors whose bills' own VAT is on no return, by the one being made. */
  billVatLeftOut: string[];
  /** The first day of the filing period that has a day. */
  periodStart: (day: string) => string;
  /** Of the VAT on imports in a filed return, what is of declared ones. */
  declaredIn?: (period: string) => Units;
  /** What the filed returns have in [37] and [38] above what they were told. */
  higher?: Higher;
  /** Gets every document of a period before, also with nothing left of it. */
  late?: LateItem[];
  /** What a record has of the VAT below 33311 (issue 427). */
  below33311?: FiledBelowOf;
  /** Rows taken back since the first record, read once for all periods. */
  takenBack?: TakenBack;
  /** Issue 470: what changed by a VND rate alone, said by itself. */
  ratesChanged?: (one: FiledReturn) => Promise<
    {
      referenceType: string;
      output: { more: Units };
      input: { more: Units };
    }[]
  >;
  /** What later returns have of changed rates, more to pay, by document. */
  ratesHad?: (one: FiledReturn) => Map<string, RateHad>;
}
/** By the row that was taken back, the number of the one that did it. */
type TakenBack = Map<string, number>;

const u = (v: unknown): Units => parseUnits(v ?? 0) ?? ZERO;
const sum = (all: Units[]) => all.reduce((n, x) => n + x, ZERO);
const none = (): Both => ({ favour: ZERO, against: ZERO });

/** A document as entered now, with the ones that it stands for. */
export interface OnePaper {
  /** Of the document that is in the books, else of the one taken back. */
  of: string;
  /** All of its names: an answer can have an older one. */
  names: string[];
  date: string;
  input: Units;
  output: Units;
  /** Issue 465: when it is a supplier's invoice that is on several bills. */
  madeOf?: InvoiceBills;
}

/**
 * Issue 465: the bills of one VAT invoice that were cancelled and entered since
 * a return was filed. Which bill is for which part of it, or the first one
 * again, isn't in the books. So they are only said, and count as one paper.
 */
export interface InvoiceBills {
  /** Its series and number. */
  invoice: string;
  /** VAT of each, above zero for a bill. */
  cancelled: { name: string; vat: Units }[];
  entered: { name: string; vat: Units }[];
}
const refOf = (x: { type: string; name: string }) => `${x.type}/${x.name}`;

/** One document's VAT that came in, or went out, between two moments. */
interface Entered {
  type: string;
  name: string;
  date: string;
  /** Input VAT more, and output VAT more. */
  input: Units;
  output: Units;
  /** It was in the books before, and was cancelled. */
  gone: boolean;
  parties: Set<string>;
}

/** At most this many names in one question to the database. */
const NAMES = 500;
const LEDGER = ModelNameEnum.AccountingLedgerEntry;
export const INVOICES: string[] = [
  ModelNameEnum.PurchaseInvoice,
  ModelNameEnum.SalesInvoice,
];
/** Ledger numbers are stored as text, `000000007`, and compared as one. */
const numberText = (x: number) => String(x).padStart(9, '0');

async function takenBackAfter(fyo: Fyo, after: number): Promise<TakenBack> {
  const rows = (await fyo.db.getAllRaw(LEDGER, {
    fields: ['name', 'reverts'],
    filters: {
      name: ['>', numberText(after)],
      reverts: ['!=', ''],
    } as never,
  })) as { name: unknown; reverts: unknown }[];
  return new Map(rows.map((r) => [String(r.reverts), Number(r.name)]));
}

/**
 * What was posted for a span of days after one moment and up to another, and
 * what was in it then and was cancelled: by the ledger's own numbers, as a
 * computer's clock can go back. A cancel dates its rows on its own day, so it
 * is found by the rows it takes back. Posted and cancelled in between: nothing.
 */
export async function enteredBetween(
  fyo: Fyo,
  span: { from: string; to: string },
  after: number,
  upTo: number,
  books: Pick<VatBooks, 'inputs' | 'output' | 'takenBack'>
): Promise<Entered[]> {
  const read = async (filters: Record<string, unknown>) =>
    (await fyo.db.getAllRaw(LEDGER, {
      fields: [
        'name',
        'date',
        'referenceType',
        'referenceName',
        'account',
        'debit',
        'credit',
        'party',
        'reverts',
      ],
      filters: filters as never,
    })) as Record<string, unknown>[];
  const until = ['<=', `${span.to}T23:59:59.999Z`];
  const days = { date: span.from ? ['>=', span.from, ...until] : until };
  const posted = await read({ name: ['>', numberText(after)], ...days });
  const backBy = books.takenBack ?? (await takenBackAfter(fyo, after));
  // One taken back before that was in the books at neither moment.
  const older = [...backBy]
    .filter(([name, by]) => Number(name) <= after && by > after)
    .map(([name]) => name);
  const were: Record<string, unknown>[] = [];
  for (let i = 0; i < older.length; i += NAMES)
    were.push(
      ...(await read({ name: ['in', older.slice(i, i + NAMES)], ...days }))
    );
  /** Whether a row was in the books at a moment. */
  const at = (r: Record<string, unknown>, moment: number) => {
    const back = backBy.get(String(r.name));
    return Number(r.name) <= moment && (back === undefined || back > moment);
  };
  const found = new Map<string, Entered>();
  for (const r of [...posted, ...were]) {
    if (r.reverts) continue;
    const now = at(r, upTo);
    if (now === at(r, after)) continue;
    const key = `${String(r.referenceType)}/${String(r.referenceName)}`;
    const its = found.get(key) ?? {
      type: String(r.referenceType),
      name: String(r.referenceName),
      date: ledgerDateToISO(r.date) ?? '',
      input: ZERO,
      output: ZERO,
      gone: !now,
      parties: new Set<string>(),
    };
    if (r.party) its.parties.add(String(r.party));
    const debit = now ? u(r.debit) - u(r.credit) : u(r.credit) - u(r.debit);
    const account = String(r.account);
    if (books.inputs.includes(account)) its.input += debit;
    else if (books.output.includes(account)) its.output -= debit;
    found.set(key, its);
  }
  return [...found.values()];
}

/**
 * Of some documents, those first posted after a moment, cancelled since or not:
 * one that came and went after it is in `enteredBetween` at neither end.
 */
async function firstAfter(
  fyo: Fyo,
  refs: string[],
  after: number
): Promise<Set<string>> {
  const out = new Set<string>();
  for (const type of INVOICES) {
    const names = refs
      .filter((x) => x.startsWith(`${type}/`))
      .map((x) => x.slice(type.length + 1));
    const old = new Set<string>();
    for (let i = 0; i < names.length; i += NAMES)
      for (const r of (await fyo.db.getAllRaw(LEDGER, {
        fields: ['referenceName'],
        filters: {
          referenceType: type,
          referenceName: ['in', names.slice(i, i + NAMES)],
          name: ['<=', numberText(after)],
        } as never,
      })) as { referenceName: unknown }[])
        old.add(String(r.referenceName));
    for (const name of names) if (!old.has(name)) out.add(`${type}/${name}`);
  }
  return out;
}

/**
 * The amounts by document. A bill is corrected by cancelling it and entering
 * it again: of the same party with the same printed number, or without one on
 * the same day, the two are one document, and only the difference counts.
 */
export async function byPaper(
  fyo: Fyo,
  entered: Entered[]
): Promise<{ input: Units[]; output: Units[]; papers: OnePaper[] }> {
  const paper = new Map<Entered, string>();
  /** The number of the VAT invoice that a bill has. */
  const invoiceOf = new Map<Entered, string>();
  if (entered.some((x) => x.gone) && entered.some((x) => !x.gone))
    for (const type of INVOICES) {
      const its = new Map(
        entered.filter((x) => x.type === type).map((x) => [x.name, x])
      );
      const names = [...its.keys()];
      for (let i = 0; i < names.length; i += NAMES)
        for (const r of (await fyo.db.getAllRaw(type, {
          fields: [
            'name',
            'party',
            'date',
            'returnAgainst',
            'invoiceSeries',
            'invoiceNumber',
          ],
          filters: { name: ['in', names.slice(i, i + NAMES)] },
        })) as Record<string, unknown>[]) {
          const one = its.get(String(r.name));
          if (!one) continue;
          const no = String(r.invoiceNumber ?? '').trim();
          if (no && type === ModelNameEnum.PurchaseInvoice && !r.returnAgainst)
            invoiceOf.set(
              one,
              `${String(r.invoiceSeries ?? '').trim()} ${no}`.trim()
            );
          paper.set(
            one,
            JSON.stringify([
              type,
              r.party,
              !!r.returnAgainst,
              no
                ? [String(r.invoiceSeries ?? '').trim(), no]
                : dateToISO(r.date),
            ])
          );
        }
    }
  const groups = new Map<string, Entered[]>();
  for (const [k, x] of entered.entries()) {
    const key = paper.get(x) ?? String(k);
    groups.set(key, [...(groups.get(key) ?? []), x]);
  }
  const papers: OnePaper[] = [];
  for (const its of groups.values()) {
    const parts =
      its.some((x) => x.gone) && its.some((x) => !x.gone)
        ? [its]
        : its.map((x) => [x]);
    for (const part of parts) {
      const shown = part.find((x) => !x.gone) ?? part[0];
      const madeOf = billsOf(part, invoiceOf.get(shown));
      papers.push({
        of: refOf(shown),
        names: part.map(refOf),
        date: shown.date,
        input: sum(part.map((x) => x.input)),
        output: sum(part.map((x) => x.output)),
        ...(madeOf ? { madeOf } : {}),
      });
    }
  }
  // The oldest first, as the owner has them.
  papers.sort(
    (a, b) => a.date.localeCompare(b.date) || a.of.localeCompare(b.of)
  );
  return {
    input: papers.map((x) => x.input),
    output: papers.map((x) => x.output),
    papers,
  };
}

/**
 * Issue 465: with three bills or more one of them is for a part of the invoice,
 * or for less or more of it. Two are a bill entered again, as always.
 */
function billsOf(part: Entered[], invoice?: string): InvoiceBills | null {
  const its = part.filter((x) => x.input !== ZERO);
  if (!invoice || its.length < 3 || part.some((x) => x.output !== ZERO))
    return null;
  const list = (gone: boolean) =>
    its
      .filter((x) => x.gone === gone)
      .map((x) => ({ name: x.name, vat: gone ? -x.input : x.input }))
      .sort((a, b) => a.name.localeCompare(b.name));
  const [cancelled, entered] = [list(true), list(false)];
  return cancelled.length && entered.length
    ? { invoice, cancelled, entered }
    : null;
}

/**
 * Issue 465: of the papers, the invoices on several bills that something is left
 * of. Not where the notice has no amount of them, as when it comes to nothing.
 */
function billsLeft(
  x: FiledLater,
  papers: OnePaper[]
): Pick<FiledLater, 'bills'> {
  const bills = papers.flatMap((p) => {
    const its = x.items.find((i) => i.of === p.of && i.left > ZERO);
    if (!p.madeOf || !its) return [];
    const [cause, ...others] = x.causes;
    const all =
      cause?.kind === 'entered' &&
      !others.length &&
      cause.way === its.way &&
      cause.amount === its.vat &&
      its.left === its.vat &&
      x.favour + x.against === its.vat &&
      x.waiting === ZERO &&
      x.other === ZERO &&
      !(cause.high || cause.net || cause.theirs) &&
      !(x.unrecorded || x.below || x.asks || x.noDong || x.byReturn);
    return [{ ...p.madeOf, all }];
  });
  return bills.length ? { bills } : {};
}

/** A line's change in two parts by document, and what none of them explains. */
export function explained(
  change: Units,
  byDocument: Iterable<Units>
): { up: Units; down: Units; other: Units } {
  let up = ZERO;
  let down = ZERO;
  for (const x of byDocument)
    if (x > ZERO) up += x;
    else down -= x;
  const net = up - down;
  if (net === change) return { up, down, other: ZERO };
  // An entry that isn't on the return is on the ledger all the same.
  const same = change > ZERO === net > ZERO && net !== ZERO;
  const part = same ? least(abs(change), abs(net)) : ZERO;
  return {
    up: change > ZERO ? part : ZERO,
    down: change > ZERO ? ZERO : part,
    other: change > ZERO ? change - part : change + part,
  };
}

/** The lines that an accountant fills from the books. */
const FROM_BOOKS = [
  '23',
  '24',
  '25',
  '26',
  '29',
  '30',
  '31',
  '32',
  '33',
  '32a',
  '35',
];

/**
 * Issue 403: what these lines have of imports with customs papers. Those are
 * looked after slip by slip (customsRecords.ts), and which return has them can
 * change by the day alone, so they are left out of what is compared here.
 */
const OF_IMPORTS: Record<string, string> = {
  '23': '23a',
  '24': '24a',
  '25': '24a',
};

/** The lines for sales among them. */
const OF_SALES = ['26', '29', '30', '31', '32', '33', '32a', '35'];

type ReadNow = (filed: FiledReturn) => Promise<ReturnRead | null>;

interface Since extends Both {
  /** Of `favour`: VAT withheld for contractors. */
  theirs?: Units;
  other: Units;
  documents: string[];
  lines: string[];
  papers: OnePaper[];
  unread?: true;
  noDong?: string[];
}
export const NOW = Infinity;

/**
 * Issue 427: where a sale below 33311 is cancelled, one entered later can be
 * the same one again, so no sale of that period has an amount: the notice
 * names them (`salesSince`). Bills keep theirs.
 */
const withoutSales = (entered: Entered[], below?: FiledBelow | null) =>
  below?.rule === 'cancelled'
    ? entered.filter((x) => x.type !== ModelNameEnum.SalesInvoice)
    : entered;

/** Of a type, those entered last first, as only so many are named. */
const newestOf = (all: Entered[], type: string) => [
  ...new Set(
    all
      .filter((x) => x.type === type && isTaxed(x))
      .sort(
        (a, b) =>
          Number(a.gone) - Number(b.gone) ||
          b.name.localeCompare(a.name, 'en', { numeric: true })
      )
      .map((x) => x.name)
  ),
];
type Accounts = Pick<VatBooks, 'inputs' | 'output'>;
/** The same, with what books that aren't in đồng need. */
type LateBooks = Accounts &
  Partial<Pick<VatBooks, 'foreign' | 'billVatLeftOut' | 'takenBack'>>;

/**
 * Issue 427: the sales and credit notes of a period with a cancelled one that
 * were entered or cancelled since its first record, or since its last one.
 */
export async function salesSince(
  fyo: Fyo,
  one: FiledReturn,
  books: Accounts
): Promise<string[]> {
  const [first, last] = [one.first.ledgerUpTo, one.last.ledgerUpTo];
  const since = await enteredBetween(fyo, one, last, NOW, books);
  if (first !== last)
    since.push(...(await enteredBetween(fyo, one, first, NOW, books)));
  return newestOf(since, ModelNameEnum.SalesInvoice);
}

/**
 * The bills and debit notes that were entered or cancelled between the first
 * return for a period and the last: after it they have an amount (`laterOf`).
 */
export async function billsBetween(
  fyo: Fyo,
  one: FiledReturn,
  books: Accounts
): Promise<string[]> {
  const [first, last] = [one.first.ledgerUpTo, one.last.ledgerUpTo];
  if (first === last) return [];
  const between = await enteredBetween(fyo, one, first, last, books);
  return newestOf(between, ModelNameEnum.PurchaseInvoice);
}

/** Its line in the owner's list. */
const belowPaper = (period: string, to: string, vat: Units): OnePaper => {
  const of = BELOW_OF + period;
  return { of, names: [of], date: to, input: ZERO, output: vat };
};

/** Bills and sales whose own VAT is on a return. */
export const onReturns = (all: Entered[], billVatLeftOut: string[]) =>
  all.filter(
    (x) =>
      INVOICES.includes(x.type) &&
      !billVatLeftOut.some((party) => x.parties.has(party))
  );
const isTaxed = (x: Entered) => x.input !== ZERO || x.output !== ZERO;
/** Those that say it, or else all there are. */
const namesOf = (all: Entered[], says = isTaxed) => {
  const some = all.filter(says);
  return [...new Set((some.length ? some : all).map((x) => x.name))].sort();
};

/** Invoices alone, by the VAT on their own ledger rows: no return to go by. */
async function byRows(
  fyo: Fyo,
  span: { from: string; to: string },
  after: number,
  upTo: number,
  books: LateBooks,
  below?: FiledBelow | null
): Promise<Since> {
  const entered = withoutSales(
    await enteredBetween(fyo, span, after, upTo, books),
    below
  );
  let all = onReturns(entered, books.billVatLeftOut ?? []).filter(isTaxed);
  const documents = namesOf(all);
  const noDong: string[] = [];
  if (books.foreign && all.length) {
    const docs = all.map((x) => ({ schemaName: x.type, name: x.name }));
    const figures = await dongFigures(fyo, docs);
    const inDong: Entered[] = [];
    for (const [k, x] of all.entries()) {
      const part = async (accounts: string[], v: Units) => {
        if (v === ZERO) return ZERO;
        const dong = x.gone ? null : await figures.part(docs[k], accounts, v);
        return dong && (v > ZERO ? dong.vnd : -dong.vnd);
      };
      const input = await part(books.inputs, x.input);
      const output = await part(books.output, x.output);
      if (input === null || output === null) noDong.push(x.name);
      else inDong.push({ ...x, input, output });
    }
    all = inDong;
  }
  const { input, output, papers } = await byPaper(fyo, all);
  const i = explained(sum(input), input);
  const o = explained(sum(output), output);
  return {
    favour: i.up + o.down,
    against: i.down + o.up,
    other: ZERO,
    documents,
    lines: [],
    papers,
    ...(noDong.length ? { noDong: noDong.sort() } : {}),
  };
}

/**
 * One filed period since its last record, by its return as it reads now.
 * `anyway`: also when nothing was entered, as its return is worked out already.
 */
async function sinceFiled(
  fyo: Fyo,
  filed: FiledReturn,
  books: VatBooks,
  readNow: ReadNow,
  anyway: boolean
): Promise<Since | null> {
  const { snapshot, ledgerUpTo } = filed.last;
  if (!snapshot) return byRows(fyo, filed, ledgerUpTo, NOW, books);
  // Counted since the update: the record doesn't have it, nor any document.
  const below = (await books.below33311?.(filed, filed.last)) ?? null;
  const isCancelled = below?.rule === 'cancelled';
  const since = withoutSales(
    await enteredBetween(fyo, filed, ledgerUpTo, NOW, books),
    below
  );
  if (!since.length && !anyway && !below) return null;
  const rates = (await books.ratesChanged?.(filed)) ?? [];
  // The VAT of a journal entry is on no line, so its rate changes none.
  const onLines = rates.filter((x) => INVOICES.includes(x.referenceType));
  const byRate: Record<string, Units> = {
    '25': sum(onLines.map((x) => x.input.more)),
    '35': sum(onLines.map((x) => x.output.more)),
  };
  // One that is gone since takes along what a later return had for its rate.
  const had = books.ratesHad?.(filed);
  for (const x of since) {
    if (!INVOICES.includes(x.type)) continue;
    const its = (x.gone && had?.get(refOf(x))?.net) || ZERO;
    if (x.type === ModelNameEnum.PurchaseInvoice) byRate['25'] -= its;
    else byRate['35'] += its;
  }
  /** What of the change of [35] is only that it counts now. */
  const counts = below?.counts ?? ZERO;
  const now = await readNow(filed);
  if (!now)
    return {
      ...none(),
      other: ZERO,
      documents: namesOf(since),
      lines: [],
      papers: [],
      unread: true,
    };
  const its = returnLines(now);
  const without = (x: ReturnLines, line: string) =>
    u(x[line]) - u(x[OF_IMPORTS[line]]);
  const change = (line: string) =>
    without(its, line) - without(snapshot.lines, line) - (byRate[line] ?? ZERO);
  // Nothing but a rate changed: the values without VAT did with it.
  if (
    rates.length &&
    !since.length &&
    !below &&
    ['25', '35'].every((x) => change(x) === ZERO)
  )
    return null;
  const lines = FROM_BOOKS.filter(
    (x) => change(x) !== ZERO && !(isCancelled && OF_SALES.includes(x))
  );
  const named = vatBelow(below?.missing ?? []);
  if (!lines.length && named === ZERO) return null;
  // Bills and sales are on the return, and VAT withheld for contractors, by
  // what was paid to them. An entry on the VAT accounts is on no line of it.
  const bills = onReturns(since, now.fctInput?.billVatLeftOut ?? []);
  const paper = await byPaper(fyo, bills);
  const parties = await contractors(fyo);
  const theirs = since.filter((x) =>
    [...x.parties].some((p) => parties.has(p))
  );
  const withheld = theirs.length ? change(CONTRACTORS) : ZERO;
  // Each contractor's, with its own voucher; not known in an older record.
  const names = [...Object.keys(its), ...Object.keys(snapshot.lines)].filter(
    (x) => x.startsWith(CONTRACTOR_OF)
  );
  const byName = [...new Set(names)].sort().map(
    (of): OnePaper => ({
      ...{ of, names: [of], date: filed.to },
      ...{ input: change(of), output: ZERO },
    })
  );
  const known = sum(byName.map((x) => x.input)) === withheld;
  const parts = (line: string, side: 'input' | 'output') => {
    const x = change(line);
    if (books.foreign && since.length) return explained(x, [x]);
    if (side === 'output')
      return explained(
        isCancelled ? sum(paper.output) : x - counts,
        paper.output
      );
    const rest = explained(x - withheld, paper.input);
    return {
      up: rest.up + above(withheld),
      down: rest.down + above(-withheld),
      other: rest.other,
    };
  };
  const input = parts('25', 'input');
  const output = parts('35', 'output');
  // It counts now: its lines for sales read otherwise by that alone.
  const asFiled =
    !!below &&
    below.rule !== 'without' &&
    paper.papers.every((x) => x.input === ZERO && x.output === ZERO) &&
    lines.every((x) => OF_SALES.includes(x));
  return {
    favour: input.up + output.down + above(-named),
    against: input.down + output.up + above(named),
    theirs: above(withheld),
    other: output.other - input.other,
    documents: namesOf(
      since,
      (x) =>
        (bills.includes(x) && isTaxed(x)) ||
        (withheld !== ZERO && theirs.includes(x))
    ),
    lines: asFiled ? [] : lines,
    // Not in đồng there, so no document has an amount.
    papers: books.foreign
      ? []
      : [
          ...paper.papers,
          ...(known ? byName.filter((x) => x.input !== ZERO) : []),
          ...(named === ZERO
            ? []
            : [belowPaper(filed.period, filed.to, named)]),
        ],
  };
}

async function contractors(fyo: Fyo): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Party, {
    fields: ['name'],
    filters: { foreignContractor: true },
  })) as { name: string }[];
  return new Set(rows.map((r) => r.name));
}

/** What a filed return took in of what it was told, by period and way. */
interface Taken {
  record: string;
  way: Way;
  all: Units;
  had: Units;
  /** The number of its record: what was saved after it came later. */
  root: number;
  /** Its [43]. */
  credit: Units;
}

/**
 * What [37] and [38] as filed were for. Pacioli doesn't guess: first a car's
 * part by the owner's own answer, and then
 * - what the owner says of the record;
 * - without that, the same figure as in the period's record before it, which
 *   is the same return: what that one had;
 * - or exactly what Pacioli named, and it had only asked about nothing: all of
 *   that. Where it asked whether a filed return has something already, the same
 *   figure can be for something else.
 * Any other figure has no answer (`open`) and counts for nothing.
 */
const HIGH = { favour: 'favourHigh', against: 'againstHigh' } as const;
export function told(filed: Standing, row: FiledRow = filed.last): Told {
  const { standing } = filed;
  const at = standing.findIndex((x) => x.number === row.number);
  const before = standing.slice(0, Math.max(at, 0));
  const all: Told[] = [];
  for (const x of [...before, row])
    all.push({
      favour: tookIn(
        x,
        'favour',
        all.map((t) => t.favour)
      ),
      against: tookIn(
        x,
        'against',
        all.map((t) => t.against)
      ),
    });
  const last = all[all.length - 1];
  // Filed net: what a line took off counts for the other way.
  for (const line of ASKED_LINES)
    for (const x of row.answers?.[line] ?? [])
      if (x.way !== wayOf(line)) take(last[x.way], x);
  return last;
}

/** Counts one part of an answer. What was named since then can be less. */
function take(to: TookIn, x: AnswerPart) {
  // Issue 470: of a rate, not of what was entered late (filedRates.ts).
  if (x.of.startsWith(RATE_OF)) {
    to.rates.push(x);
    return;
  }
  const vat = vatOf(x);
  to.parts.push(x);
  const its =
    x.of === IMPORTS
      ? to.imports
      : x.of === SLIPS
      ? to.declared
      : to.periods.get(x.period) ?? { all: ZERO, had: ZERO, high: ZERO };
  its.had += vat;
  if (its.had > its.all) its.all = its.had;
  if (x.of === IMPORTS) to.others += vat;
  else if (x.of !== SLIPS) to.periods.set(x.period, its);
}

type Standing = Pick<FiledReturn, 'last' | 'standing'>;
interface Part {
  all: Units;
  had: Units;
  /** Of `all`, what it was only asked about. */
  high: Units;
}
interface TookIn {
  /** The line as filed. */
  filed: Units;
  periods: Map<string, Part>;
  declared: Part;
  imports: Part;
  /** Of these, of imports without a declaration. */
  others: Units;
  /** Of nothing that Pacioli named: something else, or not answered. */
  above: Units;
  /** Of that, what the owner hasn't said. */
  open: Units;
  /** What it had, by document as far as that is known. */
  parts: AnswerPart[];
  /** What it had of changed VND rates, as the owner says. */
  rates: AnswerPart[];
}
type Told = Record<Way, TookIn>;

function tookIn(row: FiledRow, way: Way, before: TookIn[]): TookIn {
  const { snapshot } = row;
  const line = lineOf(way);
  const filed = lineOr0(row, line);
  const room = way === 'favour' ? filed : above(filed - u(snapshot?.car37));
  const part = (all: Units, high = ZERO): Part => ({ all, had: ZERO, high });
  const periods = new Map(
    [...(snapshot?.named ?? [])]
      .sort((a, b) =>
        vatPeriod(a.period).fromDate.localeCompare(vatPeriod(b.period).fromDate)
      )
      .map((x) => [x.period, part(u(x[way]), u(x[HIGH[way]]))])
  );
  const slips = (way === 'favour' && snapshot?.importsLeft) || [];
  const declared = part(
    sum(slips.map((x) => u(x.vat))),
    sum(slips.map((x) => u(x.high)))
  );
  const askedOf =
    way === 'favour'
      ? u(snapshot?.importsAsked) + u(snapshot?.slipsAsked)
      : u(snapshot?.importsBackAsked);
  const imports = part(
    u(way === 'favour' ? snapshot?.imports : snapshot?.importsBack) + askedOf,
    askedOf + (way === 'favour' ? u(snapshot?.importsHigh) : ZERO)
  );
  const out: TookIn = {
    filed,
    periods,
    declared,
    imports,
    others: ZERO,
    above: ZERO,
    open: ZERO,
    parts: [],
    rates: [],
  };
  const answers = row.answers?.[line];
  if (answers) {
    for (const x of answers) if (x.of !== ELSE && x.way === way) take(out, x);
    out.open = above(room - sumOf(line, answers));
    out.above = out.open + sum(answers.filter((x) => x.of === ELSE).map(vatOf));
    return out;
  }
  if (room === ZERO) return out;
  const kept = [...before].reverse().find((x) => x.filed === filed);
  if (kept) {
    const keep = (to: Part, had: Units) => {
      to.had = had;
      if (had > to.all) to.all = had;
    };
    for (const [period, x] of kept.periods) {
      const its = periods.get(period) ?? part(ZERO);
      keep(its, x.had);
      periods.set(period, its);
    }
    // An import can have got its papers since, or lost them.
    keep(declared, kept.declared.had);
    keep(imports, kept.imports.had);
    const { others, above: more, open, parts, rates } = kept;
    const same = { ...out, others, above: more, open, parts, rates };
    const its = [...periods.values(), declared, imports];
    const over = above(sum(its.map((x) => x.had)) - room);
    if (over === ZERO) return same;
    // A car's part is in the figure since: one thing has less of it.
    const [one, ...besides] = its.filter((x) => x.had > ZERO);
    if (!besides.length) {
      one.had -= over;
      return {
        ...same,
        others: imports.had,
        parts:
          parts.length === 1
            ? [{ ...parts[0], vat: formatUnits(one.had) }]
            : [],
      };
    }
    for (const x of its) x.had = ZERO;
  }
  const all = [...periods.values(), declared, imports];
  if (
    sum(all.map((x) => x.all)) === room &&
    all.every((x) => x.high === ZERO)
  ) {
    for (const x of all) x.had = x.all;
    // All that was named: the record kept which documents that was.
    const parts = (snapshot?.named ?? []).flatMap((x) =>
      (x.items ?? [])
        .filter((y) => y.way === way)
        .map(({ of, vat }) => ({ of, period: x.period, way, vat }))
    );
    return { ...out, others: imports.had, parts };
  }
  return { ...out, above: room, open: room };
}

const importsIn = (filed: Standing, row = filed.last): Both => {
  const { favour, against } = told(filed, row);
  return {
    favour: favour.declared.had + favour.imports.had,
    against: against.imports.had,
  };
};

/** What one return changes in [43] by VAT on imports; null: not said. */
const importsOf = (filed: Standing, row: FiledRow): Units | null => {
  const own = filedLine(row, '24a');
  const { favour, against } = importsIn(filed, row);
  return own === null ? null : own + favour - against;
};

/** VAT on imports that a period's own return has now as a later one had it. */
interface MovedTwice {
  of: FiledReturn;
  by: FiledReturn;
  way: Way;
  amount: Units;
}

/**
 * [37] and [38] name no period for VAT on imports. A supplementary return that
 * then changes [24a] of the import's own period changes [43] by the same VAT,
 * as does one that has another [37] or [38] for imports than before: as much of
 * it as a later return had moved before is that later one's. So it
 * is taken in for the period, as a bill's is, and is VAT on imports no more:
 * on one side alone it would be paid or deducted twice. The oldest first.
 *
 * Not for a return that is made again: its new record keeps what it is told,
 * and so says by itself what it takes in for each period.
 */
function movedTwice(filed: FiledReturns): MovedTwice[] {
  const out: MovedTwice[] = [];
  const records = recordsOf(filed);
  const all = [...records].sort((a, b) => a.from.localeCompare(b.from));
  if (!all.some((x) => x.rows.length > 1)) return out;
  const left = new Map(all.map((x) => [x, importsIn(x)]));
  for (const of of all) {
    // A later [22] from the books: its [43] goes on nowhere.
    if (of.rows.length < 2 || resetAfter(records, of.to)) continue;
    const now = importsOf(of, of.last);
    const done = none();
    for (const by of filed.all) {
      const room = left.get(by);
      if (by.from <= of.from || by.last.root > of.last.root || !room) continue;
      // The return for the period that stood when the later one was saved.
      const then = of.rows.filter((x) => x.root < by.last.root).pop();
      const was = importsOf(of, then ?? of.first);
      if (now === null || was === null) continue;
      const change = twoWays(now - was);
      for (const way of WAYS) {
        const amount = least(above(change[way] - done[way]), room[way]);
        if (amount === ZERO) continue;
        done[way] += amount;
        room[way] -= amount;
        out.push({ of, by, way, amount });
      }
    }
  }
  return out;
}

/**
 * Of VAT on imports, what a filed return has: [24a], what it took into [38] of
 * what it was told, less what it took back in [37].
 */
export function importsFiled(filed: FiledReturn, all: FiledReturns): Units {
  const { more, back } = importsMoved(filed, all);
  return lineOr0(filed.last, '24a') + more - back;
}
/**
 * The part in [38], and the part in [37]; and of the first, what was named for
 * imports without a declaration, and what [38] has that wasn't named at all.
 */
export function importsMoved(filed: FiledReturn, all: FiledReturns) {
  const { favour, against } = importsIn(filed);
  const { others, above: higher } = told(filed).favour;
  const twice = movedTwice(all).filter((x) => x.by.period === filed.period);
  const of = (way: Way) =>
    sum(twice.filter((x) => x.way === way).map((x) => x.amount));
  return {
    more: favour - of('favour'),
    back: against - of('against'),
    moreOthers: others,
    higher: filed.last.snapshot && higher >= ROUNDING ? higher : ZERO,
  };
}

/** The last return before a day that filed only a part of what it was told. */
export function importsPartly(all: FiledReturn[], before: string) {
  const last = [...all].reverse().find((x) => {
    const { favour, against } = told(x);
    return x.to < before && favour.imports.all + against.imports.all > ZERO;
  });
  if (!last) return null;
  const { favour, against } = told(last);
  const partly = ({ imports: x, open }: TookIn) =>
    x.had < x.all && open === ZERO ? { period: last.period, ...x } : null;
  return { in38: partly(favour), in37: partly(against) };
}

/**
 * The last return after a period whose [22] came from the books: it took in all
 * that was in them then.
 */
export function resetAfter(records: FiledReturn[], to: string) {
  const x = records
    .filter((r) => r.from > to && r.first.snapshot?.booksAt)
    .sort((a, b) => a.from.localeCompare(b.from))
    .pop();
  return x
    ? {
        period: x.period,
        from: x.from,
        /** The credit that it took. */
        took: u(x.first.snapshot?.lines['22']),
        ...x.base,
      }
    : null;
}

/**
 * Issue 427: without those whose [22] is set against [43] of the return right
 * before them. By the owner it was that, or it was wrong by just the difference
 * from it: either way what the books had then settles nothing.
 */
async function byBooks(
  records: FiledReturn[],
  to: string,
  books: Pick<VatBooks, 'below33311'>
) {
  const out: FiledReturn[] = [];
  for (const x of records) {
    const isFromBooks = x.from > to && !!x.first.snapshot?.booksAt;
    const below = isFromBooks ? books.below33311 : undefined;
    if (!below || !((await below(x, x.first))?.in22 || (await below.isAs43(x))))
      out.push(x);
  }
  return out;
}

/** Less than this is rounding, in đồng. */
export const ROUNDING = parseUnits(1000) ?? ZERO;

export interface Higher {
  /** What an amount of a period can be on already; undefined: nothing. */
  (
    way: Way,
    of: { from: string; to: string },
    amount: Units,
    /** Its period, where it was named to a return already, which didn't have it. */
    named?: string
  ): High | undefined;
  /** The other line's amounts without an answer, for one filed net. */
  net: (way: Way, of: { from: string; to: string }) => Unanswered[];
  /** Whether a return has a figure that the owner hasn't said the use of. */
  isOpen: (period: string) => boolean;
  /** What a return has more that no such amount was found for. */
  unasked: (period: string) => {
    way: Way;
    amount: Units;
    /** A part of it is asked about. */
    beside: boolean;
    /** As much of it as came with a supplementary return. */
    changed: Units;
  }[];
}

/**
 * A return has corrections of the periods before its own only. And one before
 * a [22] from the books goes on nowhere: what it had more isn't in that [22].
 */
export function higherOf(
  filed: FiledReturns,
  /** See `stillOpen`: there a [37] before that later return counts too. */
  counted: Set<string> = new Set()
): Higher {
  const records = recordsOf(filed);
  const all = filed.all.flatMap((x) => {
    const by = x.last.snapshot ? told(x) : null;
    const first = x.first.snapshot && x.rows.length > 1 ? told(x, x.first) : by;
    return WAYS.map((way) => {
      const more = by?.[way].above ?? ZERO;
      const open = by?.[way].open ?? ZERO;
      const changed = above(more - (first?.[way].above ?? ZERO));
      // What the owner says is something else, and what isn't said.
      const amount = more - open;
      return {
        ...{ x, way, amount, open, changed },
        ...{ asked: ZERO, openAsked: ZERO, named: false },
      };
    });
  });
  const after = (way: Way, of: { from: string; to: string }) => {
    const reset = counted.has(of.from)
      ? ''
      : resetAfter(records, of.to)?.from ?? '';
    return all.filter(
      (y) => y.way === way && y.x.from > of.from && y.x.from >= reset
    );
  };
  const unanswered = (
    way: Way,
    of: { from: string; to: string }
  ): Unanswered[] =>
    after(way, of)
      .filter((y) => y.open >= ROUNDING)
      .map((y) => ({ line: lineOf(way), period: y.x.period, amount: y.open }));
  const find = (
    way: Way,
    of: { from: string; to: string },
    amount: Units,
    named?: string
  ): High | undefined => {
    if (amount <= ZERO) return undefined;
    // Whoever said "something else" had the list with what was named then: it
    // isn't that, so only what came later is asked about.
    const isNew = (y: typeof all[number]) => {
      const then = named && told(y.x)[way].periods.get(named);
      return !then || amount - (then.all - then.had) >= ROUNDING;
    };
    const its = after(way, of).filter((y) => y.amount >= ROUNDING && isNew(y));
    const open = unanswered(way, of);
    if (!its.length && !open.length) return undefined;
    // As much of what has no answer is asked about beside this amount.
    let beside = amount;
    for (const y of after(way, of).filter((y) => y.open >= ROUNDING)) {
      const part = least(beside, y.open - y.openAsked);
      y.openAsked += part;
      beside -= part;
    }
    const fits = least(amount, sum(its.map((y) => y.amount)));
    const again = its.some((y) => y.named);
    let left = fits;
    for (const y of its) {
      y.named = true;
      const part = least(left, y.amount);
      left -= part;
      y.asked = least(y.amount, y.asked + part);
    }
    return {
      way,
      records: its.map((y) => ({ period: y.x.period, amount: y.amount })),
      // One without an answer can be all of it.
      fits: open.length ? amount : fits,
      rest: open.length ? ZERO : amount - fits,
      again,
      open,
    };
  };
  return Object.assign(find, {
    net: (way: Way, of: { from: string; to: string }) =>
      unanswered(otherWay(way), of),
    isOpen: (period: string) =>
      all.some((y) => y.x.period === period && y.open >= ROUNDING),
    // What the owner says is something else needs no question of its own.
    unasked: (period: string) =>
      all
        .filter(
          (y) => y.x.period === period && y.open - y.openAsked >= ROUNDING
        )
        .map(({ way, open, openAsked, changed }) => ({
          way,
          amount: open - openAsked,
          beside: openAsked > ZERO,
          changed: least(changed, open - openAsked),
        })),
  });
}

/**
 * What a record's [37] and [38] count for, and what of them nobody said. By
 * the owner's answers, or without them because it was exactly what was named.
 */
export function countedFor(filed: Standing) {
  const by = told(filed);
  return ASKED_LINES.flatMap((line) => {
    const one = by[wayOf(line)];
    if (one.filed === ZERO) return [];
    const answers = filed.last.answers?.[line];
    const parts = answers ?? partsWithCustoms(line, one);
    return [
      { line, amount: one.filed, said: !!answers, open: one.open, parts },
    ];
  });
}
const partsWithCustoms = (line: AskedLine, one: TookIn): AnswerPart[] => [
  ...one.parts,
  ...(
    [
      [IMPORTS, one.imports.had],
      [SLIPS, one.declared.had],
    ] as const
  )
    .filter(([, vat]) => vat > ZERO)
    .map(([of, vat]) => ({
      ...{ of, period: '', way: wayOf(line) },
      vat: formatUnits(vat),
    })),
];

/**
 * The one figure for [37] and [38] that counts without a question, and what it
 * counts for: exactly what was named, where nothing was only asked about.
 */
export function countsUnasked(snapshot: FiledSnapshot) {
  const all = allNamed(snapshot);
  return ASKED_LINES.flatMap((line) => {
    const figures = { [line]: formatUnits(all[line]).replace(/\.\d+$/, '') };
    const row = { figures, snapshot } as unknown as FiledRow;
    const one = tookIn(row, wayOf(line), []);
    const parts = partsWithCustoms(line, one);
    return one.open > ZERO || !parts.length
      ? []
      : [{ line, amount: one.filed, parts }];
  });
}

/**
 * All that Pacioli named or asked about for a line, a car's part too: more was
 * filed for something it doesn't know. Null: it couldn't know of anything, as
 * [22] of that return was from the books.
 */
export const mostNamed = (snapshot: FiledSnapshot) =>
  snapshot.booksAt ? null : allNamed(snapshot);
const allNamed = (snapshot: FiledSnapshot) => {
  const { named, importsLeft } = snapshot;
  const most = (way: Way, imports: unknown[]) =>
    sum([...named.map((x) => x[way]), ...imports].map(u));
  return {
    '37': most('against', [
      snapshot.importsBack,
      snapshot.importsBackAsked,
      snapshot.car37,
    ]),
    '38': most('favour', [
      snapshot.imports,
      snapshot.importsAsked,
      snapshot.slipsAsked,
      ...(importsLeft ?? []).map((x) => x.vat),
    ]),
  };
};

/** Of a period's causes, what a filed return can have already. */
function withHigher(
  of: { from: string; to: string },
  later: Omit<FiledLater, 'waiting'>,
  { higher }: VatBooks,
  filed: FiledReturns
): FiledLater {
  let waiting = ZERO;
  /** By way, what the owner says is on none of the returns that can have it. */
  const free = none();
  for (const way of WAYS) {
    const open = [
      ...(higher?.net(otherWay(way), of) ?? []),
      ...(higher?.net(way, of) ?? []),
    ];
    for (const x of filed.places ?? []) {
      const item = later.items.find((i) => i.of === x.of && i.way === way);
      if (x.at !== 'none' || x.way !== way || !item) continue;
      if (!stillNone(x, open, filed)) continue;
      item.none = true;
      free[way] += item.left;
    }
  }
  const causes = later.causes.flatMap((c): Cause[] => {
    const part = least(free[c.way], c.amount);
    free[c.way] -= part;
    // Of that nothing has to be asked: it is named as it is.
    const known = part > ZERO ? [{ ...c, amount: part }] : [];
    const amount = c.amount - part;
    if (amount === ZERO) return known;
    const high = higher?.(
      c.way,
      of,
      amount,
      c.kind === 'rest' ? later.period : undefined
    );
    const net = higher?.net(c.way, of) ?? [];
    if (c.way === 'favour' && high?.open.length) waiting += amount;
    return [
      ...known,
      {
        ...c,
        amount,
        ...(high ? { high } : {}),
        ...(net.length ? { net } : {}),
      },
    ];
  });
  return { ...later, causes, favour: later.favour - waiting, waiting };
}

function takenBy(
  all: FiledReturn[],
  of: { period: string; from: string },
  /** Those saved before this one don't count. */
  since: number,
  /** The return whose [22] is the books' of then, by its first record. */
  reset: number
): Taken[] {
  const out: Taken[] = [];
  for (const later of all) {
    if (later.from <= of.from) continue;
    // Its [22] doesn't have what was entered later. All that the owner says it
    // has in [37] or [38] was: nothing before it is named there.
    const said = later.last.root === reset && !!later.last.answers;
    if (later.last.root <= since && !said) continue;
    const by = told(later);
    for (const way of WAYS) {
      const its = by[way].periods.get(of.period);
      // Without an answer nobody knows how much of what it was told it has.
      if (its && by[way].open > ZERO) its.all = its.had;
      if (its && its.all > ZERO)
        out.push({
          record: later.period,
          way,
          root: later.last.root,
          credit: lineOr0(later.last, '43'),
          ...its,
        });
    }
  }
  return out;
}

/**
 * What one return took in, and another one the other way: where neither is in
 * the books, the second put the first right, and nothing is left to name. On
 * one return they are two mistakes.
 */
function putRight(taken: Taken[]): Units {
  const [up, down] = WAYS.map((way) =>
    taken.filter((x) => x.way === way).map((x) => ({ ...x }))
  );
  let all = ZERO;
  for (const x of up)
    for (const y of down) {
      const both = x.record === y.record ? ZERO : least(x.had, y.had);
      x.had -= both;
      y.had -= both;
      all += both;
    }
  return all;
}

/** What there is to name, less what was taken in; each part with its cause. */
export function leftToName(
  want: { entered: Both; supplementary: Both },
  taken: Taken[],
  /** The period's own last record, and how much less tax it has than its first. */
  own: { root: number; less: Units }
): Both & { causes: Cause[] } {
  const had = (way: Way) =>
    sum(taken.filter((x) => x.way === way).map((x) => x.had));
  const beyond = (way: Way) =>
    want.entered[way] + want.supplementary[way] - had(way);
  const settled = least(
    putRight(taken),
    ...WAYS.map((way) => above(-beyond(way)))
  );
  const over = (way: Way) => beyond(way) + settled;
  const causes: Cause[] = [];
  const put = (way: Way, kind: Cause['kind'], amount: Units, more = {}) => {
    if (amount > ZERO) causes.push({ kind, way, amount, ...more });
    return amount;
  };
  const left = none();
  for (const way of WAYS) {
    // Taken in for more than there is: that much is the other way now.
    const back = above(-over(otherWay(way)));
    const by = taken
      .filter((x) => x.way === otherWay(way) && x.had > ZERO)
      .pop();
    const less = way === 'against' ? own.less : -own.less;
    put(
      way,
      by && by.root < own.root && less >= back ? 'twice' : 'gone',
      back,
      {
        record: by?.record,
        credit: by?.credit,
      }
    );
    let open = above(over(way));
    left[way] = back + open;
    const asked = taken.filter((x) => x.way === way).pop();
    if (asked)
      open -= put(way, 'rest', least(open, asked.all - asked.had), {
        record: asked.record,
        all: asked.all,
        had: asked.had,
      });
    open -= put(way, 'supplementary', least(open, want.supplementary[way]));
    put(way, 'entered', open);
  }
  return { ...left, causes };
}

/**
 * What is left of a period, by document: each less what the filed returns had
 * of it. What they had without saying of which is taken off the oldest, and
 * what no document explains is one line for the period, so that the lines come
 * to what is named.
 */
export function itemsLeft(
  period: string,
  left: Both,
  papers: OnePaper[],
  parts: PartOn[],
  /** Gets all of them, also those with nothing left. */
  every?: LateItem[]
): LateItem[] {
  return WAYS.flatMap((way) => {
    const its = papers.flatMap((x): (LateItem & { names: string[] })[] => {
      const vat = twoWays(x.input - x.output)[way];
      return vat > ZERO
        ? [{ of: x.of, names: x.names, period, way, vat, left: vat, on: [] }]
        : [];
    });
    for (const part of parts) {
      if (part.way !== way || part.period !== period) continue;
      const one = its.find((x) => x.names.includes(part.of));
      if (!one) continue;
      one.left = above(one.left - vatOf(part));
      one.on.push({
        period: part.in,
        way,
        vat: vatOf(part),
        ...(part.at ? { at: part.at } : {}),
      });
    }
    let over = above(sum(its.map((x) => x.left)) - left[way]);
    for (const x of its) {
      const less = least(over, x.left);
      x.left -= less;
      over -= less;
    }
    const rest = left[way] - sum(its.map((x) => x.left));
    const all: LateItem[] = its.map(({ of, vat, left, on }) => ({
      of,
      period,
      way,
      vat,
      left,
      on,
    }));
    if (rest > ZERO)
      all.push({
        of: `${REST_OF}${period}`,
        period,
        way,
        vat: rest,
        left: rest,
        on: [],
      });
    every?.push(...all);
    return all.filter((x) => x.left > ZERO);
  });
}
/** A part, and the return that it is on. */
type PartOn = AnswerPart & { in: string; at?: string };
/** What the filed returns had, by document. */
const partsHad = (all: FiledReturn[]): PartOn[] =>
  all.flatMap((x) => {
    const by = told(x);
    return WAYS.flatMap((way) =>
      by[way].parts.map((part) => ({ ...part, in: x.period }))
    );
  });

/**
 * A period's documents that the owner says are on a return of its own, or
 * can't be deducted: nothing of them is left to name.
 */
function placed(
  period: string,
  papers: OnePaper[],
  filed: FiledReturns
): { parts: PartOn[]; settled: Both } {
  const settled = none();
  const ticked = partsHad(filed.all);
  const parts = (filed.places ?? []).flatMap((x): PartOn[] => {
    if (x.period !== period || x.at === 'none') return [];
    const paper = papers.find((p) => p.names.includes(x.of));
    if (!paper) return [];
    // Said to be in a [38] after that: then it was deducted.
    if (
      x.at === 'cannot' &&
      ticked.some((p) => p.way === x.way && paper.names.includes(p.of))
    )
      return [];
    const most = twoWays(paper.input - paper.output)[x.way];
    const vat = least(vatOf(x), most);
    if (vat === ZERO) return [];
    settled[x.way] += vat;
    return [
      {
        of: x.of,
        period,
        way: x.way,
        vat: x.vat,
        in: x.at === 'cannot' ? '' : x.in ?? period,
        at: x.at,
      },
    ];
  });
  return { parts, settled };
}

/**
 * `record` is the return for the later period, not the one filed later: a
 * document belongs on its own period's.
 *
 * What two returns have by the owner's answers isn't gone from the books: it
 * was deducted, or declared, twice.
 */
function onTwo(causes: Cause[], every: LateItem[], filed: FiledReturns) {
  const twice = every.flatMap((x) => {
    const on = x.on.filter((o) => o.period).sort(byPeriod);
    const over = above(sum(on.map((o) => o.vat)) - x.vat);
    return over > ZERO && on.length > 1 ? [{ ...x, on, over }] : [];
  });
  return causes.flatMap((c): Cause[] => {
    if (c.kind === 'rest') {
      const elsewhere = elsewhereOf(c, every, filed);
      return [elsewhere > ZERO ? { ...c, elsewhere } : c];
    }
    if (c.kind !== 'gone' && c.kind !== 'twice') return [c];
    let { amount } = c;
    const out: Cause[] = [];
    for (const x of twice) {
      if (x.way === c.way) continue;
      const part = least(amount, x.over);
      if (part === ZERO) continue;
      amount -= part;
      x.over -= part;
      const [first, ...more] = x.on;
      const record = more[more.length - 1].period;
      const by = recordsOf(filed).find((r) => r.period === record);
      out.push({
        kind: 'both',
        way: c.way,
        amount: part,
        document: x.of,
        first: first.period,
        record,
        // One that isn't recorded: nobody knows whether it had a credit.
        ...(by ? { credit: lineOr0(by.last, '43') } : {}),
      });
    }
    return amount > ZERO ? [...out, { ...c, amount }] : out;
  });
}
/**
 * Of the documents that a return was told of, what is on another one, or can't
 * be deducted: one that is gone from the books is neither.
 */
function elsewhereOf(c: Cause, every: LateItem[], filed: FiledReturns): Units {
  const by = recordsOf(filed).find((r) => r.period === c.record);
  const told = by?.last.snapshot?.named.flatMap((n) =>
    (n.items ?? []).map((i) => ({ ...i, period: n.period }))
  );
  return sum(
    every
      .filter(
        (x) =>
          x.way === c.way &&
          told?.some(
            (i) => i.of === x.of && i.way === x.way && i.period === x.period
          )
      )
      .map((x) =>
        least(
          x.vat,
          sum(x.on.filter((o) => o.period !== c.record).map((o) => o.vat))
        )
      )
  );
}
const byPeriod = (a: { period: string }, b: { period: string }) =>
  vatPeriod(a.period).fromDate.localeCompare(vatPeriod(b.period).fromDate);

/** Whether `none` still holds: these returns are as they were then. */
export const stillNone = (
  x: HeldPlace,
  open: Unanswered[],
  filed: FiledReturns
) =>
  open.every(({ period }) => {
    const was = x.seen.find((s) => s.period === period);
    const now = filed.all.find((r) => r.period === period)?.last;
    return (
      !!was &&
      !!now &&
      ASKED_LINES.every((line) => u(was[line]) === lineOr0(now, line))
    );
  });

export const twoWays = (x: Units): Both => ({
  favour: above(x),
  against: above(-x),
});
/** By how much a record says more tax than Pacioli's own had, or less. */
const withoutRates = (rest: Units, byRates: Units): Both => {
  const its = rest + byRates;
  return twoWays(byRates !== ZERO && abs(its) <= WHOLE ? ZERO : its);
};

/**
 * Of the VAT on imports in a filed return, what was booked after a moment: a
 * later [22] from the books of that moment doesn't have it.
 */
async function importsSince(
  fyo: Fyo,
  one: FiledReturn,
  after: number,
  books: VatBooks,
  all: FiledReturns
): Promise<Units> {
  const has = above(
    importsFiled(one, all) - (books.declaredIn?.(one.period) ?? ZERO)
  );
  if (has === ZERO) return ZERO;
  const booked = new Set(
    (await importVatOf(fyo, one.to))?.booked.map((x) => x.entry)
  );
  // Its [38] can have VAT of the periods before it as well.
  const since = await enteredBetween(
    fyo,
    { from: '', to: one.to },
    after,
    one.last.ledgerUpTo,
    books
  );
  return least(
    has,
    above(sum(since.filter((x) => booked.has(x.name)).map((x) => x.input)))
  );
}

/**
 * VAT on imports that returns had twice before a [22] from the books: that [22]
 * has it once, so it takes nothing off what was booked since. `undeclared` is
 * what a return has of it now, without what is of declared imports. A figure of
 * then that was explained only later was filed then all the same.
 */
export async function twiceBeforeBooks(
  fyo: Fyo,
  filed: FiledReturns,
  before: string,
  undeclared: (x: FiledReturn) => Units,
  books: Pick<VatBooks, 'inputs' | 'output' | 'takenBack' | 'declaredIn'>
): Promise<Units> {
  const reset = resetAfter(
    filed.all.filter((x) => x.to < before),
    ''
  );
  if (!reset) return ZERO;
  const had = sum(
    filed.all
      .filter((x) => x.to < reset.from)
      .map((x) => {
        const then = x.standing.filter((r) => r.root < reset.root).pop();
        if (!then) return ZERO;
        const { favour, against } = importsIn(x, then);
        const was =
          lineOr0(then, '24a') +
          favour +
          told(x, then).favour.open -
          against -
          (books.declaredIn?.(x.period) ?? ZERO);
        return least(was, undeclared(x));
      })
  );
  if (had <= ZERO) return ZERO;
  const span = { from: '', to: dayBefore(reset.from) };
  const booked = new Set(
    (await importVatOf(fyo, span.to))?.booked.map((x) => x.entry)
  );
  const vat = async (after: number, upTo: number) =>
    sum(
      (await enteredBetween(fyo, span, after, upTo, books))
        .filter((x) => booked.has(x.name))
        .map((x) => x.input)
    );
  // With none booked since, what was had twice stays a question.
  return (await vat(reset.ledgerUpTo, NOW)) > ZERO
    ? above(had - (await vat(0, reset.ledgerUpTo)))
    : ZERO;
}

/**
 * How the VAT below 33311 that a return is without is corrected: it is due as
 * far as that return then has more to pay, and the rest was credit too much.
 * Credit notes the other way round.
 */
function belowLeft(
  items: LateItem[],
  left: Both,
  /** As filed: to pay, or below zero the credit. */
  net: Units,
  kinds: {
    hasNote: boolean;
    hasSale: boolean;
    isTold?: true;
    maybeLater?: true;
  }
): FiledLater['below'] {
  const its = items.find((x) => x.of.startsWith(BELOW_OF));
  if (!its || its.left <= ZERO) return undefined;
  const { way, vat } = its;
  const isMore = way === 'against';
  // What else goes the same way comes first, so that all of it adds up.
  const others = isMore
    ? net + left.against - its.left
    : net - left.favour + its.left;
  const tax = isMore
    ? above(others + vat) - above(others)
    : above(others) - above(others - vat);
  const credit = vat - tax;
  // On a later return already: in its [37] or [38], and only then in the tax.
  const settled = vat - its.left;
  const byLine = least(settled, credit);
  const inLine = credit - byLine;
  const inTax = tax - (settled - byLine);
  return {
    ...{ way, vat, left: its.left, ...kinds },
    ...(isMore
      ? { toPay: inTax, in37: inLine, lessToPay: ZERO, in38: ZERO }
      : { toPay: ZERO, in37: ZERO, lessToPay: inTax, in38: inLine }),
  };
}

/** A sale below 33311 on the owner's list, as said beside this record. */
const lateOf =
  (beside: number) =>
  (x: AskedSale): LateItem => {
    const vat = x.vat < ZERO ? -x.vat : x.vat;
    const isOn = !!x.at && x.at !== 'none';
    return {
      ...{ of: x.of, period: x.period, way: x.way, vat, beside },
      left: isOn ? ZERO : vat,
      on: isOn ? [{ period: x.in ?? x.period, way: x.way, vat, at: x.at }] : [],
      ...(x.at === 'none' ? { none: true as const } : {}),
    };
  };

/** Which of two figures the filed [22] had: `own` is [43] of the one before. */
const late22 = ({ in22 }: FiledBelow): LateItem[] => {
  if (!in22?.beside) return [];
  const { shown, filed, of, beside, isRight, isWrong } = in22;
  const period = of.slice(IN22_OF.length);
  const way: Way = shown > filed ? 'against' : 'favour';
  const vat = above(shown - filed) + above(filed - shown);
  return [
    {
      ...{ of, period, way, vat, beside, in22: { shown, filed } },
      left: isRight ? ZERO : vat,
      on: isRight ? [{ period, way, vat, at: 'own' }] : [],
      ...(isWrong ? { none: true as const } : {}),
    },
  ];
};

/**
 * The sales that the owner can say it of. On the period's own page also where
 * the figures seem to tell it: they can agree by chance.
 */
export const salesToSay = (its: FiledBelow | null): LateItem[] =>
  its ? [...its.sales.map(lateOf(its.beside)), ...late22(its)] : [];

/**
 * What to ask about, unless a later return has exactly the missing amount in
 * [37], or in [38], and nobody has said that it is for something else.
 */
function asksOf(
  one: FiledReturn,
  its: FiledBelow,
  { higher }: VatBooks
): FiledLater['asks'] {
  const { vat, without, with: missing, open, sales } = its;
  const way: Way = missing > ZERO ? 'against' : 'favour';
  const amount = missing > ZERO ? missing : -missing;
  const free = higher?.net(otherWay(way), one).map((x) => x.amount) ?? [];
  const of = sales.length;
  const most = u(1) * BigInt(of + 1);
  const isIt = (x: Units) => above(x - amount) + above(amount - x) <= most;
  if (free.length && [...free, sum(free)].some(isIt)) {
    higher?.(way, one, amount);
    return undefined;
  }
  return { vat, without, with: missing, open, of };
}

/** No later [22] had the VAT below 33311: it is still missing (issue 427). */
function withMissing(
  since: Since,
  one: FiledReturn,
  missing: SaleBelow33311[]
): Since {
  const vat = vatBelow(missing);
  if (vat === ZERO) return since;
  const { favour, against } = twoWays(-vat);
  return {
    ...since,
    favour: since.favour + favour,
    against: since.against + against,
    papers: [...since.papers, belowPaper(one.period, one.to, vat)],
  };
}

/**
 * Issue 427: a further return for the period has other VAT below 33311 than the
 * first one, and the [22] after it came from the books of an older version with
 * a return between that isn't recorded: nobody can tell what went on from it.
 * The period of that [22]; null: it is known.
 */
export async function gapAfter(
  one: FiledReturn,
  records: FiledReturn[],
  below33311: FiledBelowOf | undefined
): Promise<{ period: string; from: string } | null> {
  const { first, last, to } = one;
  if (!below33311 || first.number === last.number) return null;
  const reset = resetAfter(await byBooks(records, to, { below33311 }), to);
  if (!reset || last.root <= reset.root) return null;
  const [was, now] = [
    await below33311(one, first),
    await below33311(one, last),
  ];
  const papers = (its: FiledBelow | null) =>
    (its?.sales ?? [])
      .map((x) => x.name)
      .sort()
      .join();
  const isSame =
    papers(was) === papers(now) &&
    (was ? was.on : ZERO) === (now ? now.on : ZERO) &&
    was?.on !== null;
  return isSame ? null : reset;
}

/** By how much the first and the last return had more tax to pay: `was`, `off`. */
interface LeftOut extends Both {
  was: Units;
  off: Units;
}

/**
 * What the last return for a period left out of what was entered since the
 * first; null: the sales below 33311 (issue 427) don't let it be told.
 */
async function leftOut(
  { first, last, ...one }: FiledReturn,
  below33311: FiledBelowOf | undefined,
  /** Issue 470: in [37], less [38], of later ones, and rightly not on it. */
  byRates: Units
): Promise<LeftOut | null> {
  if (first.number === last.number) return { ...none(), was: ZERO, off: ZERO };
  const its = { ...one, first, last };
  const [was, now] = [
    await below33311?.(its, first),
    await below33311?.(its, last),
  ];
  const rest = (row: FiledRow, below?: FiledBelow | null) => {
    if (below?.rule === 'cancelled' || below?.rule === 'unclear') return null;
    // The VAT below 33311 is no typing mistake: it is a line of its own.
    if (below?.rule !== 'ask')
      return withoutRates(
        below ? below.unexplained : filedBeside(row)?.rest ?? ZERO,
        row === last ? byRates : ZERO
      );
    return row === first && now?.rule === 'told'
      ? twoWays(unexplainedBefore(below, now))
      : null;
  };
  const [then, before] = [rest(last, now), rest(first, was)];
  if (!then || !before) return null;
  return {
    favour: above(then.favour - before.favour),
    against: above(then.against - before.against),
    was: before.against - before.favour,
    off: then.against - then.favour,
  };
}

/** What a later return has in [37] or [38] for something that nobody has said. */
export interface OpenFigure {
  period: string;
  line: AskedLine;
  amount: Units;
}
/** Issue 444: see `unsureOf`. */
export interface Unsure {
  /** `one`: `entered` is all that there is to name; `names`: see `papers`. */
  rule: 'nothing' | 'one' | 'names';
  /** What to name with an amount, before what later returns have is taken off. */
  entered: Both;
  /** The papers entered after the last return, and what of them is in that. */
  now: Both;
  after: Both;
  /** One of them has no amount in đồng, so `now` isn't all of them. */
  hasNoDong: boolean;
  /** What later returns have for VAT below 33311: it has its own amount. */
  apart: Units;
  /** The sales and bills that can't be told, the last entered first. */
  papers: string[];
  /**
   * How much more VAT to pay the books have than the last return and what later
   * ones have for the period; null: it can't be said.
   */
  left: Units | null;
  /** Of that, what is in [37] of later returns, below zero in [38]. */
  later: Units;
  /** In `left`: VAT below 33311 that has its own amount too. */
  hasBelow?: true;
  /** Not in `left`: the return has another [22]. */
  has22?: true;
  open: OpenFigure[];
  /** All that was entered since the first return, for the owner to tick. */
  offered: OnePaper[];
}

/** Whether one of these is a credit or debit note. */
async function hasNote(fyo: Fyo, all: Entered[]): Promise<boolean> {
  for (const type of INVOICES) {
    const names = all.filter((x) => x.type === type).map((x) => x.name);
    for (let i = 0; i < names.length; i += NAMES) {
      const rows = (await fyo.db.getAllRaw(type, {
        fields: ['name'],
        filters: {
          name: ['in', names.slice(i, i + NAMES)],
          returnAgainst: ['!=', ''],
        } as never,
        limit: 1,
      })) as unknown[];
      if (rows.length) return true;
    }
  }
  return false;
}

/**
 * Issue 444: the first return for a period was wrong, and the last one is off
 * the same way. Whether that one corrected the mistake and lacks a paper, or
 * has the paper and still the mistake, the records don't say. So an amount
 * stands only where it is right either way:
 *
 * - 0: it adds up with what later returns have, and nothing that came after the
 *   last return changes it: nothing is said;
 * - 1: some papers make just what the difference changed by, and none make all
 *   of it: the mistake is still there, and those papers aren't on it;
 * - 2: else the papers are named, and the whole difference as one figure;
 * - 3: beside that, what was entered after the last return has its amount, if
 *   no other paper was cancelled or credited since the first one. If the rest
 *   adds up, there is nothing but that amount.
 *
 * Null: another period, for which nothing changes.
 */
async function unsureOf(
  fyo: Fyo,
  one: FiledReturn,
  records: FiledReturn[],
  books: LateBooks,
  left: LeftOut,
  taken: Taken[]
): Promise<Unsure | null> {
  const { was, off } = left;
  if (abs(was) <= ROUNDING || abs(off) <= ROUNDING) return null;
  if (off > ZERO !== was > ZERO) return null;
  const { period, first, last } = one;
  const read = async (after: number, upTo: number) =>
    (await enteredBetween(fyo, one, after, upTo, books)).filter(isTaxed);
  const isPaper = (x: Entered) => INVOICES.includes(x.type);
  const [from, to] = [first.ledgerUpTo, last.ledgerUpTo];
  const between = (await read(from, to)).filter(isPaper);
  if (!between.length) return null;
  const later = await read(to, NOW);
  const since = later.filter(isPaper);
  const net = (x: Both) => x.against - x.favour;
  const vatOfPaper = (x: OnePaper) => x.output - x.input;
  const inBetween = await byRows(fyo, one, from, to, books);
  const now = await byRows(fyo, one, to, NOW, books);
  const { papers: offered } = await byRows(fyo, one, from, NOW, books);

  const change = off - was;
  const its = inBetween.papers.map((x) => ({ vat: vatOfPaper(x) }));
  const makes = (amount: Units) =>
    someOf(its).some((x) => abs(x.vat - amount) <= u(its.length + 1));
  const isOne =
    !inBetween.noDong && its.length <= TRIED && makes(change) && !makes(off);

  const wayParts = partsHad(records.filter((x) => x.from > one.to)).filter(
    (x) => x.period === period
  );
  const had = none();
  /** Of that, what isn't for a paper: it has its own amount. */
  const hadApart = none();
  /** Part of it: the change of [43], which isn't in the month's difference. */
  const had43 = none();
  /** And what is for one that was entered after the last return. */
  const hadSince = none();
  for (const x of taken) had[x.way] += x.had;
  const newer = await firstAfter(
    fyo,
    wayParts.map((x) => x.of),
    to
  );
  for (const x of wayParts) {
    if (x.of.startsWith(SUPPLEMENTARY_OF)) had43[x.way] += vatOf(x);
    if (x.of.startsWith(SUPPLEMENTARY_OF) || x.of.startsWith(BELOW_OF))
      hadApart[x.way] += vatOf(x);
    else if (newer.has(x.of) || now.papers.some((p) => p.names.includes(x.of)))
      hadSince[x.way] += vatOf(x);
  }

  const open = records.flatMap((x): OpenFigure[] =>
    x.from <= one.to || !x.last.snapshot
      ? []
      : WAYS.flatMap((way) => {
          const amount = told(x)[way].open;
          return amount < ROUNDING
            ? []
            : [{ period: x.period, line: lineOf(way), amount }];
        })
  );
  /** Without the change of [43], which has its own amount. */
  const rest = off + net(now) - net(had) + net(hadApart);
  const isSame = abs(net(now)) <= u(since.length + 1);
  const result = {
    ...{ papers: [], left: null, later: net(had) - net(had43), open, offered },
    ...{ now: { favour: now.favour, against: now.against }, after: none() },
    ...{ apart: net(hadApart) - net(had43), hasNoDong: !!now.noDong },
  };
  if (!now.noDong && isSame && abs(rest) <= ROUNDING)
    return { ...result, rule: 'nothing', entered: papersHad() };
  if (isOne)
    return {
      ...{ ...result, rule: 'one' },
      entered: twoWays(-change),
    };

  /** As much as later returns have, so that nothing is left of it. */
  function papersHad(): Both {
    const out = none();
    for (const way of WAYS) out[way] = above(had[way] - hadApart[way]);
    return out;
  }
  const isTouched =
    [...between, ...since].some((x) => x.gone) ||
    (await hasNote(fyo, [...between, ...since])) ||
    // Books in another currency: what was filed of these can't be told apart.
    (!!books.foreign && since.length > 0 && net(had) !== ZERO);
  const entered = papersHad();
  if (!isTouched && !now.noDong)
    for (const way of WAYS) {
      result.after[way] = now[way] - least(now[way], hadSince[way]);
      entered[way] += result.after[way];
    }
  const apart = isTouched ? ZERO : net(now) - net(hadSince);
  if (!isTouched && !now.noDong && abs(rest - apart) <= ROUNDING)
    return { ...result, rule: 'nothing', entered };

  // What nobody has said the use of can be all of it: that is asked, no more.
  const openNet = sum(
    open.map((x) => (wayOf(x.line) === 'against' ? x.amount : -x.amount))
  );
  if (open.length && abs(rest - openNet) <= ROUNDING)
    return { ...result, rule: 'nothing', entered };
  const theirs = await contractors(fyo);
  const isKnown =
    !open.length &&
    !now.noDong &&
    !later.some((x) => [...x.parties].some((p) => theirs.has(p)));
  const named = [...since, ...between];
  return {
    ...{ ...result, rule: 'names', entered },
    papers: [
      ...newestOf(named, ModelNameEnum.SalesInvoice),
      ...newestOf(named, ModelNameEnum.PurchaseInvoice),
    ],
    left: isKnown ? rest : null,
  };
}

/** What later returns have of a period's difference, and what may be of it. */
export interface LaterHas {
  had: OpenFigure[];
  open: OpenFigure[];
  /** Something was entered or cancelled since: other notices are about that. */
  isChanged: boolean;
}
/**
 * Issue 444: of what was in the books when a period's last return was recorded,
 * what later returns have in [37] and [38] for it: by name, by the owner's
 * answer, or as all that was named. What was entered after that isn't in the
 * difference that the period's own page shows.
 */
export async function laterHasOf(
  fyo: Fyo,
  filed: FiledReturns,
  one: FiledReturn,
  books: Accounts
): Promise<LaterHas> {
  const later = filed.all.filter((x) => x.from > one.to && x.last.snapshot);
  if (!later.length) return { had: [], open: [], isChanged: false };
  const { ledgerUpTo } = one.last;
  const after = await enteredBetween(fyo, one, ledgerUpTo, NOW, books);
  const since = new Set([
    ...after.filter((x) => !x.gone).map(refOf),
    ...(await firstAfter(
      fyo,
      partsHad(later).map((x) => x.of),
      ledgerUpTo
    )),
  ]);
  const figures = (of: (x: FiledReturn, way: Way) => Units) =>
    later.flatMap((x) =>
      WAYS.map((way) => ({
        ...{ period: x.period, line: lineOf(way), amount: of(x, way) },
      })).filter((y) => y.amount >= ROUNDING)
    );
  return {
    had: figures((x, way) =>
      sum(
        told(x)
          [way].parts.filter(
            (y) =>
              y.period === one.period &&
              !since.has(y.of) &&
              !y.of.startsWith(SUPPLEMENTARY_OF) &&
              !y.of.startsWith(BELOW_OF)
          )
          .map(vatOf)
      )
    ),
    open: figures((x, way) => told(x)[way].open),
    isChanged: after.some(isTaxed),
  };
}

/** What later returns have for a period: the same for all that asks. */
function takenFor(
  filed: FiledReturns,
  one: FiledReturn,
  /** The first record of a later return whose [22] is the books' of then. */
  from: number
): Taken[] {
  const { period, first } = one;
  // An older return can have taken in what this one has as well: told only
  // where the record says that it has all that Pacioli's own had.
  const complete = !!first.snapshot && !filedDifference(first)?.rest;
  return [
    ...movedTwice(filed)
      .filter((x) => x.of.period === period)
      .map(({ by, way, amount }) => ({
        record: by.period,
        way,
        all: amount,
        had: amount,
        root: by.last.root,
        credit: lineOr0(by.last, '43'),
      })),
    ...takenBy(filed.all, one, Math.max(from, complete ? 0 : first.root), from),
  ];
}

/** The same for one period, by its records and the ledger alone. */
export async function unsureMonth(
  fyo: Fyo,
  filed: FiledReturns,
  one: FiledReturn,
  books: Omit<SettledBooks, 'below33311'>,
  below33311: FiledBelowOf | undefined
): Promise<Unsure | null> {
  const left = await leftOut(one, below33311, ratesLeftOut(filed.all, one).net);
  if (!left) return null;
  const records = recordsOf(filed);
  netsOf(books);
  if (await settledBy(fyo, one, records, { ...books, below33311 })) return null;
  const its = await unsureOf(
    ...([fyo, one, records, books, left, takenFor(filed, one, 0)] as const)
  );
  if (its?.rule !== 'names' || its.left === null) return its;
  // That VAT below 33311 which the return is without is due too. What the
  // correction changed in [43] isn't in this: FILED_LATER has its amount.
  const below = await below33311?.(one, one.last);
  const missing = vatBelow(below?.missing ?? []);
  return {
    ...{ ...its, left: its.left - its.apart + missing },
    ...(missing !== ZERO ? { hasBelow: true } : {}),
    ...(below && abs(below.by22) > ROUNDING ? { has22: true } : {}),
  };
}

/**
 * Whether nobody can tell if the last return for a period has what was entered
 * since the first one: then its bills are named, without an amount.
 */
export async function isLeftOutUnknown(
  one: FiledReturn,
  records: FiledReturn[],
  below33311: FiledBelowOf
): Promise<boolean> {
  const { first, last, to } = one;
  if (first.number === last.number) return false;
  if ((await below33311(one, last))?.rule === 'cancelled') return true;
  const reset = resetAfter(await byBooks(records, to, { below33311 }), to);
  return reset
    ? !!(await gapAfter(one, records, below33311))
    : !(await leftOut(one, below33311, ZERO));
}

/** Issue 427: it is known what a record has of the VAT below 33311. */
const isSettled = (x: FiledBelow) =>
  x.rule === 'told' || x.rule === 'on' || x.rule === 'without';

/**
 * Of a record's difference from the books of that day, what Pacioli has no
 * reason for; null: it has one.
 */
async function unexplainedIn(
  fyo: Fyo,
  one: FiledReturn,
  row: FiledRow,
  books: VatBooks
): Promise<Units | null> {
  const below = await books.below33311?.(one, row);
  if (below) {
    // Another [22], or VAT that was named and not counted, is a reason.
    if (below.by22 !== ZERO || below.named.some((x) => !x.counted)) return null;
    if (isSettled(below)) return below.unexplained;
    const now =
      below.rule === 'ask' && row !== one.last
        ? await books.below33311?.(one, one.last)
        : null;
    return now?.rule === 'told' ? unexplainedBefore(below, now) : null;
  }
  const rest = filedDifference(row)?.rest ?? ZERO;
  if (rest === ZERO) return ZERO;
  const { output: outputs, inputs } = books;
  const named = await namedInFiled(fyo, { ...one, last: row }, null, {
    ...{ outputs, inputs },
  });
  return named.length ? null : rest;
}

/**
 * Issue 454: a further return is compared with the first one, and what is
 * entered later with the last one. So where the first was off already, no
 * amount has what the last one still has of that: its own difference, less
 * what it changed or left out itself (`leftOut`), as that is named.
 */
async function partOf(
  fyo: Fyo,
  filed: FiledReturns,
  one: FiledReturn,
  books: VatBooks,
  {
    noDong,
    leftOut: own,
    inTax,
  }: {
    noDong: boolean;
    leftOut: Units;
    /** Its credit is settled: what of the difference is in the tax. */
    inTax: Units | null;
  }
): Promise<Omit<OffPart, 'left'> | null> {
  const { first, last } = one;
  if (noDong) return null;
  const isKept = first.number !== last.number;
  const on = await unexplainedIn(fyo, one, last, books);
  const by = withoutRates(on ?? ZERO, ratesLeftOut(filed.all, one).net);
  const e2 = on === null ? null : by.favour - by.against;
  const e1 = isKept ? await unexplainedIn(fyo, one, first, books) : on;
  if (!e1 || e2 === null) return null;
  const amount = inTax ?? e2 - own;
  // Never more than the first one had, and the same way: "still has that".
  if (abs(amount) < ROUNDING || amount > ZERO !== e1 > ZERO) return null;
  if (inTax === null && abs(amount) > abs(e1)) return null;
  const way: Way = amount > ZERO ? 'favour' : 'against';
  const later = filed.all.filter((x) => x.from > one.to);
  // Nobody has said what it was for, so it can be this: that is asked there.
  if (later.some((x) => told(x)[way].open >= ROUNDING)) return null;
  const others = later.flatMap((x) => {
    // Said to be for something else, and not left unsaid.
    const its = told(x)[way];
    const had = its.above - its.open;
    return had < ROUNDING
      ? []
      : [{ period: x.period, line: lineOf(way), amount: had }];
  });
  return { amount, isKept, others };
}

/**
 * Only where the figures say so, to the đồng; otherwise it is said as ever,
 * also where a later return's [37] or [38] has some of it.
 */
async function byReturnOf(
  fyo: Fyo,
  one: FiledReturn,
  books: VatBooks,
  {
    named,
    entered,
  }: {
    named: Units;
    /** By documents since; null: there are none. */
    entered: Units | null;
  }
): Promise<FiledLater['byReturn']> {
  const { first, last } = one;
  if (books.foreign || first.number === last.number || named === ZERO)
    return undefined;
  const off = (await unexplainedIn(fyo, one, last, books)) ?? ZERO;
  const before = (await unexplainedIn(fyo, one, first, books)) ?? ZERO;
  if (entered !== null) {
    const isSame = off > ZERO === before > ZERO;
    const part = isSame ? least(abs(off), abs(before)) : ZERO;
    const own = off - (off > ZERO ? part : -part);
    return own !== ZERO && named === own + entered ? 'both' : undefined;
  }
  if (off === named) return 'has';
  return off - before === named ? 'changed' : undefined;
}

/** The return right after this one: its credit goes on there. */
const isNext = (one: FiledReturn, from: string) => from === addDays(one.to, 1);

/**
 * Issue 454: which filed [43] of this one the next return began with, as far as
 * the records tell: the first one, or that of a further return recorded before
 * it. Null: another [22], from the books or from the owner. Then a difference
 * in the credit isn't missing, or not all of it.
 */
function wentOnWith(
  one: FiledReturn,
  records: FiledReturn[],
  isSettled: boolean
): Units | null {
  const filed = lineOr0(one.first, '43');
  const next = records.find((x) => isNext(one, x.from));
  const books = isSettled ? resetAfter(records, one.to) : null;
  if (books && books.from !== next?.from) return null;
  const { given, booksAt, lines } = next?.first.snapshot ?? {};
  const took = given?.carriedForwardIn ?? (booksAt ? lines?.['22'] : undefined);
  if (!next || took === undefined) return filed;
  const isIt = (v43: Units) => abs(u(took) - v43) < ROUNDING;
  if (isIt(filed)) return filed;
  const then = one.rows.filter((x) => x.root < next.first.root).pop();
  const later = then ? lineOr0(then, '43') : filed;
  return isIt(later) ? later : null;
}

/**
 * Issue 454: a period recorded after a return that took its [22] from the
 * books. The credit went on as the books had it then, so only the difference in
 * tax is left: [40] as filed, less what the books had to pay then. Without what
 * was entered between the two, as that is named by itself. Null: not known,
 * also where that [22] isn't what this return's own figures come to.
 */
async function inTaxOf(
  fyo: Fyo,
  one: FiledReturn,
  reset: { ledgerUpTo: number; took: Units },
  row: FiledRow,
  books: VatBooks
): Promise<Units | null> {
  const own = pacioliNet(row);
  if (own === null || (await unexplainedIn(fyo, one, row, books)) === null)
    return null;
  const its = await byRows(
    ...([fyo, one, reset.ledgerUpTo, row.ledgerUpTo, books] as const)
  );
  const late = its.favour - its.against;
  if (abs(above(-(own + late)) - reset.took) >= ROUNDING) return null;
  const net = filedNet(row);
  const named = above(-net) - above(-(net + late));
  return above(net) - above(own + late) + late - named;
}

type Nets = Map<string, Promise<Units | null>>;
/** Kept on the books of one answer; a copy of them has the same ones. */
const netsOf = (books: { nets?: Nets }): Nets => {
  books.nets = books.nets ?? new Map<string, Promise<Units | null>>();
  return books.nets;
};

/**
 * The credit that the periods between come to, from nothing: by the books as
 * they were when that later return was recorded. Null: not known.
 */
async function creditBetween(
  fyo: Fyo,
  one: FiledReturn,
  reset: { from: string; ledgerUpTo: number },
  books: SettledBooks
): Promise<Units | null> {
  const spans: { from: string; to: string }[] = [];
  for (let to = dayBefore(reset.from); to > one.to; ) {
    const from = books.periodStart(to);
    // Another filing period than then: it can't be told apart.
    if (from <= one.to || from > to) return null;
    spans.unshift({ from, to });
    to = dayBefore(from);
  }
  const nets = netsOf(books);
  let credit = ZERO;
  for (const span of spans) {
    const key = `${span.from} ${span.to} ${reset.ledgerUpTo}`;
    let net = nets.get(key);
    if (!net) {
      net = byRows(fyo, span, 0, reset.ledgerUpTo, books).then((its) =>
        its.noDong ? null : its.favour - its.against
      );
      nets.set(key, net);
    }
    const its = await net;
    if (its === null) return null;
    credit = above(credit + its);
  }
  return credit;
}

type SettledBooks = LateBooks &
  Pick<VatBooks, 'below33311' | 'periodStart'> & {
    /**
     * What a period between came to by the books of then, in favour less
     * against; null: not known. Every period before it asks for the same.
     */
    nets?: Nets;
  };

/**
 * The later return that settled this period, as its [22] came from the books.
 *
 * Issue 454: not where a period between was recorded after that one, and this
 * one has no credit at all: not as filed, and not by the books, then or since.
 * Such a [22] settles credit only, and here all of the difference is in the
 * tax. Right after this one, `inTaxOf` divides the two.
 *
 * But the books' [22] is 1331 less 33311, so tax that isn't paid can have made
 * a credit of the months between smaller. It has nothing of this one only where
 * it is just the credit that those months come to by themselves.
 */
async function settledBy(
  fyo: Fyo,
  one: FiledReturn,
  records: FiledReturn[],
  books: SettledBooks
) {
  const reset = resetAfter(await byBooks(records, one.to, books), one.to);
  if (!reset || isNext(one, reset.from)) return reset;
  for (const row of new Set([one.first, one.last])) {
    const own = pacioliNet(row);
    if (own === null || own < ZERO || filedNet(row) < ZERO) return reset;
    // VAT on imports goes its own way (`importsSince`).
    const imports = u(row.snapshot?.lines['24a']);
    if (imports !== ZERO || (importsOf(one, row) ?? ZERO) !== ZERO)
      return reset;
    if (await books.below33311?.(one, row)) return reset;
  }
  const { last } = one;
  const [after, upTo] = [last.ledgerUpTo, reset.ledgerUpTo].sort(
    (a, b) => a - b
  );
  const its = await byRows(fyo, one, after, upTo, books);
  const since = its.against - its.favour;
  const then =
    (pacioliNet(last) ?? ZERO) + (after === last.ledgerUpTo ? since : -since);
  if (its.noDong || then < ZERO) return reset;
  const between = await creditBetween(fyo, one, reset, books);
  return between !== null && abs(between - reset.took) < ROUNDING
    ? null
    : reset;
}

/** The first days of the periods that a later [22] from the books leaves open. */
export async function stillOpen(
  fyo: Fyo,
  filed: FiledReturns,
  books: SettledBooks
): Promise<Set<string>> {
  const records = recordsOf(filed);
  const out = new Set<string>();
  for (const one of records)
    if (
      resetAfter(await byBooks(records, one.to, books), one.to) &&
      !(await settledBy(fyo, one, records, books))
    )
      out.add(one.from);
  return out;
}

/** What of a period's difference is in its credit only, and so not missing. */
export interface InCredit {
  /** The return that took its [22] from the books, and not this [43]. */
  later: string;
  /** Above zero: too much VAT was filed; below zero: too little. */
  amount: Units;
  /** That one differs from the books by the same: it can have begun with it. */
  isSame: boolean;
}
/**
 * Issue 454: for the period's own page, so that nobody puts it into [37] or
 * [38] and settles it twice. Only where nothing was entered between the two.
 */
export async function inCreditOf(
  fyo: Fyo,
  filed: FiledReturns,
  one: FiledReturn,
  books: VatBooks
): Promise<InCredit | null> {
  const { last } = one;
  const records = recordsOf(filed);
  const reset = resetAfter(await byBooks(records, one.to, books), one.to);
  const later = records.find((x) => x.period === reset?.period);
  if (!reset || !later || last.root <= reset.root) return null;
  // One between the two began with this [43], so its credit did go on.
  if (!isNext(one, reset.from)) return null;
  // What a further return for it changed can be about the same.
  if (later.first.number !== later.last.number) return null;
  const off = await unexplainedIn(fyo, one, last, books);
  const inTax = await inTaxOf(fyo, one, reset, last, books);
  if (!off || inTax === null || filedDifference(last)?.imports) return null;
  const its = await byRows(
    ...([fyo, one, reset.ledgerUpTo, last.ledgerUpTo, books] as const)
  );
  if (its.favour !== ZERO || its.against !== ZERO) return null;
  const amount = off - inTax;
  if (abs(amount) < ROUNDING) return null;
  const theirs = filedDifference(later.last)?.net ?? ZERO;
  const isSame = abs(theirs - amount) < ROUNDING;
  if (abs(theirs) >= ROUNDING && !isSame) return null;
  return { later: later.period, amount, isSame };
}

/** What one filed period's return lacks, and no filed return has. */
export async function laterOf(
  fyo: Fyo,
  filed: FiledReturns,
  one: FiledReturn,
  books: VatBooks,
  readNow: ReadNow,
  anyway = false
): Promise<FiledLater | null> {
  const { period, first, last } = one;
  // From a return on whose [22] came from the books, all before is settled.
  const records = recordsOf(filed);
  const reset = await settledBy(fyo, one, records, books);
  const from = reset?.root ?? 0;
  const below33311 = await books.below33311?.(one, last);
  /** It counts from that later return, not from its own. */
  const isFromLater = !!reset && last.root < from;
  const since =
    reset && isFromLater
      ? withMissing(
          await byRows(
            ...([fyo, one, reset.ledgerUpTo, NOW, books] as const),
            below33311
          ),
          one,
          below33311?.missing ?? []
        )
      : await sinceFiled(fyo, one, books, readNow, anyway);
  const base = {
    period,
    other: since?.other ?? ZERO,
    documents: since?.documents ?? [],
    lines: since?.lines ?? [],
    v43: { first: lineOr0(first, '43'), last: lineOr0(last, '43') },
    ...(since?.noDong ? { noDong: since.noDong } : {}),
  };
  if (since?.unread)
    return {
      ...base,
      ...none(),
      waiting: ZERO,
      causes: [],
      items: [],
      unread: true,
    };
  const entered = none();
  const { parts, settled } = placed(period, since?.papers ?? [], filed);
  for (const way of WAYS)
    entered[way] = above((since?.[way] ?? ZERO) - settled[way]);
  const went = wentOnWith(one, records, !!reset);
  let changed = ZERO;
  let unsure: Unsure | null = null;
  /** What the last return left out of all this, or has beside the books. */
  let leftOutNet = ZERO;
  /** Recorded after one that took [22] from the books: what that is off by. */
  let inTax: Units | null = null;
  // Issue 427: one of its sales below 33311 is cancelled: only named.
  const isCancelled = below33311?.rule === 'cancelled';
  if (isCancelled) changed = ZERO;
  else if (!reset) {
    // [43] alone: what more is refunded doesn't go on.
    changed = lineOr0(last, '43') - (went ?? lineOr0(first, '43'));
    // Issue 427: a wrong [22] whose part of the credit was in [37] or [38] of
    // a later return before this one was filed.
    if (
      changed !== ZERO &&
      (await books.below33311?.(one, last))?.in22?.isCorrected
    ) {
      const { favour, against } = twoWays(changed);
      const [way, amount]: [Way, Units] =
        against > ZERO ? ['against', against] : ['favour', favour];
      const isIn = records.some((x) => {
        const off = told(x)[way].above - amount;
        return x.from > one.to && off <= u(1) && off >= -u(1);
      });
      if (isIn) changed = ZERO;
    }
    // And what a supplementary return left out of what was entered for it. Not
    // known: no amount, but the bills are named (unclearBelow.ts).
    const left = await leftOut(
      one,
      books.below33311,
      ratesLeftOut(filed.all, one).net
    );
    // Whether these changed the return isn't known, so nor which lines of it.
    unsure =
      left &&
      (await unsureOf(
        ...([
          fyo,
          one,
          records,
          books,
          left,
          takenFor(filed, one, from),
        ] as const)
      ));
    // What the return has more now that is for no paper, where that is needed.
    const missing = twoWays(-vatBelow(below33311?.missing ?? []));
    const noPaper = {
      favour: (since?.theirs ?? ZERO) + missing.favour,
      against: missing.against,
    };
    const alone = entered.favour - entered.against;
    for (const way of WAYS)
      if (!unsure) entered[way] += left?.[way] ?? ZERO;
      else if (unsure.rule === 'one') entered[way] += unsure.entered[way];
      else {
        // Beside the papers: VAT withheld, or below 33311 (issue 427).
        const all = since?.[way] ?? ZERO;
        const other = unsure.hasNoDong
          ? least(all, noPaper[way])
          : above(all - unsure.now[way]);
        const placed = least(settled[way], unsure.after[way]);
        entered[way] = unsure.entered[way] - placed + other;
      }
    leftOutNet = entered.favour - entered.against - alone;
    if (unsure?.rule === 'names' && !WAYS.some((x) => entered[x] > ZERO))
      base.lines = [];
  } else if (last.root > from) {
    // Its [43] goes on nowhere. By as much as its credit is another one by
    // what the books didn't have yet, that later [22] was too low or too high.
    const its = await byRows(
      fyo,
      one,
      reset.ledgerUpTo,
      last.ledgerUpTo,
      books
    );
    const by = told(one);
    const tookIn = (way: Way) =>
      sum([...by[way].periods.values()].map((x) => x.had));
    const took = tookIn('favour') + tookIn('against');
    const imports = await importsSince(
      ...([fyo, one, reset.ledgerUpTo, books, filed] as const)
    );
    const late = its.favour - its.against - took + imports;
    const net = filedNet(last);
    // Not known: no amount, but its month is named (unclearBelow.ts).
    const isKnown = !(await gapAfter(one, records, books.below33311));
    if (isKnown) changed = above(-net) - above(-(net + late));
    if (
      isKnown &&
      !(took || imports || below33311) &&
      isNext(one, reset.from)
    ) {
      const off = await inTaxOf(fyo, one, reset, last, books);
      let before = off;
      if (first.number !== last.number)
        before =
          first.root > from
            ? await inTaxOf(fyo, one, reset, first, books)
            : null;
      if (off !== null && before !== null) {
        // As much as the first one had, the same way; the rest is new.
        const isSame = off > ZERO === before > ZERO;
        const kept = isSame ? least(abs(off), abs(before)) : ZERO;
        inTax = off > ZERO ? kept : -kept;
        const own = twoWays(off - inTax);
        for (const way of WAYS) entered[way] += own[way];
      }
    }
  }
  const supplementary = twoWays(changed);
  const taken = takenFor(filed, one, from);
  const left = leftToName({ entered, supplementary }, taken, {
    root: last.root,
    less: filedNet(first) - filedNet(last),
  });
  // A line of its own for what no document explains, so it can be ticked.
  const of = reset ? `${BOOKS_OF}${reset.period}` : SUPPLEMENTARY_OF + period;
  const change: OnePaper = {
    ...{ of, names: [of], date: one.to },
    ...{ input: supplementary.favour, output: supplementary.against },
  };
  const every: LateItem[] = [];
  const items = itemsLeft(
    period,
    left,
    [...(since?.papers ?? []), ...(changed === ZERO ? [] : [change])],
    [...partsHad(filed.all), ...parts],
    every
  );
  // Issue 444: also those entered before the last return can be in a [37].
  if (unsure && unsure.rule !== 'one') {
    // Entered again with less, one can be there for what is less of it.
    const isNew = (x: OnePaper) =>
      !every.some(
        (y) =>
          x.names.includes(y.of) && twoWays(x.input - x.output)[y.way] > ZERO
      );
    const parts = partsHad(filed.all);
    const offered = unsure.offered.filter(isNew);
    itemsLeft(period, none(), offered, parts, every);
  }
  books.late?.push(...every);
  const theirs = since?.theirs ?? ZERO;
  const byName = every.filter((x) => x.of.startsWith(CONTRACTOR_OF));
  let named = sum(byName.filter((x) => x.way === 'favour').map((x) => x.left));
  for (const c of left.causes)
    if (c.kind === 'supplementary') c.record = reset?.period;
    else if (theirs > ZERO && c.way === 'favour') {
      if (c.kind !== 'entered' && c.kind !== 'rest') continue;
      // Once a return took a part in, nobody can tell which part that was.
      const taking = taken.some((x) => x.way === 'favour');
      if (byName.length) {
        const part = least(c.amount, named);
        named -= part;
        if (part > ZERO) c.theirs = part;
      } else if (theirs === entered.favour) c.theirs = c.amount;
      else if (!taking) c.theirs = least(c.amount, theirs);
    }
  left.causes = onTwo(left.causes, every, filed);
  const its = await books.below33311?.(one, last);
  const missing = its?.missing ?? [];
  let maybeLater = false;
  if (missing.length)
    for (const x of records)
      if (x.from > one.to) {
        const later = await books.below33311?.(x, x.last);
        if (later?.rule === 'unclear' && later.without >= u(1))
          maybeLater = true;
      }
  const below = belowLeft(items, left, filedNet(last), {
    ...(maybeLater ? { maybeLater: true as const } : {}),
    hasNote: missing.some((x) => x.vat < ZERO),
    hasSale: missing.some((x) => x.vat > ZERO),
    ...(its?.rule === 'told' ? { isTold: true as const } : {}),
  });
  const asks = its?.rule === 'ask' ? asksOf(one, its, books) : undefined;
  if (its && (asks || anyway)) books.late?.push(...salesToSay(its));
  const later = withHigher(
    one,
    {
      ...{ ...base, ...left, items },
      ...(below ? { below } : {}),
      ...(asks ? { asks } : {}),
    },
    books,
    filed
  );
  const isAsFiled = went !== null;
  const isBelowKnown = !below33311 || (isSettled(below33311) && isAsFiled);
  const part =
    // Whose month another notice names, without an amount (unclearBelow.ts).
    (reset ? inTax === null : !isAsFiled) ||
    unsure?.rule === 'names' ||
    !isBelowKnown
      ? null
      : await partOf(fyo, filed, one, books, {
          noDong: !!later.noDong,
          leftOut: leftOutNet,
          inTax,
        });
  if (part && (part.isKept || left.causes.length))
    later.part = {
      ...part,
      ...((reset ? changed === ZERO : later.v43.last === went)
        ? { left: part.amount + later.favour + later.waiting - later.against }
        : {}),
    };
  if (!unsure && isBelowKnown && !later.noDong)
    later.byReturn = await byReturnOf(fyo, one, books, {
      // A credit's change stands in [43] as well: that is said by itself.
      named: sum(
        left.causes
          .filter((x) => x.kind === 'entered')
          .map((x) => (x.way === 'favour' ? x.amount : -x.amount))
      ),
      entered: later.documents.length
        ? (since?.favour ?? ZERO) - (since?.against ?? ZERO)
        : null,
    });
  // Issue 465: from a later return on, they aren't what changed since this one.
  if (!isFromLater) Object.assign(later, billsLeft(later, since?.papers ?? []));
  const any =
    !!later.part ||
    left.causes.length > 0 ||
    !!asks ||
    later.other !== ZERO ||
    !!later.noDong?.length;
  return any || (later.lines.length && !taken.length) ? later : null;
}

/**
 * Bills and sales for periods that have no record, entered after the next one
 * that has: its [22] was what it was, so no return has them, unless that
 * period's own was filed with them. The owner knows.
 */
async function unrecordedLater(
  fyo: Fyo,
  filed: FiledReturns,
  before: string,
  books: VatBooks
): Promise<FiledLater[]> {
  const { all, own } = filed;
  const out: FiledLater[] = [];
  let from = '';
  for (const next of [...all.filter((x) => x.to < before), own]) {
    if (!next) continue;
    const to = addDays(next.from, -1);
    if (from <= to) {
      const reset = resetAfter(recordsOf(filed), next.from);
      const base = reset ?? next.base;
      const span = { from, to };
      const found = await enteredBetween(
        fyo,
        span,
        base.ledgerUpTo,
        NOW,
        books
      );
      const starts = new Set(
        found
          .filter((x) => INVOICES.includes(x.type) && x.date)
          .map((x) => books.periodStart(x.date))
      );
      // And those that a later return took in: nothing may be left of them.
      for (const later of all)
        if (later.last.root > base.root)
          for (const way of WAYS)
            for (const key of told(later)[way].periods.keys()) {
              const day = vatPeriod(key).fromDate;
              if (day >= from && day <= to) starts.add(day);
            }
      for (const start of [...starts].sort()) {
        const { key, end } = periodAt(start, books.periodStart);
        const part = {
          from: start < from ? from : start,
          to: end > to ? to : end,
        };
        const since = await byRows(fyo, part, base.ledgerUpTo, NOW, books);
        const { parts, settled } = placed(key, since.papers, filed);
        const left = leftToName(
          {
            entered: {
              favour: above(since.favour - settled.favour),
              against: above(since.against - settled.against),
            },
            supplementary: none(),
          },
          takenBy(all, { period: key, from: start }, base.root, base.root),
          { root: 0, less: ZERO }
        );
        const every: LateItem[] = [];
        const items = itemsLeft(
          key,
          left,
          since.papers,
          [...partsHad(all), ...parts],
          every
        );
        books.late?.push(...every);
        left.causes = onTwo(left.causes, every, filed);
        if (left.causes.length || since.noDong)
          out.push(
            withHigher(
              { from: start, to: end },
              {
                period: key,
                other: ZERO,
                documents: since.documents,
                lines: [],
                v43: { first: ZERO, last: ZERO },
                unrecorded: next.period,
                ...(since.noDong ? { noDong: since.noDong } : {}),
                ...left,
                items,
              },
              books,
              filed
            )
          );
      }
    }
    from = addDays(next.to, 1);
  }
  return out;
}

/** The filing period that begins on a day: its name and its last day. */
export function periodAt(start: string, periodStart: (day: string) => string) {
  const month = start.slice(0, 7);
  const third = addDays(`${month}-28`, 40).slice(0, 7);
  return periodStart(`${third}-01`) === start
    ? {
        key: `${start.slice(0, 4)}-Q${Math.ceil(
          Number(start.slice(5, 7)) / 3
        )}`,
        end: vatPeriod(
          `${start.slice(0, 4)}-Q${Math.ceil(Number(start.slice(5, 7)) / 3)}`
        ).toDate,
      }
    : { key: month, end: vatPeriod(month).toDate };
}

/** Every period before a day with something that no filed return has. */
export async function filedLater(
  fyo: Fyo,
  filed: FiledReturns,
  before: string,
  vatBooks: VatBooks,
  readNow: ReadNow
): Promise<FiledLater[]> {
  const records = recordsOf(filed);
  if (!records.length) return [];
  const earliest = records.flatMap(({ first, last }) => [
    first.ledgerUpTo,
    last.ledgerUpTo,
    first.snapshot?.booksAt ?? first.ledgerUpTo,
  ]);
  const books = {
    ...vatBooks,
    takenBack: await takenBackAfter(fyo, Math.min(...earliest)),
  };
  const out = await unrecordedLater(fyo, filed, before, books);
  for (const one of filed.all) {
    if (one.to >= before) continue;
    const left = await laterOf(fyo, filed, one, books, readNow);
    if (left) out.push(left);
  }
  return out.sort((a, b) =>
    vatPeriod(a.period).fromDate.localeCompare(vatPeriod(b.period).fromDate)
  );
}

/**
 * Issue 470: by document of a period, what later returns have in [37], less
 * [38], for another VND rate, as the owner says. A record's `root` is the
 * number of its first act: a lower one came before.
 *
 * The period's last return has all of a document's VAT, so also what a later
 * one had before it is on top of that; unless it was filed without it.
 */
export function ratesHad(all: FiledReturn[], one: FiledReturn) {
  const { after, before } = ratesIn(all, one);
  const without = ratesLeftOut(all, one).of;
  for (const [of, x] of before) {
    if (without.has(of)) continue;
    const its = after.get(of) ?? { net: ZERO, on: [] };
    after.set(of, {
      net: its.net + x.net,
      on: [...x.on, ...its.on],
    });
  }
  return after;
}

/** What a later return has for a document in one box, as it stands. */
export interface OnBox {
  period: string;
  line: '[37]' | '[38]';
  /** Below zero: taken off in that box. */
  vat: Units;
  /** The first record that says the same of the document as the last one. */
  by: FiledRow;
}

/**
 * Issue 470: as ratesHad, but each box by itself: a [37] and an equal [38] come
 * to nothing, and that doesn't say that both are right.
 */
export function ratesOnBoxes(
  all: FiledReturn[],
  one: FiledReturn
): Map<string, OnBox[]> {
  const out = new Map<string, OnBox[]>();
  for (const later of all) {
    if (later.from <= one.from) continue;
    const inRow = (row: FiledRow, of: string) =>
      ASKED_LINES.map(
        (line): Pick<OnBox, 'line' | 'vat'> => ({
          line: `[${line}]`,
          vat: sum(
            (row.answers?.[line] ?? [])
              .filter((x) => x.of === RATE_OF + of && x.period === one.period)
              .map((x) => (x.way === wayOf(line) ? vatOf(x) : -vatOf(x)))
          ),
        })
      ).filter((x) => x.vat !== ZERO);
    const textOf = (row: FiledRow, of: string) =>
      inRow(row, of)
        .map((x) => `${x.line} ${x.vat}`)
        .join();
    const named = ASKED_LINES.flatMap(
      (line) => later.last.answers?.[line] ?? []
    )
      .filter((x) => x.of.startsWith(RATE_OF) && x.period === one.period)
      .map((x) => x.of.slice(RATE_OF.length));
    for (const of of new Set(named)) {
      const now = textOf(later.last, of);
      let by = later.last;
      for (const row of [...later.standing].reverse()) {
        if (textOf(row, of) !== now) break;
        by = row;
      }
      const its = inRow(later.last, of).map((x) => ({
        ...x,
        ...{ period: later.period, by },
      }));
      if (its.length) out.set(of, [...(out.get(of) ?? []), ...its]);
    }
  }
  return out;
}

/**
 * Of what later returns had for changed rates before a period's last return
 * was recorded, what that one was filed without, as it should be: `net` is more
 * to pay, `of` the documents, where only these come to it. A document's amount
 * was left out as a whole or not at all: so all of them, one or some, or all
 * and something else. Any other difference is named, and so is one that more
 * than one group comes to, as nobody knows which of them it was.
 */
export function ratesLeftOut(
  all: FiledReturn[],
  one: FiledReturn
): { net: Units; of: Set<string> } {
  const off = filedDifference(one.last)?.net ?? ZERO;
  const { before } = ratesIn(all, one);
  // Pacioli's own has no journal entry's VAT but that of an import: no other
  // entry's rate makes a difference.
  const isOnOwn = (of: string) => {
    const at = of.indexOf('/');
    return (
      INVOICES.includes(of.slice(0, at)) || !!one.imports?.has(of.slice(at + 1))
    );
  };
  const its = [...before]
    .filter(([of]) => isOnOwn(of))
    .map(([of, x]) => ({ of, vat: x.net }));
  if (abs(off) < WHOLE || !its.length) return { net: ZERO, of: new Set() };
  const had = sum(its.map((x) => x.vat));
  const isIt = (vat: Units) => abs(off + vat) <= WHOLE;
  const some = someOf(its).filter((x) => x.some.length && isIt(x.vat));
  const isAll =
    isIt(had) ||
    (some.length !== 1 &&
      (had > ZERO ? off <= WHOLE - had : had < ZERO && off >= -had - WHOLE));
  const without = isAll ? its : some.length === 1 ? some[0].some : [];
  // Only what isn't said to be on both returns: else the total is wrong.
  const vat = sum(without.map((x) => x.vat));
  return {
    net: without.length && isIt(vat) ? -off : vat,
    of: new Set(without.map((x) => x.of)),
  };
}

/** The same by return and line, for the period's own page: where it is. */
export function ratesElsewhere(
  all: FiledReturn[],
  one: FiledReturn
): LaterHas | undefined {
  const { net, of } = ratesLeftOut(all, one);
  const on = [...ratesIn(all, one).before]
    .filter(([key]) => of.has(key))
    .flatMap(([, x]) => x.on);
  // Some of it the other way: no one line has the difference.
  if (!on.length || on.some((x) => x.net > ZERO !== net > ZERO)) return;
  const line = lineOf(net > ZERO ? 'against' : 'favour');
  const by = new Map<string, Units>();
  for (const x of on) by.set(x.period, (by.get(x.period) ?? ZERO) + x.net);
  const had = [...by].map(([period, x]) => ({ period, line, amount: abs(x) }));
  return { had, open: [], isChanged: false };
}

/**
 * What later returns have for the changed rates of a period, by document: what
 * they had when its last return was recorded, and what came since. A further
 * return for the later period, recorded after that one, has the same [37] once
 * more: that isn't new, so it goes by the record that had it first.
 */
function ratesIn(
  all: FiledReturn[],
  one: FiledReturn
): Record<'before' | 'after', Map<string, RateHad>> {
  const out = {
    before: new Map<string, RateHad>(),
    after: new Map<string, RateHad>(),
  };
  const add = (
    to: Map<string, RateHad>,
    of: string,
    x: RateHad['on'][number]
  ) => {
    if (x.net === ZERO) return;
    const its = to.get(of) ?? { net: ZERO, on: [] };
    to.set(of, { net: its.net + x.net, on: [...its.on, x] });
  };
  for (const later of all) {
    if (later.from <= one.from) continue;
    /** By document, more to pay by [37], less [38], as a record has it. */
    const inRow = (row: FiledRow) => {
      const by = told(later, row);
      const its = new Map<string, Units>();
      for (const way of WAYS)
        for (const x of by[way].rates)
          if (x.period === one.period) {
            const of = x.of.slice(RATE_OF.length);
            const vat = way === 'against' ? vatOf(x) : -vatOf(x);
            its.set(of, (its.get(of) ?? ZERO) + vat);
          }
      return its;
    };
    const now = inRow(later.last);
    if (!now.size) continue;
    const rows = later.standing.map((row) => ({ row, its: inRow(row) }));
    const then = rows.filter((x) => x.row.root < one.last.root);
    for (const [of, net] of now) {
      let by = later.last;
      for (const x of [...rows].reverse()) {
        if (x.its.get(of) !== net) break;
        by = x.row;
      }
      const isMore = net > ZERO;
      const hadIt = ({ its }: typeof then[number]) => {
        const x = its.get(of) ?? ZERO;
        return x !== ZERO && x > ZERO === isMore;
      };
      // As much as it had then, if it still has that much.
      let had = ZERO;
      let first: FiledRow | undefined;
      for (const x of [...then].reverse()) {
        if (!hadIt(x)) break;
        if (!first) had = least(abs(x.its.get(of)!), abs(net));
        first = x.row;
      }
      const same = isMore ? had : -had;
      if (first) {
        const { root } = first;
        const rows = one.rows.filter((x) => x.root < root);
        add(out.before, of, {
          ...{ period: later.period, net: same, by },
          before: rows[rows.length - 1] ?? one.first,
        });
      }
      const more = { net: net - same, by };
      add(out.after, of, { period: later.period, ...more });
    }
  }
  return out;
}
