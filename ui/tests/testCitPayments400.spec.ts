/**
 * Issue 400: the CIT pages say why an entry on 3334 isn't counted, what came
 * back of a payment, and which payment a person should look at. In the three
 * languages, on made-up data.
 */
import path from 'path';
import test from 'tape';
import { CIT_RETURN_PAYABLE } from '../gallery/sample/citReturn';
import { CIT_USD_LEDGER, CIT_USD_QUARTERS } from '../gallery/sample/citVnd';
import { CIT_2026_SHORT } from '../gallery/sample/pitReturn';
import { citRowNotes, paymentIssueWords } from '../src/lib/citQuarters';
import { citFctShown } from '../src/lib/fctChoices';
import { translate } from '../src/lib/i18n';
import type { Lang } from '../src/lib/i18n';
import type { TaxLedgerRow } from '../src/lib/pitReturn';
import { allNodes, mountPage, textOf } from './sfc';

type Vars = Record<string, string | number>;
const LANGS: Lang[] = ['en', 'vi', 'pl'];
const tOf = (lang: Lang) => (key: string, vars?: Vars) =>
  translate(lang, key, vars);
const same = (v: string) => v;
const REASONS = [
  'opening',
  'reduced',
  'contractors',
  'notFromBank',
  'moneyIn',
  'against',
  'nothingToTakeBack',
  'notSetAside',
];
const row = (more: Partial<TaxLedgerRow> = {}): TaxLedgerRow => ({
  schemaName: 'JournalEntry',
  name: 'JV-SAMPLE-4001',
  date: '2026-10-15',
  amount: '5000000.00',
  side: 'debit',
  ...more,
});
const mount = async (name: string, props: Record<string, unknown>) => {
  const page = await mountPage(
    path.resolve(__dirname, `../src/components/${name}.vue`),
    { props }
  );
  const words = textOf(page.root).replace(/\s+/g, ' ');
  page.unmount();
  return words;
};

test('issue 400: a reason in words for each entry that isn’t counted', (t) => {
  for (const lang of LANGS) {
    const said = REASONS.map((reason) =>
      citRowNotes(
        row({ reason, accounts: ['711 - Thu nhập khác', '3388 - Phải trả'] }),
        tOf(lang),
        same,
        same
      ).join()
    );
    t.notOk(
      said.some((w) => !w || /\{|citQuarters\./.test(w)),
      `${lang}: words for all`
    );
    t.equal(new Set(said).size, REASONS.length, 'and each its own');
    t.ok(said[5].includes('711, 3388'), 'the accounts by number');
    t.ok(
      said[2].includes(translate(lang, 'fct.payments.title')),
      'the section where the owner answers, by its title'
    );
  }
  t.deepEqual(citRowNotes(row(), tOf('en'), same, same), [], 'nothing to say');
  t.end();
});

test('issue 400: a payment to look at', (t) => {
  for (const lang of LANGS) {
    const check = paymentIssueWords(
      {
        code: 'CIT_PAYMENT_CHECK',
        checks: [
          { name: 'JV-1', amount: '5.00', accounts: ['711 - Thu nhập khác'] },
          { name: 'JV-2', amount: '7.00', accounts: ['3388 - Phải trả'] },
        ],
      },
      tOf(lang),
      same
    );
    for (const w of ['JV-1', '5.00', '711', 'JV-2', '7.00', '3388'])
      t.ok(check?.includes(w), `${lang}: ${w}`);
    const shared = paymentIssueWords(
      {
        code: 'CIT_PAYMENT_SHARED',
        shared: [{ name: 'JV-1' }, { name: 'JV-2' }],
      },
      tOf(lang),
      same
    );
    t.ok(shared?.includes('JV-1, JV-2'));
    t.notOk(/\{/.test(`${String(check)}${String(shared)}`), 'no gap left');
  }
  t.equal(
    paymentIssueWords({ code: 'LEDGER_DIFFERS' }, tOf('en'), same),
    null,
    'another issue has its own words'
  );
  t.end();
});

test('issue 400: the pages show it, on books in đồng and in dollars', async (t) => {
  const differences = [
    row({ reason: 'against', accounts: ['711 - Thu nhập khác'], part: true }),
  ];
  const takenBack = [
    { name: 'JV-SAMPLE-4003', date: '2026-10-20', amount: '1000000.00' },
  ];
  const issues = [
    { code: 'LEDGER_DIFFERS', message: 'x' },
    {
      code: 'CIT_PAYMENT_CHECK',
      message: 'x',
      checks: [
        {
          name: 'JV-SAMPLE-4002',
          amount: '2000000.00',
          accounts: ['3388 - Phải trả'],
        },
      ],
    },
  ];
  const ledgerOf = (ledger: { payments: TaxLedgerRow[] }) => ({
    ...ledger,
    ties: false,
    differences,
    payments: ledger.payments.map((p, i) => (i ? p : { ...p, takenBack })),
  });
  for (const [name, words] of [
    [
      'quarters, books in đồng',
      await mount('CitQuartersSheet', {
        cit: {
          ...CIT_2026_SHORT,
          ledger: ledgerOf(CIT_2026_SHORT.ledger),
          issues,
        },
        asOf: '2026-10-31',
      }),
    ],
    [
      'quarters, books in dollars',
      await mount('CitQuartersSheet', {
        cit: { ...CIT_USD_QUARTERS, ledger: ledgerOf(CIT_USD_LEDGER), issues },
        asOf: '2026-10-31',
      }),
    ],
    [
      'the return',
      await mount('CitReturnSheet', {
        ret: {
          ...CIT_RETURN_PAYABLE,
          ledger: ledgerOf(CIT_USD_LEDGER),
          issues,
        },
      }),
    ],
  ]) {
    t.ok(words.includes('stands against 711, not money'), `${name}: why`);
    t.ok(
      /1,000,000\S*( \w+)? came back on .*\(JV-SAMPLE-4003\)/.test(words),
      'what came back'
    );
    t.ok(
      /JV-SAMPLE-4002 is counted as a payment of tax, but .*3388/.test(words),
      'the one to look at'
    );
    t.ok(words.includes('or only in part'), 'and that some count in part');
  }
});

test('issue 400: what came back of an earlier year', async (t) => {
  const back = (name: string, amount: string) => ({
    name,
    date: '2026-01-05',
    amount,
  });
  const quarters = await mount('CitQuartersSheet', {
    cit: {
      ...CIT_2026_SHORT,
      openingOwed: {
        ...CIT_2026_SHORT.openingOwed,
        takenBack: [back('JV-SAMPLE-4005', '1000000.00')],
        reopened: [back('JV-SAMPLE-4006', '3000000.00')],
        unpaid: '2000000.00',
      },
    },
    asOf: '2026-10-31',
  });
  t.ok(
    /1,000,000\S*( \w+)? came back on .*\(JV-SAMPLE-4005\)/.test(quarters),
    'of what was overpaid'
  );
  t.ok(
    /3,000,000\S*( \w+)? of an earlier year’s tax is owed again: .*\(JV-SAMPLE-4006\)/.test(
      quarters
    ),
    'tax that is owed again'
  );
  t.ok(/pay for earlier years: 2,000,000/.test(quarters), 'what is left of it');
  const ret = await mount('CitReturnSheet', {
    ret: {
      ...CIT_RETURN_PAYABLE,
      indicators: CIT_RETURN_PAYABLE.indicators.map((i) =>
        i.id === 'G1'
          ? { ...i, takenBack: [back('JV-SAMPLE-4005', '1000000.00')] }
          : i
      ),
      issues: [
        {
          code: 'CIT_BACK_AFTER_FILING_DEADLINE',
          message: 'x',
          entries: ['JV-SAMPLE-4007'],
        },
      ],
    },
  });
  t.ok(
    /came back on .*\(JV-SAMPLE-4005\)/.test(ret) &&
      /the last day to file, so \[G1\] and \[G2\] still count it \(if the tax never reached the tax office, .*\):.*JV-SAMPLE-4007/.test(
        ret
      ),
    'beside G1, and what came back too late for it'
  );
});

test('issue 400: the owner’s question shows when an entry waits for it', (t) => {
  t.deepEqual(
    [
      citFctShown(0, undefined, [row({ reason: 'contractors' })]),
      citFctShown(0, undefined, [row({ reason: 'opening' })]),
      citFctShown(0, undefined),
    ],
    [true, false, false]
  );
  t.end();
});

/** What a click or an address leads to, by the words of each link. */
const linksOf = async (name: string, props: Record<string, unknown>) => {
  const page = await mountPage(
    path.resolve(__dirname, `../src/components/${name}.vue`),
    { props }
  );
  const links = allNodes(page.root)
    .filter((n) => n.tag === 'a')
    .map((n) => [textOf(n).trim(), String(n.props.href)] as const);
  page.unmount();
  return links;
};

test('issue 400: from the ledger check to the entry and to the choice', async (t) => {
  const takenBack = [
    { name: 'JV-SAMPLE-4003', date: '2026-10-20', amount: '1000000.00' },
  ];
  const ledgerOf = (ledger: { payments: TaxLedgerRow[] }) => ({
    ...ledger,
    differences: [
      row({ reason: 'contractors' }),
      row({ name: 'JV-SAMPLE-4004', reason: 'opening' }),
    ],
    payments: ledger.payments.map((p, i) => (i ? p : { ...p, takenBack })),
  });
  const vnd = { ...CIT_2026_SHORT, ledger: ledgerOf(CIT_2026_SHORT.ledger) };
  const usd = { ...CIT_USD_QUARTERS, ledger: ledgerOf(CIT_USD_LEDGER) };
  const ret = { ...CIT_RETURN_PAYABLE, ledger: ledgerOf(CIT_USD_LEDGER) };
  const [here, there] = ['fct.choosePayments', 'fct.choosePaymentsThere'].map(
    (k) => translate('en', k)
  );
  for (const [name, links, choice] of [
    [
      'quarters, books in đồng',
      await linksOf('CitQuartersSheet', { cit: vnd, fctSection: true }),
      [[here, '#fct-payments']],
    ],
    [
      'quarters, books in dollars',
      await linksOf('CitQuartersSheet', { cit: usd, fctSection: true }),
      [[here, '#fct-payments']],
    ],
    [
      'quarters, where the section isn’t shown',
      await linksOf('CitQuartersSheet', { cit: vnd }),
      [],
    ],
    [
      'the return',
      await linksOf('CitReturnSheet', { ret }),
      [[there, `/cit-quarters?year=${ret.year}#fct-payments`]],
    ],
  ] as const) {
    t.ok(
      links.some(
        ([w, to]) =>
          w === 'JV-SAMPLE-4003' && to.endsWith('JournalEntry/JV-SAMPLE-4003')
      ),
      `${name}: the entry that brought money back`
    );
    t.deepEqual(
      links.filter(([w]) => w === here || w === there),
      choice,
      `${name}: the choice, once`
    );
  }
});

test('issue 400: on a phone each amount stands under its own name', async (t) => {
  for (const [name, table, props] of [
    [
      'CitQuartersSheet',
      'cit-quarters-table',
      { cit: CIT_2026_SHORT, asOf: '2026-10-31' },
    ],
    ['CitReturnSheet', 'cit-return-lines', { ret: CIT_RETURN_PAYABLE }],
  ] as const) {
    const page = await mountPage(
      path.resolve(__dirname, `../src/components/${name}.vue`),
      { props }
    );
    const at = page.one(table)!;
    const cells = (tag: string, from = at) =>
      allNodes(from).filter((n) => n.tag === tag);
    t.ok(/\btbl-cards-wide\b/.test(String(at.props.class)), `${name}: cards`);
    const heads = cells('th')
      .filter((n) => n.props.scope === 'col')
      .map((n) => [textOf(n).trim(), /num/.test(String(n.props.class))]);
    const amounts = heads.filter(([, num]) => num).map(([w]) => w);
    const rows = cells('tr').slice(1);
    t.ok(rows.length > 3, 'its rows');
    t.deepEqual(
      rows.filter(
        (r) =>
          String(
            cells('td', r)
              .filter((n) => /num/.test(String(n.props.class)))
              .map((n) => n.props['data-label'])
          ) !== String(amounts)
      ).length,
      0,
      `${amounts.join(', ')}: on every row`
    );
    t.ok(
      [at, ...cells('tr'), ...cells('td'), ...cells('th')].every(
        (n) => n.props.role
      ),
      'still a table to a screen reader'
    );
    page.unmount();
  }
});

test('issue 400: the link on an entry asks the page for the choice', async (t) => {
  const entry = row({ side: 'debit', reason: 'contractors' });
  for (const [books, cit] of [
    ['đồng', CIT_2026_SHORT],
    ['dollars', { ...CIT_USD_QUARTERS, ledger: CIT_USD_LEDGER }],
  ] as [string, typeof CIT_2026_SHORT][]) {
    let asked = 0;
    const page = await mountPage(
      path.resolve(__dirname, '../src/components/CitQuartersSheet.vue'),
      {
        props: {
          cit: { ...cit, ledger: { ...cit.ledger, differences: [entry] } },
          fctSection: true,
          onChoosePayments: () => asked++,
        },
      }
    );
    const links = allNodes(page.root).filter(
      (n) => n.props['data-test'] === 'cit-row-choose'
    );
    t.equal(links.length, 1, `books in ${books}: one link`);
    for (const link of links) {
      const click = [link.props.onClick].flat()[0] as (e: unknown) => void;
      click({ type: 'click', preventDefault: () => undefined });
    }
    t.equal(asked, 1, 'a click asks once');
    page.unmount();
  }
});
