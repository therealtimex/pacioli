/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-assignment */
/**
 * Issue 353: what a settlement moves of the VAT that an invoice holds until
 * payment, when a charge below zero on the same account leaves nothing or
 * next to nothing there: the invoice's own VAT, by a payment and by a journal
 * entry, at once and in parts. Synthetic TT133 company.
 */
import { heldTaxMovesOf } from 'models/baseModels/Invoice/heldTax';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { dateFromISO } from '../money';
import { M, sameRateSetup } from './sameRateSales299';
import { accountName as at, setupVnTestFyo } from './vnFixture';

type Any = any;
const fyo = getTestFyo() as Any;
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, subAccounts: false });

type Lines = [tax: string, millions: number][];
type Way = 'payment' | 'entry';
const SI = 'SalesInvoice';
const PI = 'PurchaseInvoice';

async function invoice(schemaName: string, lines: Lines, extra: Any = {}) {
  const sale = schemaName === SI;
  const doc = fyo.doc.getNewDoc(schemaName, {
    party: sale ? 'Customer' : 'Supplier',
    account: at(sale ? '131' : '331'),
    date: dateFromISO('2026-08-05'),
    items: lines.map(([tax, amount]) => ({
      item: 'Thing',
      quantity: 1,
      rate: fyo.pesa(amount * M),
      tax,
    })),
    ...extra,
  });
  await doc.sync();
  await doc.submit();
  return doc;
}

async function pay(parts: [invoice: Any, amount: number][]) {
  const sale = parts[0][0].schemaName === SI;
  const payment = fyo.doc.getNewDoc('Payment', {
    party: parts[0][0].party,
    date: dateFromISO('2026-08-20'),
    paymentType: sale ? 'Receive' : 'Pay',
    account: at(sale ? '131' : '1111'),
    paymentAccount: at(sale ? '1111' : '331'),
    paymentMethod: 'Cash',
    amount: fyo.pesa(parts.reduce((a, [, n]) => a + n, 0)),
    for: parts.map(([doc, amount]) => ({
      referenceType: doc.schemaName,
      referenceName: doc.name,
      amount: fyo.pesa(amount),
    })),
  });
  await payment.sync();
  await payment.submit();
  return payment;
}

async function enter(doc: Any, amount: number) {
  const sale = doc.schemaName === SI;
  const [zero, all] = [fyo.pesa(0), fyo.pesa(amount)];
  const entry = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-08-20'),
    accounts: [
      {
        account: at('1111'),
        debit: sale ? all : zero,
        credit: sale ? zero : all,
      },
      {
        account: doc.account,
        party: doc.party,
        debit: sale ? zero : all,
        credit: sale ? all : zero,
        referenceType: doc.schemaName,
        referenceName: doc.name,
      },
    ],
  });
  await entry.sync();
  await entry.submit();
  return entry;
}

/** What `docs` left on each account, the way the invoice holds it. */
async function left(schemaName: string, docs: Any[], ...codes: string[]) {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: ['in', docs.map((d) => d.name)] },
  })) as Any[];
  return codes.map(
    (code) =>
      rows
        .filter((r) => r.account === at(code))
        .reduce((a, r) => a + Number(r.credit) - Number(r.debit), 0) *
        (schemaName === SI ? 1 : -1) || 0
  );
}
const totalOf = (doc: Any) => Math.abs(doc.baseGrandTotal.float);

test('353: set up', async () => {
  await sameRateSetup(fyo);
  await fyo.singles.AccountingSettings?.setAndSync(
    'enablePartialPayment',
    true
  );
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Supplier',
      role: 'Supplier',
      defaultAccount: at('331'),
    })
    .sync();
  for (const [name, rows] of [
    ['HeldIn5', [['1388', 5, '1331']]],
    ['LessIn10', [['1388', -10]]],
    ['HeldLess10', [['3388', -10, '3339']]],
  ] as [string, [string, number, string?][]][])
    await fyo.doc
      .getNewDoc('Tax', {
        name,
        details: rows.map(([account, rate, payment_account]) => ({
          account: at(account),
          rate,
          ...(payment_account ? { payment_account: at(payment_account) } : {}),
        })),
      })
      .sync();
});

test('353: a settlement moves the invoice’s own VAT', async (t) => {
  // 5% of 20,000,000 is held; the charge below zero, in millions, and what is
  // left on the account once the VAT is moved: the charge, and the rounding.
  const charges: [number, number][] = [
    [10, -1000000],
    [9.999994, -999999],
    [9.999986, -999999],
    [10.000006, -1000001],
    [9.999, -999900],
    [5, -500000],
    [20, -2000000],
  ];
  const plans: [string, Way[]][] = [
    ['one payment', ['payment']],
    ['one entry', ['entry']],
    ['two payments', ['payment', 'payment']],
    ['a payment and an entry', ['payment', 'entry']],
    ['an entry and a payment', ['entry', 'payment']],
  ];
  for (const [schemaName, held, less, holding, vat] of [
    [SI, 'Held5', 'Less10', '3388', '33311'],
    [PI, 'HeldIn5', 'LessIn10', '1388', '1331'],
  ])
    for (const [charge, rest] of charges)
      for (const [what, ways] of plans) {
        const doc = await invoice(schemaName, [
          [held, 20],
          [less, charge],
        ]);
        const total = totalOf(doc);
        const docs = [doc];
        for (const [i, way] of ways.entries()) {
          const amount = ways.length === 1 ? total : i ? total - 7 * M : 7 * M;
          docs.push(
            way === 'payment'
              ? await pay([[doc, amount]])
              : await enter(doc, amount)
          );
        }
        t.deepEqual(
          await left(schemaName, docs, vat, holding),
          [M, rest],
          `${schemaName}, a charge on ${charge * M}: ${what}`
        );
      }
});

test('353: a credit note, and one payment for two sales', async (t) => {
  const near: Lines = [
    ['Held5', 20],
    ['Less10', 9.999994],
  ];
  const [a, b] = [await invoice(SI, near), await invoice(SI, near)];
  const both = await pay([
    [a, totalOf(a)],
    [b, totalOf(b)],
  ]);
  t.deepEqual(
    await left(SI, [a, b, both], '33311', '3388'),
    [2 * M, -1999998],
    'each sale’s own VAT'
  );

  const credit = async (sale: Any, quantity: number) => {
    const note = await sale.getReturnDoc();
    await note.set('date', dateFromISO('2026-08-10'));
    await note.set('returnReason', 'Test');
    for (const item of note.items) await item.set('quantity', -quantity);
    await note.sync();
    await note.submit();
    return note;
  };
  const sale = await invoice(SI, near);
  const [move] = await heldTaxMovesOf(fyo, sale);
  const [back] = await heldTaxMovesOf(fyo, await credit(sale, 1));
  t.deepEqual(
    [move.amount.float, back.amount.float],
    [M, -M],
    'the sale’s VAT and its credit note’s'
  );

  const half = await invoice(SI, near);
  const note = await credit(half, 0.5);
  await half.load();
  const rest = await pay([[half, half.outstandingAmount.float]]);
  const [vat, holding] = await left(SI, [half, note, rest], '33311', '3388');
  t.ok(
    Math.abs(vat - M / 2) <= 1 && Math.abs(holding + M / 2) <= 1,
    `half credited, half paid: ${vat} and ${holding}`
  );
});

test('353: two payment accounts on one account, of both signs', async (t) => {
  for (const charge of [10, 9.999994, 5]) {
    const sale = await invoice(SI, [
      ['Held5', 20],
      ['HeldLess10', charge],
    ]);
    const paid = await pay([[sale, totalOf(sale)]]);
    const [vat, other, rest] = await left(
      SI,
      [sale, paid],
      '33311',
      '3339',
      '3388'
    );
    t.equal(rest, 0, 'nothing stays');
    t.equal(vat, M, 'the VAT');
    t.ok(Math.abs(other + charge * 100000) <= 1, `the charge: ${other}`);
  }
});

test('353: of one sign, as before', async (t) => {
  let seed = 353;
  const next = (n: number) => {
    seed = (seed * 48271) % 2147483647;
    return seed % n;
  };
  const wrong: Any[] = [];
  for (let n = 0; n < 40; n++) {
    const schemaName = n % 2 ? PI : SI;
    const templates = n % 2 ? ['HeldIn5'] : ['Held5', 'Charge5', 'Charge10'];
    const doc = await invoice(
      schemaName,
      Array.from({ length: 1 + next(3) }, () => [
        templates[next(templates.length)],
        (1 + next(30000000)) / M,
      ])
    );
    const now = await heldTaxMovesOf(fyo, doc);
    const was = await heldTaxMovesOf(fyo, doc, true);
    const say = (moves: Any[]) => moves.map((m) => m.amount.round(2)).join();
    if (say(now) !== say(was)) wrong.push([doc.name, say(was), say(now)]);
  }
  t.deepEqual(wrong, [], '40 random invoices');
});

closeTestFyo(fyo, __filename);
