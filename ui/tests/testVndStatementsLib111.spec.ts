/**
 * Pacioli (issue 111 C2, task vn11): the forms page's In VND, its reading.
 * An amount in đồng is read as one whole number or refused; the year's
 * fields follow what the server says is needed and missing; the save
 * sends only what was read.
 */
import test from 'tape';
import type { Lang } from '../src/locales';
import { formatNumber } from '../src/lib/money';
import { typedRate } from '../src/lib/vndRates';
import { LANGUAGES } from '../src/locales';
import {
  gapOf,
  bodyOf,
  fieldsOf,
  isDoubtful,
  missingAfter,
  preselectYear,
  readBack,
  readField,
  typedDong,
} from '../src/lib/vndStatements';
import type { FieldRead, StatementRatesView } from '../src/lib/vndStatements';

const LANGS: Lang[] = ['vi', 'en', 'pl'];
const nbsp = ' ';

test('S2-3: an amount in đồng, one whole reading in every language', (t) => {
  for (const lang of LANGS)
    for (const [typed, dong] of [
      ['25000000000', '25000000000'],
      ['25.000.000.000', '25000000000'],
      ['25,000,000,000', '25000000000'],
      [`25${nbsp}000${nbsp}000`, '25000000'],
      ['25 000 000', '25000000'],
      ['-1.250.000', '-1250000'],
      ['25.000.000,00', '25000000'],
      ['25,000,000.00', '25000000'],
      ['0', '0'],
      ['-0', '0'],
      ['999999999999999', '999999999999999'],
    ])
      t.deepEqual(typedDong(typed, lang), { dong }, `${lang}: "${typed}"`);
  t.end();
});

test('S2-3: one mark before three digits groups only where the language writes thousands so', (t) => {
  t.deepEqual(typedDong('25.000', 'vi'), { dong: '25000' });
  t.deepEqual(typedDong('25,000', 'en'), { dong: '25000' });
  for (const [typed, lang] of [
    ['25,000', 'vi'],
    ['25.000', 'en'],
    ['25.000', 'pl'],
    ['25,000', 'pl'],
  ] as [string, Lang][])
    t.equal(
      (typedDong(typed, lang) as { problem: string }).problem,
      'twoWays',
      `${lang}: "${typed}" asks which`
    );
  t.end();
});

test('S2-3: what is not whole đồng is refused, never shortened', (t) => {
  for (const lang of LANGS)
    for (const [typed, problem] of [
      ['', 'empty'],
      ['  ', 'empty'],
      ['25.000.000,5', 'decimals'],
      ['25,000,000.50', 'decimals'],
      ['25000,5', 'decimals'],
      ['25.00.000', 'format'],
      ['025000', 'format'],
      ['25000đ', 'format'],
      ['2.5e9', 'format'],
      ['1.000.000.000.000.000', 'long'],
    ])
      t.deepEqual(typedDong(typed, lang), { problem }, `${lang}: "${typed}"`);
  t.end();
});

test('S2-1: the year the page opens on in VND', (t) => {
  const years = [
    { fromDate: '2026-01-01', toDate: '2026-12-31' },
    { fromDate: '2025-01-01', toDate: '2025-12-31' },
  ];
  t.deepEqual(
    preselectYear(years, '2025-06-30'),
    years[1],
    'the one holding the date'
  );
  t.deepEqual(
    preselectYear(years, '2027-03-31'),
    years[0],
    'else the latest ended'
  );
  t.equal(preselectYear([], '2026-06-30'), null, 'none ended');
  t.end();
});

const VIEW: StatementRatesView = {
  fiscalYear: { fromDate: '2026-01-01', toDate: '2026-12-31' },
  ended: true,
  years: [],
  firstEnds: null,
  booksCurrency: 'USD',
  needs: [
    {
      input: 'equityAtStart',
      words: 'x',
      account: '41111',
      usd: '10000.00',
      forms: ['VN-B01-DN'],
    },
    {
      input: 'spotRates',
      words: 'x',
      date: '2026-08-10',
      usd: '2500.00',
      forms: ['VN-B01-DN'],
    },
    { input: 'averageRate', words: 'x', forms: ['VN-B02-DN'] },
    { input: 'closingRate', words: 'x', forms: ['VN-B01-DN'] },
    { input: 'openingRate', words: 'x', forms: ['VN-B03-DN'] },
    {
      input: 'spotRates',
      words: 'x',
      date: '2026-01-05',
      usd: '10000.00',
      forms: ['VN-B01-DN'],
    },
  ],
  missing: [
    {
      input: 'equityAtStart',
      words: 'x',
      account: '41111',
      usd: '12500.00',
      forms: ['VN-B01-DN'],
    },
    {
      input: 'spotRates',
      words: 'x',
      date: '2026-08-10',
      usd: '2500.00',
      forms: ['VN-B01-DN'],
    },
  ],
  complete: false,
  forms: [],
  saved: {
    used: [
      { input: 'closingRate', key: '', value: '26200', savedOn: '2026-12-01' },
      { input: 'averageRate', key: '', value: '25800', savedOn: '2026-12-01' },
      {
        input: 'openingRate',
        key: '',
        value: '25100',
        savedOn: '2025-12-31',
        fromYearBefore: true,
      },
      {
        input: 'spotRates',
        key: '2026-01-05',
        value: '25000',
        savedOn: '2026-12-01',
      },
      {
        input: 'equityAtStart',
        key: '41111',
        value: '250000000',
        savedOn: '2026-12-01',
      },
    ],
    savedOn: '2026-12-01',
    replacedOn: null,
    earlier: [],
  },
};

test('Q2, Q4: the fields in the section’s order, each with what is saved and whether it is missing', (t) => {
  const f = fieldsOf(VIEW);
  t.deepEqual(
    f.map((x) => [x.key, x.kind, x.missing]),
    [
      ['closingRate|', 'rate', false],
      ['averageRate|', 'rate', false],
      ['openingRate|', 'rate', false],
      ['spotRates|2026-01-05', 'rate', false],
      ['spotRates|2026-08-10', 'rate', true],
      ['equityAtStart|41111', 'dong', true],
    ]
  );
  t.ok(f[2].saved?.fromYearBefore, 'S3-1: the year before’s, marked');
  t.equal(
    f[5].usd,
    '12500.00',
    'S3-5: the books’ figure now, not the saved one'
  );
  t.equal(
    f[5].saved?.value,
    '250000000',
    'and what was saved against the old one'
  );
  t.end();
});

test('the save: only what was read; empty left out; a cleared one is null; how many still missing', (t) => {
  const fields = fieldsOf(VIEW);
  const reads = new Map<string, FieldRead | null>();
  for (const [key, text] of [
    ['spotRates|2026-08-10', '25.900'],
    ['closingRate|', ''],
    ['averageRate|', '25,8'],
  ] as const) {
    const f = fields.find((x) => x.key === key)!;
    reads.set(key, readField(f, text, 'vi'));
  }
  t.equal(reads.get('closingRate|'), null, 'empty is no read');
  t.deepEqual(reads.get('averageRate|'), {
    key: 'averageRate|',
    value: '25.8',
  });
  t.equal(
    missingAfter(fields, reads),
    1,
    'equity at the start is still missing'
  );
  t.deepEqual(
    bodyOf(VIEW.fiscalYear, fields, reads, new Set(['closingRate|'])),
    {
      fiscalYear: '2026-01-01',
      closingRate: null,
      averageRate: '25.8',
      spotRates: [{ date: '2026-08-10', rate: '25900' }],
    }
  );
  const refused = readField(fields[5], '250.000.000,5', 'vi');
  t.deepEqual(refused, { key: 'equityAtStart|41111', problem: 'decimals' });
  t.deepEqual(
    bodyOf(VIEW.fiscalYear, fields, new Map([[fields[5].key, refused]])),
    { fiscalYear: '2026-01-01' },
    'a refused read sends nothing'
  );
  t.end();
});

test('S2-3, S3-2: the read-back and the doubt', (t) => {
  const [closing, , , , move, equity] = fieldsOf(VIEW);
  t.deepEqual(
    readBack(closing, '26200'),
    { usd: '1000', vnd: '26200000' },
    'a year rate: 1,000 of the books’ currency'
  );
  t.deepEqual(
    readBack(move, '25900'),
    { usd: '2500.00', vnd: '64750000' },
    'a movement: its own amount'
  );
  t.deepEqual(
    readBack(equity, '325000000'),
    { implied: '26000.00' },
    'equity: the rate it implies'
  );
  t.equal(
    readBack({ kind: 'dong' }, '1'),
    null,
    'no books figure: no read-back'
  );
  t.ok(isDoubtful('2620', ['26200', '25800']), 'a digit missing');
  t.ok(isDoubtful('262000', ['26200']), 'one too many');
  t.notOk(isDoubtful('26900', ['26200', '25800']), 'near the others');
  t.notOk(isDoubtful('2620', []), 'nothing to compare with');
  t.end();
});

test("Product/UX 19 S3-1: the two-ways question's decimal way out, typed back, reads one way, on both pages, in every language", (t) => {
  for (const [lang, typed] of [
    ['en', '25.380'],
    ['vi', '25,380'],
    ['pl', '25,380'],
  ] as const) {
    const r = typedRate(typed, lang);
    if (!('problem' in r) || r.problem !== 'twoWays') {
      t.fail(`${lang}: ${typed} should read two ways`);
      continue;
    }
    const words = (
      LANGUAGES.find((l) => l.code === lang)!.messages as Record<string, string>
    )['rates.r.twoWays'];
    const shown = formatNumber(r.decimal, lang);
    const suggested = words
      .replace(/\{decimal\}/g, shown)
      .split(shown)
      .at(-1)!;
    t.notOk(
      /^\S*0/.test(suggested),
      `${lang}: nothing added after the decimal: "${suggested}"`
    );
    const back = typedRate(shown, lang);
    t.ok(
      'rate' in back,
      `${lang}: "${shown}" reads as a rate: ${JSON.stringify(back)}`
    );
    t.equal((back as { rate: string }).rate, '25.38');
  }
  t.end();
});

test('issue 111 C3 (Product/UX 20 S3-2): the gap to last year’s end, and which way', (t) => {
  t.deepEqual(gapOf('125400000', '126000000'), { above: true, gap: '600000' });
  t.deepEqual(gapOf('3054000000', '3000000000'), {
    above: false,
    gap: '54000000',
  });
  t.deepEqual(gapOf('999999999999999', '1'), {
    above: false,
    gap: '999999999999998',
  });
  t.end();
});
