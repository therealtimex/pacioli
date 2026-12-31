/**
 * Issue 403: what a filed [37] or [38] was for, as the owner says it. Each is
 * one figure on the form, so only the owner knows. The page lists what it can
 * have been for (agent-tools/vat/filedList.ts) and chooses nothing itself.
 */
import { periodName } from './carLimit';
import { amt, day } from './format';
import { dongOf, typedDong } from './vatFiled';
import type { FiledBeside, FiledFigures, VatFiledPage } from './vatFiled';

export const ASKED_LINES = ['37', '38'] as const;
export type AskedLine = typeof ASKED_LINES[number];
export type FiledWay = 'favour' | 'against';
export type FiledPlace =
  | 'own'
  | 'supplementary'
  | 'unrecorded'
  | 'none'
  | 'cannot'
  | 'open';

/** One thing that a line was for, in whole đồng. */
export interface FiledPart {
  of: string;
  period: string;
  way: FiledWay;
  vat: string;
}
export type FiledAnswers = Partial<Record<AskedLine, FiledPart[] | null>>;

/** One thing that a line can have been for. */
export interface FiledCanBe {
  of: string;
  period: string;
  way: FiledWay;
  most: string;
  /** What of it no other recorded return has. */
  left: string;
  on: { period: string; at?: FiledPlace }[];
  none?: true;
  /** `note`: a credit note, the customer's or the supplier's. */
  paper?: {
    no: string;
    party: string;
    day: string;
    note?: true;
    cancelled?: true;
  };
  places?: { can: FiledPlace[]; unrecorded: string[] };
  /** Issue 427: below 33311, said beside this record; on no [37] or [38]. */
  beside?: number;
  /** Of a filed [22]: the two figures it can have had. */
  in22?: { shown: string; filed: string };
  /** Issue 470: a journal entry; Pacioli knows no amount for it. */
  asks?: true;
}
export interface FiledCounted {
  line: AskedLine;
  amount: string;
  /** By the owner's answer; else as it was exactly what was named. */
  said?: boolean;
  /** What of it the owner hasn't said. */
  open?: string;
  parts: FiledPart[];
}

export const ELSE = 'else';
export const wayOf = (line: AskedLine): FiledWay =>
  line === '38' ? 'favour' : 'against';
export const keyOf = (x: { of: string; period: string; way: string }) =>
  [x.of, x.period, x.way].join('|');
export const elseOf = (line: AskedLine): FiledCanBe => ({
  of: ELSE,
  period: '',
  way: wayOf(line),
  most: '',
  left: '',
  on: [],
});

/** What the list has to come to: [37] without a car's part, which is known. */
export function toExplain(
  line: AskedLine,
  figure: bigint,
  beside: FiledBeside | null
): bigint {
  const n = line === '37' ? figure - dongOf(beside?.car37) : figure;
  return n > 0n ? n : 0n;
}

/**
 * Whether a typed figure needs the owner's word. `counted`: it doesn't, and
 * what it counts for. The server goes by the same rule (filedLater.ts).
 */
export function askFor(
  line: AskedLine,
  figure: bigint | null | undefined,
  page: Pick<VatFiledPage, 'record' | 'countedFor'>,
  beside: FiledBeside | null
): { asks: boolean; counted: FiledPart[] | null } {
  const nothing = { asks: false, counted: null };
  if (!figure || !beside?.canBe || !toExplain(line, figure, beside))
    return nothing;
  const was = page.countedFor?.find((x) => x.line === line);
  const filed: FiledFigures = page.record?.figures ?? {};
  // The same figure as on the return before it was for the same.
  if (was && dongOf(filed[line]) === figure)
    return dongOf(was.open) > 0n
      ? { asks: true, counted: null }
      : { asks: false, counted: was.parts };
  const one = beside.unasked?.find((x) => x.line === line);
  return one && dongOf(one.amount) === figure
    ? { asks: false, counted: one.parts }
    : { asks: true, counted: null };
}

export interface ForState {
  /** By keyOf: what is typed; a key without a tick isn't there. */
  amounts: Record<string, string>;
  unknown: boolean;
  /** The owner opened the list though no answer was needed. */
  changing: boolean;
}
export const emptyFor = (): ForState => ({
  amounts: {},
  unknown: false,
  changing: false,
});

export interface ForSums {
  target: bigint;
  /** What is ticked comes to, less what was taken off. */
  said: bigint;
  /** By keyOf: an amount that can't be right. */
  wrong: Record<string, 'bad' | 'most'>;
  parts: FiledPart[];
  done: boolean;
}
export function sumsOf(
  line: AskedLine,
  target: bigint,
  items: FiledCanBe[],
  state: ForState
): ForSums {
  const out: ForSums = { target, said: 0n, wrong: {}, parts: [], done: false };
  for (const x of [...items, elseOf(line)]) {
    const key = keyOf(x);
    const text = state.amounts[key];
    if (text === undefined) continue;
    const n = typedDong(text);
    if (!n) {
      out.wrong[key] = 'bad';
      continue;
    }
    if (x.of !== ELSE && !x.asks && n > dongOf(x.most)) out.wrong[key] = 'most';
    out.said += x.way === wayOf(line) ? n : -n;
    const { of, period, way } = x;
    out.parts.push({ of, period, way, vat: String(n) });
  }
  out.done = !Object.keys(out.wrong).length && out.said === target;
  return out;
}

/**
 * What ticking one fills in: what is left of it, or of the figure; nothing for
 * a journal entry, as the owner has to look up what they declared.
 */
export function amountFor(x: FiledCanBe, line: AskedLine, s: ForSums): bigint {
  if (x.asks) return 0n;
  const rest = s.target - s.said;
  const room = x.way === wayOf(line) ? rest : -rest;
  if (x.of === ELSE) return room > 0n ? room : 0n;
  const left = dongOf(x.left) || dongOf(x.most);
  return room > 0n && room < left ? room : left;
}

type Words = (key: string, values?: Record<string, string | number>) => string;
export const dongText = (n: bigint) => `${amt(String(n), 'VND')} đồng`;

const isEntry = (name: string) => name.startsWith('JournalEntry/');

/** A thing on the list as the owner knows it. */
export function nameOfItem(
  x: Pick<FiledCanBe, 'of' | 'period' | 'way' | 'paper'>,
  lang: string,
  t: Words
): string {
  const at = x.of.indexOf('/');
  const [kind, name] = [x.of.slice(0, at), x.of.slice(at + 1)];
  const period = x.period ? periodName(x.period, lang, t) : '';
  if (at < 0)
    return t(
      `vatFiled.for.${x.of}${
        x.of === 'imports' && x.way === 'against' ? 'Back' : ''
      }`
    );
  if (kind === 'contractor')
    return t('vatFiled.for.contractor', { party: name, period });
  if (['rest', 'supplementary', 'books', 'below33311', 'in22'].includes(kind))
    return t(`vatFiled.for.${kind}`, { period });
  // Issue 470: `rate/SalesInvoice/SI-0001`.
  if (kind === 'rate')
    return t(isEntry(name) ? 'vatFiled.for.rateEntry' : 'vatFiled.for.rate', {
      document: name.slice(name.indexOf('/') + 1),
      period,
    });
  const gone = x.paper?.cancelled ? 'Cancelled' : '';
  const type = x.paper?.note
    ? 'note'
    : kind === 'SalesInvoice'
    ? `sale${gone}`
    : kind === 'PurchaseInvoice'
    ? `bill${gone}`
    : 'paper';
  return [
    t(`vatFiled.for.${type}`, { no: x.paper?.no ?? name }),
    x.paper?.party,
    x.paper?.day ? day(x.paper.day) : period,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** "Bill 0000123 · An Phát · 14 Aug 2026: 5,000,000 đồng", for each part. */
export function partNames(
  line: AskedLine,
  parts: FiledPart[],
  items: FiledCanBe[],
  lang: string,
  t: Words
): string[] {
  return parts.map((p) => {
    const its = items.find((x) => x.of === p.of) ?? p;
    const words = {
      name: nameOfItem({ ...p, paper: (its as FiledCanBe).paper }, lang, t),
      amount: dongText(dongOf(p.vat)),
    };
    return t(
      p.way === wayOf(line) ? 'vatFiled.for.part' : 'vatFiled.for.partOff',
      words
    );
  });
}
