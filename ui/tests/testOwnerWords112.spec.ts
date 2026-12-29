/**
 * Task vn12 piece 7, step 3 (issues 112, 116): the pages the owner of a
 * household business, a rental or a micro-enterprise keeps are in plain
 * words: no account number, no debit or credit, no trial balance. Every
 * other company, and a viewer, reads the accountant's words as before, and
 * the figures are the same. Rendered (#58 style), synthetic data only.
 */
import path from 'path';
import test from 'tape';
import { LANGUAGES } from '../src/locales';
import {
  VAT_RETURN_CHANGED,
  VAT_RETURN_OCTOBER,
} from '../gallery/sample/vatReturn';
import { allNodes, mountPage, settle, textOf } from './sfc';
import type { TestNode } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const flat = (n: TestNode | null | undefined) =>
  n ? textOf(n).replace(/\s+/g, ' ').trim() : '';
const OWNERS = ['household', 'landlord', 'micro'];

async function as(type: string, who: { role?: string; lang?: string } = {}) {
  const ses = await import('../src/lib/session');
  ses.signIn('approver-sample', 'Sample Owner');
  ses.session.lang = (who.lang ?? 'en') as never;
  ses.session.role = (who.role ?? 'approver') as never;
  ses.session.companyView = {
    companyName: 'Sample (sample)',
    currency: 'VND',
    country: 'Vietnam',
    organizationType: type,
  } as never;
}
const mocks = (answer: Any) => ({
  'lib/useApi': {
    api: {
      view: async () => answer,
      periodLock: async () => ({
        periodLock: { lockDate: null, lastChange: null, history: [] },
      }),
    },
    token: () => 'synthetic',
    handleError: (e: unknown) => String(e),
  },
});
const account = (name: string, balance: string) => ({
  account: name,
  currency: 'VND',
  foreign: false,
  ledgerBalance: balance,
  baseLedgerBalance: balance,
  latestStatement: null,
  unreconciledLines: 0,
});
async function bank(...accounts: Any[]) {
  const p = await mountPage(path.join(src, 'components/BankAccounts.vue'), {
    props: { accounts },
  });
  const text = flat(p.root);
  p.unmount();
  return text;
}
const close = (balanced: boolean) => ({
  periodClose: {
    fromDate: '2027-01-01',
    toDate: '2027-01-31',
    currency: 'VND',
    ready: balanced,
    drafts: { count: 0, documents: [] },
    openApprovals: { count: 0, approvals: [], batches: [] },
    unreconciledBankLines: { count: 0, lines: [] },
    trialBalance: {
      balanced,
      totals: {
        openingDebit: '180000000',
        debit: '200000000',
        closingDebit: '270000000',
      },
    },
    lock: { lockDate: null, lastChange: null, periodLocked: false },
    yearEnd: null,
  },
});
async function monthEnd(balanced: boolean) {
  const p = await mountPage(path.join(src, 'pages/MonthEnd.vue'), {
    route: '/month-end?from=2027-01-01&to=2027-01-31',
    mocks: mocks(close(balanced)),
  });
  await settle(8);
  const out = {
    text: flat(p.root),
    link: allNodes(p.root).some(
      (n) => n.tag === 'a' && String(n.props.href).startsWith('/tb')
    ),
    split: p.byTest('check-tb-split').length,
  };
  p.unmount();
  return out;
}

test('vn12 piece 7: the bank, for an owner: names without numbers, no Dr or Cr, a minus when overdrawn', async (t) => {
  const two = [
    account('1121 - Tiền Việt Nam', '130000000'),
    account('1122 - Ngoại tệ', '-5000000'),
  ];
  for (const type of OWNERS) {
    await as(type);
    const text = await bank(...two);
    t.ok(/In your books/.test(text), `${type}: in your books`);
    t.notOk(/112[12]|\bDr\b|\bCr\b|[Ll]edger/.test(text), `${type}: ${text}`);
    t.ok(/130,000,000/.test(text) && /[-−]5,000,000/.test(text), type);
  }
  for (const [type, role] of [
    ['tt133', 'approver'],
    ['household', 'viewer'],
  ]) {
    await as(type, { role });
    const text = await bank(...two);
    t.ok(
      /1121 - Tiền Việt Nam/.test(text) &&
        /130,000,000(\.00)? Dr/.test(text) &&
        /5,000,000(\.00)? Cr/.test(text) &&
        /Ledger balance/.test(text),
      `${type} ${role}: the accountant's words`
    );
  }
  await as('micro');
  const same = await bank(
    account('1121-01 - Vietcombank', '1'),
    account('1121-02 - Vietcombank', '2')
  );
  t.ok(
    /1121-01 - Vietcombank/.test(same) && /1121-02 - Vietcombank/.test(same),
    'two with one name keep their numbers'
  );
  t.end();
});

test('vn12 piece 7: month end, for an owner: the books add up, and the trial balance only when they don’t', async (t) => {
  for (const type of OWNERS) {
    await as(type);
    const ok = await monthEnd(true);
    t.ok(/The books add up\./.test(ok.text), `${type}: the books add up`);
    t.deepEqual(
      [/trial balance|[Dd]ebit/.test(ok.text), ok.link, ok.split],
      [false, false, 0],
      `${type}: no trial balance`
    );
    const bad = await monthEnd(false);
    t.deepEqual(
      [/The books don’t add up\./.test(bad.text), bad.link, bad.split],
      [true, true, 0],
      `${type}: they don't: said, with the way to it`
    );
  }
  await as('tt133');
  const full = await monthEnd(true);
  t.deepEqual(
    [/The trial balance balances\./.test(full.text), full.link, full.split],
    [true, true, 1],
    'any other company as before'
  );
  t.end();
});

test('vn12 piece 7: tax templates and the VAT return: the numbers are the accountant’s', async (t) => {
  const taxes = async () => {
    const p = await mountPage(path.join(src, 'pages/TaxTemplates.vue'), {
      route: '/tax-templates',
      mocks: mocks({
        taxTemplates: {
          templates: [
            {
              name: 'VAT 10%',
              totalRate: 10,
              details: [{ account: '33311 - Thuế GTGT đầu ra', rate: 10 }],
              usedBy: [],
              documentCount: 0,
              lineCount: 0,
              defaultFor: [],
              frozen: false,
              frozenBy: null,
              reserved: false,
            },
          ],
        },
      }),
    });
    await settle(6);
    const text = flat(p.root);
    p.unmount();
    return text;
  };
  const vat = async (ties: boolean) => {
    const p = await mountPage(path.join(src, 'components/VatReturnSheet.vue'), {
      props: {
        ret: {
          ...VAT_RETURN_OCTOBER,
          ledger: { ...VAT_RETURN_OCTOBER.ledger, ties },
        },
      },
    });
    const n = p.one('vat-return-accountant');
    const out = [n?.tag, n?.props.open ?? null, !!p.one('vat-return-tie')];
    p.unmount();
    return out;
  };
  await as('micro');
  const owner = await taxes();
  t.ok(/Thuế GTGT đầu ra/.test(owner) && !/33311/.test(owner), owner);
  t.deepEqual(await vat(true), ['details', null, true], 'folded when it ties');
  t.deepEqual(
    await vat(false),
    ['details', true, true],
    'open when it differs'
  );
  await as('tt133');
  t.ok(/33311 - Thuế GTGT đầu ra/.test(await taxes()), 'others: the account');
  t.deepEqual(await vat(true), ['div', null, true], 'others: no fold');
  t.end();
});

test('issue 261: the VAT return says what an invoice’s tax does to its lines, and links it', async (t) => {
  const show = async (issue: Record<string, unknown>) => {
    const p = await mountPage(path.join(src, 'components/VatReturnSheet.vue'), {
      props: { ret: { ...VAT_RETURN_OCTOBER, issues: [issue] } },
    });
    const at = p.one('vat-return-issues');
    const links = allNodes(at!)
      .filter((n) => n.tag === 'a')
      .map((n) => String(n.props.href));
    const text = flat(at);
    p.unmount();
    return { text, links };
  };
  const issue = {
    documents: ['X-1001', 'X-1002'],
    account: '33311 - Thuế GTGT đầu ra',
    net: '1000000',
    vat: '100000',
    charge: '100000',
    through: '2026-12-31',
    message: 'from the server',
  };
  for (const type of ['micro', 'tt133']) {
    await as(type);
    for (const code of [
      'BILLS_ON_SALES_VAT',
      'BILLS_VAT_HELD',
      'BILLS_VAT_MOVED_WRONG',
      'BILLS_OWE_VAT',
      'BILLS_ON_UNKNOWN_ACCOUNT',
      'BILLS_OWE_UNKNOWN_VAT',
      'CONTRACTOR_BILL_VAT',
      'CONTRACTOR_VAT_INVOICE',
      'CONTRACTOR_OWN_VAT',
      'CONTRACTOR_NOT_NAMED',
      'SALES_ON_PURCHASE_VAT',
      'SALES_ON_PURCHASE_VAT_COUNTED',
      'SALES_ON_OWN_TEMPLATE',
      'SALES_ON_OWN_CUT_TEMPLATE',
      'SALES_ON_UNKNOWN_TEMPLATE',
      'SALES_ON_UNKNOWN_ACCOUNT',
      'SALES_WITH_CHARGE',
      'SALES_BESIDE_HELD_VAT',
    ])
      for (const notes of [undefined, true]) {
        // A debit note takes held VAT off by itself: nothing to say.
        if (notes && code.startsWith('BILLS_VAT_')) continue;
        // Alone, a contractor's debit note is a CONTRACTOR_BILL_VAT.
        if (notes && code === 'CONTRACTOR_VAT_INVOICE') continue;
        // Only bills are named there.
        if (notes && code === 'CONTRACTOR_NOT_NAMED') continue;
        const { text, links } = await show({ ...issue, code, notes });
        const what = `${type} ${code}${notes ? ', notes' : ''}`;
        t.ok(
          /100[.,]000/.test(text) &&
            !/from the server|vatReturn|[{}]/.test(text),
          `${what}: ${text}`
        );
        if (type === 'micro') t.notOk(/33311/.test(text), 'no number');
        t.deepEqual(
          links.map((l) => /(Sales|Purchase)Invoice\/(.*)$/.exec(l)?.slice(1)),
          issue.documents.map((d) => [
            /^(BILLS|CONTRACTOR)/.test(code) ? 'Purchase' : 'Sales',
            d,
          ]),
          'each document is linked'
        );
      }
  }
  // Issue 299: what of it is on an account for VAT.
  for (const notes of [undefined, true]) {
    const { text } = await show({
      ...{ ...issue, code: 'SALES_ON_UNKNOWN_ACCOUNT', notes },
      ...{ account: 'Old, 33311', known: '70000', vatAccount: '33311' },
      through: undefined,
    });
    t.match(
      text,
      /of tax or charge\. Of that, 70[.,]000.* is on 33311, an account for VAT\. Ask/,
      text
    );
    const { text: ended } = await show({
      ...{ ...issue, code: 'SALES_ON_UNKNOWN_ACCOUNT', notes },
      ...{ account: 'Old, 33311', known: '70000', vatAccount: '33311' },
      through: '2026-12-31',
    });
    t.match(
      ended,
      notes
        ? /for VAT\. These credit notes also have the company’s own 8% VAT and are dated after [^,{]*, the last day of that rate\. For a sale made while 8% applied, 8% is right\. Ask/
        : /for VAT\. These sales also have the company’s own 8% VAT and are dated after [^,{]*, the last day of that rate\. If the goods .* owes the difference\. Ask/,
      ended
    );
  }
  // Issue 381: each bill with its own amounts.
  {
    const { text, links } = await show({
      code: 'BILLS_CAR_LIMIT',
      documents: ['X-1', 'X-2'],
      bills: [
        { invoice: 'X-1', net: '2000000000', vat: '40000000' },
        { invoice: 'X-2', net: '3400000000', vat: '180000000' },
      ],
      message: 'from the server',
    });
    t.match(
      text,
      /X-1: 2[.,]000[.,]000[.,]000.* 40[.,]000[.,]000 of its VAT/,
      text
    );
    t.match(text, /X-2: 3[.,]400[.,]000[.,]000.* 180[.,]000[.,]000 of its VAT/);
    t.notOk(/from the server|vatReturn|[{}]/.test(text), 'in its own words');
    t.equal(links.length, 2, 'both bills are linked');
    t.ok(links.every((l) => /PurchaseInvoice\/X-/.test(l)));
  }
  // Issue 298: [22]'s note names no document, and the lines before and now.
  for (const [more, said] of [
    [{ code: 'CONTRACTOR_VAT_IN_22' }, /\[43\]/],
    [
      {
        code: 'CONTRACTOR_TAX_WAS_IN_22',
        before: '1030000',
        now: '710000',
        higher: true,
      },
      /1[.,]030[.,]000 in \[22\]; it is 710[.,]000 now.*with the higher figure/,
    ],
    [
      {
        code: 'CONTRACTOR_TAX_WAS_IN_22',
        before: '910000',
        now: '750000',
        higher: true,
        reasons: [
          { why: 'unpaid', amount: '100000' },
          { why: 'notBooked', amount: '101000' },
          { why: 'paid', amount: '102000' },
          { why: 'notDeducted', amount: '300000' },
          { why: 'refund', amount: '60000' },
        ],
      },
      /910[.,]000 in \[22\]; it is 750[.,]000 now\. They took off 100[.,]000 .* left out 101[.,]000 .* counted 102[.,]000 .* kept 300[.,]000 .* 60[.,]000 of a refund.*\[43\]/,
    ],
    [
      {
        code: 'CONTRACTOR_BILL_VAT',
        earlier: { lines: [{ id: '24', before: '300000', now: '200000' }] },
      },
      // The sentence about earlier versions, then the lines in a table.
      /Earlier versions of Pacioli[^{]*\[24\]\s*300[.,]000\s*200[.,]000/,
    ],
    [
      { code: 'UNPAID_VAT_IN_22', amount: '800000' },
      /^To look atBefore you file, ask your accountant.*too low by up to 800[.,]000.*\[43\].*still have to pay/,
    ],
    // Issue 435.
    [
      {
        code: 'UNPAID_VAT_NOT_IN_22',
        amount: '500000',
        before: '400000',
        now: '900000',
      },
      /\[22\] is 900[.,]000.*earlier period, 500[.,]000.*showed 400[.,]000.*show it to your accountant.*into \[38\] of the return for the period in which you find it, and only there: don’t raise \[22\] as well.*payment is missing/,
    ],
    // Recorded as filed with the lower one: its figures, and no "if".
    [
      {
        code: 'UNPAID_VAT_NOT_IN_22',
        amount: '500000',
        before: '400000',
        now: '900000',
        recorded: {
          as: 'before',
          filed: { 40: '0', 43: '350000' },
          now: { 40: '0', 43: '850000' },
        },
      },
      /showed 400[.,]000\. You recorded this return as filed, with 0 in \[40\] and 350[.,]000 in \[43\]\. Pacioli has 0 and 850[.,]000 now\. Show it to your accountant(?!.*If you filed a return).*into \[38\] of the return/,
    ],
    [
      {
        code: 'FILED_WITH_OLDER_22',
        period: '2026-12',
        before: '400000',
        now: '900000',
        reasons: [{ why: 'unpaidOwn', amount: '500000' }],
      },
      /begins with the return for December 2026\..*900[.,]000 now\. They took off 500[.,]000 of VAT of an earlier period.*Open that return first/,
    ],
    [
      {
        code: 'UNPAID_VAT_IN_22',
        amount: '500000',
        period: '2026-12',
        by: '500000',
        now: '900000',
      },
      /can be too low.*for December 2026 too low by 500[.,]000.*Record the return.*That is 900[.,]000 only if/,
    ],
    [
      { code: 'FCT_VAT_NOT_ON_1331', inReturn: '1000000', on1331: '400000' },
      /only 400[.,]000 VND.*is missing/,
    ],
    [
      { code: 'FCT_VAT_NOT_ON_1331', inReturn: '1000000', on1331: '2000000' },
      /there is 2[.,]000[.,]000 VND.*booked twice/,
    ],
    [
      {
        code: 'FCT_VAT_NOT_ON_1331',
        inReturn: '1000000',
        on1331: '0',
        against33311: ['JV-1003'],
        notCounted: ['JV-1004'],
      },
      /^To look atJV-1003 puts .* against 33311.*cancel this entry before anyone books another\. .*only 0 VND.*JV-1003 *JV-1004$/,
    ],
    [
      {
        code: 'FCT_VAT_NOT_ON_1331',
        inReturn: '1000000',
        on1331: '1000000.00',
        against33311: ['JV-1003'],
      },
      /^To look atJV-1003 puts .*before anyone books another\.(?!.*VND) *JV-1003$/,
    ],
    [
      {
        code: 'FCT_VAT_NOT_ON_1331',
        inReturn: '1000000',
        on1331: '0',
        maybe: [{ entry: 'JV-1021', amount: '1000000' }],
      },
      /only 0 VND.*JV-1021 put 1[.,]000[.,]000 VND on 1331.*It may be this VAT(?!.*Not all).*JV-1021$/,
    ],
    [
      {
        code: 'FCT_VAT_NOT_ON_1331',
        inReturn: '1000000',
        on1331: '1000000',
        entries: ['JV-1022'],
        maybe: [{ entry: 'JV-1021', amount: '1000000', twice: true }],
      },
      /^To look atContractor VAT in \[24\] is booked in full\. JV-1021 also put 1[.,]000[.,]000 VND.*same VAT again.*JV-1022 *JV-1021$/,
    ],
    [
      {
        code: 'FCT_VAT_NOT_ON_1331',
        inReturn: '1000000',
        on1331: '0',
        maybe: [
          { entry: 'JV-1021', amount: '1000000' },
          { entry: 'JV-1023', amount: '1000000', linked: true },
        ],
      },
      /JV-1021 put .* without naming a contractor\..*JV-1023 put .*on 1331, linked to something else\..*Not all of these can be it\. *JV-1021 *JV-1023$/,
    ],
    [
      {
        code: 'FCT_VAT_NOT_ON_1331',
        inReturn: '1000000',
        on1331: '1000000',
        maybe: [
          { entry: 'JV-1021', amount: '1000000', twice: true, linked: true },
        ],
      },
      /booked in full\. JV-1021 also put .*linked to something else.*same VAT again(?!.*Not all)/,
    ],
    // Issue 391: [22] from the books.
    [
      { code: 'VAT_REFUND_NOT_BOOKED', amount: '300000000' },
      /is 300[.,]000[.,]000.*ask for a VAT refund.*\[43\]/,
    ],
    [
      { code: 'VAT_ON_1331_WAS_IN_22', before: '510000', now: '1310000' },
      /510[.,]000 in \[22\]; it is 1[.,]310[.,]000 now.*with the lower figure/,
    ],
    [
      {
        code: 'VAT_ON_1331_WAS_IN_22',
        before: '1510000',
        now: '1310000',
        higher: true,
      },
      /1[.,]510[.,]000 in \[22\]; it is 1[.,]310[.,]000 now.*higher figure/,
    ],
    [
      {
        code: 'FILED_WITH_OLDER_22',
        period: '2026-11',
        before: '4100000',
        now: '1100000',
        reasons: [{ why: 'twice', amount: '3000000' }],
      },
      /begins with the return for November 2026\. It was filed with 4[.,]100[.,]000.*1[.,]100[.,]000 now\. They counted 3[.,]000[.,]000.*Open that return first/,
    ],
    // Recorded as filed: its figures, and nothing is asked about them.
    [
      {
        code: 'VAT_ON_1331_WAS_IN_22',
        before: '1510000',
        now: '1310000',
        higher: true,
        reasons: [{ why: 'twice', amount: '200000' }],
        recorded: {
          as: 'before',
          filed: { 40: '0', 43: '1210000' },
          now: { 40: '0', 43: '1010000' },
        },
      },
      /200[.,]000.*You recorded this return as filed, with 0 in \[40\] and 1[.,]210[.,]000 in \[43\]\. Pacioli has 0 and 1[.,]010[.,]000 now(?!.*(higher figure|If you haven))/,
    ],
    [
      {
        code: 'CONTRACTOR_VAT_ADDED_TO_22',
        amount: '1000000',
        contractors: [
          { party: 'X', amount: '800000', months: ['2026-12', '2027-01'] },
          { party: 'Y', amount: '200000', months: ['2027-01'] },
        ],
      },
      /adds it to \[22\].*X: 800[.,]000.*, withheld in December 2026, January 2027\. Y: 200[.,]000.*, withheld in January 2027\./,
    ],
    [
      {
        code: 'CONTRACTOR_VAT_NOT_IN_22',
        amount: '40000',
        from: '2026-07-01',
        contractors: [{ party: 'X', amount: '40000', months: ['2026-06'] }],
      },
      /40[.,]000.* before 2026-07-01 .*is without it.*X: 40[.,]000.* June 2026/,
    ],
    [
      {
        code: 'CONTRACTOR_VAT_NOT_IN_22',
        amount: '40000',
        from: '2026-09-01',
        afterMethod: true,
        contractors: [{ party: 'X', amount: '40000', months: ['2026-07'] }],
      },
      /^(?!.*\[43\]).*before 2026-09-01, when you changed.*belongs in cost/,
    ],
    ...(
      [
        [
          { ownRefund: '60000' },
          /\[42\], so \[22\] keeps it/,
          /takes|enter it/,
        ],
        [
          { takenOff22: '60000', asks42: true },
          /takes 60[.,]000.* off \[22\]\. If this return itself asks/,
          /keeps it|more than/,
        ],
        [
          { takenOff22: '20000', ownRefund: '40000' },
          /40[.,]000.* keeps it.*takes 20[.,]000/,
          /If this return itself|more than/,
        ],
        [
          { beyond22: '50000' },
          /50[.,]000.* is more than \[22\] has/,
          /keeps it|takes/,
        ],
      ] as [object, RegExp, RegExp][]
    ).map(([more, said, not]) => [
      { code: 'VAT_OFF_1331_IN_PERIOD', amount: '60000', ...more },
      new RegExp(`^(?!.*(${not.source})).*${said.source}`),
    ]),
    ...(
      [
        ['own', false, 'took', 'low'],
        ['contractors', false, 'took', 'high'],
        ['own', true, 'put', 'high'],
        ['contractors', true, 'put', 'low'],
      ] as const
    ).map(([countedAs, on, did, too]) => [
      {
        code: 'CONTRACTOR_VAT_ENTRY_UNNAMED',
        amount: '50000',
        countedAs,
        ...(on ? { on } : {}),
      },
      new RegExp(`${did} 50[.,]000.* 1331 .* is too ${too} by it`),
    ]),
    // Issue 402: another entry can have it already.
    [
      {
        code: 'CONTRACTOR_VAT_ENTRY_UNNAMED',
        amount: '50000',
        countedAs: 'contractors',
        on: true,
        twice: true,
      },
      /put 50[.,]000.* on 1331 .*booked twice.*accountant before you cancel/,
    ],
  ] as [object, RegExp][]) {
    const { text } = await show({
      ...issue,
      ...more,
      ...('earlier' in more ? {} : { documents: undefined }),
    });
    t.ok(said.test(text) && !/from the server|vatReturn|[{}]/.test(text), text);
  }
  // Issue 390: entries, not bills.
  const { text, links } = await show({
    code: 'CONTRACTOR_TAX_PAYMENT_UNNAMED',
    entries: ['JV-1', 'JV-2'],
    amount: '320000',
    message: 'from the server',
  });
  t.ok(
    /counts 320[.,]000 of it.*up to 320[.,]000/.test(text) &&
      !/from the server|vatReturn|[{}]/.test(text),
    text
  );
  t.deepEqual(
    links.map((l) => /JournalEntry\/(.*)$/.exec(l)?.[1]),
    ['JV-1', 'JV-2'],
    'each entry is linked'
  );
  // Issue 291: what changed since an earlier version.
  for (const type of ['micro', 'tt133']) {
    await as(type);
    const p = await mountPage(path.join(src, 'components/VatReturnSheet.vue'), {
      props: { ret: VAT_RETURN_CHANGED },
    });
    const why = p.text('vat-return-changes-why');
    t.equal(/1332/.test(why), type !== 'micro', `${type}: ${why}`);
    p.unmount();
  }
  const sale = { ...issue, code: 'SALES_ON_PURCHASE_VAT' };
  const words = /made at the till can’t be cancelled.*return it at the till/;
  t.match((await show({ ...sale, till: true })).text, words, 'a till’s sale');
  t.doesNotMatch((await show(sale)).text, words, 'only for one');
  t.end();
});

test('vn12 piece 7: an owner’s VAT return prints with the accounts open, and closes after', async (t) => {
  const g = globalThis as Any;
  const was = g.window;
  const on = new Map<string, () => void>();
  g.window = {
    ...(was ?? {}),
    addEventListener: (k: string, f: () => void) => void on.set(k, f),
    removeEventListener: (k: string) => void on.delete(k),
  };
  try {
    for (const [type, ties, want] of [
      ['micro', true, [true, false]],
      ['micro', false, [true, true]],
      ['tt133', true, [undefined, undefined]],
    ] as const) {
      await as(type);
      const p = await mountPage(
        path.join(src, 'components/VatReturnSheet.vue'),
        {
          props: {
            ret: {
              ...VAT_RETURN_OCTOBER,
              ledger: { ...VAT_RETURN_OCTOBER.ledger, ties },
            },
          },
        }
      );
      const fold = p.one('vat-return-accountant') as Any;
      if (!ties) fold.open = true; // the browser's own, from the attribute
      on.get('beforeprint')!();
      const printed = fold.open;
      on.get('afterprint')!();
      t.deepEqual([printed, fold.open], want, `${type}, ties: ${ties}`);
      p.unmount();
      t.notOk(on.has('beforeprint'), 'nothing left listening');
    }
  } finally {
    if (was === undefined) delete g.window;
    else g.window = was;
  }
  t.end();
});

test('vn12 piece 7: Settings: the accounts and the chart under one fold', async (t) => {
  const { SETTINGS_VIEW } = await import('../gallery/sample/settingsView');
  const groups = async () => {
    const p = await mountPage(
      path.join(src, 'components/SettingsAgentGroups.vue'),
      { props: { view: SETTINGS_VIEW, chart: 'Sample chart' } }
    );
    const fold = p.one('settings-accountant');
    const out = [
      fold?.tag,
      flat(fold).startsWith('For your accountant'),
      /Sample chart/.test(flat(fold)),
      p.byTest('settings-accountant').length,
    ];
    p.unmount();
    return out;
  };
  for (const type of OWNERS) {
    await as(type);
    t.deepEqual(await groups(), ['details', true, true, 1], type);
  }
  await as('tt133');
  t.deepEqual(await groups(), ['div', false, false, 1], 'others: as before');
  t.end();
});

test('task vn12, follow-ups: a new journal entry is on the accountant’s page, not among an owner’s approvals', async (t) => {
  const { useLoad } = await import('../src/lib/useLoad');
  const links = async (file: string, route: string) => {
    const p = await mountPage(path.join(src, file), {
      route,
      mocks: {
        ...mocks({ approvals: [], items: [], counts: {} }),
        'lib/useLoad': { useLoad },
      },
    });
    await settle(6);
    const out = allNodes(p.root)
      .map((n) => String(n.props.href ?? ''))
      .filter((h) => h.includes('/new/'));
    p.unmount();
    return [...new Set(out)];
  };
  const JE = '/new/journal-entry';
  const INVOICES = ['/new/sales-invoice', '/new/purchase-invoice'];
  for (const type of OWNERS) {
    await as(type);
    t.deepEqual(
      await links('pages/ApprovalList.vue', '/'),
      INVOICES,
      `${type}, Approvals: the two invoices only`
    );
    t.deepEqual(
      await links('pages/Reports.vue', '/reports'),
      [JE],
      `${type}: the form is on the accountant’s page`
    );
  }
  await as('tt133');
  t.deepEqual(
    await links('pages/ApprovalList.vue', '/'),
    [JE, ...INVOICES],
    'others: as before'
  );
  t.deepEqual(await links('pages/Reports.vue', '/reports'), [], 'nor twice');
  t.end();
});

test('task vn12, follow-ups: a page opened from the accountant’s page goes back to it by that name', async (t) => {
  const { openedFrom } = await import('../src/lib/backLink');
  const router = {
    options: { history: { state: { back: '/reports' } } },
    resolve: () => ({
      name: 'reports',
      matched: [{}],
      params: {},
      fullPath: '/reports',
    }),
  } as Any;
  const label = () => openedFrom(router, '/new/journal-entry')?.label;
  await as('micro');
  t.equal(label(), 'For your accountant');
  await as('tt133');
  t.equal(label(), 'Reports');
  t.end();
});

test('task vn12, follow-ups: the VAT return’s note on imports: the accounts are in the fold', async (t) => {
  const vat = async () => {
    const p = await mountPage(path.join(src, 'components/VatReturnSheet.vue'), {
      props: { ret: VAT_RETURN_OCTOBER },
    });
    const out = [
      flat(p.one('vat-return-not-filled')),
      flat(p.one('vat-return-accountant')),
    ];
    p.unmount();
    return out;
  };
  for (const { code } of LANGUAGES) {
    await as('micro', { lang: code });
    const [note, fold] = await vat();
    t.ok(/\[23a\]/.test(note), `${code}: the note is there`);
    t.notOk(/33312|1331/.test(note), `${code}: without account numbers`);
    t.ok(
      /33312/.test(fold) && /1331/.test(fold),
      `${code}: they’re in the fold`
    );
  }
  await as('tt133');
  const [note, fold] = await vat();
  t.ok(/33312/.test(note) && !/33312/.test(fold), 'others: as before');
  t.end();
});

test('task vn12, follow-ups: a new invoice’s account by name for an owner; the account itself is sent', async (t) => {
  const A = '1311 - Phải thu của khách hàng';
  const B = '1312 - Phải thu khác';
  const C = '1319 - Phải thu khác';
  const page = async (type: string, typed: string) => {
    await as(type);
    const ses = await import('../src/lib/session');
    (ses.session.companyView as Any).accounts = [
      { name: '131 - Phải thu', accountType: 'Receivable', parentAccount: '' },
      ...[A, B, C].map((name) => ({
        name,
        accountType: 'Receivable',
        parentAccount: '131 - Phải thu',
      })),
      { name: '331 - Phải trả', accountType: 'Payable', parentAccount: '' },
    ];
    const sent: Any[] = [];
    const p = await mountPage(path.join(src, 'pages/NewInvoice.vue'), {
      route: '/new/sales-invoice',
      props: { side: 'sales' },
      mocks: {
        'lib/useApi': {
          api: {
            view: async () => ({}),
            createDraft: async (_t: string, _k: string, body: Any) => {
              sent.push(body);
              return { draft: { name: 'SINV-1001' } };
            },
          },
          token: () => 'synthetic',
          handleError: (e: unknown) => String(e),
        },
      },
    });
    await settle(4);
    const offered = allNodes(
      allNodes(p.root).find((n) => n.props.id === 'inv-accounts')!
    )
      .filter((n) => n.tag === 'option')
      .map((n) => n.props.value);
    const put = async (id: string, v: string) => {
      const n = allNodes(p.root).find((x) => x.props.id === id);
      if (!n) throw new Error(`no ${id}`);
      for (const f of [n.props.onInput].flat() as Any[])
        f?.({ target: { value: v } });
      await settle();
    };
    const ids = allNodes(p.root)
      .map((n) => String(n.props.id ?? ''))
      .filter((x) => /^inv-/.test(x));
    const of = (re: RegExp) => ids.find((x) => re.test(x))!;
    await put(of(/party$/), 'Khách mẫu');
    await put(of(/item/), 'Rau');
    await put(of(/rate/), '1000');
    await put('inv-account', typed);
    const form = allNodes(p.root).find((n) => n.tag === 'form');
    await (form!.props.onSubmit as Any)({ preventDefault() {} });
    await settle(6);
    p.unmount();
    return { offered, account: sent[0]?.receivableAccount };
  };
  for (const [typed, want] of [
    [' Phải thu của khách hàng ', A],
    [A, A],
    [C, C],
    ['Tên lạ', 'Tên lạ'],
    ['', undefined],
  ] as const)
    t.deepEqual(
      await page('micro', typed),
      { offered: ['Phải thu của khách hàng', B, C], account: want },
      `an owner, "${typed}": two with one name keep their numbers`
    );
  t.deepEqual(
    await page('tt133', A),
    { offered: [A, B, C], account: A },
    'others: with their numbers'
  );
  t.end();
});

test('vn12 piece 7: the plain words, in every language, name no ledger, trial balance or account', async (t) => {
  const { OWNER_WORDED, plain } = await import('../src/lib/ownerWords');
  const { routeTitleKey } = await import('../src/lib/nav');
  const banned =
    /ledger|trial balance|debit|credit|sổ cái|bảng cân đối|tài khoản|bút toán|księga główna|księgi głównej|zestawienie obrotów|\bkonto|koncie/i;
  for (const { code, messages } of LANGUAGES) {
    const m = messages as Record<string, string>;
    for (const k of [...OWNER_WORDED, 'nav.stockLedger']) {
      const own = m[`${k}.owner`];
      // A credit note is a document the owner makes, not a ledger's credit.
      const words = own?.replace(/\bcredit notes?\b/gi, '');
      t.ok(words && !banned.test(words), `${code} ${k}: ${own}`);
      t.deepEqual(
        (own ?? '').match(/\{\w+\}/g) ?? [],
        (m[k] ?? '').match(/\{\w+\}/g) ?? [],
        `${code} ${k}: the same values in it`
      );
    }
    t.deepEqual(
      Object.keys(m).filter((k) =>
        /Rent and leases|Household books page|trang (Sổ thu chi hộ|Cho thuê bất động sản)|stronie (Wynajem|Księgi gospodarstwa)/.test(
          m[k]
        )
      ),
      [],
      `${code}: no sentence sends to a page by its old name`
    );
    for (const [page, menu] of [
      ['household.title', 'nav.household'],
      ['landlord.title', 'nav.landlord'],
    ])
      t.equal(m[page], m[menu], `${code}: ${page} says what the menu says`);
  }
  await as('micro');
  t.equal(plain('bank.col.ledger'), 'bank.col.ledger.owner');
  t.equal(plain('bank.title'), 'bank.title', 'no version: the key itself');
  t.deepEqual(
    [routeTitleKey('reports'), routeTitleKey('stock-ledger')],
    ['nav.accountant', 'stock.ledger.title.owner'],
    'the tab’s name in an owner’s menu (verdict v19)'
  );
  await as('tt133');
  t.equal(plain('bank.col.ledger'), 'bank.col.ledger', 'others: the key');
  t.deepEqual(
    [routeTitleKey('reports'), routeTitleKey('stock-ledger')],
    ['nav.reports', 'stock.ledger.title'],
    'and in every other'
  );
  t.end();
});
