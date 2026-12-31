/**
 * Issue 261 part D (289, 291, 419): the VAT return names the posted invoices whose
 * tax template puts them on the wrong lines, or on none, each in its own
 * return; its figures stay as they were. Synthetic TT133 company.
 */
import type { Fyo } from 'fyo';
import * as wrongSide from 'models/baseModels/Tax/wrongSide';
import test, { Test } from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { earlierPeriodChanged } from '../vatReturnChanges';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-vat-sides-261-0001';
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
let tokenBefore: string | undefined;

const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `vat-sides-261-${++seq}`,
      agentId: 'vat-sides-agent',
      reason: 'issue 261 test',
      ...input,
    })
  ).result as Any;
const approved = async (
  schemaName: string,
  name: string,
  action?: 'cancel'
) => {
  const { approval } = await write('request_approval', {
    schemaName,
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  await write(action ? 'cancel_document' : 'submit_document', {
    schemaName,
    name,
  });
};
/** Posted as before the update: nothing looked at the tax's side. */
const post = async (
  schemaName: 'SalesInvoice' | 'PurchaseInvoice',
  date: string,
  lines: [tax: string, amount: number][]
) => {
  const { wrongSideOf, wrongSidesOf } = wrongSide;
  Object.assign(wrongSide, {
    wrongSideOf: () => Promise.resolve(null),
    wrongSidesOf: () => Promise.resolve([]),
  });
  try {
    const sales = schemaName === 'SalesInvoice';
    const { name } = await write(
      `create_draft_${sales ? 'sales' : 'purchase'}_invoice`,
      {
        party: sales ? 'Customer A' : 'Supplier A',
        date,
        items: lines.map(([tax, amount], i) => ({
          item: `Thing ${i + 1}`,
          quantity: 1,
          rate: String(amount),
          tax,
        })),
      }
    );
    await approved(schemaName, name);
    return name as string;
  } finally {
    Object.assign(wrongSide, { wrongSideOf, wrongSidesOf });
  }
};
const note = async (invoiceType: string, invoice: string, date: string) => {
  const { name } = await write('create_draft_credit_note', {
    invoiceType,
    invoice,
    date,
    returnReason: 'broken',
  });
  await approved(invoiceType, name);
  return name as string;
};
const read = async (period: string) => {
  const r = (await invokeAgentTool(fyo, 'get_vat_return', { period }))
    .result as Any;
  const line = (id: string) =>
    Number(r.indicators.find((i: Any) => i.id === id).value);
  return {
    line,
    issues: r.issues.filter((i: Any) =>
      /^(BILLS|SALES)_(?!WITHOUT)/.test(i.code)
    ),
  };
};
/** Code, account's number, documents, net, VAT and whether notes. */
const brief = (issues: Any[]) =>
  issues.map((i) => [
    i.code,
    /^\d+/.exec(i.account ?? '')?.[0] ?? null,
    i.documents,
    i.net === undefined ? null : Number(i.net),
    Number(i.vat),
    Boolean(i.notes),
  ]);
const says = (t: Test, issue: Any, parts: RegExp[], not?: RegExp) => {
  for (const p of parts) t.match(issue.message, p, String(p));
  if (not) t.doesNotMatch(issue.message, not, `not ${String(not)}`);
};

setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

test('261 D: templates', async (t) => {
  tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const at = (code: string) => accountName(code);
  for (const [name, role] of [
    ['Customer A', 'Customer'],
    ['Supplier A', 'Supplier'],
  ])
    await write('create_party', { name, role });
  const leaf = async (rootType: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup: false },
      })) as { name: string }[]
    )[0].name;
  const incomeAccount = await leaf('Income');
  const expenseAccount = await leaf('Expense');
  for (const name of ['Thing 1', 'Thing 2'])
    await write('create_item', {
      name,
      rate: '1000000',
      for: 'Both',
      itemType: 'Service',
      trackItem: false,
      tax: 'VAT-10-OUT',
      incomeAccount,
      expenseAccount,
    });
  for (const [name, rows] of [
    ['Own out', [[at('33311'), 10]]],
    // No line has 7%, so it isn't clear where it goes (issue 289).
    ['Own 7', [[at('33311'), 7]]],
    ['Own in', [[at('1331'), 10]]],
    ['Assets', [[at('1332'), 10]]],
    ['Held', [[at('1388'), 10, at('1331')]]],
    ['Own zero', [[at('33311'), 0]]],
    [
      'Reverse',
      [
        [at('1331'), 10],
        [at('33311'), -10],
      ],
    ],
  ] as [string, [string, number, string?][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([account, rate, payment_account]) => ({
          account,
          rate,
          ...(payment_account ? { payment_account } : {}),
        })),
      })
      .sync();
  t.pass('a company with templates of its own');
});

test('261 D: nothing is named for what is right', async (t) => {
  await post('PurchaseInvoice', '2026-07-05', [['VAT-10-IN', 1000000]]);
  await post('PurchaseInvoice', '2026-07-05', [['Own in', 1000000]]);
  const owing = await post('PurchaseInvoice', '2026-07-05', [
    ['Reverse', 1000000],
  ]);
  await post('PurchaseInvoice', '2026-07-05', [['Own zero', 1000000]]);
  await post('SalesInvoice', '2026-07-06', [['VAT-10-OUT', 1000000]]);
  const gone = await post('PurchaseInvoice', '2026-07-07', [
    ['Own out', 1000000],
  ]);
  await approved('PurchaseInvoice', gone, 'cancel');
  const { issues } = await read('2026-07');
  t.deepEqual(
    brief(issues).map(([code, , documents]: Any) => [code, documents]),
    [['BILLS_OWE_VAT', [owing]]],
    'only the VAT the company owes itself (issue 297); not a cancelled bill'
  );
});

test('261 D: bills, by where their VAT is', async (t) => {
  const wrong = await post('PurchaseInvoice', '2026-08-05', [
    ['Own out', 1000000],
    ['VAT-10-IN', 500000],
  ]);
  const pack = await post('PurchaseInvoice', '2026-08-05', [
    ['VAT-10-OUT', 2000000],
  ]);
  await post('PurchaseInvoice', '2026-08-06', [['Assets', 3000000]]);
  const held = await post('PurchaseInvoice', '2026-08-07', [['Held', 4000000]]);
  const { issues, line } = await read('2026-08');
  t.deepEqual(
    brief(issues),
    [
      ['BILLS_ON_SALES_VAT', '33311', [wrong, pack], null, 300000, false],
      ['BILLS_VAT_HELD', '1388', [held], null, 400000, false],
    ],
    'each with its account and amount'
  );
  const missing = 300000;
  t.deepEqual(
    [line('23') - missing, line('24') + missing],
    [10500000, 1050000],
    'the first is what [23] and [24] are out by; 1332 and held VAT count (issue 291)'
  );
  says(t, issues[0], [
    /\[24\] and \[25\] are 300000\.00 too low and \[23\] 300000\.00 too high/,
    /sold or used since it was posted\? If so, ask your accountant before cancelling it\. If not, .* cancelled and recorded again with a purchase tax/,
  ]);
  says(t, issues[1], [
    /until it is paid/,
    /counts it in \[24\] and \[25\] in the bill's month/,
  ]);
});

test('261 D: a debit note, in the same return and in a later one', async (t) => {
  const whole = await post('PurchaseInvoice', '2026-09-03', [
    ['Own out', 1000000],
  ]);
  await note('PurchaseInvoice', whole, '2026-09-20');
  t.deepEqual(
    brief((await read('2026-09')).issues),
    [],
    'returned whole in the same month: nothing is left'
  );
  const later = await post('PurchaseInvoice', '2026-09-04', [
    ['Own out', 1000000],
  ]);
  const back = await note('PurchaseInvoice', later, '2026-10-02');
  const september = await read('2026-09');
  t.deepEqual(
    brief(september.issues),
    [['BILLS_ON_SALES_VAT', '33311', [later], null, 100000, false]],
    'the bill in its month'
  );
  const october = await read('2026-10');
  t.deepEqual(
    brief(october.issues),
    [['BILLS_ON_SALES_VAT', '33311', [back], null, 100000, true]],
    'the note in its own'
  );
  t.deepEqual(
    [october.line('23'), october.line('24')],
    [-1100000, 0],
    'which takes the VAT off [23] and not off [24]'
  );
  says(
    t,
    october.issues[0],
    [
      /\[24\] and \[25\] are 100000\.00 too high and \[23\] 100000\.00 too low/,
      /another period/,
    ],
    /recorded again/
  );
  t.deepEqual(
    brief((await read('2026-Q4')).issues).length,
    1,
    'by quarter too'
  );
});

test('261 D: sales', async (t) => {
  const own = await post('SalesInvoice', '2026-11-05', [
    ['Own 7', 1000000],
    ['VAT-10-OUT', 500000],
  ]);
  const zero = await post('SalesInvoice', '2026-11-05', [['Own zero', 700000]]);
  const odd = await post('SalesInvoice', '2026-11-05', [['Reverse', 600000]]);
  const wrong = await post('SalesInvoice', '2026-11-06', [['Own in', 2000000]]);
  const pack = await post('SalesInvoice', '2026-11-07', [
    ['VAT-10-IN', 4000000],
  ]);
  const { issues, line } = await read('2026-11');
  const by = Object.fromEntries(
    brief(issues).map(([code, ...rest]) => [String(code), rest])
  );
  t.deepEqual(
    by,
    {
      SALES_ON_OWN_TEMPLATE: [null, [own, zero], 1700000, 70000, false],
      SALES_ON_UNKNOWN_TEMPLATE: [null, [odd], 600000, 0, false],
      SALES_ON_PURCHASE_VAT: ['1331', [wrong], 2000000, 200000, false],
      SALES_ON_PURCHASE_VAT_COUNTED: ['1331', [pack], null, 400000, false],
    },
    'each with what is left out'
  );
  t.deepEqual(
    [line('32'), line('33')],
    [4900000, 50000],
    'the return has the rest, and the VAT of one in the sales before tax'
  );
  const of = (code: string) => issues.find((i: Any) => i.code === code);
  says(t, of('SALES_ON_OWN_TEMPLATE'), [
    /1700000\.00 before tax and 70000\.00 VAT/,
    /right in the books, so don't cancel them/,
  ]);
  says(t, of('SALES_ON_UNKNOWN_TEMPLATE'), [/Ask your accountant/], /right in/);
  says(t, of('SALES_ON_PURCHASE_VAT'), [/no e-invoice was issued/]);
  says(t, of('SALES_ON_PURCHASE_VAT_COUNTED'), [
    /\[28\] is 400000\.00 too low/,
    /\[30\] or \[32\], 400000\.00 too high/,
  ]);

  const back = await note('SalesInvoice', own, '2026-12-02');
  const december = await read('2026-12');
  t.deepEqual(
    brief(december.issues),
    [['SALES_ON_OWN_TEMPLATE', null, [back], 1000000, 70000, true]],
    'a credit note in the next month, by itself'
  );
  says(t, december.issues[0], [
    /minus 1000000\.00 before tax and minus 70000\.00 VAT/,
  ]);
});

test('289: a sale with a right line and one on the purchase side', async (t) => {
  const own = await post('SalesInvoice', '2026-10-05', [
    ['VAT-10-OUT', 4000000],
    ['Own in', 2400000],
  ]);
  const october = await read('2026-10');
  t.deepEqual(
    [october.line('32'), october.line('33'), october.line('28')],
    [4000000, 400000, 400000],
    'the right line is what it is'
  );
  t.deepEqual(
    brief(october.issues).filter(([code]) => /^SALES/.test(String(code))),
    [['SALES_ON_PURCHASE_VAT', '1331', [own], 2400000, 240000, false]],
    'and the other is named with its own amounts'
  );
  const pack = await post('SalesInvoice', '2026-10-06', [
    ['VAT-10-IN', 1000000],
    ['VAT-10-OUT', 3000000],
  ]);
  const both = await read('2026-10');
  t.deepEqual(
    [both.line('32'), both.line('33')],
    [4000000 + 1100000 + 3000000, 400000 + 300000],
    "on Pacioli's own purchase template: in [32] with its VAT, as the notice says"
  );
  t.deepEqual(
    brief(both.issues).filter(([code]) => /COUNTED/.test(String(code))),
    [['SALES_ON_PURCHASE_VAT_COUNTED', '1331', [pack], null, 100000, false]],
    'with the VAT it is out by'
  );
  t.deepEqual(
    [
      await earlierPeriodChanged(fyo, '2026-10-05', [], [], []),
      await earlierPeriodChanged(fyo, '2026-10-06', [], [], []),
    ],
    [false, true],
    'and [22] of a later period is warned of'
  );
});

test('419: tax on accounts whose number doesn’t say that it is VAT', async (t) => {
  const [OLD_IN, OLD_OUT, OTHER] = ['Old input tax', 'Old output tax', 'Fee'];
  for (const [name, rootType, accountNumber] of [
    [OLD_IN, 'Asset', null],
    [OLD_OUT, 'Liability', null],
    [OTHER, 'Expense', '64289'],
  ] as const) {
    const groups = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'parentAccount'],
      filters: { rootType, isGroup: true },
    })) as { name: string; parentAccount: string | null }[];
    // Nothing above it has a number that says what it is for.
    const root = groups.find((g) => !g.parentAccount)!;
    await fyo.doc
      .getNewDoc('Account', {
        name,
        rootType,
        parentAccount: root.name,
        accountType: 'Tax',
        ...(accountNumber ? { accountNumber } : {}),
      })
      .sync();
  }
  for (const [name, rows] of [
    ['Old in', [[OLD_IN, 10]]],
    [
      'New and old in',
      [
        [accountName('1331'), 8],
        [OLD_IN, 2],
      ],
    ],
    [
      'With a fee',
      [
        [accountName('1331'), 10],
        [OTHER, 5],
      ],
    ],
    [
      'New and old out',
      [
        [accountName('33311'), 8],
        [OLD_OUT, 2],
        [OTHER, 1],
      ],
    ],
  ] as [string, [string, number][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([account, rate]) => ({ account, rate })),
      })
      .sync();
  const unknown = (issues: Any[]) =>
    issues
      .filter((i) => i.code === 'BILLS_ON_UNKNOWN_ACCOUNT')
      .map((i) => [i.account, i.documents, Number(i.vat), !!i.notes]);

  const start = await read('2026-08');
  t.deepEqual(unknown(start.issues), [], 'none yet');
  const old = await post('PurchaseInvoice', '2026-08-10', [
    ['Old in', 1000000],
  ]);
  const both = await post('PurchaseInvoice', '2026-08-11', [
    ['New and old in', 1000000],
    ['VAT-10-IN', 500000],
  ]);
  await post('PurchaseInvoice', '2026-08-12', [['With a fee', 1000000]]);
  const gone = await post('PurchaseInvoice', '2026-08-13', [
    ['Old in', 700000],
  ]);
  await note('PurchaseInvoice', gone, '2026-08-14');
  const later = await post('PurchaseInvoice', '2026-08-15', [
    ['Old in', 300000],
  ]);
  const back = await note('PurchaseInvoice', later, '2026-09-15');
  const august = await read('2026-08');
  t.deepEqual(
    [
      august.line('23') - start.line('23'),
      august.line('24') - start.line('24'),
      august.line('25') - start.line('25'),
    ],
    [1100000 + 1520000 + 1050000 + 330000, 230000, 230000],
    'no figure is another: the tax is in [23], and not in [24] or [25]'
  );
  t.deepEqual(
    unknown(august.issues),
    [[OLD_IN, [old, both, later], 150000, false]],
    'named with what is missing; not a fee, nor one returned in the month'
  );
  says(
    t,
    august.issues.find((i: Any) => i.account === OLD_IN),
    [
      /have tax on Old input tax/,
      /150000\.00\. It is in \[23\] as part of the price, and not in \[24\] or \[25\]/,
      /take it off \[23\] and add it to \[24\] and \[25\]/,
      /records the return as they filed it .* the next one starts from its \[43\]/,
    ]
  );
  const theirs = (
    await invokeAgentTool(fyo, 'get_vat_return', {
      period: '2026-08',
      fctContractors: [{ party: 'Supplier A' }],
    })
  ).result as Any;
  t.deepEqual(
    [
      unknown(theirs.issues),
      theirs.issues.some((i: Any) => i.code === 'BILLS_ON_SALES_VAT'),
    ],
    [[[OLD_IN, [old, both, later], 150000, false]], false],
    'a foreign contractor’s too: they are in [23] as any bill'
  );
  const september = await read('2026-09');
  t.deepEqual(unknown(september.issues), [[OLD_IN, [back], 30000, true]]);
  says(
    t,
    september.issues.find((i: Any) => i.account === OLD_IN),
    [/taken off \[23\]/, /another period/],
    /add it/
  );

  const mixed = await post('SalesInvoice', '2026-08-20', [
    ['New and old out', 3000000],
    ['VAT-10-OUT', 1000000],
  ]);
  const sales = await read('2026-08');
  const [of, ...others] = sales.issues.filter((i: Any) =>
    i.documents?.includes(mixed)
  );
  t.deepEqual(
    [of.code, of.account, Number(of.net), Number(of.charge), of.vat],
    [
      'SALES_ON_UNKNOWN_ACCOUNT',
      '33311 - Thuế GTGT đầu ra, Old output tax',
      ...[3030000, 300000, undefined],
    ],
    'a sale with tax on both: how much is VAT can’t be told (299); no fee'
  );
  t.match(
    of.message,
    /Of that, 240000\.00 is on 33311 [^.]*, an account for VAT\. Ask/,
    'but for the part on 33311'
  );
  t.equal(others.length, 0, 'and named once');
  t.deepEqual(
    [sales.line('32'), sales.line('33')],
    [august.line('32') + 1000000, august.line('33') + 100000],
    'its other line is counted'
  );
});

test('419: such tax that the company owes itself', async (t) => {
  for (const [name, rows] of [
    [
      'Self, old',
      [
        ['Old input tax', 10],
        ['Old output tax', -10],
      ],
    ],
    [
      'Self, old in',
      [
        ['Old input tax', 10],
        [accountName('33311'), -10],
      ],
    ],
    [
      'Part withheld',
      [
        ['Old input tax', 10],
        ['Old output tax', -5],
      ],
    ],
    [
      'Self, import',
      [
        ['Old input tax', 10],
        [accountName('33312'), -10],
      ],
    ],
  ] as [string, [string, number][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([account, rate]) => ({ account, rate })),
      })
      .sync();
  const named = (issues: Any[]) =>
    issues
      .filter((i) => /UNKNOWN_(ACCOUNT|VAT)$/.test(i.code))
      .map((i) => [i.code, i.documents, Number(i.vat), !!i.notes]);
  const lines = (r: Any) => ['23', '24', '25', '28'].map((n) => r.line(n));
  const start = await read('2026-10');
  const self = await post('PurchaseInvoice', '2026-10-10', [
    ['Self, old', 1000000],
  ]);
  // The same account twice: named once, as the supplier isn't paid all of it.
  const both = await post('PurchaseInvoice', '2026-10-11', [
    ['Self, old', 1000000],
    ['Old in', 500000],
  ]);
  const plain = await post('PurchaseInvoice', '2026-10-12', [
    ['Self, old in', 200000],
  ]);
  const customs = await post('PurchaseInvoice', '2026-10-13', [
    ['Self, import', 300000],
  ]);
  const withheld = await post('PurchaseInvoice', '2026-10-14', [
    ['Part withheld', 1000000],
  ]);
  const october = await read('2026-10');
  t.deepEqual(
    lines(october).map((v, i) => v - lines(start)[i]),
    [1000000 + 1550000 + 220000 + 330000 + 1050000, 0, 0, 0],
    'no line is another than before'
  );
  t.deepEqual(named(october.issues), [
    ['BILLS_OWE_UNKNOWN_VAT', [self, both, withheld], 350000, false],
    ['BILLS_ON_UNKNOWN_ACCOUNT', [plain, customs], 50000, false],
  ]);
  says(
    t,
    october.issues.find((i: Any) => i.code === 'BILLS_OWE_UNKNOWN_VAT'),
    [
      /have tax on Old input tax: 350000\.00\./,
      /None of it is in \[24\], \[25\] or \[28\]\./,
      /take tax off \[23\] only as far as the supplier was paid it/,
      /only if the company has declared and paid it/,
      /records the return as they filed it .* starts from its \[43\]/,
    ]
  );
  const back = await note('PurchaseInvoice', self, '2026-11-15');
  const november = await read('2026-11');
  t.deepEqual(named(november.issues), [
    ['BILLS_OWE_UNKNOWN_VAT', [back], 100000, true],
  ]);
  says(
    t,
    november.issues.find((i: Any) => i.code === 'BILLS_OWE_UNKNOWN_VAT'),
    [/takes? back tax/, /Nothing is taken off \[24\], \[25\] or \[28\]/]
  );
  const theirs = (
    await invokeAgentTool(fyo, 'get_vat_return', {
      period: '2026-10',
      fctContractors: [{ party: 'Supplier A' }],
    })
  ).result as Any;
  t.ok(
    named(theirs.issues).some((i) => i[0] === 'BILLS_OWE_UNKNOWN_VAT'),
    'a foreign contractor’s too'
  );
});

test('261 D: cleanup', async (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
closeTestFyo(fyo, __filename);
