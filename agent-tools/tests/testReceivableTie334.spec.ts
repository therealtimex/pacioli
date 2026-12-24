/**
 * Issue 334: a homeowners' association's check of its receivable account
 * counts settlements, journal entries and refunds, and still shows a real
 * difference. What names no invoice is added up for each unit owner.
 *
 * One company for all cases: the check is per receivable account, so each
 * case has its own account, unit owners, unit and invoice. All data
 * synthetic.
 */
import setupInstance from 'setup/setupInstance';
import { resolveSetupWizardOptions } from 'server/core';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
let seq = 0;

/** The company, and what makes a case's own accounts and owners in it. */
async function association() {
  const fyo = getTestFyo() as Any;
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Sample Owners (synthetic)',
      bankName: 'Checking',
      organizationType: 'hoa',
      fiscalYearStart: '2026-01-01',
    } as Any),
    fyo
  );
  const run = async (tool: string, input: Any) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Any) =>
    run(tool, {
      idempotencyKey: `tie-334-${++seq}`,
      agentId: 'sample-agent',
      reason: 'synthetic',
      ...input,
    });
  const accounts = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'isGroup'],
  })) as Any[];
  const acc = (n: string) =>
    accounts.find((a) => String(a.accountNumber) === n)!.name as string;
  const cash = accounts.find((a) => a.accountType === 'Bank' && !a.isGroup)!
    .name as string;
  await write('create_item', {
    name: 'Regular assessment',
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: acc('4110'),
    expenseAccount: acc('9100'),
    tax: null,
    rate: '1.00',
  });
  const receivable = accounts.find((a) => a.accountType === 'Receivable')!;
  const [{ parentAccount }] = (await fyo.db.getAllRaw('Account', {
    fields: ['parentAccount'],
    filters: { name: receivable.name },
  })) as Any[];
  const receivableAccount = async (name: string) => {
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount,
        rootType: 'Asset',
        accountType: 'Receivable',
      })
      .sync();
    return name;
  };
  const owner = async (party: string, unit: string, more: Any = {}) => {
    await write('create_party', { name: party, role: 'Customer', ...more });
    await write('create_property_unit', {
      name: unit,
      share: '1',
      area: '900',
      unitOwner: { party, fromDate: '2026-01-01' },
    });
  };
  await fyo.singles.AccountingSettings.setAndSync('enablePartialPayment', true);
  await fyo.singles.AccountingSettings.setAndSync(
    'exchangeGainAccount',
    acc('4110')
  );
  return { fyo, run, write, acc, cash, receivableAccount, owner };
}
let shared: ReturnType<typeof association> | null = null;

/** One case: an owner billed 300.00, and another who isn't, on one account. */
async function books() {
  shared ??= association();
  const c = await shared;
  const { fyo, run, write, cash } = c;
  const n = ++seq;
  const ROBIN = `Robin Hale ${n}`;
  const AVERY = `Avery Lane ${n}`;
  const unit = `Unit ${n}-1`;
  const ar = await c.receivableAccount(`Receivable ${n}`);
  await c.owner(ROBIN, unit, { defaultAccount: ar });
  await c.owner(AVERY, `Unit ${n}-2`, { defaultAccount: ar });
  const invoice = async (more: Any = {}, rate = 300) => {
    const inv = fyo.doc.getNewDoc('SalesInvoice', {
      party: ROBIN,
      date: day('2026-02-01'),
      propertyUnit: unit,
      account: ar,
      ...more,
    });
    await inv.append('items', {
      item: 'Regular assessment',
      quantity: 1,
      rate: fyo.pesa(rate),
    });
    await inv.sync();
    await inv.submit();
    return inv;
  };
  const inv = await invoice();
  const fresh = (schemaName: string, name: string) =>
    fyo.doc.getDoc(schemaName, name, { skipDocumentCache: true });
  const pay = async (out: boolean, of: Any, more: Any = {}, less?: Any) => {
    const p = fyo.doc.getNewDoc('Payment', {
      party: ROBIN,
      date: day(out ? '2026-02-12' : '2026-02-05'),
      paymentType: out ? 'Pay' : 'Receive',
      paymentMethod: 'Cash',
      account: out ? cash : ar,
      paymentAccount: out ? ar : cash,
      amount: fyo.pesa(300),
      ...more,
    });
    if (of)
      await p.append('for', {
        referenceType: 'SalesInvoice',
        referenceName: of.name,
        amount: fyo.pesa(less ? 500 : 300),
      });
    if (less)
      await p.append('for', {
        referenceType: 'SalesInvoice',
        referenceName: less.name,
        amount: fyo.pesa(-300),
      });
    await p.sync();
    await p.submit();
    return p;
  };
  /** Posted lines: [account, debit less credit, party?, invoice?]. */
  const entry = async (lines: Any[], more: Any = {}) => {
    const e = fyo.doc.getNewDoc('JournalEntry', {
      date: day('2026-02-15'),
      entryType: 'Journal Entry',
      userRemark: 'synthetic',
      ...more,
    });
    for (const [account, net, party, of] of lines)
      await e.append('accounts', {
        account,
        ...(party ? { party } : {}),
        ...(of
          ? { referenceType: 'SalesInvoice', referenceName: of.name }
          : {}),
        debit: fyo.pesa(net > 0 ? net : 0),
        credit: fyo.pesa(net < 0 ? -net : 0),
      });
    await e.sync();
    await e.submit();
    return e;
  };
  const settle = async (of: Any, amount: string, refund?: Any) => {
    const s = await write('create_draft_settlement', {
      party: ROBIN,
      date: '2026-02-20',
      invoices: [{ schemaName: 'SalesInvoice', name: of.name, amount }],
      ...(refund
        ? { refund: { schemaName: refund.schemaName, name: refund.name } }
        : {}),
    });
    await (await fresh('JournalEntry', s.name)).submit();
  };
  const credit = async () => {
    const n = withReturnReason(
      (await (await fresh('SalesInvoice', inv.name)).getReturnDoc()) as Any
    );
    await n.set('date', day('2026-02-10'));
    await n.sync();
    await n.submit();
    return n;
  };
  /** The unit's ledger, and the check of this case's account in it. */
  const ledger = async (of = unit) => {
    const out = await run('get_unit_ledger', { unit: of });
    const tie = (account: string) =>
      out.tie.find((x: Any) => x.account === account);
    return { ...out, check: tie(ar), tie };
  };
  return {
    ...c,
    ROBIN,
    AVERY,
    ar,
    inv,
    invoice,
    pay,
    entry,
    settle,
    credit,
    ledger,
  };
}
type Books = Awaited<ReturnType<typeof books>>;

/** What was posted → [units, not yet applied, without an invoice, balance]. */
const CASES: [string, (c: Books) => Promise<unknown>, string[]][] = [
  ['an invoice', async () => null, ['300.00', '0.00', '0.00', '300.00']],
  [
    'a receipt on account',
    (c) => c.pay(false, null),
    ['300.00', '300.00', '0.00', '0.00'],
  ],
  [
    'the same, settled afterwards',
    async (c) => {
      await c.pay(false, null);
      await c.settle(c.inv, '300.00');
    },
    ['0.00', '0.00', '0.00', '0.00'],
  ],
  [
    'settled in part',
    async (c) => {
      await c.pay(false, null);
      await c.settle(c.inv, '120.00');
    },
    ['180.00', '180.00', '0.00', '0.00'],
  ],
  [
    'a receipt by entry, naming no invoice',
    (c) =>
      c.entry([
        [c.cash, 300],
        [c.ar, -300, c.ROBIN],
      ]),
    ['300.00', '300.00', '0.00', '0.00'],
  ],
  [
    'a receipt by entry, naming its invoice',
    (c) =>
      c.entry([
        [c.cash, 300],
        [c.ar, -300, c.ROBIN, c.inv],
      ]),
    ['0.00', '0.00', '0.00', '0.00'],
  ],
  [
    'a receipt with a write-off',
    (c) => c.pay(false, c.inv, { writeoff: c.fyo.pesa(10) }),
    ['0.00', '0.00', '0.00', '0.00'],
  ],
  [
    'a refund naming its credit note',
    async (c) => {
      await c.pay(false, c.inv);
      await c.pay(true, await c.credit());
    },
    ['0.00', '0.00', '0.00', '0.00'],
  ],
  [
    'a refund naming none',
    async (c) => {
      await c.pay(false, c.inv);
      await c.credit();
      await c.pay(true, null);
    },
    ['-300.00', '0.00', '300.00', '0.00'],
  ],
  [
    'the same, tied afterwards (#317)',
    async (c) => {
      await c.pay(false, c.inv);
      const note = await c.credit();
      await c.settle(note, '300.00', await c.pay(true, null));
    },
    ['0.00', '0.00', '0.00', '0.00'],
  ],
  [
    'a refund by entry, naming none',
    async (c) => {
      await c.pay(false, c.inv);
      await c.credit();
      await c.entry([
        [c.ar, 300, c.ROBIN],
        [c.cash, -300],
      ]);
    },
    ['-300.00', '0.00', '300.00', '0.00'],
  ],
  [
    'a payment that the bank returned',
    async (c) => {
      await c.pay(false, c.inv);
      await c.entry([
        [c.ar, 300, c.ROBIN],
        [c.cash, -300],
      ]);
    },
    ['0.00', '0.00', '300.00', '300.00'],
  ],
  [
    'an opening entry with the bank balance in it',
    (c) =>
      c.entry(
        [
          [c.cash, 500],
          [c.ar, 70, c.ROBIN],
          [c.acc('4110'), -570],
        ],
        { entryType: 'Opening Entry' }
      ),
    ['300.00', '0.00', '70.00', '370.00'],
  ],
  [
    'a line that names no owner',
    (c) =>
      c.entry([
        [c.ar, 70],
        [c.acc('4110'), -70],
      ]),
    ['300.00', '0.00', '70.00', '370.00'],
  ],
  [
    'a charge without an invoice, taken back',
    async (c) => {
      await c.entry([
        [c.ar, 100, c.ROBIN],
        [c.acc('4110'), -100],
      ]);
      await c.entry([
        [c.acc('4110'), 100],
        [c.ar, -100, c.ROBIN],
      ]);
    },
    ['300.00', '0.00', '0.00', '300.00'],
  ],
  [
    'one owner’s credit, another’s charge',
    async (c) => {
      await c.pay(false, null, { amount: c.fyo.pesa(250) });
      await c.entry([
        [c.ar, 100, c.AVERY],
        [c.acc('4110'), -100],
      ]);
    },
    ['300.00', '250.00', '100.00', '150.00'],
  ],
  [
    'a cancelled receipt, a cancelled entry and a draft',
    async (c) => {
      await (await c.pay(false, null)).cancel();
      const lines = [
        [c.cash, 300],
        [c.ar, -300, c.ROBIN],
      ];
      await (await c.entry(lines)).cancel();
      await c.write('create_draft_journal_entry', {
        date: '2026-02-15',
        userRemark: 'synthetic',
        lines: [
          { account: c.cash, debit: '300.00' },
          { account: c.ar, party: c.ROBIN, credit: '300.00' },
        ],
      });
    },
    ['300.00', '0.00', '0.00', '300.00'],
  ],
];

test('issue 334: what was posted, and what the check says', async (t) => {
  for (const [what, post, figures] of CASES) {
    const c = await books();
    await post(c);
    const x = (await c.ledger()).check;
    t.deepEqual(
      [
        x.unitsOutstanding,
        x.unappliedReceipts,
        x.withoutInvoice,
        x.balance,
        x.ties,
      ],
      [...figures, true],
      what
    );
    t.equal(
      x.words.includes("No unit's ledger shows"),
      x.withoutInvoice !== '0.00',
      `${what}: said when no unit shows an amount, and only then`
    );
  }
  t.end();
});

/** What was posted → the unit's rows: [billed, paid, outstanding]. */
const ROWS: [string, (c: Books) => Promise<unknown>, string[][]][] = [
  [
    'not paid, then credited in full',
    (c) => c.credit(),
    [
      ['300.00', '0.00', '0.00'],
      ['-300.00', '0.00', '0.00'],
    ],
  ],
  [
    'paid, credited, and paid back by an entry that names no note',
    async (c) => {
      await c.pay(false, c.inv);
      await c.credit();
      await c.entry([
        [c.ar, 300, c.ROBIN],
        [c.cash, -300],
      ]);
    },
    [
      ['300.00', '300.00', '0.00'],
      ['-300.00', '0.00', '-300.00'],
    ],
  ],
  [
    'paid, credited, and paid back by a payment that names the note',
    async (c) => {
      await c.pay(false, c.inv);
      await c.pay(true, await c.credit());
    },
    [
      ['300.00', '300.00', '0.00'],
      ['-300.00', '-300.00', '0.00'],
    ],
  ],
  [
    'the same, by an entry that names it',
    async (c) => {
      await c.pay(false, c.inv);
      await c.entry([
        [c.ar, 300, c.ROBIN, await c.credit()],
        [c.cash, -300],
      ]);
    },
    [
      ['300.00', '300.00', '0.00'],
      ['-300.00', '-300.00', '0.00'],
    ],
  ],
  [
    'taken off what came in for the next invoice, on a row below zero',
    async (c) => {
      await c.pay(false, c.inv);
      const note = await c.credit();
      const next = await c.invoice({ date: day('2026-02-20') }, 500);
      await c.pay(false, next, { amount: c.fyo.pesa(200) }, note);
    },
    [
      ['300.00', '300.00', '0.00'],
      ['-300.00', '-300.00', '0.00'],
      ['500.00', '500.00', '0.00'],
    ],
  ],
  [
    'the same, matched with the note in part afterwards',
    async (c) => {
      await c.pay(false, c.inv);
      const note = await c.credit();
      await c.settle(note, '120.00', await c.pay(true, null));
    },
    [
      ['300.00', '300.00', '0.00'],
      ['-300.00', '-120.00', '-180.00'],
    ],
  ],
  [
    'paid in part, then credited in full',
    async (c) => {
      const own = [
        [c.cash, 120],
        [c.ar, -120, c.ROBIN, c.inv],
      ];
      await c.entry(own);
      await c.credit();
    },
    [
      ['300.00', '120.00', '0.00'],
      ['-300.00', '0.00', '-120.00'],
    ],
  ],
  [
    'paid back, and that payment cancelled',
    async (c) => {
      await c.pay(false, c.inv);
      await (await c.pay(true, await c.credit())).cancel();
    },
    [
      ['300.00', '300.00', '0.00'],
      ['-300.00', '0.00', '-300.00'],
    ],
  ],
];

test('issue 356: what was paid on an invoice with a credit note', async (t) => {
  for (const [what, post, rows] of ROWS) {
    const c = await books();
    await post(c);
    const { lines, outstanding, check } = await c.ledger();
    t.deepEqual(
      lines.map((l: Any) => [l.billed, l.paid, l.outstanding]),
      rows,
      what
    );
    const sum = (k: string) =>
      lines.reduce((x: number, l: Any) => x + Number(l[k]), 0);
    t.deepEqual(
      [sum('billed') - sum('paid'), check.ties],
      [Number(outstanding), true],
      `${what}: billed less paid is what the unit owes`
    );
  }
  t.end();
});

test('issue 334: the words', async (t) => {
  const c = await books();
  await c.pay(false, null, { amount: c.fyo.pesa(250) });
  const plain = (await c.ledger()).check;
  t.equal(
    plain.words,
    `Units' outstanding 300.00 + invoices that name no unit 0.00 − receipts and other credits not yet applied 250.00 = 50.00, the balance of ${c.ar}.`
  );
  await c.entry([
    [c.ar, 100, c.AVERY],
    [c.acc('4110'), -100],
  ]);
  const charged = (await c.ledger()).check;
  t.equal(
    charged.words,
    `Units' outstanding 300.00 + invoices that name no unit 0.00 + owed or paid back without an invoice 100.00 − receipts and other credits not yet applied 250.00 = 150.00, the balance of ${c.ar}. No unit's ledger shows the 100.00 owed or paid back without an invoice, and the delinquent units leave it out. It can be a charge or an opening balance entered without an invoice, a payment that the bank returned (its invoice still shows as paid), a refund that isn't matched with its credit note, or an amount moved to this owner from another one. Find which it is and tell the owner.`
  );

  // A real difference: an invoice's outstanding changed outside the books.
  const outstanding = (v: string) =>
    c.fyo.db.update('SalesInvoice', {
      name: c.inv.name,
      outstandingAmount: v,
    });
  await outstanding('250.00000000000');
  const off = (await c.ledger()).check;
  t.equal(off.ties, false, 'a real difference stays one');
  t.ok(
    off.words.includes(
      `250.00 is 100.00, not 150.00, the balance of ${c.ar}: a difference of 50.00. The payments and entries on this account don't explain it. What an invoice shows as outstanding may be wrong. Don't post an entry to remove the difference: tell the owner, whose accountant corrects it. No unit's ledger shows the 100.00`
    ),
    off.words
  );
  await c.entry([
    [c.acc('4110'), 50],
    [c.ar, -50, c.ROBIN],
  ]);
  t.equal((await c.ledger()).check.ties, false, 'no entry removes it');
  await outstanding('300.00000000000');
  t.end();
});

test('issue 334: two receivable accounts, an entry between them', async (t) => {
  const c = await books();
  const other = await c.receivableAccount('Second receivable');
  await c.invoice({
    party: c.AVERY,
    propertyUnit: c.AVERY.replace('Avery Lane ', 'Unit ') + '-2',
    account: other,
  });
  await c.entry([
    [other, 100, c.ROBIN],
    [c.ar, -100, c.ROBIN],
  ]);
  const { tie } = await c.ledger();
  t.deepEqual(
    [tie(c.ar), tie(other)].map((x: Any) => [
      x.account,
      x.unappliedReceipts,
      x.withoutInvoice,
      x.balance,
      x.ties,
    ]),
    [
      [c.ar, '100.00', '0.00', '200.00', true],
      [other, '0.00', '100.00', '400.00', true],
    ]
  );
  t.end();
});

test('issue 334: a foreign invoice is counted at its rate once', async (t) => {
  const c = await books();
  await c.owner('Jordan Price', 'Unit 103', {
    currency: 'EUR',
    defaultAccount: c.ar,
  });
  const inv = await c.invoice(
    {
      party: 'Jordan Price',
      propertyUnit: 'Unit 103',
      currency: 'EUR',
      exchangeRate: 1.1,
    },
    100
  );
  const seen = async () => {
    const { lines, outstanding, check } = await c.ledger('Unit 103');
    const late = await c.run('list_delinquent_units', { asOf: '2026-12-31' });
    return [
      lines.map((l: Any) => [l.billed, l.paid, l.outstanding]),
      outstanding,
      check.unitsOutstanding,
      check.ties,
      late.units.find((x: Any) => x.unit === 'Unit 103')?.total,
    ];
  };
  t.deepEqual(
    await seen(),
    [[['110.00', '0.00', '110.00']], '110.00', '410.00', true, '110.00'],
    'in the unit’s ledger, the check and the delinquent units'
  );
  await c
    .write('create_draft_journal_entry', {
      date: '2026-02-20',
      userRemark: 'Part of it, at another rate',
      lines: [
        { account: c.cash, debit: '48.00' },
        {
          account: inv.account,
          party: 'Jordan Price',
          foreignCredit: '40',
          exchangeRate: '1.2',
          against: { schemaName: 'SalesInvoice', name: inv.name },
        },
      ],
    })
    .then(async (e) =>
      (await c.fyo.doc.getDoc('JournalEntry', e.name)).submit()
    );
  t.deepEqual(
    await seen(),
    [[['110.00', '44.00', '66.00']], '66.00', '366.00', true, '66.00'],
    'and settled in part, at another rate'
  );
  t.end();
});

test('testReceivableTie334: the company closed', async (t) => {
  await (await shared)?.fyo.close();
  t.end();
});
