/**
 * Issue 111 A (task vn11): a year's related-party transactions for Appendix I
 * of Decree 255/2026 (get_related_party_transactions), by hand figures on a
 * synthetic company keeping its books in VND: each kind of line finds its
 * row, what finds none is said, and a party's figures tie to the summary
 * read from its ledger rows. Nothing is written. Synthetic data (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { relatedPartySummary } from 'models/regionalModels/vn/relatedParties';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, TEST_RETURN_REASON } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import { setCitReturnChoices } from '../citReturnChoices';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
const ME = 'Công ty mẹ';
const CHI = 'Công ty chị em';
const USD = 'Pacific Parent Inc';
const OTHER = 'Khách lẻ';
const code = new Map<string, string>();
const acc = (n: string) => {
  const name = code.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};
let seq = 0;
const tool = async (name: string, args: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `related-year-${++seq}`,
      agentId: 'year-agent',
      reason: 'related year test',
      ...args,
    })
  ).result as Any;
const read = async (year = 2026) =>
  (await invokeAgentTool(fyo, 'get_related_party_transactions', { year }))
    .result as Any;
const make = async (schema: string, values: Record<string, unknown>) => {
  const doc = fyo.doc.getNewDoc(schema, values as DocValueMap);
  await doc.sync();
  return doc;
};
const submitted = async (doc: Doc) => {
  await doc.sync();
  await doc.submit();
  return doc;
};
async function invoice(
  kind: 'sales' | 'purchase',
  party: string,
  date: string,
  item: string,
  rate: number,
  more: { quantity?: number; tax?: string; against?: string } = {}
) {
  const sales = kind === 'sales';
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party,
      account: acc(sales ? '131' : '331'),
      date: parseCalendarDate(date),
      ...(more.against
        ? {
            isReturn: true,
            returnAgainst: more.against,
            returnReason: TEST_RETURN_REASON,
          }
        : {}),
      items: [
        {
          item,
          rate: fyo.pesa(rate),
          quantity: more.quantity ?? 1,
          tax: more.tax,
        },
      ],
    } as DocValueMap
  ) as Invoice;
  await doc.runFormulas();
  return (await submitted(doc)).name as string;
}
/** [account, debit, credit, party] */
const journal = async (
  date: string,
  lines: [string, number, number, string?][],
  entryType = 'Journal Entry'
) =>
  (
    await submitted(
      fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
        entryType,
        date: parseCalendarDate(date),
        accounts: lines.map(([n, debit, credit, party]) => ({
          account: acc(n),
          debit: fyo.pesa(debit),
          credit: fyo.pesa(credit),
          party,
        })),
      } as DocValueMap)
    )
  ).name as string;

const row = (r: Any, id: string) => {
  const x = r.rows.find((y: Any) => y.id === id);
  return [x.sold, x.bought];
};
const of = (r: Any, id: string, party: string) => {
  const p = r.rows
    .find((y: Any) => y.id === id)
    .parties.find((y: Any) => y.party === party);
  return p ? [p.sold, p.bought] : null;
};
const unplaced = (r: Any) =>
  r.notPlaced.lines.map((l: Any) => [l.party, l.why, l.sold, l.bought]);
const counts = async () =>
  await Promise.all(
    ['AccountingLedgerEntry', 'AuditRecord', 'Party', 'JournalEntry'].map(
      async (s) => (await fyo.db.getAllRaw(s, { fields: ['name'] })).length
    )
  );
const names: Record<string, string> = {};

test('setup: a company in VND, two related parties, one in USD, one not related', async () => {
  await setupVietnam(fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  for (const [c, parent, name] of [
    ['1121-02', '1121', 'Ngân hàng B (mẫu)'],
    ['635-01', '635', 'Chi phí tài chính khác (mẫu)'],
    ['635-02', '635', 'Lãi vay (mẫu)'],
  ])
    code.set(c, (await createSubAccount(fyo, { parent, code: c, name })).name);
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.set('exchangeLossAccount', acc('635-01'));
  await settings.sync();
  for (const [name, itemType, income, expense] of [
    ['Dịch vụ', 'Service', '5113', '6422'],
    ['Hàng A', 'Product', '5111', '632'],
    ['Tư vấn', 'Product', '5113', '6422'],
    ['Máy', 'Product', '5111', '2111'],
    ['Máy cũ', 'Product', '711', '811'],
    ['Lãi vay', 'Service', '515', '635-01'],
  ])
    await make(ModelNameEnum.Item, {
      name,
      itemType,
      for: 'Both',
      rate: fyo.pesa(1000),
      incomeAccount: acc(income),
      expenseAccount: acc(expense),
    });
  await make(ModelNameEnum.Address, {
    name: 'Địa chỉ mẹ',
    addressLine1: '1 Đường Mẫu',
    city: 'Hà Nội',
    country: 'Vietnam',
  });
  await make(ModelNameEnum.Party, {
    name: ME,
    role: 'Both',
    relatedParty: 'a',
    relatedAlso: 'g,c',
    taxId: '0100000000',
    address: 'Địa chỉ mẹ',
  });
  await make(ModelNameEnum.Party, {
    name: CHI,
    role: 'Both',
    relatedParty: 'dd',
    relatedSince: parseCalendarDate('2026-07-01'),
  });
  await make(ModelNameEnum.Party, {
    name: USD,
    role: 'Both',
    currency: 'USD',
    relatedParty: 'i',
  });
  await make(ModelNameEnum.Party, { name: OTHER, role: 'Both' });
  await make(ModelNameEnum.Party, {
    name: 'Bên đã thôi',
    role: 'Both',
    relatedParty: 'b',
    relatedUntil: parseCalendarDate('2025-12-31'),
  });
});

test('nothing yet: section I lists who is related in the year, and every row is zero', async (t) => {
  const r = await read();
  t.deepEqual(
    r.parties.map((p: Any) => [
      p.party,
      p.letters.join(''),
      p.country,
      p.taxId,
      p.missing.join(),
      p.hasTransactions,
    ]),
    [
      [CHI, 'đ', null, null, 'country,taxId', false],
      [ME, 'acg', 'Vietnam', '0100000000', '', false],
      [USD, 'i', null, null, 'country,taxId', false],
    ],
    'the main letter first; an empty country or tax ID is named; one whose relationship ended in 2025 isn’t listed'
  );
  t.deepEqual(
    r.rows.map((x: Any) => [x.id, x.sold, x.bought]),
    ['II', '1', '1.1', '1.2', '2', '2.4.2'].map((id) => [id, '0.00', '0.00'])
  );
  t.deepEqual(r.accountantRows, ['2.1', '2.2', '2.3', '2.4.1', '2.5']);
});

test('invoices: before VAT, returns netted, each line on its row', async (t) => {
  const sale = await invoice('sales', ME, '2026-02-10', 'Dịch vụ', 2_000_000, {
    quantity: 5,
    tax: 'VAT-10-OUT',
  });
  await invoice('sales', ME, '2026-02-20', 'Dịch vụ', 2_000_000, {
    quantity: -1,
    tax: 'VAT-10-OUT',
    against: sale,
  });
  await invoice('purchase', ME, '2026-03-05', 'Hàng A', 4_000_000, {
    tax: 'VAT-8-IN',
  });
  await invoice('purchase', ME, '2026-03-06', 'Tư vấn', 1_500_000);
  await invoice('purchase', ME, '2026-03-07', 'Máy', 30_000_000, {
    tax: 'VAT-10-IN',
  });
  names.old = await invoice('sales', ME, '2026-03-08', 'Máy cũ', 2_000_000);
  await invoice('purchase', ME, '2026-03-09', 'Lãi vay', 600_000);
  await invoice('sales', OTHER, '2026-03-10', 'Dịch vụ', 9_000_000);
  await invoice('sales', CHI, '2026-06-30', 'Dịch vụ', 3_000_000);
  await invoice('sales', CHI, '2026-07-01', 'Dịch vụ', 5_000_000);
  await invoice('sales', CHI, '2027-01-01', 'Dịch vụ', 4_000_000);
  const gone = await invoice('sales', CHI, '2026-08-01', 'Dịch vụ', 7_000_000);
  await (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, gone)).cancel();

  const r = await read();
  t.deepEqual(of(r, '2', ME), ['8000000.00', '0.00'], '10m less 2m returned');
  t.deepEqual(of(r, '1.2', ME), ['0.00', '5500000.00'], 'two products');
  t.deepEqual(of(r, '1.1', ME), ['0.00', '30000000.00'], 'the machine on 2111');
  t.deepEqual(of(r, '2.4.2', ME), ['0.00', '600000.00'], 'invoiced on 635');
  t.deepEqual(
    of(r, '2', CHI),
    ['5000000.00', '0.00'],
    'from its first related day; not the next year, nor the cancelled one'
  );
  t.deepEqual(
    r.notPlaced.lines.map((l: Any) => [l.name, l.why, l.item, l.sold]),
    [[names.old, 'otherIncome', 'Máy cũ', '2000000.00']],
    'a sale on 711 is named, and not called goods'
  );
  t.deepEqual(row(r, '2'), ['13000000.00', '600000.00'], '2 holds 2.4.2 too');
  t.deepEqual(
    [r.servicesToSort.sold, r.servicesToSort.bought],
    ['13000000.00', '0.00']
  );
  t.deepEqual(
    r.servicesToSort.lines.map((l: Any) => [l.party, l.item, l.sold]),
    [
      [ME, 'Dịch vụ', '10000000.00'],
      [ME, 'Dịch vụ', '-2000000.00'],
      [CHI, 'Dịch vụ', '5000000.00'],
    ],
    'each with its document, so that somebody can sort them'
  );
  t.deepEqual(
    r.toPlace,
    { sold: '15000000.00', bought: '0.00' },
    'left to place by hand: the services and the sale on 711'
  );
  t.deepEqual(
    row(r, 'II'),
    ['15000000.00', '36100000.00'],
    'the total has what isn’t placed'
  );
  t.deepEqual(
    r.likelyServices.map((i: Any) => [i.item, i.bought]),
    [
      ['Hàng A', '4000000.00'],
      ['Tư vấn', '1500000.00'],
    ],
    'neither moved in stock'
  );
  t.deepEqual(
    r.likelyServices.map((i: Any) => [
      i.lines.map((l: Any) => l.party),
      i.lines.reduce((a: number, l: Any) => a + Number(l.bought), 0),
    ]),
    [
      [[ME], 4_000_000],
      [[ME], 1_500_000],
    ],
    'each with its documents'
  );
});

test('a product that moved in stock in the year is no likely service', async (t) => {
  await make(ModelNameEnum.Item, {
    name: 'Hàng kho',
    itemType: 'Product',
    for: 'Both',
    trackItem: true,
    rate: fyo.pesa(1000),
    incomeAccount: acc('5111'),
    expenseAccount: acc('632'),
  });
  await invoice('sales', CHI, '2026-07-02', 'Hàng kho', 100_000);
  const likely = async () =>
    (await read()).likelyServices.map((i: Any) => i.item);
  t.deepEqual(await likely(), ['Hàng A', 'Hàng kho', 'Tư vấn']);
  const move = (date: string) =>
    fyo.db.insert(ModelNameEnum.StockLedgerEntry, {
      date: new Date(`${date}T05:00:00Z`),
      item: 'Hàng kho',
      createdBy: 'test',
      modifiedBy: 'test',
      created: new Date(),
      modified: new Date(),
      rate: fyo.pesa(1000),
      quantity: 1,
      location: 'Stores',
      referenceName: 'SMOV-1',
      referenceType: ModelNameEnum.StockMovement,
    } as Any);
  await move('2025-12-30');
  t.deepEqual(
    await likely(),
    ['Hàng A', 'Hàng kho', 'Tư vấn'],
    'the year before doesn’t say'
  );
  await move('2026-07-02');
  t.deepEqual(await likely(), ['Hàng A', 'Tư vấn']);
});

test('entries: interest on its row, principal and capital apart, the rest named', async (t) => {
  const before = await read();
  await journal('2026-04-01', [
    ['1121-02', 50_000_000, 0],
    ['3411', 0, 50_000_000, ME],
  ]);
  await journal('2026-05-01', [
    ['635-01', 5_000_000, 0],
    ['3411', 10_000_000, 0, ME],
    ['1121-02', 0, 15_000_000],
  ]);
  await journal('2026-05-02', [
    ['1388', 1_000_000, 0, ME],
    ['515', 0, 1_000_000],
  ]);
  await journal('2026-05-03', [
    ['6422', 700_000, 0],
    ['3388', 0, 700_000, ME],
  ]);
  await journal('2026-05-04', [
    ['6422', 900_000, 0],
    ['331', 0, 500_000, ME],
    ['331', 0, 400_000, OTHER],
  ]);
  // Only settling: a payment of two suppliers at once.
  await journal('2026-05-05', [
    ['331', 500_000, 0, ME],
    ['331', 400_000, 0, OTHER],
    ['1121-02', 0, 900_000],
  ]);
  await journal('2026-05-06', [
    ['1388', 80_000_000, 0, ME],
    ['4111', 0, 80_000_000],
  ]);
  // Another account, and another party: each on its own line.
  await journal('2026-05-07', [
    ['1388', 6_000_000, 0, ME],
    ['4112', 0, 6_000_000],
  ]);
  // CHI is related from 1 July: only the second counts.
  for (const [day, amount] of [
    ['2026-05-08', 4_000_000],
    ['2026-07-08', 5_000_000],
  ] as const)
    await journal(day, [
      ['1388', amount, 0, CHI],
      ['4111', 0, amount],
    ]);
  // A sale by entry with its own cost: 10m sold, not 10m and 7m.
  await journal('2026-08-01', [
    ['131', 10_000_000, 0, CHI],
    ['5111', 0, 10_000_000],
    ['632', 7_000_000, 0],
    ['155', 0, 7_000_000],
  ]);
  // An opening balance, and bank interest that names nobody.
  await journal(
    '2026-01-01',
    [
      ['1121-02', 30_000_000, 0],
      ['3411', 0, 30_000_000, ME],
    ],
    'Opening Entry'
  );
  names.bank = await journal('2026-06-30', [
    ['635-01', 300_000, 0],
    ['1121-02', 0, 300_000],
  ]);

  const r = await read();
  t.deepEqual(
    of(r, '2.4.2', ME),
    ['1000000.00', '5600000.00'],
    '5m by entry and 0.6m by invoice; 1m earned'
  );
  t.deepEqual(unplaced(r), [
    [ME, 'otherIncome', '2000000.00', '0.00'],
    [ME, 'entry', '0.00', '700000.00'],
    [ME, 'severalParties', '0.00', '500000.00'],
    [CHI, 'entry', '10000000.00', '0.00'],
  ]);
  const { documents, ...loans } = r.notOnForm.loans[0];
  t.deepEqual(
    [r.notOnForm.loans.length, loans, documents.length],
    [
      1,
      {
        party: ME,
        borrowed: '50000000.00',
        repaid: '10000000.00',
        lent: '0.00',
        collected: '0.00',
      },
      2,
    ],
    'the opening balance isn’t the year’s loan'
  );
  t.deepEqual(
    r.notOnForm.capital
      .map((c: Any) => [
        c.party,
        c.account.slice(0, 4),
        c.debit,
        c.credit,
        c.documents.map((d: Any) => d.credit),
      ])
      .sort((x: string[], y: string[]) =>
        `${x[0]} ${x[1]}`.localeCompare(`${y[0]} ${y[1]}`)
      ),
    [
      [ME, '4111', '0.00', '80000000.00', ['80000000.00']],
      [ME, '4112', '0.00', '6000000.00', ['6000000.00']],
      [CHI, '4111', '0.00', '5000000.00', ['5000000.00']],
    ].sort((x, y) => `${x[0]} ${x[1]}`.localeCompare(`${y[0]} ${y[1]}`)),
    'capital is listed by party and account, not counted'
  );
  t.deepEqual(
    [
      r.interestNoParty.paid,
      r.interestNoParty.earned,
      r.interestNoParty.documents.map((d: Any) => d.name),
    ],
    ['300000.00', '0.00', [names.bank]],
    'bank interest names nobody: said, not counted'
  );
  // 15.0 + 0.1 (stock item) + 1 + 10 sold; 36.1 + 5 + 0.7 + 0.5 bought.
  t.deepEqual(row(before, 'II'), ['15100000.00', '36100000.00']);
  t.deepEqual(row(r, 'II'), ['26100000.00', '42300000.00']);
  t.deepEqual(
    [r.notPlaced.sold, r.notPlaced.bought],
    ['12000000.00', '1200000.00']
  );
});

test('a loan line that names nobody, in an entry with one party, is its loan and no purchase', async (t) => {
  const before = await read();
  await journal('2026-05-07', [
    ['3411', 2_000_000, 0],
    ['331', 1_000_000, 0, ME],
    ['1121-02', 0, 3_000_000],
  ]);
  const r = await read();
  t.equal(r.notOnForm.loans[0].repaid, '12000000.00');
  t.deepEqual(
    [row(r, 'II'), unplaced(r)],
    [row(before, 'II'), unplaced(before)]
  );
});

test('section II: the two sums, and no verdict', async (t) => {
  const r = await read();
  t.equal(r.sectionII.related, '68400000.00', '26.1m sold and 42.3m bought');
  // 511: 8 + 9 + 3 + 5 + 0.1 + 10; 515: 1; 711: 2.
  t.deepEqual(r.sectionII.revenue, {
    net: '35100000.00',
    financial: '1000000.00',
    other: '2000000.00',
    total: '38100000.00',
    form: 'B02-DNN',
  });
  t.deepEqual(
    [r.sectionII.revenueLimit, r.sectionII.relatedLimit],
    ['50000000000.00', '30000000000.00']
  );
  t.deepEqual(
    Object.keys(r.sectionII).sort(),
    ['related', 'relatedLimit', 'revenue', 'revenueLimit', 'source'],
    'nothing says whether the company is excused'
  );
});

test('an exchange difference Pacioli posted isn’t interest', async (t) => {
  const pi = await tool('create_draft_purchase_invoice', {
    party: USD,
    date: '2026-09-01',
    payableAccount: acc('331'),
    exchangeRate: '25000',
    items: [{ item: 'Dịch vụ', quantity: 1, rate: '100', tax: null }],
  });
  await (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, pi.name)).submit();
  const pay = await tool('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: pi.name,
    amount: '100',
    exchangeRate: '25400',
    date: '2026-09-15',
    cashAccount: acc('1121-02'),
    paymentMethod: 'Cash',
  });
  const je = await fyo.doc.getDoc(
    ModelNameEnum.JournalEntry,
    pay.journalEntry.name
  );
  await je.submit();
  t.ok(
    (je.get('accounts') as Doc[]).some((l) => l.get('isExchangeDifference')),
    'the payment has a generated loss of 40,000 on 635'
  );
  const r = await read();
  t.deepEqual(of(r, '2', USD), ['0.00', '2500000.00'], '100 USD at 25,000');
  t.equal(of(r, '2.4.2', USD), null, 'no interest');
  t.notOk(
    unplaced(r).some((l: Any) => l[0] === USD),
    'and nothing unplaced'
  );
});

test('only the interest accounts the owner ticked; the others are named', async (t) => {
  await journal('2026-10-01', [
    ['635-02', 400_000, 0],
    ['3388', 0, 400_000, CHI],
  ]);
  t.deepEqual(of(await read(), '2.4.2', CHI), ['0.00', '400000.00']);
  await setCitReturnChoices(fyo, {
    year: '2026',
    interestAccounts: ['635-02'],
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'checked',
  } as Any);
  const r = await read();
  t.deepEqual(
    [of(r, '2.4.2', CHI), of(r, '2.4.2', ME)],
    [
      ['0.00', '400000.00'],
      ['1000000.00', '0.00'],
    ],
    'the 5.6m on 635-01 is no longer read as interest'
  );
  t.deepEqual(
    unplaced(r).filter((l: Any) => l[1] === 'financial'),
    [
      [ME, 'financial', '0.00', '600000.00'],
      [ME, 'financial', '0.00', '5000000.00'],
    ],
    'it is named instead'
  );
  t.deepEqual(r.interestAccounts, {
    paid: ['635-02'],
    earned: ['515'],
    ticked: { paid: true, earned: false },
  });
  t.equal(r.interestNoParty.paid, '0.00');
});

test('the tie: a party’s invoiced figures are its ledger rows before VAT', async (t) => {
  const r = await read();
  const invoiced = (party: string, side: 'sold' | 'bought') => {
    let sum = fyo.pesa(0);
    const invoice = (d: Any) => /Invoice$/.test(d.schemaName);
    for (const x of r.rows)
      for (const p of x.parties.filter((y: Any) => y.party === party))
        for (const d of p.documents.filter(invoice)) sum = sum.add(d[side]);
    for (const l of r.notPlaced.lines)
      if (l.party === party && invoice(l)) sum = sum.add(l[side]);
    return sum.round(2);
  };
  for (const s of await relatedPartySummary(fyo, '2026-01-01', '2026-12-31')) {
    t.equal(invoiced(s.party, 'sold'), s.salesTo, `${s.party}: sales`);
    t.equal(invoiced(s.party, 'bought'), s.purchasesFrom, 'purchases');
  }
});

test('refused: a year before 2026; a year not from 1 January; nothing is written by reading', async (t) => {
  const before = await counts();
  await read();
  t.deepEqual(await counts(), before);
  const refused = async (year: number) => {
    try {
      await read(year);
      return 'read';
    } catch (e) {
      return (e as AgentToolError).details?.reason;
    }
  };
  t.equal(await refused(2025), 'RELATED_YEAR_FORM_NOT_VERIFIED');
  t.equal((await read(2027)).rows[0].sold, '4000000.00', 'the next year');
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.set('fiscalYearStart', parseCalendarDate('2026-04-01'));
  await settings.set('fiscalYearEnd', parseCalendarDate('2027-03-31'));
  await settings.sync();
  t.equal(await refused(2026), 'RELATED_YEAR_CALENDAR_YEAR_ONLY');
});

closeTestFyo(fyo, __filename);
