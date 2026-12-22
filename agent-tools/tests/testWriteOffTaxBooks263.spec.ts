/**
 * Issue 263 (task wo1): what the new posting of a payment with a write-off
 * changes in the tax books, and what it must not. The same documents are
 * posted in twin companies, the old way and the new; and once more with one
 * payment each way in the same year. Synthetic companies (rule 9).
 */
import type { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { Payment } from 'models/baseModels/Payment/Payment';
import { planWriteOffRepair } from 'models/posting/writeOffRepair';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { postingWriteOffsTheOldWay } from 'tests/oldWriteOff';
import { handleApprovalsRequest } from '../approverHttp';
import { householdIncomeSettlement } from '../householdIncomeTax';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Way = 'old' | 'new';
const TOKEN = 'test-approver-token-write-off-tax-books-263';
process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
const opened: Fyo[] = [];

interface Co {
  fyo: Fyo;
  acc: (code: string) => string;
  pay: (o: {
    way: Way;
    out?: boolean;
    date: string;
    net: number;
    off: number;
    held?: boolean;
  }) => Promise<string>;
  book: (id: string, from: string, to: string) => Promise<Any>;
}

async function settings(fyo: Fyo, body: Any) {
  const r = (await handleApprovalsRequest(
    {
      method: 'POST',
      action: 'settings',
      query: {},
      body: {
        ...body,
        approverId: 'owner',
        approverKind: 'human',
        reason: 'issue 263',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (r.status !== 200) throw new Error(JSON.stringify(r.payload));
}

async function company(
  organizationType: string,
  from: string,
  to: string,
  group?: [string, string],
  writeOffCode = '6422'
): Promise<Co> {
  const fyo = getTestFyo();
  opened.push(fyo);
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      companyName: `Sample ${organizationType} (synthetic)`,
      bankName: 'Sample Bank',
      country: 'Vietnam',
      currency: 'VND',
      organizationType,
      fiscalYearStart: from,
      fiscalYearEnd: to,
    } as NewCompanyOptions),
    fyo
  );
  if (group)
    await settings(fyo, {
      microTaxGroup: { vat: group[0], cit: group[1], effectiveFrom: from },
    });
  // Held and due VAT both under 33311, as a company that keeps it there.
  const held = await createSubAccount(fyo, {
    parent: '33311',
    code: '33311-01',
    name: 'Held until paid (synthetic)',
  });
  const due = await createSubAccount(fyo, {
    parent: '33311',
    code: '33311-02',
    name: 'Due (synthetic)',
  });
  const heldIn = await createSubAccount(fyo, {
    parent: '1331',
    code: '1331-01',
    name: 'Input held until paid (synthetic)',
  });
  const dueIn = await createSubAccount(fyo, {
    parent: '1331',
    code: '1331-02',
    name: 'Input deductible (synthetic)',
  });
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup', 'parentAccount'],
    orderBy: 'accountNumber',
    order: 'asc',
  })) as Any[];
  const acc = (code: string) => {
    let r = rows.find((x) => x.accountNumber === code);
    while (r?.isGroup) r = rows.find((x) => x.parentAccount === r.name);
    if (!r) throw new Error(`no account ${code}`);
    return r.name as string;
  };
  await (
    await fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ writeOffAccount: acc(writeOffCode) } as Any);
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Held 10',
      details: [{ account: held.name, payment_account: due.name, rate: 10 }],
    } as Any)
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Held in 10',
      details: [
        { account: heldIn.name, payment_account: dueIn.name, rate: 10 },
      ],
    } as Any)
    .sync();
  for (const [name, role, code] of [
    ['Cust', 'Customer', '131'],
    ['Supp', 'Supplier', '331'],
  ])
    await fyo.doc
      .getNewDoc('Party', { name, role, defaultAccount: acc(code) })
      .sync();
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Thing',
      for: 'Both',
      itemType: 'Service',
      rate: fyo.pesa(1),
      incomeAccount: acc('5113'),
      expenseAccount: acc('6422'),
      ...(organizationType === 'household' ? { businessLine: 'services' } : {}),
    } as Any)
    .sync();
  return {
    fyo,
    acc,
    pay: async (o) => {
      const inv = fyo.doc.getNewDoc(
        o.out ? 'PurchaseInvoice' : 'SalesInvoice',
        {
          party: o.out ? 'Supp' : 'Cust',
          date: new Date(o.date),
          items: [
            {
              item: 'Thing',
              quantity: 1,
              rate: fyo.pesa(o.net),
              ...(o.held ? { tax: o.out ? 'Held in 10' : 'Held 10' } : {}),
            },
          ],
        }
      ) as Invoice;
      await inv.runFormulas();
      await inv.sync();
      await inv.submit();
      const p = (await inv.getPayment()) as Payment;
      await p.set('date', new Date(o.date));
      await p.set('paymentMethod', 'Cash');
      await p.set(o.out ? 'account' : 'paymentAccount', acc('1111'));
      await p.set('writeoff', fyo.pesa(o.off));
      await p.sync();
      if (o.way === 'old') await postingWriteOffsTheOldWay(() => p.submit());
      else await p.submit();
      return p.name!;
    },
    book: async (id, fromDate, toDate) =>
      (
        await invokeAgentTool(fyo, 'get_accounting_book', {
          book: id,
          fromDate,
          toDate,
        })
      ).result as Any,
  };
}

const FROM = '2026-07-01';
const TO = '2027-06-30';
/** A book's totals; a section's own total by its number or letter ("d)"). */
const fixed = (b: Any, col: string) =>
  Object.fromEntries(
    b.sections.flatMap((s: Any) =>
      s.rows
        .filter((r: Any) => r.kind !== 'entry' && r.cells[col])
        .map((r: Any) => [
          [
            r.kind,
            ...(r.tax ? [r.tax] : []),
            ...(/^(\S+[.)]) /.exec(s.heading ?? '')?.slice(1) ?? []),
          ].join(' '),
          r.cells[col],
        ])
    )
  );
/** The tax lines under a book, for payments posted before issue 263. */
const under = (b: Any) =>
  b.sections.flatMap((s: Any) =>
    (s.oldWriteOffTax ?? []).map((x: Any) => [x.kind, x.amount])
  );
const tied = (b: Any) => b.checks.every((c: Any) => c.ties);

test('a micro-enterprise: VAT held until payment is no longer shown as paid to the tax office', async (t) => {
  const seen: Record<string, Any> = {};
  for (const way of ['old', 'new'] as Way[]) {
    const c = await company('micro', FROM, TO, ['deduction', 'taxableIncome']);
    await c.pay({
      way,
      date: '2026-08-03',
      net: 100000,
      off: 10000,
      held: true,
    });
    const b = await c.book('VN-S3b-DNSN', FROM, TO);
    t.ok(tied(b), `S3b-DNSN, ${way}: ties to the trial balance`);
    seen[way] = fixed(b, 'vatOutput');
  }
  t.deepEqual(
    seen.old,
    {
      openingPayable: '0.00',
      total: '20000.00',
      payable: '20000.00',
      paid: '10000.00',
      closingPayable: '10000.00',
    },
    'old: the period’s tax 10,000 too high, and 10,000 shown as paid'
  );
  t.deepEqual(
    seen.new,
    {
      openingPayable: '0.00',
      total: '10000.00',
      payable: '10000.00',
      paid: '0.00',
      closingPayable: '10000.00',
    },
    'new: 10,000 for the period, none paid; the closing is the same'
  );
});

test('S3b-DNSN, the input side: VAT held on a bill is no longer shown as refunded', async (t) => {
  for (const [code, old] of [
    // An income account: the old book read the money coming back as a refund
    // and counted the input tax twice.
    ['711', { total: '20000.00', payable: '20000.00', refunded: '10000.00' }],
    // A cost account: it read as a purchase return, and was right.
    ['6422', { total: '10000.00', payable: '10000.00', refunded: '0.00' }],
  ] as [string, Record<string, string>][])
    for (const way of ['old', 'new'] as Way[]) {
      const c = await company(
        'micro',
        FROM,
        TO,
        ['deduction', 'taxableIncome'],
        code
      );
      await c.pay({
        way,
        out: true,
        date: '2026-08-03',
        net: 100000,
        off: 10000,
        held: true,
      });
      const b = await c.book('VN-S3b-DNSN', FROM, TO);
      t.ok(tied(b), `${code}, ${way}: ties`);
      t.deepEqual(
        fixed(b, 'vatInput'),
        {
          openingCarried: '0.00',
          ...(way === 'old'
            ? old
            : { total: '10000.00', payable: '10000.00', refunded: '0.00' }),
          closingCarried: '10000.00',
        },
        `${code}, ${way}: input tax, line (2), refunded, closing`
      );
      t.deepEqual(
        under(b),
        way === 'old' && code === '711' ? [['refunded', '10000.00']] : [],
        `${code}, ${way}: the line under the book`
      );
    }
});

test('S1, S2a and S3b-DNSN with an old payment and a new one in one period: the line names the old one’s amount only', async (t) => {
  for (const [id, group, kind] of [
    ['VN-S1-DNSN', ['revenuePercent', 'revenuePercent'], 'payable'],
    ['VN-S2a-DNSN', ['revenuePercent', 'taxableIncome'], 'paid'],
    ['VN-S3b-DNSN', ['deduction', 'taxableIncome'], 'paid'],
  ] as [string, [string, string], string][]) {
    const c = await company('micro', FROM, TO, group);
    const at = { net: 100000, off: 10000, held: true };
    await c.pay({ ...at, way: 'new', date: '2026-08-03' });
    t.deepEqual(under(await c.book(id, FROM, TO)), [], `${id}: new, no line`);
    await c.pay({
      way: 'old',
      date: '2026-08-04',
      net: 50000,
      off: 4000,
      held: true,
    });
    const b = await c.book(id, FROM, TO);
    t.ok(tied(b), `${id}: ties`);
    t.deepEqual(under(b), [[kind, '4000.00']], `${id}: ${kind}, 4,000`);
    t.deepEqual(
      under(await c.book(id, FROM, '2026-08-03')),
      [],
      `${id}: a period before it, no line`
    );
    const { csv } = (
      await invokeAgentTool(c.fyo, 'get_accounting_book', {
        book: id,
        fromDate: FROM,
        toDate: TO,
        format: 'csv',
      })
    ).result as Any;
    const words = b.sections.flatMap((s: Any) => s.oldWriteOffTax ?? [])[0]
      .words;
    t.ok(
      csv.includes(words.local) && csv.includes(words.en.slice(0, 20)),
      `${id}: in the CSV, in both languages`
    );
  }
});

test('a micro-enterprise: the revenue books’ tax due, the same way', async (t) => {
  // The VAT held becomes due (10,000); nothing is paid to the tax office.
  for (const [id, group, expected] of [
    [
      'VN-S1-DNSN',
      ['revenuePercent', 'revenuePercent'],
      { 'payable vat': ['20000.00', '10000.00'] },
    ],
    [
      'VN-S2a-DNSN',
      ['revenuePercent', 'taxableIncome'],
      {
        'payable vat': ['20000.00', '10000.00'],
        paid: ['10000.00', '0.00'],
      },
    ],
    // The write-off is a cost of 10,000 both ways ("2."); its kind moves
    // from a split by what paid for it to (e), as S2c-HKD's does.
    [
      'VN-S2b-DNSN',
      ['deduction', 'taxableIncome'],
      {
        'groupTotal d)': ['769.00', '0.00'],
        'groupTotal e)': ['9231.00', '10000.00'],
      },
    ],
    ['VN-S3a-DNSN', ['deduction', 'revenuePercent'], {}],
  ] as [string, [string, string], Record<string, string[]>][]) {
    const got: Any[] = [];
    for (const way of ['old', 'new'] as Way[]) {
      const c = await company('micro', FROM, TO, group);
      await c.pay({
        way,
        date: '2026-08-03',
        net: 100000,
        off: 10000,
        held: true,
      });
      const b = await c.book(id, FROM, TO);
      t.ok(tied(b), `${id}, ${way}: ties`);
      got.push(fixed(b, 'amount'));
    }
    const moved = Object.fromEntries(
      Object.keys({ ...got[0], ...got[1] })
        .filter((k) => got[0][k] !== got[1][k])
        .map((k) => [k, [got[0][k], got[1][k]]])
    );
    t.deepEqual(
      moved,
      expected,
      `${id}: what moves, old and new; every other figure, the closing too, is the same`
    );
  }
});

test('S2d-DNSN and S2e-HKD: the line under the cash section, for an old payment only', async (t) => {
  const micro = await company('micro', FROM, TO, [
    'revenuePercent',
    'taxableIncome',
  ]);
  const house = await company('household', '2026-01-01', '2026-12-31');
  for (const [c, id] of [
    [micro, 'VN-S2d-DNSN'],
    [house, 'VN-S2e-HKD'],
  ] as [Co, string][]) {
    await c.pay({ way: 'new', date: '2026-08-03', net: 50000, off: 5000 });
    const none = await c.book(id, '2026-08-01', '2026-08-31');
    t.notOk(
      none.sections.some((s: Any) => s.oldWriteOffs),
      `${id}: a new payment, no line`
    );
    await c.pay({ way: 'old', date: '2026-08-04', net: 110000, off: 10000 });
    const b = await c.book(id, '2026-08-01', '2026-08-31');
    t.deepEqual(
      b.sections
        .filter((s: Any) => s.oldWriteOffs)
        .map((s: Any) => [s.account.code, s.oldWriteOffs.amount]),
      [['1111', '10000.00']],
      `${id}: 10,000 on 1111`
    );
    t.ok(tied(b), `${id} ties`);
  }
});

test('a household’s year with tax due: only the split between (d) and (e) moves', async (t) => {
  const M = 1_000_000;
  const year = async (first: Way, second: Way) => {
    const c = await company('household', '2026-01-01', '2026-12-31');
    for (const body of [
      {
        householdTaxStatus: {
          status: 'taxableIncome',
          effectiveFrom: '2026-01-01',
        },
      },
      {
        householdTaxSetup: {
          year: 2026,
          lines: [{ businessLine: 'services', sectorGroup: 'services' }],
        },
      },
    ])
      await settings(c.fyo, body);
    await c.pay({ way: first, date: '2026-03-03', net: 1100 * M, off: 10 * M });
    await c.pay({ way: second, date: '2026-05-03', net: 880 * M, off: 8 * M });
    const s = (await householdIncomeSettlement(c.fyo, 2026)) as Any;
    const b = await c.book('VN-S2c-HKD', '2026-01-01', '2026-12-31');
    t.ok(tied(b), `S2c-HKD ties (${first}, ${second})`);
    return Object.fromEntries(
      (s.form?.lines ?? s.lines).map((l: Any) => [l.code, l.amount])
    ) as Record<string, string>;
  };
  const old = await year('old', 'old');
  const now = await year('new', 'new');
  const mixed = await year('old', 'new');
  t.ok(Number(old['13']) > 0, `tax is due: [13] ${old['13']}`);
  for (const [name, got] of [
    ['new', now],
    ['one of each', mixed],
  ] as [string, Record<string, string>][]) {
    t.deepEqual(
      Object.keys(old).filter((k) => old[k] !== got[k]),
      ['10d', '10e'],
      `${name}: every line but the two kinds is the same`
    );
    for (const k of ['10', '11', '13'])
      t.equal(got[k], old[k], `${name}: ${k} ${old[k]}`);
  }
  t.equal(Number(now['10e']), 18 * M, 'new: all 18,000,000 in (e)');
  t.equal(
    Number(mixed['10d']) + Number(mixed['10e']),
    18 * M,
    'one of each: the old one keeps its split, nothing is lost'
  );
});

test('the write-off repair at opening leaves every right payment alone, old or new, and logs none', async (t) => {
  const c = await company('tt133', '2026-01-01', '2026-12-31');
  const at = { way: 'new' as Way, date: '2026-08-03', net: 100000 };
  const shapes: Record<string, number> = {};
  for (const out of [false, true])
    for (const [what, held, off] of [
      ['in full', false, 100000],
      ['usual', false, 10000],
      ['in full, tax held', true, 110000],
      ['usual, tax held', true, 10000],
    ] as [string, boolean, number][]) {
      const name = await c.pay({ ...at, out, held, off });
      const rows = await c.fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['name'],
        filters: { referenceType: 'Payment', referenceName: name },
      });
      shapes[`${out ? 'out' : 'in'}, ${what}`] = rows.length;
    }
  t.deepEqual(
    shapes,
    {
      'in, in full': 2,
      'in, usual': 3,
      'in, in full, tax held': 4,
      'in, usual, tax held': 5,
      'out, in full': 2,
      'out, usual': 3,
      'out, in full, tax held': 4,
      'out, usual, tax held': 5,
    },
    'rows of each'
  );
  // And as posted until issue 263, the tax held or not.
  for (const out of [false, true])
    for (const held of [false, true])
      await c.pay({ ...at, way: 'old', out, held, off: 10000 });
  t.deepEqual(
    await planWriteOffRepair(c.fyo),
    { repaired: [], changes: [], notRepaired: [] },
    'nothing changed, nothing logged, old or new'
  );
});

test('teardown', async () => {
  for (const f of opened) await f.close();
  delete process.env.PACIOLI_APPROVER_TOKEN;
});
