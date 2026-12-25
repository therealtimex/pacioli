/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
/**
 * Issue 298: what is said of a VAT template on a foreign contractor's bill: on
 * its draft, its request, its approval and in a batch, through the agent's
 * tools. Never a refusal. Synthetic (shared rule 9).
 */
import test from 'tape';
import { contractorVatNote } from '../contractorVatNote';
import { isVietnamVatInvoice } from '../vatContractorBills';
import { deduction, kit } from './notByBankKit';
import { Any, Company, LINE, PI, closeAll, make } from './vatCompany287';

const ABROAD = 'Nhà thầu A';
const OWN = 'Nhà thầu B';
const WITH = { ...LINE, tax: 'VAT-10-IN' };
const WITHOUT = { ...LINE, tax: null };
let c: Company;
/** What the bills of the tests above still owe on 331. */
const owedToOthers = async () =>
  (
    (await c.fyo.db.getAllRaw(PI, {
      fields: ['party', 'outstandingAmount', 'submitted', 'cancelled'],
    })) as Any[]
  )
    .filter((b) => b.submitted && !b.cancelled && b.party !== 'Nhà thầu C')
    .reduce((n, b) => n + Number(b.outstandingAmount), 0);
const bill = (party: string, items: Any[], more: Any = {}) =>
  c.bill({ party, items, ...more });
const said = (d: Any) =>
  d.contractorVat && [
    d.contractorVat.party,
    d.contractorVat.mayCharge,
    d.contractorVat.isReturn,
    d.contractorVat.lines.map((l: Any) => [l.line, l.tax]),
  ];

test('298: setup', async (t) => {
  c = await make('tt133');
  for (const [name, vatGroup] of [
    [ABROAD, 'services'],
    [OWN, 'notSubject'],
  ]) {
    await c.write('create_party', { name, role: 'Supplier' });
    await c.write('set_party_foreign_contractor', {
      party: name,
      foreignContractor: true,
      vatGroup,
    });
  }
  t.end();
});

test('298: a draft with a VAT template says so, one without says nothing', async (t) => {
  const d = await bill(ABROAD, [{ ...WITHOUT, item: 'Hàng' }, WITH]);
  t.deepEqual(said(d), [ABROAD, false, false, [[2, 'VAT-10-IN']]]);
  for (const lang of ['en', 'vi', 'pl']) {
    const words = d.contractorVat.words[lang];
    t.ok(
      words.includes(ABROAD) &&
        words.includes('VAT-10-IN') &&
        !/[{}]/.test(words),
      words
    );
  }
  t.equal(said(await bill(ABROAD, [WITHOUT])), undefined, 'no template');
  t.equal(said(await bill('NCC', [WITH])), undefined, 'another supplier');
  const own = await bill(OWN, [WITH]);
  t.deepEqual(said(own), [OWN, true, false, [[1, 'VAT-10-IN']]]);
  t.notEqual(own.contractorVat.words.en, d.contractorVat.words.en);
});

test('298: a bill with a Vietnamese VAT invoice’s series and number', async (t) => {
  let number = 100;
  const typed = (party: string, invoiceSeries: string) =>
    bill(party, [WITH], { invoiceSeries, invoiceNumber: String(number++) });
  const d = await typed(ABROAD, '1C26TAA');
  t.deepEqual(d.contractorVat.vatInvoice, { series: '1C26TAA', number: '100' });
  for (const lang of ['en', 'vi', 'pl']) {
    const words = d.contractorVat.words[lang];
    t.ok(
      ['1C26TAA 100', ABROAD, 'VAT-10-IN'].every((w) => words.includes(w)) &&
        !/[{}]/.test(words),
      words
    );
  }
  t.ok(/^This bill has the series/.test(d.contractorVat.words.en));
  const plain = await bill(ABROAD, [WITH]);
  t.ok(
    plain.contractorVat.words.en.includes('series and number entered'),
    'without them, it asks for them'
  );
  const sales = await typed(ABROAD, '2C26TAA');
  t.equal(sales.contractorVat.vatInvoice, undefined, 'a sales invoice');
  t.equal(sales.contractorVat.words.en, plain.contractorVat.words.en);
  const own = await typed(OWN, '1C26TBB');
  t.equal(own.contractorVat.vatInvoice, undefined, 'no VAT withheld');
  t.equal(own.contractorVat.mayCharge, true);
});

test('298: the series of a Vietnamese VAT invoice', (t) => {
  for (const [series, is] of [
    ['1C26TAA', true],
    ['8K26TAA', true],
    ['C26TAA', true],
    ['K26MYY', true],
    [' c26taa ', true],
    ['2C26TAA', false],
    ['3C26TAA', false],
    ['INV-2026', false],
    ['1C26TAAB', false],
    ['11C26TAA', false],
    ['C26TA', false],
    ['', false],
    [null, false],
  ] as [string | null, boolean][])
    t.equal(isVietnamVatInvoice(series, '100'), is, String(series));
  for (const number of ['', ' ', null, undefined])
    t.equal(isVietnamVatInvoice('1C26TAA', number), false, 'no number');
  t.end();
});

test('298: a change of the draft brings it and takes it away', async (t) => {
  const d = await bill(ABROAD, [WITHOUT]);
  const change = (items: Any[]) =>
    c.write('update_draft_invoice', {
      schemaName: PI,
      name: d.name,
      party: ABROAD,
      date: '2026-08-05',
      items,
    });
  t.ok(said(await change([WITH])), 'with the template');
  t.equal(said(await change([WITHOUT])), undefined, 'taken off');
});

test('298: on the request and the approval, unsigned, and it still posts', async (t) => {
  const d = await bill(ABROAD, [WITH]);
  const asked = await c.write('request_approval', {
    schemaName: PI,
    name: d.name,
  });
  t.deepEqual(said(asked.approval), said(d), 'the request');
  t.notOk(
    JSON.stringify(asked.approval.snapshot).includes('contractorVat'),
    'not in what is signed'
  );
  const seen = await c.read('get_approval', { id: asked.approval.id });
  t.deepEqual(said(seen.approval ?? seen), said(d), 'the approval');
  await c.post(PI, d.name);
  t.equal(await contractorVatNote(await c.doc(PI, d.name)), null, 'posted');

  // Its debit note keeps the bill's tax, and is never told to take it off.
  const back = await c.write('create_draft_credit_note', {
    invoiceType: PI,
    invoice: d.name,
    date: '2026-08-20',
    returnReason: 'Trả lại',
    lines: [{ item: 'Dịch vụ', quantity: 1 }],
  });
  t.deepEqual(said(back), [ABROAD, false, true, [[1, 'VAT-10-IN']]]);
  t.match(
    back.contractorVat.words.en,
    /Leave its tax .* check the bill before you approve this:/,
    'its own words'
  );
});

test('298: on a bill drafted from its receipt', async (t) => {
  const r = await c.write('create_draft_purchase_receipt', {
    party: ABROAD,
    date: '2026-08-05',
    items: [
      { item: 'Hàng', quantity: 2, location: c.location, rate: '1000000' },
    ],
  });
  await c.post('PurchaseReceipt', r.name);
  const d = await c.write('draft_invoice_from_receipt', {
    receipt: r.name,
    date: '2026-08-06',
    lineTaxes: [{ line: 1, tax: 'VAT-10-IN' }],
  });
  t.deepEqual(said(d), [ABROAD, false, false, [[1, 'VAT-10-IN']]]);
});

test('298: on a bill drafted from an order', async (t) => {
  const o = await c.write('create_draft_purchase_order', {
    party: ABROAD,
    date: '2026-08-05',
    items: [WITH],
  });
  await c.write('confirm_order', { order: o.name });
  const d = await c.write('draft_invoice_from_order', {
    order: o.name,
    date: '2026-08-06',
  });
  t.deepEqual(said(d), [ABROAD, false, false, [[1, 'VAT-10-IN']]]);
});

test('298: in a batch, by document', async (t) => {
  const names = [
    (await bill(ABROAD, [WITH])).name,
    (await bill(ABROAD, [WITHOUT])).name,
  ];
  const asked = await c.write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: PI, name })),
  });
  const batch = asked.batch ?? asked;
  t.deepEqual(
    batch.contractorVats?.map((n: Any) => [n.name, n.party]),
    [[names[0], ABROAD]]
  );
});

test('298: VAT on imports is the company’s own; a self-assessed one is not', async (t) => {
  for (const [name, rows] of [
    [
      'Import',
      [
        ['1331', 10],
        ['33312', -10],
      ],
    ],
    [
      'Abroad',
      [
        ['1331', 10],
        ['33311', -10],
      ],
    ],
    ['Held until it is paid', [['1388', 10, '1331']]],
    ['A fee that is no VAT', [['6422', 10]]],
  ] as [string, [string, number, string?][]][]) {
    const tax = c.fyo.doc.getNewDoc('Tax', {
      name,
      details: rows.map(([code, rate, later]) => ({
        account: c.acc(code),
        rate,
        ...(later ? { payment_account: c.acc(later) } : {}),
      })),
    });
    await tax.sync();
    const doc = c.fyo.doc.getNewDoc(PI, {
      party: ABROAD,
      account: c.acc('331'),
      date: new Date(2026, 7, 5),
      items: [
        { item: 'Dịch vụ', quantity: 1, rate: c.fyo.pesa(1000000), tax: name },
      ],
    });
    await doc.sync();
    t.equal(
      Boolean(await contractorVatNote(doc)),
      ['Abroad', 'Held until it is paid'].includes(name),
      name
    );
  }
});

test('298: VAT that isn’t deducted can’t be lost by a cash payment', async (t) => {
  const b = await make('tt133', deduction, false);
  const k = kit(b);
  const names: string[] = [];
  for (const foreign of [false, true]) {
    const party = await k.supplier();
    if (foreign)
      await b.write('set_party_foreign_contractor', {
        party,
        foreignContractor: true,
        vatGroup: 'services',
        citLine: 'services',
        priceIncludesTax: true,
        treatyCitReliefPercent: 0,
      });
    names.push(party);
  }
  const [ours, theirs] = names;
  const off = async (period: string, party: string) => {
    const r = await b.read('get_vat_return', {
      period,
      carriedForwardIn: '0',
      fctContractors: [{ party }],
    });
    return [
      r.notByBank.off.rows.map((x: Any) => [x.party, Number(x.vat)]),
      Number(r.notByBank.off.total),
      r.notByBank.back.rows.map((x: Any) => x.party),
      r.notByBank.toCheck.map((x: Any) => x.party),
    ];
  };
  // Due in August, paid by bank in September: off, then back.
  for (const party of names) {
    const bill = await k.bill(party, 5e6, '2026-07-05', {
      dueDate: '2026-08-10',
    });
    await k.entry('2026-09-10', [
      {
        account: b.acc('331'),
        party,
        debit: '5500000',
        against: k.against(bill),
      },
      { account: b.acc('1121'), credit: '5500000' },
    ]);
  }
  t.deepEqual(
    await off('2026-08', theirs),
    [[[ours, 500000]], 500000, [], []],
    'past due in the month after the bill’s'
  );
  t.deepEqual(
    await off('2026-09', theirs),
    [[], 0, [ours], []],
    'nor deducted again when it is paid'
  );
  // No VAT is withheld for them: theirs is in [24], so it can be lost.
  await b.write('set_party_foreign_contractor', {
    party: theirs,
    vatGroup: 'notSubject',
  });
  t.deepEqual((await off('2026-08', theirs))[1], 1000000);
});

/**
 * What CONTRACTOR_BILL_VAT says to do with a paid bill, run to the end: the
 * payment is cancelled first, then the bill, and both are entered again.
 */
test('298: a paid bill, put right as the return says', async (t) => {
  const PAID = 'Nhà thầu C';
  await c.write('create_party', { name: PAID, role: 'Supplier' });
  await c.write('set_party_foreign_contractor', {
    party: PAID,
    foreignContractor: true,
    vatGroup: 'services',
    citLine: 'services',
    priceIncludesTax: true,
    treatyCitReliefPercent: 0,
  });
  const pay = async (invoice: string, amount: string) => {
    const p = await c.write('create_draft_payment', {
      invoiceType: PI,
      invoice,
      amount,
      date: '2026-09-20',
      cashAccount: c.acc('1121'),
      paymentMethod: 'Transfer',
      referenceId: `CK-${invoice}`,
      clearanceDate: '2026-09-20',
    });
    await c.post('JournalEntry', p.journalEntry.name);
    return p;
  };
  const read = async () => {
    const r = await c.read('get_vat_return', {
      period: '2026-09',
      carriedForwardIn: '0',
      fctContractors: [{ party: PAID }],
    });
    return [
      Number(r.indicators.find((i: Any) => i.id === '24').value),
      r.issues.some((i: Any) => i.code === 'CONTRACTOR_BILL_VAT'),
    ];
  };
  const sep = { date: '2026-09-05' };
  const wrong = await bill(PAID, [WITH], sep);
  await c.post(PI, wrong.name);
  const first = await pay(wrong.name, '1100000');
  t.equal(Number(first.fct.vat), 55000, 'worked out on the price with VAT');
  t.deepEqual(await read(), [55000, true]);

  await c.post('JournalEntry', first.journalEntry.name, 'cancel');
  await c.post(PI, wrong.name, 'cancel');
  const right = await bill(PAID, [WITHOUT], sep);
  t.equal(said(right), undefined, 'nothing to say of it');
  await c.post(PI, right.name);
  const second = await pay(right.name, '1000000');
  t.equal(Number(second.fct.vat), 50000);
  t.deepEqual(await read(), [50000, false], 'what is withheld, once');
  const left = await c.balances('331', '1331');
  t.equal(left['331'], -(await owedToOthers()), 'nothing owed to them');
});

test('298: close', async (t) => {
  await closeAll();
  t.end();
});
