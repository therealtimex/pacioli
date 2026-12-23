/**
 * Spike 06 WP10: a journal-entry line can settle an invoice
 * (models/baseModels/JournalEntry/journalReference.ts). Synthetic company,
 * parties and figures (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { getInvoiceStatus } from 'models/helpers';
import { runLedgerMigration } from 'models/posting/ledgerGuard';
import {
  contentHashOf,
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import test, { Test } from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
const AR = '131 - Phải thu của khách hàng';
const AP = '331 - Phải trả cho người bán';
const SALES = '5113 - Doanh thu cung cấp dịch vụ';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
const CASH = '1111 - Tiền Việt Nam';
const SI = ModelNameEnum.SalesInvoice;
const PI = ModelNameEnum.PurchaseInvoice;

type Row = Record<string, unknown>;

function journal(day: string, accounts: Row[]) {
  return fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts,
  } as DocValueMap);
}

async function post(day: string, accounts: Row[]) {
  const je = journal(day, accounts);
  await je.sync();
  await je.submit();
  return je;
}

async function invoice(
  schema: ModelNameEnum,
  party: string,
  amount: number,
  day = '2026-03-01',
  submit = true
) {
  const doc = fyo.doc.getNewDoc(schema, {
    party,
    account: schema === SI ? AR : AP,
    date: parseCalendarDate(day),
    items: [{ item: 'Dịch vụ', rate: fyo.pesa(amount), quantity: 1 }],
  } as DocValueMap) as Invoice;
  await doc.sync();
  if (submit) {
    await doc.submit();
  }
  return doc;
}

function against(schema: ModelNameEnum, inv: Doc) {
  return { referenceType: schema, referenceName: inv.name };
}

async function outstandingOf(schema: string, name: string) {
  const [row] = (await fyo.db.getAllRaw(schema, {
    fields: ['outstandingAmount'],
    filters: { name },
  })) as Row[];
  return fyo.pesa((row?.outstandingAmount ?? 0) as string).round(0);
}

async function statusOf(schema: string, name: string) {
  const doc = await fyo.doc.getDoc(schema, name, { skipDocumentCache: true });
  return getInvoiceStatus(doc);
}

async function partyOutstanding(party: string) {
  const doc = await fyo.doc.getDoc(ModelNameEnum.Party, party, {
    skipDocumentCache: true,
  });
  return (doc.outstandingAmount as Money).round(0);
}

async function balance(party: string, account: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit', 'credit'],
      filters: { party, account, reverted: false },
    })) as Row[]
  ).reduce(
    (a, r) => a.add(r.debit as string).sub(r.credit as string),
    fyo.pesa(0)
  );
}

/** The party's outstanding as its ledger gives it (Party.combineOutstanding). */
async function ledgerOutstanding(party: string) {
  const rec = await balance(party, AR);
  const pay = (await balance(party, AP)).neg();
  const role = await fyo.getValue(ModelNameEnum.Party, party, 'role');
  return (role === 'Supplier' ? pay : rec.sub(pay)).round(0);
}

async function partyAgrees(t: Test, party: string, expected: string) {
  t.deepEqual(
    [await partyOutstanding(party), await ledgerOutstanding(party)],
    [expected, expected],
    `${party}: outstanding ${expected} = ledger balance`
  );
}

async function ledgerRows(name: string) {
  return (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'party', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Row[];
}

async function refused(t: Test, accounts: Row[], code: string, msg: string) {
  const je = journal('2026-03-20', accounts);
  try {
    await je.sync();
    t.fail(`${msg}: saved`);
  } catch (error) {
    t.equal((error as { code?: string }).code, code, `${msg}: ${code}`);
  }
}

async function setPartial(on: boolean) {
  await fyo.singles.AccountingSettings!.setAndSync('enablePartialPayment', on);
}

async function pay(party: string, amount: number, inv: Doc) {
  const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party,
    paymentType: 'Receive',
    date: parseCalendarDate('2026-03-15'),
    account: AR,
    paymentAccount: CASH,
    paymentMethod: 'Cash',
    amount: fyo.pesa(amount),
    for: [
      { referenceType: SI, referenceName: inv.name, amount: fyo.pesa(amount) },
    ],
  } as DocValueMap);
  await payment.sync();
  await payment.submit();
  return payment;
}

test('setup: VN company, parties, an item; partial payments off', async (t) => {
  await setupVietnam(fyo);
  for (const [name, role] of [
    ['Khách hàng A', 'Customer'],
    ['Khách hàng B', 'Customer'],
    ['Khách hàng D', 'Customer'],
    ['Khách hàng E', 'Customer'],
    ['Khách hàng F', 'Customer'],
    ['Khách hàng G', 'Customer'],
    ['Khách hàng L', 'Customer'],
    ['Nhà cung cấp C', 'Supplier'],
    ['Nhà cung cấp H', 'Supplier'],
    ['Ngân hàng X', 'Supplier'],
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  }
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Dịch vụ',
      rate: fyo.pesa(1000000),
      for: 'Both',
      itemType: 'Service',
      incomeAccount: SALES,
      expenseAccount: ADMIN,
    })
    .sync();
  await setPartial(false);
  t.notOk(fyo.singles.AccountingSettings!.enablePartialPayment);
});

/**
 * Hashes of entries without a reference, computed with the approval content
 * of master c1e3ed4e (before WP10). They are entries as stored and loaded
 * back, so the new columns are read as empty.
 */
const PINNED: [string, Row[], string][] = [
  [
    'plain',
    [
      { account: ADMIN, debit: fyo.pesa(100000) },
      { account: CASH, credit: fyo.pesa(100000) },
    ],
    '8d9b9cba68ca525002a76e4704900c936906d6249489b3e33952f98fe9060b1d',
  ],
  [
    'party on 131',
    [
      { account: AR, party: 'Khách hàng A', debit: fyo.pesa(200000) },
      { account: SALES, credit: fyo.pesa(200000) },
    ],
    'ed2bbcb6c5d45fbc807d1b210a015e95011dc7123126c4cf21b8fe6eb6319a6c',
  ],
  [
    'party on 331',
    [
      { account: ADMIN, debit: fyo.pesa(300000) },
      { account: AP, party: 'Nhà cung cấp C', credit: fyo.pesa(300000) },
    ],
    'a71338bf4298855ae5226ddbc135ed7407815c13ba741608e665fe081a03e5d1',
  ],
];

test('approval: entries without a reference keep their hash', async (t) => {
  for (const [label, accounts, hash] of PINNED) {
    const je = await post('2026-02-01', accounts);
    const stored = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, je.name!, {
      skipDocumentCache: true,
    });
    const content = postingContent(stored);
    const lines = content.accounts as Row[];
    t.notOk(
      lines.some((l) => 'referenceType' in l || 'referenceName' in l),
      `${label}: no reference in the content`
    );
    // #36 (shape 4): every entry's content has `sourceFiles` ([] here), so
    // the full hash changed; without it (the shape an approval recorded
    // before #36 is compared in, postingContentInShapeOf) it is the pinned
    // one. postingContentHash is kept for its pin of the current content.
    const { sourceFiles, ...shape3 } = content;
    t.deepEqual(sourceFiles, [], `${label}: sourceFiles [] (shape 4)`);
    t.equal(contentHashOf(shape3), hash, `${label} (${je.name!}): hash`);
    t.notEqual(postingContentHash(stored), hash, `${label}: the shape-4 hash differs`);
  }
});

test('advance plus final payment settle two invoices (partial payments off)', async (t) => {
  const P = 'Khách hàng B';
  await post('2026-03-01', [
    { account: CASH, debit: fyo.pesa(3000000) },
    { account: AR, party: P, credit: fyo.pesa(3000000) },
  ]);
  const a = await invoice(SI, P, 2000000, '2026-03-05');
  const b = await invoice(SI, P, 2500000, '2026-03-06');
  await post('2026-03-10', [
    { account: CASH, debit: fyo.pesa(1500000) },
    { account: AR, party: P, credit: fyo.pesa(1500000) },
  ]);
  await partyAgrees(t, P, '0');
  t.deepEqual(
    [await statusOf(SI, a.name!), await statusOf(SI, b.name!)],
    ['Unpaid', 'Unpaid'],
    'before: both invoices Unpaid although the party owes nothing'
  );

  const settlement = await post('2026-03-11', [
    { account: AR, party: P, debit: fyo.pesa(4500000) },
    { account: AR, party: P, credit: fyo.pesa(2000000), ...against(SI, a) },
    { account: AR, party: P, credit: fyo.pesa(2500000), ...against(SI, b) },
  ]);
  t.deepEqual(
    [await outstandingOf(SI, a.name!), await outstandingOf(SI, b.name!)],
    ['0', '0'],
    'both invoices settled'
  );
  t.deepEqual(
    [await statusOf(SI, a.name!), await statusOf(SI, b.name!)],
    ['Paid', 'Paid'],
    'both Paid'
  );
  await partyAgrees(t, P, '0');

  const rows = await ledgerRows(settlement.name!);
  const net = rows.reduce(
    (s, r) => s.add(r.debit as string).sub(r.credit as string),
    fyo.pesa(0)
  );
  t.ok(net.isZero(), 'the settlement posts balanced');
  t.ok(
    rows.every((r) => r.account === AR && r.party === P),
    'only on 131 for the party: it moves no money'
  );

  const lines = postingContent(settlement).accounts as Row[];
  t.notOk('referenceName' in lines[0], 'the on-account line has no reference');
  t.deepEqual(
    [lines[1].referenceType, lines[1].referenceName],
    [SI, a.name],
    'the reference is in the approval content'
  );

  const linked = await (
    (await fyo.doc.getDoc(SI, a.name!, { skipDocumentCache: true })) as Invoice
  ).getLinkedPayments();
  t.deepEqual(
    linked.map((l) => [l.schemaName, l.name, l.amount.round(0)]),
    [[ModelNameEnum.JournalEntry, settlement.name, '2000000']],
    'the invoice lists the entry among its payments'
  );

  // Re-sync: a submitted invoice's formulas re-run and it is written again.
  const reloaded = await fyo.doc.getDoc(SI, a.name!, {
    skipDocumentCache: true,
  });
  await reloaded.runFormulas();
  await reloaded.sync();
  t.equal(
    await outstandingOf(SI, a.name!),
    '0',
    'formulas re-run and sync keep the settled outstanding'
  );

  try {
    await (await fyo.doc.getDoc(SI, a.name!)).cancel();
    t.fail('a settled invoice was cancelled');
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      'INVOICE_SETTLED_BY_JOURNAL_ENTRY',
      'cancelling a settled invoice is refused'
    );
  }
  t.equal(await statusOf(SI, a.name!), 'Paid', 'it stays submitted, Paid');

  await settlement.cancel();
  t.deepEqual(
    [await outstandingOf(SI, a.name!), await outstandingOf(SI, b.name!)],
    ['2000000', '2500000'],
    'cancelling the entry restores both outstanding amounts'
  );
  t.deepEqual(
    [await statusOf(SI, a.name!), await statusOf(SI, b.name!)],
    ['Unpaid', 'Unpaid'],
    'both Unpaid again'
  );
  await partyAgrees(t, P, '0');
});

test('bank fees: a bank line settles the fee invoice; a fee booked on account is applied', async (t) => {
  const P = 'Ngân hàng X';
  const fee = await invoice(PI, P, 22000, '2026-03-02');
  await post('2026-03-02', [
    { account: AP, party: P, debit: fyo.pesa(22000), ...against(PI, fee) },
    { account: CASH, credit: fyo.pesa(22000) },
  ]);
  t.equal(await outstandingOf(PI, fee.name!), '0', 'settled when booked');
  await partyAgrees(t, P, '0');

  const fee2 = await invoice(PI, P, 11000, '2026-03-03');
  await post('2026-03-03', [
    { account: AP, party: P, debit: fyo.pesa(11000) },
    { account: CASH, credit: fyo.pesa(11000) },
  ]);
  await partyAgrees(t, P, '0');
  t.equal(await statusOf(PI, fee2.name!), 'Unpaid', 'on account: Unpaid');

  await post('2026-03-12', [
    { account: AP, party: P, debit: fyo.pesa(11000), ...against(PI, fee2) },
    { account: AP, party: P, credit: fyo.pesa(11000) },
  ]);
  t.equal(await statusOf(PI, fee2.name!), 'Paid', 'applied afterwards: Paid');
  await partyAgrees(t, P, '0');
});

test('partial payments on: a later payment and a return re-sync the invoice', async (t) => {
  const P = 'Khách hàng D';
  await setPartial(true);

  const c = await invoice(SI, P, 2000000, '2026-03-04');
  await post('2026-03-05', [
    { account: CASH, debit: fyo.pesa(800000) },
    { account: AR, party: P, credit: fyo.pesa(800000), ...against(SI, c) },
  ]);
  t.equal(await outstandingOf(SI, c.name!), '1200000', '800,000 settled');
  t.equal(await statusOf(SI, c.name!), 'PartlyPaid', 'Partly Paid');
  await partyAgrees(t, P, '1200000');

  const first = await pay(P, 1200000, await fyo.doc.getDoc(SI, c.name!));
  t.equal(
    await outstandingOf(SI, c.name!),
    '0',
    'a later payment of the rest: 0, the settlement kept'
  );
  await partyAgrees(t, P, '0');

  await first.cancel();
  t.equal(
    await outstandingOf(SI, c.name!),
    '1200000',
    'cancelling that payment gives back only its 1,200,000'
  );
  await partyAgrees(t, P, '1200000');
  await pay(P, 1200000, await fyo.doc.getDoc(SI, c.name!));
  t.equal(await outstandingOf(SI, c.name!), '0', 'paid again');

  const d = await invoice(SI, P, 3000000, '2026-03-06');
  const je = await post('2026-03-07', [
    { account: CASH, debit: fyo.pesa(1000000) },
    { account: AR, party: P, credit: fyo.pesa(1000000), ...against(SI, d) },
  ]);
  const ret = (await (
    (await fyo.doc.getDoc(SI, d.name!, { skipDocumentCache: true })) as Invoice
  ).getReturnDoc()) as Invoice;
  withReturnReason(ret);
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  t.deepEqual(
    [await outstandingOf(SI, d.name!), await outstandingOf(SI, ret.name!)],
    ['0', '-1000000'],
    'a full return applies what is left (2,000,000); 1,000,000 is owed back'
  );
  await partyAgrees(t, P, '-1000000');

  await je.cancel();
  t.equal(
    await outstandingOf(SI, d.name!),
    '1000000',
    'cancelling the settlement after the return gives its 1,000,000 back'
  );
  await partyAgrees(t, P, '0');

  // A return cancelled on a settled invoice gives back only what it applied.
  const d2 = await invoice(SI, P, 1000000, '2026-03-07');
  await post('2026-03-07', [
    { account: CASH, debit: fyo.pesa(400000) },
    { account: AR, party: P, credit: fyo.pesa(400000), ...against(SI, d2) },
  ]);
  const ret2 = (await (
    (await fyo.doc.getDoc(SI, d2.name!, {
      skipDocumentCache: true,
    })) as Invoice
  ).getReturnDoc()) as Invoice;
  withReturnReason(ret2);
  await ret2.runFormulas();
  await ret2.sync();
  await ret2.submit();
  t.deepEqual(
    [await outstandingOf(SI, d2.name!), await outstandingOf(SI, ret2.name!)],
    ['0', '-400000'],
    'the return applies the 600,000 left; 400,000 owed back'
  );
  await ret2.cancel();
  t.equal(
    await outstandingOf(SI, d2.name!),
    '600000',
    'the return cancelled: 600,000, the settlement kept'
  );
  await partyAgrees(t, P, '600000');

  const e = await invoice(SI, P, 500000, '2026-03-08');
  await refused(
    t,
    [
      { account: CASH, debit: fyo.pesa(600000) },
      { account: AR, party: P, credit: fyo.pesa(600000), ...against(SI, e) },
    ],
    'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING',
    'more than the outstanding'
  );
  await refused(
    t,
    [
      { account: CASH, debit: fyo.pesa(600000) },
      { account: AR, party: P, credit: fyo.pesa(300000), ...against(SI, e) },
      { account: AR, party: P, credit: fyo.pesa(300000), ...against(SI, e) },
    ],
    'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING',
    'two lines against one invoice add up'
  );
  await refused(
    t,
    [
      { account: CASH, debit: fyo.pesa(1000000) },
      { account: AR, party: P, credit: fyo.pesa(1000000), ...against(SI, c) },
    ],
    'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING',
    'a paid invoice'
  );
  await setPartial(false);
});

test('partial payments off: the line must equal the outstanding', async (t) => {
  const P = 'Khách hàng E';
  const f = await invoice(SI, P, 1000000, '2026-03-09');
  await refused(
    t,
    [
      { account: CASH, debit: fyo.pesa(400000) },
      { account: AR, party: P, credit: fyo.pesa(400000), ...against(SI, f) },
    ],
    'JOURNAL_REFERENCE_PARTIAL',
    'less than the outstanding'
  );
  t.equal(await outstandingOf(SI, f.name!), '1000000', 'unchanged');
});

test('submit re-checks the live outstanding: paid in between, refused, stays a draft', async (t) => {
  const P = 'Khách hàng F';
  const g = await invoice(SI, P, 1000000, '2026-03-10');
  const je = journal('2026-03-12', [
    { account: CASH, debit: fyo.pesa(1000000) },
    { account: AR, party: P, credit: fyo.pesa(1000000), ...against(SI, g) },
  ]);
  await je.sync();
  t.ok(je.name, `draft ${je.name!} saved against the unpaid invoice`);

  await pay(P, 1000000, await fyo.doc.getDoc(SI, g.name!));
  t.equal(await outstandingOf(SI, g.name!), '0', 'then paid by a payment');

  try {
    await je.submit();
    t.fail('submitted');
  } catch (error) {
    t.equal(
      (error as { code?: string }).code,
      'JOURNAL_REFERENCE_EXCEEDS_OUTSTANDING',
      'submit refused'
    );
  }
  const [stored] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['submitted'],
    filters: { name: je.name! },
  })) as Row[];
  t.notOk(stored.submitted, 'still a draft');
  t.equal((await ledgerRows(je.name!)).length, 0, 'nothing posted');
  t.equal(await outstandingOf(SI, g.name!), '0', 'invoice untouched');
  await partyAgrees(t, P, '0');
});

test('refused: account, party, side, invoice state, return, currency, incomplete', async (t) => {
  const P = 'Khách hàng G';
  const S = 'Nhà cung cấp H';
  const s1 = await invoice(SI, P, 1000000, '2026-03-13');
  const p1 = await invoice(PI, S, 1000000, '2026-03-13');
  const draft = await invoice(SI, P, 1000000, '2026-03-13', false);
  const gone = await invoice(SI, P, 1000000, '2026-03-13');
  await gone.cancel();
  const returned = await invoice(SI, P, 1000000, '2026-03-13');
  const ret = (withReturnReason(await returned.getReturnDoc())) as Invoice;
  await ret.runFormulas();
  await ret.sync();
  await ret.submit();
  const usd = await invoice(SI, P, 1000000, '2026-03-13');
  await fyo.db.update(SI, { name: usd.name!, currency: 'USD' });

  const cash = (n: number) => ({ account: CASH, debit: fyo.pesa(n) });
  const cr = (n: number, extra: Row) => ({
    account: AR,
    party: P,
    credit: fyo.pesa(n),
    ...extra,
  });

  await refused(
    t,
    [
      cash(1000000),
      { account: CASH, credit: fyo.pesa(1000000), ...against(SI, s1) },
    ],
    'JOURNAL_REFERENCE_ACCOUNT',
    'not on the invoice account'
  );
  await refused(
    t,
    [
      cash(1000000),
      {
        account: AR,
        party: 'Khách hàng B',
        credit: fyo.pesa(1000000),
        ...against(SI, s1),
      },
    ],
    'JOURNAL_REFERENCE_PARTY',
    "another party's invoice"
  );
  await refused(
    t,
    [
      cash(1000000),
      { account: AR, credit: fyo.pesa(1000000), ...against(SI, s1) },
    ],
    'JOURNAL_REFERENCE_PARTY',
    'no party on the line'
  );
  await refused(
    t,
    [
      { account: AR, party: P, debit: fyo.pesa(1000000), ...against(SI, s1) },
      { account: CASH, credit: fyo.pesa(1000000) },
    ],
    'JOURNAL_REFERENCE_SIDE',
    'a debit against a sales invoice'
  );
  await refused(
    t,
    [
      { account: ADMIN, debit: fyo.pesa(1000000) },
      { account: AP, party: S, credit: fyo.pesa(1000000), ...against(PI, p1) },
    ],
    'JOURNAL_REFERENCE_SIDE',
    'a credit against a purchase invoice'
  );
  await refused(
    t,
    [cash(1000000), cr(1000000, against(SI, draft))],
    'JOURNAL_REFERENCE_NOT_POSTED',
    'a draft invoice'
  );
  await refused(
    t,
    [cash(1000000), cr(1000000, against(SI, gone))],
    'JOURNAL_REFERENCE_NOT_POSTED',
    'a cancelled invoice'
  );
  await refused(
    t,
    [cash(1000000), cr(1000000, against(SI, ret))],
    // Issue 317: a return can take a line, a debit (testJournalRefund317).
    'JOURNAL_REFERENCE_SIDE',
    'a credit against a return'
  );
  await refused(
    t,
    [cash(1000000), cr(1000000, against(SI, usd))],
    'JOURNAL_REFERENCE_FOREIGN_CURRENCY',
    'a foreign-currency invoice'
  );
  await refused(
    t,
    [cash(1000000), cr(1000000, { referenceName: s1.name })],
    'JOURNAL_REFERENCE_INCOMPLETE',
    'a name without a type'
  );
  await refused(
    t,
    [cash(1000000), cr(1000000, { referenceType: SI })],
    'JOURNAL_REFERENCE_INCOMPLETE',
    'a type without a name'
  );
  await refused(
    t,
    [
      cash(1000000),
      cr(1000000, { referenceType: SI, referenceName: 'SINV-9999' }),
    ],
    'JOURNAL_REFERENCE_NOT_FOUND',
    'an invoice that does not exist'
  );
  await refused(
    t,
    [
      cash(1000000),
      cr(1000000, {
        referenceType: ModelNameEnum.Payment,
        referenceName: 'PAY-1001',
      }),
    ],
    'JOURNAL_REFERENCE_TYPE',
    'a Payment reference'
  );
  t.equal(await outstandingOf(SI, s1.name!), '1000000', 'nothing settled');
  await partyAgrees(t, P, '2000000'); // s1 + usd; the returned one nets 0
});

/** The stored money fields and ledger of an invoice, as raw strings. */
async function stored(schema: string, name: string) {
  const [row] = await fyo.db.getAllRaw(schema, {
    fields: ['netTotal', 'grandTotal', 'baseGrandTotal'],
    filters: { name },
  });
  const lines = await fyo.db.getAllRaw(`${schema}Item`, {
    fields: ['amount'],
    filters: { parent: name },
  });
  const ledger = await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
    orderBy: 'account',
  });
  return JSON.stringify({ row, lines, ledger });
}

test('legacy row: a stored invoice the formulas would compute differently keeps its amounts', async (t) => {
  const P = 'Khách hàng L';
  await setPartial(true);
  const inv = await invoice(SI, P, 1000000, '2026-03-14');
  // As stored by older code: 1,000,001 where the line computes 1,000,000.
  const legacy = fyo.pesa(1000001);
  await fyo.db.update(SI, {
    name: inv.name!,
    netTotal: legacy,
    grandTotal: legacy,
    baseGrandTotal: legacy,
    outstandingAmount: legacy,
  });
  for (const { name } of (await fyo.db.getAllRaw(`${SI}Item`, {
    fields: ['name'],
    filters: { parent: inv.name! },
  })) as { name: string }[]) {
    await fyo.db.update(`${SI}Item`, { name, amount: legacy });
  }
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['name', 'debit'],
    filters: { referenceName: inv.name! },
  })) as { name: string; debit: string }[];
  await runLedgerMigration(
    fyo,
    {
      name: 'test-legacy-invoice',
      reason: 'build an older invoice',
      by: 'test',
    },
    async (writer) => {
      for (const r of rows) {
        const debit = fyo.pesa(r.debit).isPositive();
        await writer.update({
          name: r.name,
          debit: debit ? legacy : fyo.pesa(0),
          credit: debit ? fyo.pesa(0) : legacy,
        });
      }
    }
  );
  fyo.doc.removeFromCache(SI, inv.name!);
  const before = await stored(SI, inv.name!);
  t.ok(before.includes('1000001'), 'legacy amounts stored');

  await post('2026-03-15', [
    { account: CASH, debit: fyo.pesa(400000) },
    { account: AR, party: P, credit: fyo.pesa(400000), ...against(SI, inv) },
  ]);
  t.equal(await outstandingOf(SI, inv.name!), '600001', '400,000 settled');
  t.equal(await stored(SI, inv.name!), before, 'amounts and ledger unchanged');

  await pay(P, 600001, await fyo.doc.getDoc(SI, inv.name!));
  t.equal(
    await outstandingOf(SI, inv.name!),
    '0',
    'the payment of the rest: 0'
  );
  t.equal(
    await stored(SI, inv.name!),
    before,
    'still unchanged after the payment'
  );
  await partyAgrees(t, P, '0');
  await setPartial(false);
});

test('cleanup', async () => {
  await fyo.close();
});
