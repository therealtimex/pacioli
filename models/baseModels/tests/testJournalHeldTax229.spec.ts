/**
 * Issue 229: an invoice whose tax is held until payment (a tax template row
 * with a payment account) can be settled by a journal entry, which moves
 * its part of the held tax as a payment does. A foreign-currency one could
 * not be settled at all: a payment refuses a foreign invoice, and a journal
 * entry refused a held tax (JOURNAL_REFERENCE_PAYMENT_ACCOUNT_TAX).
 *
 * Every settlement of an invoice, payments and journal entries alike, takes
 * its part cumulatively; the last takes exactly what is left, read from the
 * live settlements' rows (a payment's tax rows now name their invoice), so
 * the holding account ends at 0 though one in the middle was cancelled
 * (lead L-2). A foreign invoice's tax moves at the invoice's rate; the
 * settlement's own difference is on the exchange gain or loss account.
 *
 * A synthetic India company (INR); figures are made up.
 */
import { isPesa } from 'fyo/utils';
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const m = (v: unknown): Money =>
  isPesa(v) ? (v as Money) : fyo.pesa(String(v ?? 0));

const HELD = 'Held 229';
const DUE = 'Due 229';
const DUE2 = 'Due Two 229';
const GAIN = 'FX Gain 229';
const LOSS = 'FX Loss 229';
const CUSTOMER = 'Held Customer';
const SUPPLIER = 'Held Supplier';
const OVERSEAS = 'Held Overseas';

async function balance(account: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false },
  })) as { debit: string; credit: string }[];
  return rows.reduce((a, r) => a.add(r.debit).sub(r.credit), fyo.pesa(0));
}

/** What `run` changes on each account, 2 decimals, debit positive. */
async function changes(accounts: string[], run: () => Promise<unknown>) {
  const before = await Promise.all(accounts.map(balance));
  await run();
  const after = await Promise.all(accounts.map(balance));
  return after.map((a, i) => a.sub(before[i]).round(2));
}

async function invoice(
  schemaName: string,
  lines: { rate: number; quantity: number; tax?: string }[],
  extra: Record<string, unknown> = {}
) {
  const sales = schemaName === ModelNameEnum.SalesInvoice;
  const doc = fyo.doc.getNewDoc(schemaName, { date: '2026-05-10' });
  await doc.set(
    'party',
    (extra.party as string) ?? (sales ? CUSTOMER : SUPPLIER)
  );
  for (const [k, v] of Object.entries(extra)) {
    if (k !== 'party') await doc.set(k, v as string | number);
  }
  for (const l of lines) {
    await doc.append('items', {
      item: 'Held Gadget',
      rate: fyo.pesa(l.rate),
      quantity: l.quantity,
      tax: l.tax ?? 'Held 12',
    });
  }
  await doc.sync();
  await doc.submit();
  return doc;
}

async function pay(
  invoices: { doc: Doc; amount: string | Money }[],
  submit = true
) {
  const sales = invoices[0].doc.schemaName === ModelNameEnum.SalesInvoice;
  const total = invoices.reduce((a, i) => a.add(m(i.amount)), fyo.pesa(0));
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party: invoices[0].doc.party,
    date: '2026-05-20',
    paymentType: sales ? 'Receive' : 'Pay',
    account: sales ? 'Debtors' : 'Creditors',
    paymentAccount: 'Cash',
    paymentMethod: 'Cash',
    amount: total,
    for: invoices.map((i) => ({
      referenceType: i.doc.schemaName,
      referenceName: i.doc.name,
      amount: m(i.amount),
    })),
  } as Any);
  if (!sales) {
    await payment.set('account', 'Cash');
    await payment.set('paymentAccount', 'Creditors');
  }
  await payment.sync();
  if (submit) await payment.submit();
  return payment;
}

/** A journal entry settling `amount` of a company-currency invoice. */
async function settle(doc: Doc, amount: string, submit = true) {
  const sales = doc.schemaName === ModelNameEnum.SalesInvoice;
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-21',
    accounts: [
      {
        account: 'Cash',
        debit: sales ? fyo.pesa(amount) : fyo.pesa(0),
        credit: sales ? fyo.pesa(0) : fyo.pesa(amount),
      },
      {
        account: sales ? 'Debtors' : 'Creditors',
        party: doc.party,
        debit: sales ? fyo.pesa(0) : fyo.pesa(amount),
        credit: sales ? fyo.pesa(amount) : fyo.pesa(0),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      },
    ],
  } as Any);
  await je.sync();
  if (submit) await je.submit();
  return je;
}

/** A journal entry settling `foreign` USD of a USD sales invoice at `rate`. */
async function settleForeign(doc: Doc, foreign: string, rate: string) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-21',
    accounts: [
      {
        account: 'Cash',
        debit: fyo.pesa(foreign).mul(rate),
        credit: fyo.pesa(0),
      },
      {
        account: 'Debtors',
        party: OVERSEAS,
        foreignCredit: Number(foreign),
        exchangeRate: Number(rate),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      },
    ],
  } as Any);
  await je.sync();
  await je.submit();
  return je;
}

const heldLines = (je: Doc) =>
  ((je.accounts ?? []) as Doc[])
    .filter((l) => l.heldTaxOf)
    .map((l) => [
      l.account,
      m(l.debit).sub(m(l.credit)).round(2),
      l.heldTaxOf,
      l.heldTaxFrom,
    ]);

const taxRows = (p: Doc) =>
  ((p.taxes ?? []) as Doc[]).map((r) => [
    r.heldTaxOf,
    r.account,
    m(r.amount).round(2),
  ]);

async function cancel(doc: Doc) {
  const fresh = await fyo.doc.getDoc(doc.schemaName, doc.name!, {
    skipDocumentCache: true,
  } as Any);
  await fresh.cancel();
}

test('setup: held tax templates, parties, FX accounts, partial payments', async (t) => {
  for (const name of [HELD, DUE, DUE2]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        parentAccount: 'Duties and Taxes',
        rootType: 'Liability',
        isGroup: false,
      })
      .sync();
  }
  const groups = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'rootType'],
    filters: { isGroup: true },
  })) as { name: string; rootType: string }[];
  for (const [name, rootType] of [
    [GAIN, 'Income'],
    [LOSS, 'Expense'],
  ]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        rootType,
        parentAccount: groups.find((g) => g.rootType === rootType)!.name,
        isGroup: false,
      })
      .sync();
  }
  await fyo.singles.AccountingSettings!.setAndSync({
    enablePartialPayment: true,
    exchangeGainAccount: GAIN,
    exchangeLossAccount: LOSS,
  } as Any);
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'Held 12',
      details: [{ account: HELD, payment_account: DUE, rate: 12 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Tax, {
      name: 'Held 6 two ways',
      details: [
        { account: HELD, payment_account: DUE, rate: 6 },
        { account: HELD, payment_account: DUE2, rate: 6 },
      ],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Held Gadget',
      rate: fyo.pesa(1),
      for: 'Both',
    })
    .sync();
  for (const [name, role, currency] of [
    [CUSTOMER, 'Customer', undefined],
    [SUPPLIER, 'Supplier', undefined],
    [OVERSEAS, 'Customer', 'USD'],
  ]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name,
        role,
        ...(currency ? { currency } : {}),
      })
      .sync();
  }
  t.pass('ready');
});

test('a journal entry settles a held-tax invoice in full and moves 12.00 (refused before)', async (t) => {
  const sinv = await invoice(ModelNameEnum.SalesInvoice, [
    { rate: 33.33, quantity: 3 },
  ]);
  let je: Doc | undefined;
  const moved = await changes([HELD, DUE], async () => {
    je = await settle(sinv, '111.99');
  });
  t.deepEqual(moved, ['12.00', '-12.00'], 'held back to 0, due credited');
  t.deepEqual(
    heldLines(je!),
    [
      [HELD, '12.00', sinv.name, HELD],
      [DUE, '-12.00', sinv.name, HELD],
    ],
    'two generated lines naming the invoice and the held account'
  );
});

test('company currency: payment, journal entry, payment: the holding account ends at 0', async (t) => {
  const sinv = await invoice(ModelNameEnum.SalesInvoice, [
    { rate: 33.33, quantity: 3 },
  ]);
  const held = await balance(HELD);
  const p1 = await pay([{ doc: sinv, amount: '40' }]);
  const je = await settle(sinv, '40');
  const p2 = await pay([{ doc: sinv, amount: '31.99' }]);
  t.deepEqual(
    [taxRows(p1), heldLines(je), taxRows(p2)],
    [
      [[sinv.name, DUE, '4.29']],
      [
        [HELD, '4.28', sinv.name, HELD],
        [DUE, '-4.28', sinv.name, HELD],
      ],
      [[sinv.name, DUE, '3.43']],
    ],
    '4.29, then 4.28 (8.57 cumulative), then the 3.43 left'
  );
  t.equal(
    (await balance(HELD)).sub(held).round(2),
    '12.00',
    'held: the invoice credited 12.00 and the three moved it all'
  );
  t.equal(
    m(
      (
        await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
          fields: ['outstandingAmount'],
          filters: { name: sinv.name! },
        })
      )[0].outstandingAmount
    ).round(2),
    '0.00',
    'the invoice is settled'
  );
});

test('company currency: journal entry, then payment: the holding account ends at 0', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    await settle(sinv, '50');
    await pay([{ doc: sinv, amount: '61.99' }]);
  });
  t.deepEqual(moved, ['0.00', '-12.00'], 'held 0, due 12.00');
});

test('a purchase: payment, journal entry, payment', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const pinv = await invoice(ModelNameEnum.PurchaseInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    await pay([{ doc: pinv, amount: '40' }]);
    await settle(pinv, '40');
    await pay([{ doc: pinv, amount: '31.99' }]);
  });
  t.deepEqual(moved, ['0.00', '12.00'], 'held 0, due debited 12.00');
});

test('L-2: payments 1, 1, 1, the middle cancelled, the rest: held ends at 0 (the share alone leaves 0.01)', async (t) => {
  let last: Doc | undefined;
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    await pay([{ doc: sinv, amount: '1' }]);
    const p2 = await pay([{ doc: sinv, amount: '1' }]);
    await pay([{ doc: sinv, amount: '1' }]);
    await cancel(p2);
    last = await pay([{ doc: sinv, amount: '109.99' }]);
  });
  t.deepEqual(moved, ['0.00', '-12.00'], 'held 0, due 12.00');
  t.deepEqual(
    taxRows(last!).map((r) => r[2]),
    ['11.78'],
    'the last takes 12.00 less the 0.11 + 0.11 the live ones moved (the share: 11.79)'
  );
});

test('L-2: the same with journal entries', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    await settle(sinv, '1');
    const j2 = await settle(sinv, '1');
    await settle(sinv, '1');
    await cancel(j2);
    await settle(sinv, '109.99');
  });
  t.deepEqual(moved, ['0.00', '-12.00'], 'held 0, due 12.00');
});

test('L-2: mixed, a journal entry cancelled between payments', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    await pay([{ doc: sinv, amount: '1' }]);
    const j2 = await settle(sinv, '1');
    await pay([{ doc: sinv, amount: '1' }]);
    await cancel(j2);
    await settle(sinv, '109.99');
  });
  t.deepEqual(moved, ['0.00', '-12.00'], 'held 0, due 12.00');
});

test('a payment of two held-tax invoices: a row per invoice; then the middle cancelled and both finished', async (t) => {
  let first: Doc | undefined;
  let a: Doc | undefined;
  let b: Doc | undefined;
  const moved = await changes([HELD, DUE], async () => {
    a = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    b = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    first = await pay([
      { doc: a, amount: '1' },
      { doc: b, amount: '1' },
    ]);
    const p2 = await pay([{ doc: a, amount: '1' }]);
    await pay([{ doc: a, amount: '1' }]);
    await cancel(p2);
    await pay([
      { doc: a, amount: '109.99' },
      { doc: b, amount: '110.99' },
    ]);
  });
  t.deepEqual(
    taxRows(first!),
    [
      [a!.name, DUE, '0.11'],
      [b!.name, DUE, '0.11'],
    ],
    'one row per invoice, each naming it'
  );
  t.deepEqual(moved, ['0.00', '-24.00'], 'held 0, due 24.00');
});

test('mixed template, two payment accounts: the entry splits by the template, and the last part takes the rest', async (t) => {
  const moved = await changes([HELD, DUE, DUE2], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3, tax: 'Held 6 two ways' },
    ]);
    await settle(sinv, '50');
    await pay([{ doc: sinv, amount: '61.99' }]);
  });
  t.deepEqual(moved, ['0.00', '-6.00', '-6.00'], 'held 0, 6.00 and 6.00');
});

test('a draft entry is rebuilt at submit when a settlement posted after it was saved (the same lines, new amounts)', async (t) => {
  const sinv = await invoice(ModelNameEnum.SalesInvoice, [
    { rate: 33.33, quantity: 3 },
  ]);
  const draft = await settle(sinv, '50', false);
  t.deepEqual(
    heldLines(draft).map((l) => l[1]),
    ['5.36', '-5.36'],
    'saved alone: 12 × 50/111.99 = 5.36'
  );
  const moved = await changes([HELD, DUE], async () => {
    await pay([{ doc: sinv, amount: '1' }]);
    const desk = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, draft.name!);
    await desk.submit();
    t.deepEqual(
      heldLines(desk).map((l) => l[1]),
      ['5.35', '-5.35'],
      'submitted after the payment of 1 (0.11): 5.46 for 51, less 0.11'
    );
    await pay([{ doc: sinv, amount: '60.99' }]);
  });
  t.deepEqual(
    moved,
    ['12.00', '-12.00'],
    'all 12.00 the invoice held moved to due (the invoice is before this window)'
  );
});

test('a credit note on part, then an entry for the rest: held 0', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    const note = (await (sinv as Any).getReturnDoc()) as Doc;
    const items = (note.items ?? []) as Doc[];
    await items[0].set('quantity', -1);
    await note.set('returnReason', 'Damaged');
    await note.sync();
    await note.submit();
    await settle(sinv, '74.66');
  });
  t.deepEqual(
    moved,
    ['0.00', '-8.00'],
    'held 0, due 8.00 (4.00 reversed by the note)'
  );
});

test('a credit note on part, then a payment, an entry and a payment for the rest, nothing cancelled: held 0', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    const note = (await (sinv as Any).getReturnDoc()) as Doc;
    const items = (note.items ?? []) as Doc[];
    await items[0].set('quantity', -1);
    await note.set('returnReason', 'Damaged');
    await note.sync();
    await note.submit();
    await pay([{ doc: sinv, amount: '1' }]);
    await settle(sinv, '1');
    await pay([{ doc: sinv, amount: '72.66' }]);
  });
  t.deepEqual(
    moved,
    ['0.00', '-8.00'],
    'an invoice with a return keeps the share (no exact remainder), and with nothing cancelled it still ends at 0'
  );
});

test('known limit: an invoice with a return, settled in parts with the middle one cancelled, can leave a cent (the share, no exact remainder)', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    const note = (await (sinv as Any).getReturnDoc()) as Doc;
    const items = (note.items ?? []) as Doc[];
    await items[0].set('quantity', -1);
    await note.set('returnReason', 'Damaged');
    await note.sync();
    await note.submit();
    await pay([{ doc: sinv, amount: '1' }]);
    const p2 = await pay([{ doc: sinv, amount: '1' }]);
    await pay([{ doc: sinv, amount: '1' }]);
    await cancel(p2);
    await pay([{ doc: sinv, amount: '72.66' }]);
  });
  t.deepEqual(
    moved,
    ['0.01', '-8.01'],
    'one cent over, as the changelog says; an accountant corrects it with a journal entry'
  );
});

test('a USD invoice in two journal entries at different rates: held 0, the difference only on gain/loss', async (t) => {
  const sinv = await invoice(
    ModelNameEnum.SalesInvoice,
    [{ rate: 33.33, quantity: 3 }],
    { party: OVERSEAS, currency: 'USD', exchangeRate: 80 }
  );
  t.equal(m(sinv.grandTotal).round(2), '111.99', 'USD 111.99');
  let j1: Doc | undefined;
  let j2: Doc | undefined;
  const moved = await changes(
    [HELD, DUE, 'Debtors', GAIN, LOSS, 'Cash'],
    async () => {
      j1 = await settleForeign(sinv, '50', '82');
      j2 = await settleForeign(sinv, '61.99', '79');
    }
  );
  t.deepEqual(
    [heldLines(j1!), heldLines(j2!)],
    [
      [
        [HELD, '428.61', sinv.name, HELD],
        [DUE, '-428.61', sinv.name, HELD],
      ],
      [
        [HELD, '531.39', sinv.name, HELD],
        [DUE, '-531.39', sinv.name, HELD],
      ],
    ],
    'at the invoice rate: 960 × 50/111.99, then the 531.39 left'
  );
  t.deepEqual(
    moved,
    ['960.00', '-960.00', '-8959.20', '-100.00', '61.99', '8997.21'],
    'held 0 again (the invoice credited 960), receivable at book value, gain 100.00 and loss 61.99'
  );
});

test('a USD invoice: entries 1, 1, 1, the middle cancelled, the rest: held 0', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(
      ModelNameEnum.SalesInvoice,
      [{ rate: 33.33, quantity: 3 }],
      { party: OVERSEAS, currency: 'USD', exchangeRate: 80 }
    );
    await settleForeign(sinv, '1', '80');
    const j2 = await settleForeign(sinv, '1', '81');
    await settleForeign(sinv, '1', '82');
    await cancel(j2);
    await settleForeign(sinv, '109.99', '79');
  });
  t.deepEqual(moved, ['0.00', '-960.00'], 'held 0, due 960.00');
});

/** As a payment posted before issue 229 stored it: rows naming no invoice. */
async function asBefore229(p: Doc) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxSummary, {
    fields: ['name'],
    filters: { parent: p.name!, parentSchemaName: ModelNameEnum.Payment },
  })) as { name: string }[];
  for (const { name } of rows) {
    await fyo.db.update(ModelNameEnum.TaxSummary, {
      name,
      heldTaxOfType: null,
      heldTaxOf: null,
    });
  }
}

test('a payment posted before 229 settling this invoice alone counts whole: the middle cancelled, held ends at 0', async (t) => {
  const moved = await changes([HELD, DUE], async () => {
    const sinv = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    await asBefore229(await pay([{ doc: sinv, amount: '1' }]));
    const p2 = await pay([{ doc: sinv, amount: '1' }]);
    await pay([{ doc: sinv, amount: '1' }]);
    await cancel(p2);
    await pay([{ doc: sinv, amount: '109.99' }]);
  });
  t.deepEqual(moved, ['0.00', '-12.00'], 'held 0, due 12.00');
});

test('a payment posted before 229 that settled two invoices: the share, as before (a cent can remain)', async (t) => {
  let last: Doc | undefined;
  const moved = await changes([HELD, DUE], async () => {
    const a = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 33.33, quantity: 3 },
    ]);
    const b = await invoice(ModelNameEnum.SalesInvoice, [
      { rate: 10, quantity: 1 },
    ]);
    await asBefore229(
      await pay([
        { doc: a, amount: '1' },
        { doc: b, amount: '11.20' },
      ])
    );
    const p2 = await pay([{ doc: a, amount: '1' }]);
    await pay([{ doc: a, amount: '1' }]);
    await cancel(p2);
    last = await pay([{ doc: a, amount: '109.99' }]);
  });
  t.deepEqual(
    taxRows(last!).map((r) => r[2]),
    ['11.79'],
    "what it moved for this invoice isn't known: 12.00 less the share of 2.00 (0.21)"
  );
  t.deepEqual(
    moved,
    ['0.01', '-13.21'],
    'b moved 1.20 in full; a moved 0.01 too much, which the changelog says'
  );
});

test('a payment of an invoice without a held tax has no tax rows, as before', async (t) => {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2026-05-10',
  });
  await sinv.set('party', CUSTOMER);
  await sinv.append('items', {
    item: 'Held Gadget',
    rate: fyo.pesa(10),
    quantity: 1,
  });
  await sinv.sync();
  await sinv.submit();
  const p = await pay([{ doc: sinv, amount: '10' }]);
  t.deepEqual(taxRows(p), [], 'no tax rows');
});

closeTestFyo(fyo, __filename);
