/**
 * Issue 191: a payment moves the tax the invoice posted from a tax account
 * to its payment account (a tax template row with a payment account), not
 * the template's items summed and rounded again. They differed when a row
 * was adjusted: a stated tax (12.01 on a computed 12.00), or a Vietnam
 * company's one row per rate, each rounded (8% and 10% on one account: 80 +
 * 100 posted, 181 moved). A cent or a dong stayed on the holding account.
 *
 * An account whose items go to more than one place has its posted tax split
 * in proportion; when all of it moves, the last part takes the rest. Part
 * payments add up to the posted tax (the last takes what's left).
 *
 * Synthetic India (INR) and Vietnam (VND) companies; figures are made up.
 */
import { Fyo } from 'fyo';
import { isPesa } from 'fyo/utils';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import {
  closeTestFyo,
  getTestFyo,
  setupTestFyo,
  withReturnReason,
} from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const HELD = 'Tax Held 191';
const DUE = 'Tax Due 191';
const DUE2 = 'Tax Due Two 191';
const ITEM = 'Gadget 191';
const CUSTOMER = 'Customer 191';
const SUPPLIER = 'Supplier 191';

const m = (f: Fyo, v: unknown): Money =>
  isPesa(v) ? (v as Money) : f.pesa(String(v ?? 0));

/** An account's balance (debit less credit), to 2 decimals. */
async function balance(f: Fyo, account: string) {
  const rows = (await f.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false },
  })) as { debit: string; credit: string }[];
  return rows.reduce((a, r) => a.add(r.debit).sub(r.credit), f.pesa(0));
}

/** Each account's change while `run` runs, as strings. */
async function changes(f: Fyo, accounts: string[], run: () => Promise<void>) {
  const before = await Promise.all(accounts.map((a) => balance(f, a)));
  await run();
  const after = await Promise.all(accounts.map((a) => balance(f, a)));
  return after.map((b, i) => b.sub(before[i]).round(2));
}

async function accounts(f: Fyo, parent: string, names: string[]) {
  for (const name of names)
    await f.doc
      .getNewDoc(ModelNameEnum.Account, {
        name,
        parentAccount: parent,
        rootType: 'Liability',
        isGroup: false,
      })
      .sync();
}

async function template(
  f: Fyo,
  name: string,
  details: { account: string; payment_account?: string; rate: number }[]
) {
  await f.doc.getNewDoc(ModelNameEnum.Tax, { name, details }).sync();
}

type Line = { rate: number; tax: string };
type Stated = { rate?: number; amount: string };

/** A posted invoice; `stated` gives a row's tax as on the paper. */
async function invoice(
  f: Fyo,
  type: 'SalesInvoice' | 'PurchaseInvoice',
  lines: Line[],
  stated?: Stated,
  extra: Record<string, unknown> = {}
) {
  const doc = f.doc.getNewDoc(type, { date: '2026-05-10' }) as Any;
  await doc.set('party', type === 'SalesInvoice' ? CUSTOMER : SUPPLIER);
  // After the party, whose default account it would replace.
  for (const [field, value] of Object.entries(extra))
    await doc.set(field, value);
  for (const l of lines)
    await doc.append('items', {
      item: ITEM,
      rate: f.pesa(l.rate),
      quantity: 1,
      tax: l.tax,
    });
  await doc.sync();
  if (stated) {
    const row = (doc.taxes as Any[]).find(
      (r) =>
        r.account === HELD &&
        (stated.rate === undefined || r.rate === stated.rate)
    );
    await row.set('statedAmount', f.pesa(stated.amount));
    await doc.sync();
  }
  await doc.submit();
  return doc as Invoice;
}

/** Pays `doc` in `parts` (fractions of what's outstanding; the last: the rest). */
async function pay(
  f: Fyo,
  doc: Invoice,
  cash: string,
  parts: number[] = [1],
  refund = false
) {
  const moved: string[][] = [];
  for (const [i, part] of parts.entries()) {
    const fresh = (await f.doc.getDoc(doc.schemaName, doc.name!, {
      skipDocumentCache: true,
    })) as Invoice;
    const left = m(f, fresh.outstandingAmount).abs();
    const decimals = f.singles.SystemSettings?.currency === 'VND' ? 0 : 2;
    const amount =
      i === parts.length - 1 ? left : f.pesa(left.mul(part).round(decimals));
    const sale = doc.schemaName === ModelNameEnum.SalesInvoice;
    const receive = sale !== refund;
    const p = f.doc.getNewDoc(ModelNameEnum.Payment, {
      party: doc.party,
      date: '2026-05-20',
      paymentType: receive ? 'Receive' : 'Pay',
      account: receive ? doc.account : cash,
      paymentAccount: receive ? cash : doc.account,
      paymentMethod: 'Cash',
      amount,
      for: [{ referenceType: doc.schemaName, referenceName: doc.name, amount }],
    } as Any) as Any;
    await p.sync();
    await p.submit();
    moved.push(((p.taxes ?? []) as Any[]).map((r) => m(f, r.amount).round(2)));
  }
  return moved;
}

test('setup (India): held and due accounts, templates, an item, a customer, a supplier', async (t) => {
  await accounts(fyo, 'Duties and Taxes', [HELD, DUE, DUE2]);
  await template(fyo, 'Held 12', [
    { account: HELD, payment_account: DUE, rate: 12 },
  ]);
  await template(fyo, 'Held 5 stays', [{ account: HELD, rate: 5 }]);
  await template(fyo, 'Held 6 to due', [
    { account: HELD, payment_account: DUE, rate: 6 },
  ]);
  await template(fyo, 'Held 6 to due two', [
    { account: HELD, payment_account: DUE2, rate: 6 },
  ]);
  await fyo.singles.AccountingSettings!.setAndSync(
    'enablePartialPayment',
    true
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: ITEM,
      rate: fyo.pesa(1),
      for: 'Both',
    })
    .sync();
  for (const [name, role] of [
    [CUSTOMER, 'Customer'],
    [SUPPLIER, 'Supplier'],
  ])
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  t.ok(await fyo.db.exists(ModelNameEnum.Tax, 'Held 12'));
});

test('a sale with GST stated as 12.01: the payment moves 12.01, the holding account ends at 0', async (t) => {
  let doc: Invoice;
  const posted = await changes(fyo, [HELD, DUE], async () => {
    doc = await invoice(fyo, 'SalesInvoice', [{ rate: 100, tax: 'Held 12' }], {
      amount: '12.01',
    });
  });
  t.deepEqual(posted, ['-12.01', '0.00'], 'the invoice holds 12.01');
  let moved: string[][] = [];
  const paid = await changes(fyo, [HELD, DUE], async () => {
    moved = await pay(fyo, doc!, 'Cash');
  });
  t.deepEqual(moved, [['12.01']], 'the payment moves 12.01');
  t.deepEqual(paid, ['12.01', '-12.01'], 'held back to 0, 12.01 due');
});

test('the same in two part payments: they add up to 12.01', async (t) => {
  const doc = await invoice(
    fyo,
    'SalesInvoice',
    [{ rate: 100, tax: 'Held 12' }],
    {
      amount: '12.01',
    }
  );
  let moved: string[][] = [];
  const paid = await changes(fyo, [HELD, DUE], async () => {
    moved = await pay(fyo, doc, 'Cash', [1 / 3, 1]);
  });
  t.deepEqual(moved, [['4.00'], ['8.01']], 'a third, then what is left');
  t.deepEqual(paid, ['12.01', '-12.01'], 'held back to 0');
});

test('three part payments: each rounded alone they would move 12.00; the last takes what is left', async (t) => {
  // 37.34 + 37.34 + 37.33 of 112.01: 4.0034, 4.0034, 4.0024 → 4.00 each,
  // 12.00 in all. Cumulative: 4.00, then 8.01 − 4.00, then the rest.
  const doc = await invoice(
    fyo,
    'SalesInvoice',
    [{ rate: 100, tax: 'Held 12' }],
    { amount: '12.01' }
  );
  let moved: string[][] = [];
  const paid = await changes(fyo, [HELD, DUE], async () => {
    moved = await pay(fyo, doc, 'Cash', [1 / 3, 1 / 2, 1]);
  });
  t.deepEqual(moved, [['4.00'], ['4.01'], ['4.00']], 'three parts');
  t.deepEqual(paid, ['12.01', '-12.01'], 'held back to 0');
});

test('a purchase with GST stated as 12.01: paying it moves 12.01', async (t) => {
  let doc: Invoice;
  const posted = await changes(fyo, [HELD, DUE], async () => {
    doc = await invoice(
      fyo,
      'PurchaseInvoice',
      [{ rate: 100, tax: 'Held 12' }],
      { amount: '12.01' }
    );
  });
  t.deepEqual(posted, ['12.01', '0.00'], 'the purchase holds 12.01');
  let moved: string[][] = [];
  const paid = await changes(fyo, [HELD, DUE], async () => {
    moved = await pay(fyo, doc!, 'Cash');
  });
  t.deepEqual(moved, [['12.01']]);
  t.deepEqual(paid, ['-12.01', '12.01'], 'held back to 0');
});

test("a credit note's refund moves back what the note posted", async (t) => {
  // From before the invoice: it holds 12.01, the payment moves it to due,
  // the note takes it off held, the refund moves the note's 12.01 back.
  const all = await changes(fyo, [HELD, DUE], async () => {
    const doc = await invoice(
      fyo,
      'SalesInvoice',
      [{ rate: 100, tax: 'Held 12' }],
      { amount: '12.01' }
    );
    await pay(fyo, doc, 'Cash');
    const note = withReturnReason(await doc.getReturnDoc()) as Invoice;
    await note.runFormulas();
    await note.sync();
    await note.submit();
    const moved = await pay(fyo, note, 'Cash', [1], true);
    t.deepEqual(moved, [['-12.01']], "the refund moves the note's 12.01 back");
  });
  t.deepEqual(
    all,
    ['0.00', '0.00'],
    'sold, paid, returned and refunded: both accounts as they were'
  );
});

test('one account, two templates, one moving: the posted tax is split in proportion', async (t) => {
  // 100 at 12% (moves) and 100 at 5% (stays): one India row of 17.00,
  // stated 17.01. 17.01 × 12 / 17 = 12.0071 → 12.01 moves; 5.00 stays.
  const doc = await invoice(
    fyo,
    'SalesInvoice',
    [
      { rate: 100, tax: 'Held 12' },
      { rate: 100, tax: 'Held 5 stays' },
    ],
    { amount: '17.01' }
  );
  let moved: string[][] = [];
  const paid = await changes(fyo, [HELD, DUE], async () => {
    moved = await pay(fyo, doc, 'Cash', [1 / 3, 1]);
  });
  t.deepEqual(
    moved.map((r) => r[0]),
    ['4.00', '8.01'],
    'its moving share, in two parts'
  );
  t.deepEqual(
    paid,
    ['12.01', '-12.01'],
    "12.01 moved, the 5% tax's 5.00 stays held"
  );
});

test('one account, two payment accounts: the last takes the rest, so the holding account ends at 0', async (t) => {
  // 100 and 100 at 6%, stated 12.01: 6.005 → 6.01 to the first; the last
  // takes 6.00, not 6.01 (which would move 12.02 of 12.01).
  const doc = await invoice(
    fyo,
    'SalesInvoice',
    [
      { rate: 100, tax: 'Held 6 to due' },
      { rate: 100, tax: 'Held 6 to due two' },
    ],
    { amount: '12.01' }
  );
  let moved: string[][] = [];
  const paid = await changes(fyo, [HELD, DUE, DUE2], async () => {
    moved = await pay(fyo, doc, 'Cash', [1 / 3, 1]);
  });
  const sum = (i: number) =>
    moved.reduce((a, r) => a.add(r[i]), fyo.pesa(0)).round(2);
  t.deepEqual([sum(0), sum(1)], ['6.01', '6.00'], 'each part, all payments');
  t.deepEqual(paid, ['12.01', '-6.01', '-6.00'], 'held back to 0');
});

test('no stated tax: a payment moves what it moved before (3 × 33.33 at 12%)', async (t) => {
  const doc = (await invoice(fyo, 'SalesInvoice', [
    { rate: 33.33, tax: 'Held 12' },
    { rate: 33.33, tax: 'Held 12' },
    { rate: 33.33, tax: 'Held 12' },
  ])) as Invoice;
  let moved: string[][] = [];
  const paid = await changes(fyo, [HELD, DUE], async () => {
    moved = await pay(fyo, doc, 'Cash');
  });
  t.deepEqual(moved, [['12.00']]);
  t.deepEqual(paid, ['12.00', '-12.00']);
});

test('Vietnam: 8% and 10% on one holding account, no stated VAT; and with a stated VAT', async (t) => {
  const vn = getTestFyo();
  try {
    const options = await resolveSetupWizardOptions(vn, {
      country: 'Vietnam',
      companyName: 'Công ty Mẫu 191 (synthetic)',
      bankName: 'Ngân hàng Mẫu',
      fiscalYearStart: '2026-01-01',
    } as Any);
    await setupInstance(':memory:', options, vn);
    await vn.singles.AccountingSettings!.setAndSync(
      'enablePartialPayment',
      true
    );
    const named = async (prefix: string) =>
      (
        (await vn.db.getAllRaw(ModelNameEnum.Account, {
          fields: ['name'],
          filters: { name: ['like', `${prefix} - %`] },
        })) as Any[]
      )[0].name as string;
    const ar = await named('131');
    const cash = await named('1111');
    const income = await named('5111');
    await accounts(vn, await named('333'), [HELD, DUE]);
    await template(vn, 'VAT 8 held', [
      { account: HELD, payment_account: DUE, rate: 8 },
    ]);
    await template(vn, 'VAT 10 held', [
      { account: HELD, payment_account: DUE, rate: 10 },
    ]);
    await vn.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: ITEM,
        rate: vn.pesa(1),
        for: 'Both',
        incomeAccount: income,
      })
      .sync();
    await vn.doc
      .getNewDoc(ModelNameEnum.Party, { name: CUSTOMER, role: 'Customer' })
      .sync();

    // 1,006 at 8% = 80.48 → 80; 1,004 at 10% = 100.4 → 100: 180 posted.
    // Summed first, 180.88 → 181: a dong more than held moved.
    const lines = [
      { rate: 1006, tax: 'VAT 8 held' },
      { rate: 1004, tax: 'VAT 10 held' },
    ];
    for (const parts of [[1], [1 / 3, 1]]) {
      const doc = await invoice(vn, 'SalesInvoice', lines, undefined, {
        account: ar,
      });
      t.deepEqual(
        (doc.taxes as Any[]).map((r) => [r.rate, m(vn, r.amount).round(0)]),
        [
          [8, '80'],
          [10, '100'],
        ],
        'one row per rate, each rounded'
      );
      let moved: string[][] = [];
      const paid = await changes(vn, [HELD, DUE], async () => {
        moved = await pay(vn, doc, cash, parts);
      });
      t.equal(
        moved.reduce((a, r) => a.add(r[0]), vn.pesa(0)).round(0),
        '180',
        `${parts.length} payment(s) move 180`
      );
      t.deepEqual(
        paid.map((v) => vn.pesa(v).round(0)),
        ['180', '-180'],
        'held back to 0'
      );
    }

    // 1,000 at 8% = 80; 1,005 at 10% = 100.5 → 101, VAT printed as 100.
    const stated = await invoice(
      vn,
      'SalesInvoice',
      [
        { rate: 1000, tax: 'VAT 8 held' },
        { rate: 1005, tax: 'VAT 10 held' },
      ],
      { rate: 10, amount: '100' },
      { account: ar }
    );
    const paid = await changes(vn, [HELD, DUE], async () => {
      await pay(vn, stated, cash);
    });
    t.deepEqual(
      paid.map((v) => vn.pesa(v).round(0)),
      ['180', '-180'],
      'a stated VAT: 180 held, 180 moved'
    );
  } finally {
    await vn.close();
  }
});

closeTestFyo(fyo, __filename);
