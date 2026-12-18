/**
 * Issue 230: a journal entry settling a foreign-currency invoice in full,
 * at a rate other than the invoice's, could be refused by one cent. The core
 * posts round(foreign × rate) half away from zero; a bank line rounded the
 * other way (7.77 × 78.5 = 609.945 → 609.94) left the entry one unit off,
 * and "Total Debit must be equal to Total Credit" refused it.
 *
 * Now the generated exchange line takes a gap of at most one minor unit per
 * foreign line (lead L-1); more is refused as before, and an entry without a
 * foreign line is refused as before.
 *
 * A synthetic India company (INR); figures are made up.
 */
import { isPesa } from 'fyo/utils';
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { Money } from 'pesa';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { roundHalfAwayFromZero } from 'utils/currency';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const m = (v: unknown): Money =>
  isPesa(v) ? (v as Money) : fyo.pesa(String(v ?? 0));

const HELD = 'Held 230';
const DUE = 'Due 230';
const GAIN = 'FX Gain 230';
const LOSS = 'FX Loss 230';
const CUSTOMER = 'Home Customer 230';
const OVERSEAS = 'Overseas 230';

/** pesa's own rounding (banker's: half to even), as a bank might round. */
const toEven = (x: Money) => x.round(2);
/** The core's rounding (half away from zero). */
const awayFromZero = (x: Money) => roundHalfAwayFromZero(x, 2).round(2);

async function balance(account: string, party?: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { account, reverted: false, ...(party ? { party } : {}) },
  })) as { debit: string; credit: string }[];
  return rows.reduce((a, r) => a.add(r.debit).sub(r.credit), fyo.pesa(0));
}

async function invoice(
  total: number,
  extra: Record<string, unknown> = {},
  tax = ''
) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    date: '2026-05-10',
  });
  await doc.set('party', (extra.party as string) ?? OVERSEAS);
  for (const [k, v] of Object.entries(extra)) {
    if (k !== 'party') await doc.set(k, v as string | number);
  }
  await doc.append('items', {
    item: 'Gadget 230',
    rate: fyo.pesa(total),
    quantity: 1,
    tax,
  });
  await doc.sync();
  await doc.submit();
  return doc;
}

/**
 * A journal entry: one bank line of `bank` INR, and a Debtors line per
 * invoice settling `foreign` USD of it at `rate`.
 */
async function entry(
  bank: Money | string,
  settles: { doc: Doc; foreign: Money | string; rate: string }[]
) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-21',
    accounts: [
      { account: 'Cash', debit: m(bank), credit: fyo.pesa(0) },
      ...settles.map((s) => ({
        account: 'Debtors',
        party: s.doc.party,
        foreignCredit: m(s.foreign).float,
        exchangeRate: Number(s.rate),
        referenceType: s.doc.schemaName,
        referenceName: s.doc.name,
      })),
    ],
  } as Any);
  await je.sync();
  await je.submit();
  return je;
}

const exchangeLines = (je: Doc) =>
  ((je.accounts ?? []) as Doc[])
    .filter((l) => l.isExchangeDifference)
    .map((l) => [l.account, m(l.debit).sub(m(l.credit)).round(2)]);

async function refusal(run: () => Promise<unknown>) {
  try {
    await run();
    return 'posted';
  } catch (e) {
    return String((e as Error).message);
  }
}

test('setup: accounts, parties, FX accounts, a held tax, partial payments', async (t) => {
  for (const name of [HELD, DUE]) {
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
      name: 'Held 12 230',
      details: [{ account: HELD, payment_account: DUE, rate: 12 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Gadget 230',
      rate: fyo.pesa(1),
      for: 'Both',
    })
    .sync();
  for (const [name, currency] of [
    [CUSTOMER, undefined],
    [OVERSEAS, 'USD'],
  ]) {
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name,
        role: 'Customer',
        ...(currency ? { currency } : {}),
      })
      .sync();
  }
  t.pass('ready');
});

test("the verifier's repro: USD invoices at 80 settled in full by one entry at each rate, the bank line rounded either way", async (t) => {
  const refused: string[] = [];
  const open: string[] = [];
  let posted = 0;
  for (const total of ['7.77', '23.31', '33.33', '99.99']) {
    for (const rate of ['78.5', '79', '79.37', '80', '81.25', '82', '83']) {
      for (const [how, round] of [
        ['to even', toEven],
        ['away from zero', awayFromZero],
      ] as const) {
        const doc = await invoice(Number(total), {
          currency: 'USD',
          exchangeRate: 80,
        });
        const bank = round(fyo.pesa(total).mul(rate));
        const result = await refusal(() =>
          entry(bank, [{ doc, foreign: total, rate }])
        );
        if (result !== 'posted') {
          refused.push(`${total}@${rate} ${how}: ${result}`);
          continue;
        }
        posted++;
        const fresh = await fyo.doc.getDoc(doc.schemaName, doc.name!);
        if (!m(fresh.outstandingAmount).isZero()) {
          open.push(`${total}@${rate} ${how}`);
        }
      }
    }
  }
  t.deepEqual(refused, [], 'none refused (7.77 and 33.33 at 78.5 were)');
  t.equal(posted, 56, 'all 56 posted');
  t.deepEqual(open, [], 'each invoice settled in full');
  t.equal(
    (await balance('Debtors', OVERSEAS)).round(2),
    '0.00',
    'the receivable is 0 in the company currency'
  );
});

test('7.77 USD at 78.5, bank 609.94: the loss line takes the paisa, marked as the generated exchange line', async (t) => {
  const doc = await invoice(7.77, { currency: 'USD', exchangeRate: 80 });
  const je = await entry(fyo.pesa('609.94'), [
    { doc, foreign: '7.77', rate: '78.5' },
  ]);
  t.deepEqual(
    exchangeLines(je),
    [[LOSS, '11.66']],
    '621.60 at book less 609.94: 11.66 (11.65 for the rate, 0.01 for the rounding)'
  );
  t.equal(
    m(je.exchangeDifference).round(2),
    '-11.66',
    'the entry signs the same difference'
  );
});

test('at the invoice rate, bank one paisa short: a line made only for the rounding, marked like the others', async (t) => {
  const doc = await invoice(7.77, { currency: 'USD', exchangeRate: 80 });
  const short = await entry(fyo.pesa('621.59'), [
    { doc, foreign: '7.77', rate: '80' },
  ]);
  t.deepEqual(exchangeLines(short), [[LOSS, '0.01']], '0.01 to loss');
  const over = await invoice(7.77, { currency: 'USD', exchangeRate: 80 });
  const je = await entry(fyo.pesa('621.61'), [
    { doc: over, foreign: '7.77', rate: '80' },
  ]);
  t.deepEqual(exchangeLines(je), [[GAIN, '-0.01']], '0.01 to gain');
});

test('the bound: one unit per foreign line passes, one past it is refused by the same error', async (t) => {
  const doc = await invoice(7.77, { currency: 'USD', exchangeRate: 80 });
  const two = await refusal(() =>
    entry(fyo.pesa('621.58'), [{ doc, foreign: '7.77', rate: '80' }])
  );
  t.match(
    two,
    /^Total Debit: .*621\.58 must be equal to Total Credit: .*621\.60$/,
    `one foreign line, two units off: refused as before (${two})`
  );

  const a = await invoice(7.77, { currency: 'USD', exchangeRate: 80 });
  const b = await invoice(1, { currency: 'USD', exchangeRate: 80 });
  const both = (await refusal(() =>
    entry(fyo.pesa('701.58'), [
      { doc: a, foreign: '7.77', rate: '80' },
      { doc: b, foreign: '1', rate: '80' },
    ])
  )) as string;
  t.equal(both, 'posted', 'two foreign lines, two units off: posted');
  const c = await invoice(1, { currency: 'USD', exchangeRate: 80 });
  const three = await refusal(() =>
    entry(fyo.pesa('701.57'), [
      { doc, foreign: '7.77', rate: '80' },
      { doc: c, foreign: '1', rate: '80' },
    ])
  );
  t.match(
    three,
    /^Total Debit: .*701\.57 must be equal to Total Credit: .*701\.60$/,
    `two foreign lines, three units off: refused as before (${three})`
  );
});

test('an entry with no foreign line is refused as before, one unit off', async (t) => {
  const doc = await invoice(99.99, { party: CUSTOMER });
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-05-21',
    accounts: [
      { account: 'Cash', debit: fyo.pesa('100'), credit: fyo.pesa(0) },
      {
        account: 'Debtors',
        party: CUSTOMER,
        debit: fyo.pesa(0),
        credit: fyo.pesa('99.99'),
        referenceType: doc.schemaName,
        referenceName: doc.name,
      },
    ],
  } as Any);
  const result = await refusal(async () => {
    await je.sync();
    await je.submit();
  });
  t.equal(
    result,
    'Total Debit: ₹ 100.00 must be equal to Total Credit: ₹ 99.99',
    'the same words as before'
  );
  t.deepEqual(exchangeLines(je), [], 'no exchange line');
});

test('a held-tax USD invoice settled in full at 78.5, bank rounded to even: receivable and holding account 0', async (t) => {
  const doc = await invoice(
    33.33,
    { currency: 'USD', exchangeRate: 80 },
    'Held 12 230'
  );
  const total = m(doc.grandTotal);
  t.equal(total.round(2), '37.33', '33.33 + 4.00 USD');
  await entry(toEven(total.mul('78.5')), [
    { doc, foreign: total, rate: '78.5' },
  ]);
  t.equal((await balance(HELD)).round(2), '0.00', 'holding account 0');
  t.equal((await balance(DUE)).round(2), '-320.00', 'due 4.00 USD at 80');
  const fresh = await fyo.doc.getDoc(doc.schemaName, doc.name!);
  t.ok(m(fresh.outstandingAmount).isZero(), 'settled in full');
});

test('two entries, 10 at 80 then the rest at 79.37, bank rounded to even: the invoice settled, its receivable 0', async (t) => {
  const party = 'Overseas Two 230';
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: party,
      role: 'Customer',
      currency: 'USD',
    })
    .sync();
  const doc = await invoice(33.33, {
    party,
    currency: 'USD',
    exchangeRate: 80,
  });
  await entry(toEven(fyo.pesa('10').mul('80')), [
    { doc, foreign: '10', rate: '80' },
  ]);
  const rest = await refusal(() =>
    entry(toEven(fyo.pesa('23.33').mul('79.37')), [
      { doc, foreign: '23.33', rate: '79.37' },
    ])
  );
  t.equal(rest, 'posted', 'the rest posted');
  const fresh = await fyo.doc.getDoc(doc.schemaName, doc.name!);
  t.ok(m(fresh.outstandingAmount).isZero(), 'settled in full');
  t.equal(
    (await balance('Debtors', party)).round(2),
    '0.00',
    'its receivable 0 in the company currency'
  );
});

closeTestFyo(fyo, __filename);
