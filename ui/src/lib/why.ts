/**
 * Issue 239 round 4: the drivers page ("Why did this change?") and the
 * cash flow page's second tab ("From profit to cash"), as the views give
 * them (agent-tools viewHttp.ts `why` and `cash-bridge`; their figures are
 * explain_change's and get_cash_bridge's).
 *
 * Product/UX's answer to the sketch (team task lp1, issue 239 round 4):
 * - S3-2: each owner's sentence is built here, in the page's language,
 *   from the answer's own fields and figures (the tools' en and vi are for
 *   agents), so a Polish page never shows the server's English;
 * - Q2: the drivers page is a page; every narrowing is an address, and
 *   Back is the trail;
 * - Q4: a step's bar is decoration, its width a share of the largest step.
 */
import type { RouteLocationRaw } from 'vue-router';
import { formatAmount, toUnits, unitsToString } from './money';
import type { Lang } from './money';
import { translate } from './i18n';
import { cfLineLabel } from './reports';

/* ------------------------------------------------------------ types */

export type ChangeBase = 'previousPeriod' | 'previousYear' | 'budget';
export type ChangeDimension =
  | 'account'
  | 'party'
  | 'costCenter'
  | 'project'
  | 'document'
  | 'item';
export const DIMENSIONS: readonly ChangeDimension[] = [
  'account',
  'party',
  'costCenter',
  'project',
  'document',
  'item',
];

export interface PriceVolume {
  case: 1 | 2 | 3 | 4;
  volume: string;
  price: string;
  new: string;
  gone: string;
  reason: 'NO_BASE_QUANTITY' | null;
}

export interface ChangeDriver {
  key: string | null;
  label: string;
  referenceType?: string;
  referenceName?: string;
  current: string | null;
  base: string | null;
  change: string;
  percent: string | null;
  favourable: boolean | null;
  flag: 'new' | 'gone' | 'both' | null;
  quantity?: { current: string; base: string };
  priceVolume?: PriceVolume;
}

export interface Change {
  subject: {
    kind: 'account' | 'subtotal' | 'step';
    key: string;
    label: string;
    accountNumber: string | null;
    rootType: string | null;
    isGroup: boolean;
  };
  fromDate: string;
  toDate: string;
  currency: string;
  against: {
    base: ChangeBase;
    fromDate: string | null;
    toDate: string | null;
    budget: string | null;
    note: string | null;
  };
  noComparison?: { compare: string; note: string };
  dimension: ChangeDimension;
  top: number;
  filters: { party: string | null };
  current: string | null;
  base: string | null;
  change: string | null;
  percent: string | null;
  favourable: boolean | null;
  worthExplaining: {
    value: boolean | null;
    percentTest: boolean | null;
    amountTest: boolean | null;
    thresholds: {
      percent: string;
      share: string;
      amount: string;
      from: 'income' | 'expense' | 'floor';
    };
  };
  drivers: ChangeDriver[];
  rest: { amount: string; count: number; ups: string; downs: string };
  ups: string;
  downs: string;
  statementMoves?: string;
  items?: {
    notFromItemLines: string | null;
    notFromStockMoves: string | null;
    priceVolume: {
      volume: string;
      price: string;
      new: string;
      gone: string;
      notFromItemLines: string;
    } | null;
  };
  ties: { drivers: boolean | null; upsAndDowns: boolean | null };
}

export interface WhyAnswer {
  change: Change;
  dimensions: ChangeDimension[];
  groups: string[];
}

export interface BridgeStep {
  kind: 'step' | 'subtotal';
  section: string;
  line: string;
  label: string;
  amount: string;
  accounts: { account: string; label: string; amount: string }[];
}

export interface Bridge {
  fromDate: string;
  toDate: string;
  currency: string;
  start: { line: string; label: string; amount: string };
  steps: BridgeStep[];
  end: { line: string; label: string; amount: string };
  cash: { opening: string; openingBalances: string | null; closing: string };
  ties: { steps: boolean; cash: boolean; difference: string };
  reconciles: boolean;
  startDiffers: {
    openingEntries: { entry: string; date: string }[];
    profitAndLossNetProfit: string;
    bridgeStart: string;
  } | null;
  sentence: {
    parts: {
      kind: 'notTied' | 'start' | 'end' | 'step' | 'rest';
      amount: string;
      line?: string;
      wordKey?: string;
      count?: number;
    }[];
  };
}

/* ------------------------------------------------------------ words */

export type T = (
  key: string,
  params?: Record<string, string | number>
) => string;
const tr =
  (lang: Lang): T =>
  (key, params = {}) =>
    translate(lang, key, params);

const sign = (v: string) => toUnits(v) ?? 0n;
/** An amount as said: grouped, no forced decimals, unsigned. */
export function sayAmount(v: string, lang: Lang): string {
  return formatAmount(abs(v), 0, lang);
}
const abs = (v: string) => v.replace(/^[-\u2212]/, '');
/** "+3,100" / "−1,500" / "0". */
export function saySigned(v: string, lang: Lang): string {
  const u = sign(v);
  return u === 0n
    ? sayAmount('0', lang)
    : `${u < 0n ? '\u2212' : '+'}${sayAmount(v, lang)}`;
}
/** A percent as given (one decimal), in the language's marks; unsigned when asked. */
export function sayPercent(p: string, lang: Lang, unsigned = false): string {
  return `${formatAmount(unsigned ? abs(p) : p, 1, lang)}%`;
}

/** A bridge step's line in words: the statement's own key, else its label. */
export function stepLabel(line: string, label: string, t: T): string {
  if (line === 'operating') return t('cf.operatingTotal');
  if (line === 'unclassified') return t('cf.unclassified');
  if (line === 'exchangeEffect') return t('cf.exchangeEffect');
  const l = cfLineLabel(line, label);
  return l.labelKey ? t(l.label) : l.label;
}

/** Whether a bridge step has drivers (explain_change's `step:<line>`). */
export const stepHasDrivers = (s: { kind: string; line: string }) =>
  s.kind === 'step' && s.line !== 'exchangeEffect';

/** The subject in words: ours for the subtotals and steps, an account's own name. */
export function subjectWords(c: Pick<Change, 'subject'>, t: T): string {
  const s = c.subject;
  if (s.kind === 'subtotal') return t(`why.subject.${s.key}`);
  if (s.kind === 'step') return stepLabel(s.key, s.label, t);
  return s.label;
}

/** A driver's label in words: a document's type is the locale's. */
export function driverWords(d: ChangeDriver, dimension: ChangeDimension, t: T) {
  if (d.key === null) return t(`why.noKey.${dimension}`);
  if (d.key === 'statementMoves') return t('why.statementMoves');
  if (
    (d.key === 'notFromItemLines' || d.key === 'notFromStockMoves') &&
    dimension === 'item'
  )
    return t(`why.remainder.${d.key}`);
  if (d.referenceType && d.referenceName)
    return `${t(`docType.${d.referenceType}`)} ${d.referenceName}`;
  return d.label;
}

const isIncome = (c: Change) =>
  c.subject.rootType === 'Income' && c.subject.key !== 'netProfit';

function nameOf(c: Change, t: T) {
  const subject = subjectWords(c, t);
  return c.filters.party
    ? t(isIncome(c) ? 'why.name.from' : 'why.name.for', {
        subject,
        party: c.filters.party,
      })
    : subject;
}

function againstOf(c: Change, t: T, lang: Lang) {
  const a = c.against;
  if (a.base === 'budget') return t('why.against.budget');
  if (a.base === 'previousYear') return t('why.against.previousYear');
  if (
    a.fromDate &&
    a.toDate &&
    a.fromDate.slice(0, 7) === a.toDate.slice(0, 7) &&
    a.fromDate.endsWith('-01') &&
    nextDay(a.toDate).endsWith('-01')
  )
    return t('why.against.month', {
      // The month's name as a date says it (with its day), so it takes
      // the form a sentence needs: October, tháng 10, października.
      month:
        new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : lang, {
          day: 'numeric',
          month: 'long',
          timeZone: 'UTC',
        })
          .formatToParts(new Date(`${a.fromDate}T00:00:00Z`))
          .find((x) => x.type === 'month')?.value ?? a.fromDate.slice(0, 7),
    });
  return t('why.against.previousPeriod');
}
const nextDay = (d: string) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
};

/** Round 3, 4.7: an income item's price and volume in words, or ''. */
export function pvWords(
  pv: PriceVolume | undefined,
  lang: Lang,
  t: T = tr(lang)
): string {
  if (!pv) return '';
  const words: string[] = [];
  const v = sign(pv.volume);
  const p = sign(pv.price);
  if (pv.case === 1)
    words.push(t('why.pv.priceOnly', { amount: sayAmount(pv.price, lang) }));
  if (pv.case === 4) {
    if (v !== 0n)
      words.push(
        t(v > 0n ? 'why.pv.more' : 'why.pv.fewer', {
          amount: sayAmount(pv.volume, lang),
        })
      );
    if (p !== 0n)
      words.push(
        t(p > 0n ? 'why.pv.higher' : 'why.pv.lower', {
          amount: sayAmount(pv.price, lang),
        })
      );
  }
  return words.length ? ` (${words.join(', ')})` : '';
}

/** How many drivers the sentence names (4.7). */
export const SENTENCE_DRIVERS = 3;

/**
 * The owner's sentence for a change, in `lang`, from the answer only: the
 * same rules as explain_change's own en and vi (drivers.ts changeSentence).
 */
export function changeSentence(c: Change, lang: Lang, t: T = tr(lang)): string {
  const name = nameOf(c, t);
  if (c.noComparison) return t('why.say.noComparison', { name });
  const against = againstOf(c, t, lang);
  const change = c.change ?? '0';
  const u = sign(change);
  const w = c.worthExplaining;
  if (w.value === false) {
    if (u === 0n) return t('why.say.sameNotExplained', { name, against });
    const amount = sayAmount(w.thresholds.amount, lang);
    const percent = w.thresholds.percent;
    const under =
      w.percentTest === false && w.amountTest === false
        ? t('why.under.both', { percent, amount })
        : w.percentTest === false
        ? t('why.under.percent', { percent })
        : t('why.under.amount', { amount });
    return t('why.say.notExplained', {
      name,
      amount: sayAmount(change, lang),
      percent: c.percent !== null ? ` (${sayPercent(c.percent, lang)})` : '',
      under,
    });
  }
  const paren: string[] = [];
  if (c.percent !== null) paren.push(sayPercent(c.percent, lang, true));
  else if (sign(c.base ?? '0') === 0n && c.subject.kind !== 'step')
    paren.push(t('why.word.new'));
  if (c.favourable !== null)
    paren.push(
      t(c.favourable ? 'why.word.favourable' : 'why.word.unfavourable')
    );
  const p = paren.length ? ` (${paren.join(', ')})` : '';
  const head =
    c.subject.kind === 'step'
      ? t('why.say.step', { name, amount: saySigned(change, lang) })
      : u === 0n
      ? t('why.say.same', { name, against })
      : t(u > 0n ? 'why.say.rose' : 'why.say.fell', {
          name,
          amount: sayAmount(change, lang),
          paren: p,
          against,
        });
  const movement = c.subject.kind === 'step';
  const said = c.drivers.slice(0, SENTENCE_DRIVERS).map((d) => {
    const flag = movement ? null : d.flag;
    const flagWord =
      flag === 'new'
        ? ` ${t('why.flag.new')}`
        : flag === 'gone'
        ? ` ${t('why.flag.gone')}`
        : '';
    const amount =
      flag === 'new' && sign(d.change) > 0n
        ? sayAmount(d.change, lang)
        : saySigned(d.change, lang);
    return `${driverWords(d, c.dimension, t)}${flagWord} ${amount}${pvWords(
      d.priceVolume,
      lang,
      t
    )}`;
  });
  const shown = c.drivers.length > SENTENCE_DRIVERS || c.rest.count > 0;
  if (shown) {
    const rest =
      c.drivers
        .slice(SENTENCE_DRIVERS)
        .reduce((a, d) => a + sign(d.change), 0n) + sign(c.rest.amount);
    said.push(
      t('why.say.rest', { amount: saySigned(unitsToString(rest), lang) })
    );
  }
  return said.length
    ? t('why.say.withDrivers', { head, drivers: said.join('; ') })
    : t('why.say.alone', { head });
}
/** The rule (4.3) in words: "We explain a change when …". */
export function ruleSentence(c: Change, lang: Lang, t: T = tr(lang)): string {
  const th = c.worthExplaining.thresholds;
  const why =
    th.from === 'floor'
      ? t('why.rule.floor', { currency: c.currency })
      : t(th.from === 'income' ? 'why.rule.income' : 'why.rule.expense', {
          share: th.share,
        });
  return t('why.rule.sentence', {
    percent: th.percent,
    amount: sayAmount(th.amount, lang),
    currency: c.currency,
    why,
  });
}

/* ----------------------------------------------------------- bridge */

/** The owner's sentence for the bridge, in `lang`, from its parts. */
export function bridgeSentence(
  b: Bridge,
  lang: Lang,
  netAssets = false,
  t: T = tr(lang)
): string {
  const part = (k: string) => b.sentence.parts.find((p) => p.kind === k);
  const start = part('start')?.amount ?? b.start.amount;
  const end = part('end')?.amount ?? b.end.amount;
  const s0 = sign(start);
  const e0 = sign(end);
  const notTied = part('notTied');
  const lead = notTied
    ? `${t('bridge.say.notTied', {
        difference: saySigned(notTied.amount, lang),
      })} `
    : '';
  const profit = netAssets
    ? s0 === 0n
      ? t('bridge.say.netAssetsSame')
      : t(s0 < 0n ? 'bridge.say.netAssetsFell' : 'bridge.say.netAssetsGrew', {
          amount: sayAmount(start, lang),
        })
    : s0 < 0n
    ? t('bridge.say.loss', { amount: sayAmount(start, lang) })
    : t('bridge.say.profit', { amount: sayAmount(start, lang) });
  const against = (s0 > 0n && e0 < 0n) || (s0 < 0n && e0 > 0n);
  const cash =
    e0 === 0n
      ? t('bridge.say.cashSame')
      : t(
          `bridge.say.cash${e0 < 0n ? 'Fell' : 'Rose'}${
            against ? 'But' : 'And'
          }`,
          { amount: sayAmount(end, lang) }
        );
  const said = b.sentence.parts
    .filter((p) => p.kind === 'step' || p.kind === 'rest')
    .map((p) => {
      if (p.kind === 'rest')
        return t('bridge.say.rest', { amount: saySigned(p.amount, lang) });
      const key = p.wordKey ?? 'label';
      if (key === 'label')
        return t('bridge.say.label', {
          label: stepLabel(
            p.line ?? '',
            b.steps.find((s) => s.line === p.line)?.label ?? p.line ?? '',
            t
          ),
          amount: saySigned(p.amount, lang),
        });
      const [line, s] = key.split(':');
      return t(`bridge.word.${line}.${s === '-' ? 'down' : 'up'}`, {
        amount: sayAmount(p.amount, lang),
      });
    });
  return `${lead}${t('bridge.say.head', { profit, cash })}${
    said.length ? t('bridge.say.steps', { steps: said.join('; ') }) : ''
  }${t('bridge.say.end')}`;
}

/** Q4: a step's bar as a share of the largest step, "0%"–"100%". */
export function barWidth(amount: string, steps: BridgeStep[]): string {
  const max = steps
    .filter((s) => s.kind === 'step')
    .reduce((m, s) => {
      const u = sign(s.amount);
      const a = u < 0n ? -u : u;
      return a > m ? a : m;
    }, 0n);
  if (max === 0n) return '0%';
  const u = sign(amount);
  const a = u < 0n ? -u : u;
  return `${Number((a * 1000n) / max) / 10}%`;
}

/* ------------------------------------------------------------ links */

/** Where the drivers page was opened from, for its back link (as the ledger's). */
export const WHY_ORIGINS = {
  pl: '/pl',
  cf: '/cf',
  budgets: '/budgets',
} as const;
export type WhyVia = keyof typeof WHY_ORIGINS;

export interface WhyQuery {
  subject: string;
  from: string;
  to: string;
  base?: ChangeBase;
  budget?: string;
  dimension?: ChangeDimension;
  party?: string;
}

function backOf(q: Record<string, unknown>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(q))
    if (typeof v === 'string' && v !== '') p.set(k, v);
  return p.toString();
}

/** The drivers page for a change, with the statement it is opened from. */
export function whyLink(
  q: WhyQuery,
  origin?: { via: WhyVia; back: Record<string, unknown> }
): RouteLocationRaw {
  const query: Record<string, string> = {};
  for (const [k, v] of Object.entries(q))
    if (typeof v === 'string' && v !== '') query[k] = v;
  if (origin) {
    query.via = origin.via;
    query.back = backOf(origin.back);
  }
  return { path: '/why', query };
}

/** The page's way back: to the statement it was opened from, or Reports. */
export function whyBack(query: Record<string, unknown>): {
  via: WhyVia | null;
  to: { path: string; query: Record<string, string> };
} {
  const via =
    typeof query.via === 'string' &&
    Object.prototype.hasOwnProperty.call(WHY_ORIGINS, query.via)
      ? (query.via as WhyVia)
      : null;
  if (!via) return { via: null, to: { path: '/reports', query: {} } };
  const back: Record<string, string> = {};
  if (typeof query.back === 'string')
    for (const [k, v] of new URLSearchParams(query.back)) back[k] = v;
  return { via, to: { path: WHY_ORIGINS[via], query: back } };
}

/**
 * Where a driver's ▸ narrows to (Product/UX journey 2), or null:
 * - a party: that party's documents, the same subject;
 * - an account: its subtree, split by account while it is a group, else
 *   by document;
 * - a document: its own page (only where this sign-in may open it);
 * - anything else (a cost centre, a project, an item, "no party", what the
 *   statement moved, a remainder): nothing to narrow to.
 */
export function driverLink(
  d: ChangeDriver,
  c: Change,
  groups: string[],
  current: Record<string, unknown>,
  mayOpenDocuments: boolean
): RouteLocationRaw | null {
  if (d.key === null) return null;
  const keep: Record<string, unknown> = { ...current };
  if (c.dimension === 'party' && c.against.base !== 'budget')
    return {
      path: '/why',
      query: clean({ ...keep, party: d.key, dimension: 'document' }),
    };
  if (c.dimension === 'account' && c.subject.kind !== 'step')
    return {
      path: '/why',
      query: clean({
        ...keep,
        subject: d.key,
        dimension: groups.includes(d.key)
          ? 'account'
          : c.against.base === 'budget'
          ? 'costCenter'
          : 'document',
      }),
    };
  if (
    c.dimension === 'document' &&
    d.referenceType &&
    d.referenceName &&
    mayOpenDocuments
  )
    return {
      name: 'document',
      params: { schemaName: d.referenceType, name: d.referenceName },
    };
  return null;
}
const clean = (q: Record<string, unknown>) => {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(q))
    if (typeof v === 'string' && v !== '') out[k] = v;
  return out;
};

/** A P&L row's subject for explain_change: an account, or a total's. */
export function plSubject(row: {
  kind: 'account' | 'total' | 'net';
  label: string;
  account?: string;
}): string | null {
  if (row.kind === 'net') return 'netProfit';
  if (row.kind === 'total')
    return row.label === 'pl.totalIncome'
      ? 'totalIncome'
      : row.label === 'pl.totalExpense'
      ? 'totalExpense'
      : null;
  return row.account ?? null;
}

/** current − comparative, exact, or null when either is missing. */
export function changeOf(current: string, comparative: string): string | null {
  if (current === '' && comparative === '') return null;
  const a = toUnits(current === '' ? '0' : current);
  const b = toUnits(comparative === '' ? '0' : comparative);
  if (a === null || b === null) return null;
  return unitsToString(a - b);
}
