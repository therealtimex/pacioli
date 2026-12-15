/**
 * Task vf1 (issue 153; sw1 follow-up 1): a view's refusal of a field, in
 * the owner's language (ui/src/lib/fieldRefusal.ts). Each rule the server
 * names (agent-tools/fieldRules.ts) has words; a vi and a pl sentence per
 * rule, with its bounds in the language's own grouping and the date in its
 * own format; an issue with no rule says the plain fallback; the agent's
 * English sentence never comes through.
 */
import test from 'tape';
import { FIELD_RULES } from '../../agent-tools/fieldRules';
import { ApiError } from '../src/lib/api';
import {
  refusalWords,
  sameQuery,
  viewFieldIssues,
  WORDED_RULES,
} from '../src/lib/fieldRefusal';
import { formatDay, translate, translateCount } from '../src/lib/i18n';
import { formatNumber } from '../src/lib/money';
import type { Lang } from '../src/lib/money';
import { globalsNow, takeBack } from './takeBack';
import type { GlobalsBefore } from './takeBack';

let session: typeof import('../src/lib/session') | null = null;
let before: GlobalsBefore | null = null;
function signIn(lang: 'en' | 'vi' | 'pl') {
  if (!session) {
    before = globalsNow();
    if (typeof navigator === 'undefined')
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { language: 'en' },
      });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    session =
      require('../src/lib/session') as typeof import('../src/lib/session');
    before.lang = session.session.lang;
  }
  Object.assign(session.session, {
    role: 'owner',
    name: 'Lan Sample',
    cashier: null,
    lang,
    companyView: null,
    company: { id: 'sample', name: 'Sample Roasters', currency: 'USD' },
  });
}

test('task vf1: every server rule has words', (t) => {
  t.deepEqual(
    [...WORDED_RULES].sort(),
    [...FIELD_RULES].sort(),
    'the ui words every rule agent-tools/fieldRules.ts names, no more'
  );
  t.end();
});

/**
 * [rule, params, key, the key's values in that language, and for a plural
 * key (task sw2, vf1 follow-up 5) the count its form follows].
 */
type Case = [
  string,
  Record<string, string | number | null> | undefined,
  string,
  (lang: Lang) => Record<string, string>,
  number?
];
const say = (
  lang: Lang,
  key: string,
  v: Record<string, string>,
  count?: number
) =>
  count === undefined
    ? translate(lang, key, v)
    : translateCount(lang, key, count, v);
const n = (v: number) => (lang: Lang) => formatNumber(v, lang);
const CASES: Case[] = [
  ['required', undefined, 'fieldRefused.required', () => ({})],
  ['empty', undefined, 'fieldRefused.required', () => ({})],
  [
    'minLength',
    { min: 8 },
    'fieldRefused.minLength',
    (l) => ({ min: n(8)(l) }),
    8,
  ],
  [
    'maxLength',
    { max: 1200 },
    'fieldRefused.maxLength',
    (l) => ({ max: n(1200)(l) }),
    1200,
  ],
  [
    'pattern',
    { format: 'year' },
    'fieldRefused.year',
    () => ({ year: 'YEAR' }),
  ],
  ['pattern', undefined, 'fieldRefused.pattern', () => ({})],
  ['date', undefined, 'fieldRefused.date', () => ({})],
  ['calendarDate', undefined, 'fieldRefused.calendarDate', () => ({})],
  [
    'min',
    { min: 1, max: 36500 },
    'fieldRefused.wholeRange',
    (l) => ({ min: n(1)(l), max: n(36500)(l) }),
  ],
  [
    'max',
    { min: 1, max: 5000 },
    'fieldRefused.wholeRange',
    (l) => ({ min: n(1)(l), max: n(5000)(l) }),
  ],
  ['min', { min: 0 }, 'fieldRefused.wholeAtLeast', (l) => ({ min: n(0)(l) })],
  [
    'max',
    { max: 10000 },
    'fieldRefused.wholeAtMost',
    (l) => ({ max: n(10000)(l) }),
  ],
  ['integer', undefined, 'fieldRefused.whole', () => ({})],
  ['number', undefined, 'fieldRefused.number', () => ({})],
  ['positive', undefined, 'fieldRefused.positive', () => ({})],
  ['decimals', { max: 6 }, 'fieldRefused.decimals', (l) => ({ max: n(6)(l) })],
  ['boolean', undefined, 'fieldRefused.boolean', () => ({})],
  ['enum', undefined, 'fieldRefused.enum', () => ({})],
  [
    'minItems',
    { min: 2 },
    'fieldRefused.minItems',
    (l) => ({ min: n(2)(l) }),
    2,
  ],
  [
    'maxItems',
    { max: 3 },
    'fieldRefused.maxItems',
    (l) => ({ max: n(3)(l) }),
    3,
  ],
  [
    'onOrAfter',
    { after: 'from', date: '2026-03-01' },
    'fieldRefused.onOrAfter',
    (l) => ({ date: formatDay(l, '2026-03-01') }),
  ],
  [
    'unknown',
    { value: 'Cà phê hạt' },
    'fieldRefused.unknown',
    () => ({ value: 'Cà phê hạt' }),
  ],
  ['type', { expected: 'string' }, 'fieldRefused.fallback', () => ({})],
  ['unknownField', undefined, 'fieldRefused.fallback', () => ({})],
  ['column', undefined, 'fieldRefused.fallback', () => ({})],
];

for (const lang of ['vi', 'pl'] as const)
  test(`task vf1: ${lang}: each rule in the page's words`, (t) => {
    signIn(lang);
    const year = new Date().getFullYear().toString();
    for (const [rule, params, key, values, count] of CASES) {
      const v = values(lang);
      if (v.year) v.year = year;
      const want = say(lang, key, v, count);
      const got = refusalWords({
        field: 'f',
        message: 'must be the agent’s English',
        rule,
        params,
      });
      t.equal(got, want, `${lang}: ${rule} ${JSON.stringify(params ?? {})}`);
      t.notEqual(
        say(lang, key, v, count),
        say('en', key, v, count),
        `${lang}: ${key} is translated`
      );
    }
    t.end();
  });

test('task vf1: numbers group the language’s way; the date is the session’s', (t) => {
  signIn('vi');
  t.equal(
    refusalWords({ rule: 'min', params: { min: 1, max: 36500 } }),
    'Nhập số nguyên từ 1 đến 36.500.',
    'vi: 36.500'
  );
  signIn('pl');
  t.ok(
    /^Wpisz liczbę całkowitą od 1 do 36\s500\.$/.test(
      refusalWords({ rule: 'max', params: { min: 1, max: 36500 } })
    ),
    'pl: 36 500'
  );
  signIn('en');
  t.equal(
    refusalWords({
      rule: 'onOrAfter',
      params: { after: 'from', date: '2026-03-01' },
    }),
    `Pick an end date on or after the start date, ${formatDay(
      'en',
      '2026-03-01'
    )}.`,
    'en: the start date in the session’s format'
  );
  t.end();
});

test('task vf1: no rule (or one the page does not know): the plain fallback, never the English', (t) => {
  signIn('pl');
  const fallback = translate('pl', 'fieldRefused.fallback');
  t.equal(
    refusalWords({
      field: 'side',
      message: 'Party "X" is a customer and a supplier',
    }),
    fallback,
    'a business sentence with no rule'
  );
  t.equal(
    refusalWords({ field: 'x', message: 'must be y', rule: 'someday' }),
    fallback,
    'a rule this build does not know'
  );
  t.equal(
    refusalWords({ field: 'x', message: 'm', rule: 'toString' }),
    fallback,
    'not a property of the words table'
  );
  t.end();
});

test('task vf1: viewFieldIssues: words by field, a page’s own first, null otherwise', (t) => {
  signIn('vi');
  const err = new ApiError(400, 'VALIDATION_ERROR', 'Invalid query', {
    field: 'minDaysOverdue',
    issues: [
      {
        field: 'minDaysOverdue',
        message: 'must be >= 1',
        rule: 'min',
        params: { min: 1, max: 36500 },
      },
      {
        field: 'asOf',
        message: 'must be a date string YYYY-MM-DD; got "x"',
        rule: 'date',
      },
      {
        field: 'asOf',
        message: 'a second issue on the same field',
        rule: 'enum',
      },
      { message: 'no field' },
    ],
  });
  t.deepEqual(
    viewFieldIssues(err),
    {
      minDaysOverdue: translate('vi', 'fieldRefused.wholeRange', {
        min: '1',
        max: formatNumber(36500, 'vi'),
      }),
      asOf: translate('vi', 'fieldRefused.date'),
    },
    'each field once, its first issue, in vi'
  );
  t.deepEqual(
    viewFieldIssues(err, { minDaysOverdue: (i) => `own ${i.params?.max}` }),
    {
      minDaysOverdue: 'own 36500',
      asOf: translate('vi', 'fieldRefused.date'),
    },
    'a page’s own words for a field come first, with the issue'
  );
  t.equal(
    viewFieldIssues(new ApiError(500, 'EXECUTION_ERROR', 'x')),
    null,
    'another code: null'
  );
  t.equal(viewFieldIssues(new Error('x')), null, 'not an ApiError: null');
  t.equal(
    viewFieldIssues(new ApiError(400, 'VALIDATION_ERROR', 'x', { issues: [] })),
    null,
    'no issues: null'
  );
  t.equal(
    viewFieldIssues(
      new ApiError(400, 'VALIDATION_ERROR', 'x', { issues: [{ message: 'm' }] })
    ),
    null,
    'no field: null'
  );
  t.end();
});

test('task vf1: sameQuery: missing and empty are the same', (t) => {
  t.ok(
    sameQuery({ asOf: '2026-01-01' }, { asOf: '2026-01-01', item: undefined }),
    'undefined = missing'
  );
  t.ok(sameQuery({ a: null }, {}), 'null = missing');
  t.notOk(
    sameQuery({ asOf: '2026-01-01' }, { asOf: '2026-01-02' }),
    'another value'
  );
  t.notOk(
    sameQuery({ asOf: '2026-01-01', page: '2' }, { asOf: '2026-01-01' }),
    'a key dropped'
  );
  t.end();
});

test('task vf1: signed out, the globals as before', (t) => {
  takeBack(t, before, session);
});
