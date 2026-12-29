/**
 * Issue 432: entries that can be a year-end rate booked by hand for an invoice
 * that rates left out, by the day of the rates. Made up; books in VND.
 */
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import { ratesByHand } from '../ratesByHand';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const DAY = '2026-12-31';
const fyo: Fyo = getTestFyo();
const code = new Map<string, string>();
const invoices: Record<string, { schemaName: string; name: string }> = {};
/** The day at local midnight, as the app and the tools give an entry's date. */
const at = (day: string) => parseCalendarDate(day);

test('setup: one invoice in USD for each party', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'By Hand Co (synthetic)',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber'],
  })) as Any[])
    if (r.accountNumber) code.set(r.accountNumber, r.name);
  await fyo.singles.AccountingSettings!.setAndSync(
    'exchangeRevaluationAccount',
    code.get('4131')!
  );
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Service',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: code.get('5113'),
      expenseAccount: code.get('632'),
    })
    .sync();
  for (const party of ['Alpha', 'Bay', 'Cove']) {
    const bill = party === 'Cove';
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: party,
        role: bill ? 'Supplier' : 'Customer',
        currency: 'USD',
      })
      .sync();
    const schemaName = bill ? 'PurchaseInvoice' : 'SalesInvoice';
    const doc = fyo.doc.getNewDoc(schemaName, {
      party,
      date: at('2026-11-10'),
      account: code.get(bill ? '331' : '131'),
      currency: 'USD',
      exchangeRate: 25000,
    }) as Any;
    await doc.append('items', {
      item: 'Service',
      quantity: 1,
      rate: fyo.pesa(100),
    });
    await doc.runFormulas();
    await doc.sync();
    await doc.submit();
    invoices[party] = { schemaName, name: doc.name };
  }
  t.equal(Object.keys(invoices).length, 3);
});

type Side = [string, 'debit' | 'credit', number];
/** An entry of any lines, each on `account` or `account party`. */
async function many(date: string, lines: Side[]) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: at(date),
    accounts: lines.map(([of, side, amount]) => {
      const [number, party] = of.split(' ');
      return { account: code.get(number), party, [side]: fyo.pesa(amount) };
    }),
  });
  await doc.sync();
  await doc.submit();
  return doc;
}

/** Debits `to` and credits `from`, each `account` or `account party`. */
async function entry(
  date: string,
  to: string,
  from: string,
  amount: number,
  links: { schemaName: string; name: string }[] = []
) {
  const line = (of: string, side: string) => {
    const [number, party] = of.split(' ');
    return { account: code.get(number), party, [side]: fyo.pesa(amount) };
  };
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: at(date),
    accounts: [line(to, 'debit'), line(from, 'credit')],
    links: links.map((l) => ({
      linkedType: l.schemaName,
      linkedName: l.name,
    })),
  });
  await doc.sync();
  await doc.submit();
  return doc;
}
const found = async (date = DAY, of = Object.values(invoices)) =>
  (await ratesByHand(fyo, of, date)).map((x) =>
    [
      x.name,
      x.when,
      x.takenBackBy?.name ?? '-',
      x.invoices.map((i) => i.name).join('+'),
      x.linked ? 'linked' : x.onExchange ? 'exchange' : 'other',
    ].join(' ')
  );

test('by the day of the rates, and when it was taken back', async (t) => {
  t.deepEqual(await found(), [], 'nothing booked by hand');
  const [alpha, cove] = [invoices.Alpha.name, invoices.Cove.name];

  // As v0.4.78 advised: on 31 December, taken back on 1 January.
  const one = await entry(DAY, '131 Alpha', '4131', 500);
  const back = await entry('2027-01-01', '4131', '131 Alpha', 500);
  t.deepEqual(
    await found(),
    [`${one.name!} sameDay ${back.name!} ${alpha} exchange`],
    'rates for that day: its gain is in the books already'
  );
  t.deepEqual(await found('2027-12-31'), [], 'a year later: taken back');

  // Booked again for the next year, and not taken back yet.
  const next = await entry('2027-12-31', '131 Alpha', '515', 500);
  t.deepEqual(await found('2027-12-31'), [
    `${next.name!} sameDay - ${alpha} exchange`,
  ]);
  t.deepEqual(await found('2028-12-31'), [
    `${next.name!} before - ${alpha} exchange`,
  ]);
  await next.cancel();
  t.deepEqual(await found('2028-12-31'), [], 'a cancelled one says nothing');

  // A bill's loss, before the day and never taken back.
  const bill = await entry('2026-11-30', '635', '331 Cove', 700);
  t.deepEqual((await found()).slice(0, 1), [
    `${bill.name!} before - ${cove} exchange`,
  ]);
  t.deepEqual(await found('2026-11-29'), [], 'not before its own day');
  await bill.cancel();
});

test('which entries can be one', async (t) => {
  const bay = invoices.Bay;
  const only = async (doc: Any) => {
    const all = await found(DAY, [bay]);
    await doc.cancel();
    return all;
  };
  t.deepEqual(
    await only(await entry('2026-12-01', '1111', '131 Bay', 900)),
    [],
    'money from the customer is none'
  );
  t.deepEqual(
    await only(await entry('2026-11-01', '131 Bay', '4131', 900)),
    [],
    'nor one from before the invoice'
  );
  t.deepEqual(
    await only(await entry('2026-12-01', '131 Alpha', '4131', 900)),
    [],
    'nor one for another party'
  );
  const other = await entry('2026-12-01', '131 Bay', '515', 900, [
    invoices.Alpha,
  ]);
  t.deepEqual(await only(other), [], 'nor one linked to another invoice');

  const plain = await entry('2026-12-01', '131 Bay', '711', 900);
  const linked = await entry('2026-12-02', '131 Bay', '515', 901, [bay]);
  t.deepEqual(
    await found(DAY, [bay]),
    [
      `${linked.name!} before - ${bay.name} linked`,
      `${plain.name!} before - ${bay.name} other`,
    ],
    'a linked one is told first'
  );
});

test('the whole year end in one entry, as accountants book it', async (t) => {
  const { Alpha, Bay, Cove } = invoices;
  const day = '2026-12-30';
  // Those of the cases above stay in the books.
  const known = await found(DAY, [Alpha, Bay, Cove]);
  const names = known.map((x) => x.split(' ')[0]);
  const now = async (of: Any[]) =>
    (await found(DAY, of)).filter((x) => !names.includes(x.split(' ')[0]));
  const cases: [string, Side[], boolean][] = [
    [
      'the bank and a customer',
      [
        ['1122', 'debit', 300],
        ['131 Alpha', 'debit', 550],
        ['4131', 'credit', 850],
      ],
      true,
    ],
    [
      'the same straight to income',
      [
        ['1122', 'debit', 300],
        ['131 Alpha', 'debit', 550],
        ['515', 'credit', 850],
      ],
      true,
    ],
    [
      'a customer and a supplier',
      [
        ['131 Alpha', 'debit', 550],
        ['331 Cove', 'credit', 200],
        ['4131', 'credit', 350],
      ],
      true,
    ],
    [
      'the bank up, the customer down: two currencies',
      [
        ['1122', 'debit', 900],
        ['131 Alpha', 'credit', 550],
        ['4131', 'credit', 350],
      ],
      true,
    ],
    [
      'money from the customer, with an exchange gain',
      [
        ['1121', 'debit', 2600000],
        ['131 Alpha', 'credit', 2500000],
        ['515', 'credit', 100000],
      ],
      false,
    ],
    [
      'with a bank fee',
      [
        ['1121', 'debit', 2480000],
        ['635', 'debit', 20000],
        ['131 Alpha', 'credit', 2500000],
      ],
      false,
    ],
    [
      'stock is no rate',
      [
        ['131 Alpha', 'debit', 550],
        ['1561', 'debit', 100],
        ['711', 'credit', 650],
      ],
      false,
    ],
  ];
  for (const [what, lines, named] of cases) {
    const doc = await many(day, lines);
    t.deepEqual(
      await now([Alpha]),
      named ? [`${doc.name!} before - ${Alpha.name} exchange`] : [],
      what
    );
    await doc.cancel();
  }
  // On 4131 it is never a payment, though the two nearly cancel out.
  const near = await many(day, [
    ['1122', 'debit', 300],
    ['331 Cove', 'credit', 290],
    ['4131', 'credit', 10],
  ]);
  const [one] = await ratesByHand(fyo, [Cove], DAY);
  t.deepEqual([one?.name, one?.alsoOn], [near.name, [code.get('1122')]]);
  await near.cancel();
  // Only the customer's part taken back, on the same day: the bank's stays.
  const whole = await many(day, [
    ['1122', 'debit', 300],
    ['131 Alpha', 'debit', 550],
    ['4131', 'credit', 850],
  ]);
  const part = await entry(day, '4131', '131 Alpha', 550);
  t.deepEqual(await now([Alpha]), [], 'as the page advises: nothing to say');
  await part.cancel();
  await whole.cancel();

  const paid = await many(day, [
    ['331 Cove', 'debit', 2500000],
    ['635', 'debit', 50000],
    ['1121', 'credit', 2550000],
  ]);
  const loss = await many(day, [
    ['331 Cove', 'debit', 200],
    ['4131', 'debit', 100],
    ['1122', 'credit', 300],
  ]);
  t.deepEqual(
    await now([Cove]),
    [`${loss.name!} before - ${Cove.name} exchange`],
    'a bill: rates that fell, and not the payment'
  );
  await paid.cancel();
  await loss.cancel();

  // One entry takes back what two had booked, and one of two customers.
  const [a, b] = [
    await entry(day, '131 Alpha', '4131', 550),
    await entry(day, '131 Bay', '4131', 200),
  ];
  const both = await many(DAY, [
    ['4131', 'debit', 750],
    ['131 Alpha', 'credit', 550],
    ['131 Bay', 'credit', 200],
  ]);
  t.deepEqual(await now([Alpha, Bay]), [], 'both taken back by one');
  await b.cancel();
  t.deepEqual(await now([Alpha]), [], 'its own is taken back');
  t.deepEqual(
    await now([Alpha, Bay]),
    [`${both.name!} sameDay - ${Bay.name} exchange`],
    'what is left of the other one is named for that customer only'
  );
  await both.cancel();
  await a.cancel();
});

test('close', async (t) => {
  await fyo.close();
  t.end();
});
