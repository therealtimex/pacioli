/**
 * Issue 219: a gift on a discounted invoice is what the donor was charged
 * and paid, in the donor list, its check and the letter (IRS Publication
 * 1771: "the amount of any monetary contribution"). Synthetic data only.
 */
import { Invoice as InvoiceModel } from 'models/baseModels/Invoice/Invoice';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ensureCardClearingAccounts } from 'models/cardClearing/accounts';
import { acknowledgmentsOf } from 'models/regionalModels/us/donorAcknowledgment';
import { recordedLetter, setDonorSettlementPurpose } from '../tools/donors';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { firstOfEach } from './triedTwice360';

const twice = firstOfEach();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
let seq = 0;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, {
    idempotencyKey: `donors219-${++seq}`,
    agentId: 'test-agent',
    reason: 'test',
    ...input,
  });
const cents = (v: unknown) => Math.round(Number(v) * 100);

interface L {
  item: string;
  rate: number;
  quantity?: number;
  percent?: number;
  /** Off each unit. */
  off?: number;
  tax?: string;
}
const GIFT = 'Festival Sponsorship';
const SECOND = 'Spring Appeal';
const SHOP = 'Gift Shop Item';

/** A posted invoice to a donor of its own. */
async function sell(donor: string, date: string, lines: L[], extra: Any = {}) {
  if (!(await fyo.db.exists('Party', donor)))
    await fyo.doc.getNewDoc('Party', { name: donor, role: 'Customer' }).sync();
  const [debtors] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Receivable', isGroup: false },
  })) as { name: string }[];
  const inv = fyo.doc.getNewDoc('SalesInvoice', {
    party: donor,
    account: debtors.name,
    date,
    ...extra,
    items: lines.map((l) => ({
      item: l.item,
      quantity: l.quantity ?? 1,
      rate: fyo.pesa(l.rate),
      ...(l.tax ? { tax: l.tax } : {}),
      ...(l.percent ? { itemDiscountPercent: l.percent } : {}),
      ...(l.off
        ? { setItemDiscountAmount: true, itemDiscountAmount: fyo.pesa(l.off) }
        : {}),
    })),
  }) as Invoice;
  await inv.sync();
  await inv.submit();
  return inv;
}
async function pay(invoice: string, date: string, amount: string) {
  const p = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice,
    date,
    amount,
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
  });
  await (await fyo.doc.getDoc('Payment', p.payment.name)).submit();
}
async function giveBack(inv: Invoice, date: string, only?: string) {
  const back = (await inv.getReturnDoc()) as Any;
  if (only)
    for (const row of [...back.items])
      if (row.item !== only) await back.remove('items', row.idx);
  await back.setMultiple({ date, returnReason: 'test' });
  await back.sync();
  await back.submit();
  return back as Invoice;
}
const list = async (year: number, party: string) =>
  (await read('get_donor_contributions', { year, party })).donors[0];
const value = (inv: Invoice, v: string, row?: string) =>
  write('set_contribution_value', {
    schemaName: 'SalesInvoice',
    name: inv.name,
    ...(row ? { row } : {}),
    value: v,
    description: '2 festival tickets',
  });

test('setup: a US company with contribution accounts', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Example Community Fund',
      fiscalYearStart: '2026-01-01',
    }),
    fyo
  );
  const settings = fyo.singles.AccountingSettings!;
  await settings.setAndSync('enableDiscounting', true);
  await write('update_accounting_settings', { enablePartialPayment: true });
  const of = async (rootType: string, isGroup: boolean) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType, isGroup },
        orderBy: 'lft',
        order: 'asc',
      })) as { name: string }[]
    )[0].name;
  const expense = await of('Expense', false);
  await settings.setAndSync('discountAccount', expense);
  await write('create_account', {
    name: 'Donations',
    parentAccount: await of('Income', true),
    isGroup: true,
  });
  for (const name of ['Gifts', 'Gift Shop Sales'])
    await write('create_account', {
      name,
      parentAccount: 'Donations',
      isGroup: false,
    });
  await write('set_account_contribution', {
    account: 'Donations',
    contribution: 'Cash',
  });
  await write('set_account_contribution', {
    account: 'Gift Shop Sales',
    contribution: 'None',
  });
  await fyo.doc
    .getNewDoc('Account', {
      name: 'Sales Tax Payable',
      rootType: 'Liability',
      accountType: 'Tax',
      parentAccount: await of('Liability', true),
      isGroup: false,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Sales tax 8',
      details: [{ account: 'Sales Tax Payable', rate: 8 }],
    })
    .sync();
  for (const [name, incomeAccount] of [
    [GIFT, 'Gifts'],
    [SECOND, 'Gifts'],
    [SHOP, 'Gift Shop Sales'],
  ])
    await fyo.doc
      .getNewDoc('Item', {
        name,
        for: 'Sales',
        itemType: 'Service',
        incomeAccount,
        expenseAccount: expense,
        rate: fyo.pesa(1),
      })
      .sync();
  t.pass('set up');
  t.end();
});

test('issue 219: a gift of 1,000 at 50 % off: paid, part-paid, unpaid', async (t) => {
  for (const [how, line, extra] of [
    ['a percent off the line', { percent: 50 }, {}],
    ['an amount off the line', { off: 500 }, {}],
    ['a percent off the invoice', {}, { discountPercent: 50 }],
    [
      'an amount off the invoice',
      {},
      { setDiscountAmount: true, discountAmount: fyo.pesa(500) },
    ],
    ['after tax', { percent: 50 }, { discountAfterTax: true }],
  ] as [string, Partial<L>, Any][]) {
    const lines = [{ item: GIFT, rate: 1000, ...line }];
    const paid = await sell(`Paid, ${how}`, '2026-05-05', lines, extra);
    t.equal(paid.grandTotal!.float, 500, `${how}: charged 500`);
    await pay(paid.name!, '2026-05-06', '500.00');
    const a = await list(2026, `Paid, ${how}`);
    t.deepEqual(
      [a.total, a.deductible, a.letter.total, a.pledged],
      ['500.00', '500.00', '500.00', '0.00'],
      `${how}: 500 in the list and the letter`
    );
    t.equal(
      a.contributions[0].lines[0].amount,
      '500.00',
      `${how}: and on its line`
    );

    const part = await sell(`Part, ${how}`, '2026-05-05', lines, extra);
    await pay(part.name!, '2026-12-31', '250.00');
    await pay(part.name!, '2027-01-02', '250.00');
    const y1 = await list(2026, `Part, ${how}`);
    const y2 = await list(2027, `Part, ${how}`);
    t.deepEqual(
      [y1.total, y1.pledged, y2.total, y2.pledged],
      ['250.00', '250.00', '250.00', '0.00'],
      `${how}: each year what was paid in it`
    );

    await sell(`Unpaid, ${how}`, '2026-05-05', lines, extra);
    const none = await list(2026, `Unpaid, ${how}`);
    t.deepEqual(
      [none.total, none.contributions.length, none.pledges[0].pledged],
      ['0.00', 0, '500.00'],
      `${how}: unpaid is a pledge of 500, in no letter`
    );
  }
  t.end();
});

test('issue 219: what the donor got comes off what was paid, never below zero', async (t) => {
  const inv = await sell('Two years', '2026-12-01', [
    { item: GIFT, rate: 1000, percent: 50 },
  ]);
  await value(inv, '120.00');
  await pay(inv.name!, '2026-12-15', '125.00');
  await pay(inv.name!, '2027-01-10', '375.00');
  const of = async (y: number) => {
    const d = await list(y, 'Two years');
    return [d.total, d.valueInReturn, d.deductible];
  };
  t.deepEqual(await of(2026), ['125.00', '30.00', '95.00'], '2026: a quarter');
  t.deepEqual(await of(2027), ['375.00', '90.00', '285.00'], '2027: the rest');

  const small = await sell('Worth more', '2026-12-01', [
    { item: GIFT, rate: 1000, percent: 90 },
  ]);
  await value(small, '120.00');
  await pay(small.name!, '2026-12-15', '100.00');
  const d = await list(2026, 'Worth more');
  t.deepEqual(
    [d.total, d.valueInReturn, d.deductible, d.letter.deductible],
    ['100.00', '120.00', '0.00', '0.00'],
    'paid 100, got 120 back: nothing is deductible'
  );
  t.end();
});

test('issue 219: several gifts on one invoice add up to what was paid, to the cent', async (t) => {
  const lines: L[] = [
    { item: GIFT, rate: 33.33, quantity: 3, percent: 7 },
    { item: SECOND, rate: 100.01, off: 0.35 },
    { item: GIFT, rate: 19.99 },
  ];
  const inv = await sell('Several', '2026-03-03', lines, {
    discountPercent: 11,
  });
  const grand = cents(inv.grandTotal!.float);
  const parts = [1001, 3333, 77];
  parts.push(grand - parts.reduce((a, b) => a + b, 0));
  const years = [2026, 2027, 2028, 2029];
  for (const [i, p] of parts.entries())
    await pay(inv.name!, `${years[i]}-06-01`, (p / 100).toFixed(2));
  const got: number[] = [];
  for (const y of years) got.push(cents((await list(y, 'Several')).total));
  t.deepEqual(got, parts, 'each year is exactly what was paid in it');
  const rows = (await list(2029, 'Several')).contributions[0].lines;
  t.equal(rows.length, 3, 'three gifts');
  t.equal(
    rows.reduce((a: number, l: Any) => a + cents(l.amount), 0),
    grand,
    'and the lines add up to the invoice'
  );
  t.end();
});

test('issue 219: beside other goods, a tax, and points off', async (t) => {
  // 1,000 gift at 50 % off, 500 of goods at full price, 8 % tax on them.
  const inv = await sell('Mixed', '2026-04-04', [
    { item: GIFT, rate: 1000, percent: 50 },
    { item: SHOP, rate: 500, tax: 'Sales tax 8' },
  ]);
  t.equal(inv.grandTotal!.float, 1040, '500 + 500 + 40');
  await pay(inv.name!, '2026-04-05', '520.00');
  const d = await list(2026, 'Mixed');
  t.deepEqual(
    [d.total, d.pledged],
    ['250.00', '250.00'],
    'half paid: half of the 500'
  );
  t.end();
});

test('issue 219: a credit note on a discounted gift', async (t) => {
  const inv = await sell(
    'Returned part',
    '2026-04-04',
    [
      { item: GIFT, rate: 1000, percent: 50 },
      { item: SECOND, rate: 200 },
    ],
    { discountPercent: 10 }
  );
  t.equal(inv.grandTotal!.float, 630, '450 + 180');
  await pay(inv.name!, '2026-04-05', '630.00');
  await giveBack(inv, '2026-05-01', SECOND);
  const d = await list(2026, 'Returned part');
  t.deepEqual(
    [d.contributions[0].invoiced, d.contributions[0].returns[0].amount],
    ['450.00', '-180.00'],
    'the credit note takes off what that gift was charged'
  );
  const whole = await sell('Returned whole', '2026-04-04', [
    { item: GIFT, rate: 1000, percent: 50 },
  ]);
  await pay(whole.name!, '2026-04-05', '500.00');
  await giveBack(whole, '2026-05-01');
  const w = await list(2026, 'Returned whole');
  t.deepEqual([w.total, w.letter.total], ['0.00', '0.00'], 'all given back');

  const later = await sell('Returned later', '2026-04-04', [
    { item: GIFT, rate: 1000, percent: 50 },
  ]);
  await pay(later.name!, '2026-04-05', '500.00');
  await giveBack(later, '2027-05-01');
  t.deepEqual(
    [
      (await list(2027, 'Returned later')).total,
      (await list(2027, 'Returned later')).adjustments[0].inLetter,
    ],
    ['-500.00', false],
    'given back the year after: an adjustment there, in no letter'
  );
  t.end();
});

test('issue 219: a letter already made stays; the list gives both figures; a new one can be made', async (t) => {
  const party = 'Old letter';
  const inv = await sell(party, '2026-06-06', [
    { item: GIFT, rate: 1000, percent: 50 },
  ]);
  await pay(inv.name!, '2026-06-07', '500.00');
  // As an earlier version recorded it.
  const covered = [
    {
      schemaName: 'SalesInvoice',
      name: inv.name,
      date: '2026-06-07',
      amount: '1000.00',
      valueInReturn: '0.00',
      deductible: '1000.00',
      description: null,
    },
  ];
  await fyo.doc
    .getNewDoc('DonorAcknowledgment', {
      name: 'DACK-2026-9001',
      party,
      year: 2026,
      date: '2026-12-01',
      covered: JSON.stringify(covered),
      total: fyo.pesa(1000),
      valueInReturn: fyo.pesa(0),
      deductible: fyo.pesa(1000),
      letterSha256: 'x',
      producedBy: 'test',
      reason: 'test',
    })
    .sync();
  const before = (await list(2026, party)).contributions[0];
  t.deepEqual(
    [before.amount, before.acknowledged, before.madeFor],
    [
      '500.00',
      false,
      {
        acknowledgment: 'DACK-2026-9001',
        amount: '1000.00',
        valueInReturn: '0.00',
      },
    ],
    'both figures: 500 received, the letter says 1,000'
  );
  const check = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.ok(
    JSON.stringify(check.missingAcknowledgment ?? check).includes(inv.name!),
    'the check asks for a letter again'
  );
  t.deepEqual(
    check.lettersToCorrect.map((x: Any) => [
      x.name,
      x.amount,
      x.letter,
      x.letterAmount,
    ]),
    [[inv.name, '500.00', 'DACK-2026-9001', '1000.00']],
    'a letter to correct, with both figures'
  );
  t.equal(check.ok, false, 'not ok');
  const letter = await write('print_donor_letter', { party, year: 2026 });
  t.ok(letter.acknowledgment !== 'DACK-2026-9001', 'a letter of its own');
  const acks = await acknowledgmentsOf(fyo, 2026, party);
  t.deepEqual(acks[0].covered, covered, 'the first one is as it was sent');
  t.equal(acks[1].covered[0].amount, '500.00', 'the new one says 500');
  const after = (await list(2026, party)).contributions[0];
  const again = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.notOk(
    again.lettersToCorrect.some((x: Any) => x.party === party),
    'nothing to correct once the new one is made'
  );
  t.deepEqual([after.acknowledged, after.madeFor], [true, null], 'now covered');
  t.end();
});

test('issue 219: the discount on a contribution account, and discounting switched off later', async (t) => {
  const s = fyo.singles.AccountingSettings!;
  const was = s.discountAccount;
  await s.setAndSync('discountAccount', 'Gifts');
  const inv = await sell('Same account', '2026-07-07', [
    { item: GIFT, rate: 1000, percent: 50 },
  ]);
  await pay(inv.name!, '2026-07-08', '500.00');
  t.equal((await list(2026, 'Same account')).total, '500.00', 'taken off once');
  await s.setAndSync('discountAccount', was as string);
  await s.setAndSync('enableDiscounting', false);
  t.equal(
    (await list(2026, 'Same account')).total,
    '500.00',
    'a posted invoice keeps the discounting it posted with'
  );
  await s.setAndSync('enableDiscounting', true);
  t.end();
});

test('issue 219: an invoice posted before its discount came off each line’s tax base', async (t) => {
  // As posted then: the tax on the full 1,500, the discount on its own row.
  const proto = InvoiceModel.prototype as Any;
  const way = proto.taxBaseWay;
  proto.taxBaseWay = async () => 'old';
  let inv: Invoice;
  try {
    inv = await sell(
      'Before 122',
      '2026-08-08',
      [
        { item: GIFT, rate: 1000, tax: 'Sales tax 8' },
        { item: SHOP, rate: 500, tax: 'Sales tax 8' },
      ],
      { discountPercent: 50 }
    );
  } finally {
    proto.taxBaseWay = way;
  }
  const grand = inv.grandTotal!.float;
  const tax = (inv.taxes ?? []).reduce((a, r) => a + r.amount!.float, 0);
  t.equal(tax, 120, 'taxed on 1,500: the old way');
  await pay(inv.name!, '2026-08-09', grand.toFixed(2));
  t.equal(
    cents((await list(2026, 'Before 122')).total),
    Math.round(((grand - tax) * 100 * 2) / 3),
    'the gift is two thirds of what was charged before tax'
  );
  t.end();
});

test('issue 219: points used are not money given; another currency', async (t) => {
  const [expense] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: false },
  })) as { name: string }[];
  const program = fyo.doc.getNewDoc('LoyaltyProgram', {
    name: 'Friends',
    isEnabled: true,
    fromDate: new Date('2026-01-01'),
    toDate: new Date('2099-01-01'),
    conversionFactor: 1,
    expenseAccount: expense.name,
  });
  await program.append('collectionRules', {
    tierName: 'Base',
    collectionFactor: 0.5,
    minimumTotalSpent: 1,
  });
  await program.sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'With points',
      role: 'Customer',
      loyaltyProgram: 'Friends',
    })
    .sync();
  await sell('With points', '2026-03-03', [{ item: SHOP, rate: 1000 }]);
  const points = await sell(
    'With points',
    '2026-03-04',
    [{ item: GIFT, rate: 300 }],
    { redeemLoyaltyPoints: true, loyaltyPoints: 50 }
  );
  t.equal(points.grandTotal!.float, 250, '300 less 50 points');
  await pay(points.name!, '2026-03-05', '250.00');
  t.equal((await list(2026, 'With points')).total, '250.00', '250 given');

  await fyo.doc
    .getNewDoc('Party', {
      name: 'In euros',
      role: 'Customer',
      currency: 'EUR',
    })
    .sync();
  const euros = await sell(
    'In euros',
    '2026-03-04',
    [
      { item: GIFT, rate: 10.01, percent: 50 },
      { item: SECOND, rate: 10.01, percent: 50 },
      { item: GIFT, rate: 10.01, percent: 50 },
    ],
    { currency: 'EUR', exchangeRate: 1.117 }
  );
  const base = euros.baseGrandTotal!.round(2);
  const gift = (await list(2026, 'In euros')).pledges[0];
  t.deepEqual([gift.invoiced, gift.pledged], [base, base], 'in dollars');
  t.end();
});

test('issue 219: a gift with a part written off is named, with the amount', async (t) => {
  const [expense] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { rootType: 'Expense', isGroup: false },
  })) as { name: string }[];
  await fyo.singles.AccountingSettings!.setAndSync(
    'writeOffAccount',
    expense.name
  );
  const settle = async (
    inv: Invoice,
    date: string,
    amount: string,
    writeoff: number
  ) => {
    const p = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: inv.name,
      date,
      amount,
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    const doc = await fyo.doc.getDoc('Payment', p.payment.name);
    await doc.setMultiple({ writeoff: fyo.pesa(writeoff) });
    await doc.sync();
    await doc.submit();
  };
  const gift = async (year: number, party: string) => {
    const c = (await list(year, party)).contributions[0];
    return [c.amount, c.writtenOff, c.unresolved];
  };

  const one = await sell('Fee', '2026-05-05', [{ item: GIFT, rate: 1000 }]);
  await settle(one, '2026-05-06', '1000.00', 29);
  t.deepEqual(
    await gift(2026, 'Fee'),
    ['971.00', '29.00', '29.00'],
    'an unclassified write-off is not presented as given'
  );

  // Half off, beside goods of 500: half of what was paid is the gift's.
  const mixed = await sell('Mixed off', '2026-05-05', [
    { item: GIFT, rate: 1000, percent: 50 },
    { item: SHOP, rate: 500 },
  ]);
  await settle(mixed, '2026-12-06', '400.00', 100);
  await settle(mixed, '2027-01-06', '600.00', 0);
  t.deepEqual(
    await gift(2026, 'Mixed off'),
    ['150.00', '50.00', '50.00'],
    'an unclassified part of a mixed gift is held apart'
  );
  t.deepEqual(
    await gift(2027, 'Mixed off'),
    ['300.00', '0.00', '0.00'],
    'and none the year after'
  );

  const entry = await sell('By entry', '2026-05-05', [
    { item: GIFT, rate: 1000 },
  ]);
  const j = await write('create_draft_journal_entry', {
    date: '2026-05-07',
    userRemark: 'settled',
    lines: [
      { account: 'Cash', debit: '600.00' },
      { account: expense.name, debit: '400.00' },
      {
        account: entry.account,
        credit: '1000.00',
        party: 'By entry',
        against: { schemaName: 'SalesInvoice', name: entry.name },
      },
    ],
  });
  await (await fyo.doc.getDoc('JournalEntry', j.name)).submit();
  t.deepEqual(
    await gift(2026, 'By entry'),
    ['600.00', '400.00', '400.00'],
    'a journal entry expense is unknown too'
  );

  const check = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.deepEqual(
    check.writtenOff.map((w: Any) => [w.party, w.name, w.writtenOff]).sort(),
    [
      ['By entry', entry.name, '400.00'],
      ['Fee', one.name, '29.00'],
      ['Mixed off', mixed.name, '50.00'],
    ],
    'the check before a letter names each'
  );
  t.equal(check.ok, false, 'unknown settlements keep the check open');
  t.equal(check.unresolvedSettlements.length, 3, 'each unknown gift is listed');
  t.ok(/owner-confirmed/.test(check.writtenOffNote), 'requires an explicit choice');
  const all = await read('get_donor_contributions', { year: 2026 });
  t.equal(all.writtenOff.length, 3, 'the list too');
  let held: Any;
  try {
    await write('print_donor_letter', { party: 'Fee', year: 2026 });
  } catch (e) {
    held = e;
  }
  t.ok(held, 'unknown write-off holds the entire letter');
  const review = (await list(2026, 'Fee')).contributions[0].settlementReviews[0];
  const marked = await twice.run(fyo, 'donor-settlement-purpose', () => setDonorSettlementPurpose(
    fyo,
    {
      invoice: String(one.name),
      sourceType: review.sourceType,
      sourceName: review.sourceName,
      sourceRow: review.sourceRow,
      purpose: 'processor_fee',
      evidence: 'Synthetic processor record shows gross 1000 and fee 29',
    },
    { by: 'test-owner', reason: 'reviewed processor record', key: `test-220-${++seq}`, tool: 'test' }
  ));
  t.ok(marked.auditRecord, 'owner choice leaves an audit record');
  t.deepEqual(await gift(2026, 'Fee'), ['1000.00', '29.00', '0.00'], 'confirmed fee keeps gross');
  const letter = await write('print_donor_letter', {
    party: 'Fee',
    year: 2026,
  });
  t.deepEqual(
    letter.writtenOff.map((w: Any) => w.writtenOff),
    ['29.00'],
    'and the letter’s answer'
  );
  t.equal(letter.covered[0].amount, '1000.00', 'confirmed gross card charge in the letter');
  await setDonorSettlementPurpose(
    fyo,
    {
      invoice: String(one.name),
      sourceType: review.sourceType,
      sourceName: review.sourceName,
      sourceRow: review.sourceRow,
      purpose: 'forgiven',
      evidence: 'Synthetic correction: bank record proves only 971 paid',
    },
    { by: 'test-owner', reason: 'corrected evidence', key: `test-220-${++seq}`, tool: 'test' }
  );
  t.deepEqual(await gift(2026, 'Fee'), ['971.00', '29.00', '0.00'], 'forgiven part excluded');
  const corrected = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.ok(
    corrected.lettersToCorrect.some((c: Any) => c.party === 'Fee'),
    'old letter is marked for correction'
  );
  t.equal(
    (await recordedLetter(fyo, letter.acknowledgment)).covered[0].amount,
    '1000.00',
    'the earlier letter keeps its original snapshot'
  );
  await setDonorSettlementPurpose(fyo, {
    invoice: String(one.name), sourceType: review.sourceType,
    sourceName: review.sourceName, sourceRow: review.sourceRow,
    purpose: 'unknown', evidence: 'Synthetic correction back to unresolved pending the donor record',
  }, { by: 'test-owner', reason: 'corrected to unresolved', key: `test-220-${++seq}`, tool: 'test' });
  const correctedUnknown = (await list(2026, 'Fee')).contributions[0].settlementReviews[0];
  t.equal(correctedUnknown.purpose, 'unknown', 'corrected purpose remains unresolved');
  t.equal(correctedUnknown.evidence, 'Synthetic correction back to unresolved pending the donor record',
    'the live donors read keeps saved evidence on an unknown correction');
  t.equal(correctedUnknown.setBy, 'test-owner', 'the live read keeps the correcting actor');
  t.ok(correctedUnknown.setAt, 'the live read keeps the correction date');
  const none = await read('get_donor_contributions', {
    year: 2026,
    party: 'In euros',
  });
  t.notOk('writtenOff' in none, 'nothing said where there is none');
  const entryReview = (await list(2026, 'By entry')).contributions[0].settlementReviews[0];
  await setDonorSettlementPurpose(fyo, {
    invoice: String(entry.name), sourceType: entryReview.sourceType,
    sourceName: entryReview.sourceName, sourceRow: entryReview.sourceRow,
    purpose: 'forgiven', evidence: 'Synthetic owner record confirms this part was forgiven',
  }, { by: 'test-owner', reason: 'reviewed journal settlement', key: `test-220-${++seq}`, tool: 'test' });
  const stillVisible = (await list(2026, 'By entry')).contributions[0];
  t.equal(stillVisible.amount, '600.00', 'forgiven part does not count');
  t.equal(stillVisible.settlementReviews[0].purpose, 'forgiven', 'the reviewed row remains visible');
  const allForgiven = await sell('All forgiven', '2026-08-01', [{ item: GIFT, rate: 1000 }]);
  const fullEntry = await write('create_draft_journal_entry', {
    date: '2026-08-02', userRemark: 'synthetic full forgiveness',
    lines: [
      { account: expense.name, debit: '1000.00' },
      { account: allForgiven.account, credit: '1000.00', party: 'All forgiven',
        against: { schemaName: 'SalesInvoice', name: allForgiven.name } },
    ],
  });
  await (await fyo.doc.getDoc('JournalEntry', fullEntry.name)).submit();
  const fullReview = (await list(2026, 'All forgiven')).contributions[0].settlementReviews[0];
  await setDonorSettlementPurpose(fyo, {
    invoice: String(allForgiven.name), sourceType: fullReview.sourceType,
    sourceName: fullReview.sourceName, sourceRow: fullReview.sourceRow,
    purpose: 'processor_fee', evidence: 'Synthetic initial record showed a gross donor charge',
  }, { by: 'test-owner', reason: 'initial classification', key: `test-220-${++seq}`, tool: 'test' });
  const oldFullLetter = await write('print_donor_letter', { party: 'All forgiven', year: 2026 });
  t.equal(oldFullLetter.covered[0].amount, '1000.00', 'the old letter recorded the initial amount');
  await setDonorSettlementPurpose(fyo, {
    invoice: String(allForgiven.name), sourceType: fullReview.sourceType,
    sourceName: fullReview.sourceName, sourceRow: fullReview.sourceRow,
    purpose: 'forgiven', evidence: 'Synthetic owner record confirms no payment was received',
  }, { by: 'test-owner', reason: 'reviewed full forgiveness', key: `test-220-${++seq}`, tool: 'test' });
  const zeroGift = (await list(2026, 'All forgiven')).contributions[0];
  t.equal(zeroGift.amount, '0.00', 'no part is counted after full forgiveness');
  t.equal(zeroGift.settlementReviews[0].purpose, 'forgiven', 'the zero-amount reviewed row remains discoverable');
  const zeroCheck = await read('get_donor_acknowledgment_check', { year: 2026 });
  const manual = zeroCheck.lettersToCorrect.find((row: Any) => row.party === 'All forgiven');
  t.ok(manual?.manualCorrection, 'the prior letter stays in a manual-correction state');
  t.deepEqual([manual?.letter, manual?.letterAmount, manual?.amount],
    [oldFullLetter.acknowledgment, '1000.00', '0.00'], 'prior and current amounts are named');
  let zeroRefusal: Any;
  try { await write('print_donor_letter', { party: 'All forgiven', year: 2026 }); }
  catch (e) { zeroRefusal = e; }
  t.equal(zeroRefusal?.details?.code, 'DONOR_MANUAL_CORRECTION_REQUIRED',
    'a distinct refusal, not a zero-dollar letter');
  t.equal((await recordedLetter(fyo, oldFullLetter.acknowledgment)).covered[0].amount,
    '1000.00', 'the earlier letter snapshot remains immutable');
  const otherGift = await sell('All forgiven', '2026-09-01', [{ item: GIFT, rate: 200 }]);
  await pay(String(otherGift.name), '2026-09-02', '200.00');
  const replacement = await write('print_donor_letter', { party: 'All forgiven', year: 2026 });
  t.deepEqual(replacement.covered.map((row: Any) => [row.name, row.amount]),
    [[otherGift.name, '200.00']], 'new letter covers only the other positive gift');
  const afterReplacement = await read('get_donor_acknowledgment_check', { year: 2026 });
  t.ok(afterReplacement.lettersToCorrect.some((row: Any) => row.party === 'All forgiven' && row.manualCorrection),
    'omitting the zero gift does not claim to correct its earlier letter');
  t.end();
});

test('issue 220: one payment can classify its two gift allocations separately', async (t) => {
  const first = await sell('Split donor', '2026-06-01', [
    { item: GIFT, rate: 600 },
  ]);
  const second = await sell('Split donor', '2026-06-01', [
    { item: SECOND, rate: 400 },
  ]);
  const p = fyo.doc.getNewDoc('Payment', {
    party: 'Split donor',
    date: '2026-06-02',
    paymentType: 'Receive',
    account: first.account,
    paymentAccount: 'Cash',
    paymentMethod: 'Cash',
    amount: fyo.pesa('1000'),
    writeoff: fyo.pesa('100'),
  });
  await p.append('for', {
    referenceType: 'SalesInvoice', referenceName: first.name,
    amount: fyo.pesa('600'),
  });
  await p.append('for', {
    referenceType: 'SalesInvoice', referenceName: second.name,
    amount: fyo.pesa('400'),
  });
  await p.sync();
  await p.submit();
  const current = (await list(2026, 'Split donor')).contributions;
  const byName = new Map<string, Any>(current.map((c: Any) => [c.name, c]));
  t.deepEqual(
    [byName.get(String(first.name))?.amount, byName.get(String(second.name))?.amount],
    ['540.00', '360.00'],
    'both allocations start unknown, with 60 and 40 held apart'
  );
  const mark = async (inv: Invoice, purpose: 'processor_fee' | 'forgiven') => {
    const review = byName.get(String(inv.name))?.settlementReviews[0];
    return setDonorSettlementPurpose(fyo, {
      invoice: String(inv.name),
      sourceType: review.sourceType,
      sourceName: review.sourceName,
      sourceRow: review.sourceRow,
      purpose,
      evidence: `Synthetic record for ${String(inv.name)} shows ${purpose}`,
    }, {
      by: 'test-owner', reason: 'reviewed two allocations',
      key: `test-220-${++seq}`, tool: 'test',
    });
  };
  await mark(first, 'processor_fee');
  let held: Any;
  try {
    await write('print_donor_letter', { party: 'Split donor', year: 2026 });
  } catch (e) {
    held = e;
  }
  t.ok(held, 'one unknown gift holds the donor\'s whole letter');
  await mark(second, 'forgiven');
  const after = (await list(2026, 'Split donor')).contributions;
  const amounts = new Map(after.map((c: Any) => [c.name, c.amount]));
  t.deepEqual(
    [amounts.get(first.name), amounts.get(second.name)],
    ['600.00', '360.00'],
    'the confirmed fee keeps gross while forgiveness stays excluded'
  );
  t.end();
});

test('issue 220: a separate processor payout fee leaves the gross card gift alone', async (t) => {
  const card = await ensureCardClearingAccounts(fyo);
  const bank = ((await fyo.db.getAllRaw('Account', {
    fields: ['name'], filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[]).find((a) => a.name !== card.clearing.name)!;
  const inv = await sell('Card payout donor', '2026-07-01', [
    { item: GIFT, rate: 1000 },
  ]);
  const payment = await write('create_draft_payment', {
    invoiceType: 'SalesInvoice', invoice: inv.name, date: '2026-07-02',
    amount: '1000.00', cashAccount: card.clearing.name,
    paymentMethod: card.method.name,
    referenceId: 'SYNTHETIC-CARD-1000', clearanceDate: '2026-07-02',
  });
  await (await fyo.doc.getDoc('Payment', payment.payment.name)).submit();
  const payout = await write('create_draft_journal_entry', {
    date: '2026-07-03', userRemark: 'Synthetic card processor payout',
    lines: [
      { account: bank.name, debit: '970.00' },
      { account: card.fees.name, debit: '30.00' },
      { account: card.clearing.name, credit: '1000.00' },
    ],
  });
  await (await fyo.doc.getDoc('JournalEntry', payout.name)).submit();
  const c = (await list(2026, 'Card payout donor')).contributions[0];
  t.deepEqual(
    [c.amount, c.unresolved, c.settlementReviews.length],
    ['1000.00', '0.00', 0],
    'the separate fee does not reduce or hold the donor letter'
  );
  t.end();
});

test('issue 219 (Product/UX S2): under 250, or only the value changed: still to correct', async (t) => {
  const record = async (
    party: string,
    name: string,
    amount: string,
    year = 2026
  ) =>
    fyo.doc
      .getNewDoc('DonorAcknowledgment', {
        name: `DACK-${year}-${party.length}${amount.length}9`,
        party,
        year,
        date: `${year}-12-01`,
        covered: JSON.stringify([
          {
            schemaName: 'SalesInvoice',
            name,
            date: `${year}-06-07`,
            amount,
            valueInReturn: '0.00',
            deductible: amount,
            description: null,
          },
        ]),
        total: fyo.pesa(amount),
        valueInReturn: fyo.pesa(0),
        deductible: fyo.pesa(amount),
        letterSha256: 'x',
        producedBy: 'test',
        reason: 'test',
      })
      .sync();
  // Alone in its year: nothing else to send in 2028.
  const small = await sell('Under 250', '2028-06-06', [
    { item: GIFT, rate: 400, percent: 50 },
  ]);
  await pay(small.name!, '2028-06-07', '200.00');
  await record('Under 250', small.name!, '400.00', 2028);
  const only = await read('get_donor_acknowledgment_check', { year: 2028 });
  t.deepEqual(
    [
      only.missingAcknowledgments.length,
      only.missingDisclosures.length,
      only.lettersToCorrect.map((x: Any) => [x.amount, x.letterAmount]),
      only.ok,
    ],
    [0, 0, [['200.00', '400.00']], false],
    'under 250, alone in its year: to correct, so not ok'
  );
  const valued = await sell('Value only', '2026-06-06', [
    { item: GIFT, rate: 400 },
  ]);
  await pay(valued.name!, '2026-06-07', '400.00');
  await record('Value only', valued.name!, '400.00');
  await value(valued, '50.00');
  const check = await read('get_donor_acknowledgment_check', { year: 2026 });
  const to = (party: string) =>
    check.lettersToCorrect
      .filter((x: Any) => x.party === party)
      .map((x: Any) => [x.amount, x.valueInReturn, x.letterAmount]);
  t.deepEqual(
    to('Value only'),
    [['400.00', '50.00', '400.00']],
    'the same amount, another value'
  );
  t.end();
});

test('verifier v23 S2-1: an untaxed gift’s own discount after tax, beside a taxed line', async (t) => {
  for (const [how, line] of [
    ['a percent', { percent: 50 }],
    ['an amount', { off: 500 }],
  ] as [string, Partial<L>][]) {
    const donor = `Gala, ${how} after tax`;
    const inv = await sell(
      donor,
      '2026-09-09',
      [
        { item: GIFT, rate: 1000, ...line },
        { item: SHOP, rate: 500, tax: 'Sales tax 8' },
      ],
      { discountAfterTax: true }
    );
    t.equal(inv.grandTotal!.float, 1040, `${how}: charged 500 + 500 + 40 tax`);
    const p = await write('create_draft_payment', {
      invoiceType: 'SalesInvoice',
      invoice: inv.name,
      date: '2026-09-10',
      amount: '1040.00',
      cashAccount: 'Cash',
      paymentMethod: 'Cash',
    });
    const doc = await fyo.doc.getDoc('Payment', p.payment.name);
    await doc.setMultiple({ writeoff: fyo.pesa(104) });
    await doc.sync();
    await doc.submit();
    const d = await list(2026, donor);
    t.deepEqual(
      [d.total, d.letter.total, d.contributions[0].writtenOff],
      ['450.00', '450.00', '50.00'],
      `${how}: the gift's unclassified 50 is shown apart from 450 paid`
    );
  }
  t.end();
});

test('verifier v23 S2-1: a taxed gift’s discount after tax, on an invoice posted the old way', async (t) => {
  // Before #122 the tax was on the full line: 8 % of 1,000 = 80, not 72.
  const inv = await sell(
    'Posted the old way',
    '2026-09-09',
    [
      { item: GIFT, rate: 1000, percent: 10, tax: 'Sales tax 8' },
      { item: SHOP, rate: 500 },
    ],
    { discountAfterTax: true }
  );
  t.equal(inv.grandTotal!.float, 1472, '1,080 less 108, and 500');
  const [row] = (await fyo.db.getAllRaw('TaxSummary', {
    fields: ['name', 'amount'],
    filters: { parent: inv.name! },
  })) as { name: string; amount: string }[];
  t.equal(Number(row.amount), 72, 'stored the new way: 8 % of 900');
  await fyo.db.update('TaxSummary', { name: row.name, amount: fyo.pesa(80) });
  const stored = (await fyo.doc.getDoc('SalesInvoice', inv.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  t.equal(await stored.taxBaseWay(), 'old', 'and now reads the old way');
  await pay(inv.name!, '2026-09-10', '1472.00');
  const d = await list(2026, 'Posted the old way');
  t.equal(
    d.total,
    '892.00',
    'the gift: 1,080 less 108, less its tax of 80 (1,392 less 500)'
  );
  t.end();
});

/** Verdict v24 S4-1, S4-2: an invoice the old way (tax on the full line). */
async function oldWay(donor: string, lines: L[], extra: Any, oldTax: number) {
  const inv = await sell(donor, '2026-09-11', lines, extra);
  const [row] = (await fyo.db.getAllRaw('TaxSummary', {
    fields: ['name', 'amount'],
    filters: { parent: inv.name! },
  })) as { name: string; amount: string }[];
  const newTax = Number(row.amount);
  await fyo.db.update('TaxSummary', {
    name: row.name,
    amount: fyo.pesa(oldTax),
  });
  const stored = (await fyo.doc.getDoc('SalesInvoice', inv.name!, {
    skipDocumentCache: true,
  })) as Invoice;
  return { inv, newTax, way: await stored.taxBaseWay() };
}

test('verdict v24 S4-1: the old way, an amount off each of 3 units', async (t) => {
  const donor = 'Old way, 3 units';
  const { inv, way } = await oldWay(
    donor,
    [
      { item: GIFT, rate: 400, quantity: 3, off: 100, tax: 'Sales tax 8' },
      { item: SHOP, rate: 500 },
    ],
    { discountAfterTax: true },
    96
  );
  t.equal(way, 'old', 'read the old way: 8 % of the full 1,200');
  t.equal(inv.grandTotal!.float, 1496, '1,296 less 300, and 500');
  await pay(inv.name!, '2026-09-12', '1496.00');
  t.equal(
    (await list(2026, donor)).total,
    '900.00',
    '1,400 charged before tax, by the bases 900 (1,200 less 100 × 3) and 500: 900, not 962.50 (one unit’s 100)'
  );
  t.end();
});

test('verdict v24 S4-2: the old way, a percent off before tax on a taxed line', async (t) => {
  const donor = 'Old way, before tax';
  const { inv, way } = await oldWay(
    donor,
    [
      { item: GIFT, rate: 1000, percent: 10, tax: 'Sales tax 8' },
      { item: SHOP, rate: 500 },
    ],
    { discountPercent: 10 },
    72
  );
  t.equal(
    way,
    'old',
    'read the old way: 8 % of 900, before the invoice’s 10 %'
  );
  t.equal(inv.grandTotal!.float, 1324.8, '1,400 less 10 %, and 64.80 tax');
  await pay(inv.name!, '2026-09-12', '1324.80');
  t.equal(
    (await list(2026, donor)).total,
    '805.37',
    '1,252.80 charged before tax, by the bases 900 (1,000 less 10 % of 1,000) and 500; not 802.80 (10 % of the taxed 1,080)'
  );
  t.end();
});

test('360: each can be confirmed with a passkey', (t) => {
  twice.all(t, ['donor-settlement-purpose']);
  t.end();
});

test('close', async (t) => {
  await closeTestFyo(fyo, __filename);
  t.end();
});
