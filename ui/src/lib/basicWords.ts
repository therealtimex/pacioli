/**
 * Issue 361: an account, a tax rate, a customer or a setting that was changed
 * outside Pacioli, in the pages' words: what it is, what was there before and
 * what is there now. A column without words of its own is said as "something
 * else", never by its name in the company file.
 */
import type {
  BasicKind,
  BasicValues,
  ChangedOutside,
  ChangedOutsideMore,
} from '../../../agent-tools/viewTypes';
import { day, num } from './format';
import { TABLES } from './i18n';
import { t } from './session';

export type { BasicKind };
type Value = string | number;

const known = (key: string): string | null =>
  Object.prototype.hasOwnProperty.call(TABLES.en, key) ? t(key) : null;
/** A key that ends in "other" is a plural's (`tn`). */
const keyOf = (name: string) => name.replace(/^other$/, 'rest');
const wordOf = (kind: string, name: string) =>
  known(`booksCheck.basic.${kind}.${keyOf(name)}`);
/** What such a finding is, what it can have moved, or what to do. */
export const kindWords = (
  what: 'kind' | 'moved' | 'do',
  kind: BasicKind
): string => t(`booksCheck.basic.${what}.${keyOf(kind)}`);

/** Its own word where the books have one, or the kind's. */
export const basicTable = (d: ChangedOutside): string =>
  wordOf('table', d.schemaName ?? '') ?? kindWords('kind', d.basic ?? 'other');
/** A setting by its words; everything else by the name that it has. */
export const basicName = (d: ChangedOutside): string =>
  d.basic === 'setting'
    ? wordOf('set', d.name ?? '') ?? kindWords('kind', 'setting')
    : d.name ?? basicTable(d);

export const columnWords = (table: string, column: string): string | null =>
  wordOf('col', `${table}.${column}`) ?? wordOf('col', column);

/** Kept as 0 and 1. */
const YES_NO = new Set(
  'isGroup disabled contribution isIndividual salesTaxExempt is1099Payee relatedParty foreignContractor fctPriceIncludesTax trackItem isEnabled withdrawn removed residential deductible enableDiscounting indivisible unconditional submitted cancelled'.split(
    ' '
  )
);
/** Chosen from a list: a code that has no word here isn't shown. */
const CHOSEN = new Set(
  `rootType accountType role status for itemType valuationMethod contribution
  kind sectorGroup filing vat cit partnerType method statement section
  memberKind frequency associationKind defaultExportType gstType choice value
  jurisdictionType einvoiceEnvironment CooperativeMark.purpose answer firstMonthRule propertyType tenantKind
  allowanceMode countsAs relatedParty fctVatGroup
  fctCitLine fctSecuritiesKind fctPriceIncludesTax reportingPack
  organizationType fromType toType`.split(/\s+/)
);
/** Whole đồng, kept as text. */
const DONG = new Set([
  'customsValue',
  'duty',
  'otherTaxes',
  'vat',
  'billShare',
]);
const DAY = /^(\d{4}-\d\d-\d\d)(T00:00:00(\.000)?Z?)?$/;
const DECIMAL = /^-?\d+\.\d+$/;

/** Null: a code that no person knows. */
function valueWords(table: string, column: string, v: Value): string | null {
  if (YES_NO.has(column) && /^[01]$/.test(String(v)))
    return t(`booksCheck.basic.${String(v) === '1' ? 'yes' : 'no'}`);
  if (table === 'TaxDetail' && column === 'rate') return `${num(v)}%`;
  if (table === 'VatReturnFiling' && column === 'figures')
    // "[40] 1,250,000, [43] 0". Cut off by the record it can't be read.
    try {
      return Object.entries(JSON.parse(String(v)) as Record<string, string>)
        .map(([line, figure]) => `[${line}] ${num(figure)}`)
        .join(', ');
    } catch {
      return null;
    }
  if (
    DONG.has(column) &&
    table.startsWith('Customs') &&
    /^\d+$/.test(String(v))
  )
    return num(v);
  // As it is: a year, a number of days or a code has no thousands.
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : num(v);
  const date = DAY.exec(v)?.[1];
  if (date) return day(date);
  if (DECIMAL.test(v)) return num(v);
  const chosen = CHOSEN.has(column) || CHOSEN.has(`${table}.${column}`);
  if (!chosen || /^\d*$/.test(v)) return v;
  const word = keyOf(v.replace(/ /g, ''));
  return wordOf('value', `${column}.${word}`) ?? wordOf('value', word);
}

/** One row's lines; null for what has no words. */
function linesOf(row: BasicValues, setting: string | null): (string | null)[] {
  const { table, was, is, notKept = [] } = row;
  // Of a setting the row is only its value.
  const columns = setting
    ? ['value']
    : [
        ...new Set([
          ...Object.keys(was ?? {}),
          ...(row.what === 'changed' ? notKept : []),
          ...Object.keys(is ?? {}),
        ]),
      ];
  // As it was, where nothing is there now to compare it with.
  const isWhole = !setting && (row.what !== 'changed' || !is);
  return columns.map((c) => {
    const what = setting
      ? wordOf('set', setting)
      : columnWords(table, c)?.replace(/^./u, (l) => l.toLocaleUpperCase());
    if (!what) return null;
    const words = (v: Value | undefined) =>
      v === undefined || v === '' ? '' : valueWords(table, setting ?? c, v);
    const [before, now] = [words(was?.[c]), words(is?.[c])];
    if (before === null || now === null) return null;
    if (isWhole) {
      const only = row.what === 'added' ? now : before;
      return only && t('booksCheck.basic.is', { what, now: only });
    }
    if (notKept.includes(c))
      return now
        ? t('booksCheck.basic.changedTo', { what, now })
        : t('booksCheck.basic.changedEmpty', { what });
    if (before && now)
      return t('booksCheck.basic.was', { what, was: before, now });
    if (now) return t('booksCheck.basic.wasEmpty', { what, now });
    if (before) return t('booksCheck.basic.nowEmpty', { what, was: before });
    return '';
  });
}

/** So many of a row that was added; of one that is gone all is needed. */
const MOST = 8;
/**
 * What was there and what is there now, one line each. A row whose entry in
 * the record can't be read any more says so, and so does what has no words.
 */
export function valueLines(d: ChangedOutsideMore): string[] {
  const setting = d.basic === 'setting' ? d.name : null;
  const lines: string[] = [];
  let otherwise = false;
  let unknown = false;
  for (const row of d.values ?? []) {
    if (!row.was && row.what !== 'added') {
      unknown = true;
      continue;
    }
    const all = linesOf(row, setting);
    // It isn't empty now: it isn't there, or can't be read.
    if (row.what !== 'missing' && !row.is && !setting) {
      const was = all.filter((l) => !!l).join(', ');
      if (!row.gone) otherwise = true;
      else if (row.table !== d.schemaName)
        lines.push(t('booksCheck.basic.lineGoneSince'));
      else
        lines.push(
          t('booksCheck.basic.goneSince'),
          ...(was ? [t('booksCheck.basic.asItWas', { was })] : [])
        );
      continue;
    }
    if (row.what === 'changed' && !all.length) otherwise = true;
    // Of a whole row nobody misses what has no words.
    if ((setting || row.what === 'changed') && all.includes(null))
      otherwise = true;
    const said = all.filter((l): l is string => !!l);
    if (row.what === 'changed') lines.push(...said);
    else if (setting || row.table === d.schemaName) {
      const most = row.what === 'added' ? said.slice(0, MOST) : said;
      const more = said.length - most.length;
      lines.push(
        ...most,
        ...(more ? [t('booksCheck.basic.more', { count: num(more) })] : [])
      );
    } else if (!said.length) otherwise = true;
    else
      lines.push(
        t(`booksCheck.basic.line${row.what === 'added' ? 'Added' : 'Gone'}`, {
          line: said.join(', '),
        })
      );
  }
  // Columns that differ and aren't kept with their value.
  const told = new Set(
    (d.values ?? []).flatMap((r) =>
      [
        ...Object.keys(r.was ?? {}),
        ...Object.keys(r.is ?? {}),
        ...(r.notKept ?? []),
      ].map((c) => `${r.table}.${c}`)
    )
  );
  if (!unknown && (d.columns ?? []).some((c) => !told.has(c))) otherwise = true;
  return [
    ...new Set([
      ...lines,
      ...(otherwise ? [t('booksCheck.basic.otherwise')] : []),
      ...(unknown ? [t('booksCheck.basic.unknown')] : []),
      // Of one that is gone this is said above.
      ...(!isGone(d) && (d.values ?? []).some((r) => r.is && r.notKept?.length)
        ? [t('booksCheck.basic.notKept')]
        : []),
      ...(d.name === null ? [t('booksCheck.basic.nameless')] : []),
    ]),
  ];
}

/** All of it, and not only one of its lines. */
export const isGone = (d: ChangedOutsideMore): boolean =>
  d.basic !== 'setting' &&
  (d.values
    ? d.values.some((r) => r.table === d.schemaName && r.what === 'missing')
    : d.what.includes('missing') && d.rows.includes('document'));

/** Where people note a bank account: nobody is paid by it unasked. */
export const asksBeforePaying = (found: ChangedOutsideMore[]): boolean =>
  found.some(
    (d) => (d.basic === 'party' && !d.customerOnly) || d.basic === 'address'
  );
/**
 * What the findings of one kind can have changed and what to do, each said
 * once. The day until which the books are closed is a setting, but moves no
 * return: it goes by the log's words.
 */
export function advice(found: ChangedOutside[], india: boolean): string[] {
  const kinds = found.map((d): BasicKind => {
    const { basic = 'other', name } = d;
    return basic === 'setting' && name === 'lockDate' ? 'log' : basic;
  });
  return [...new Set(kinds)].map((kind) =>
    [
      kindWords('moved', kind),
      kind === 'address'
        ? india && t('booksCheck.basic.moved.addressIndia')
        : kindWords('do', kind),
    ]
      .filter((x) => !!x)
      .join(' ')
  );
}

/** The findings by kind, in the order in which they came. */
export function basicGroups<T extends ChangedOutside>(
  documents: T[]
): { kind: BasicKind; found: T[] }[] {
  const groups = new Map<BasicKind, T[]>();
  for (const d of documents)
    if (d.basic) groups.set(d.basic, [...(groups.get(d.basic) ?? []), d]);
  return [...groups].map(([kind, found]) => ({ kind, found }));
}
