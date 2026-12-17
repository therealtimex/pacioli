/**
 * Issue 111 A (task vn11, verdict v17): the lines a year with related parties
 * must not lose or count twice: entries naming several parties, revenue and
 * costs paid ahead, discounts and the rest of an invoice, revaluations and
 * closings, and the other chart. One document at a time, by hand figures.
 * Synthetic data (rule 9).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
const other = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
const ME = 'Parent (sample)';
const SIS = 'Sister (sample)';
const SUP = 'Supplier (sample)';
const USD = 'Pacific (sample)';
let seq = 0;

const tool = async (name: string, args: Record<string, unknown>, on = fyo) =>
  (
    await invokeAgentTool(on, name, {
      idempotencyKey: `related-lines-${++seq}`,
      agentId: 'lines-agent',
      reason: 'related year lines',
      ...args,
    })
  ).result as Any;
const read = async (on = fyo) =>
  (
    await invokeAgentTool(on, 'get_related_party_transactions', {
      year: 2026,
    })
  ).result as Any;
const post = async (doc: Doc) => {
  await doc.sync();
  await doc.submit();
  return doc.name as string;
};
/** [account, debit (+) or credit (−), party] */
type L = [string, number, string?];
const entry = async (
  lines: L[],
  date = '2026-05-10',
  on = fyo,
  acc = accountName
) =>
  await post(
    on.doc.getNewDoc(ModelNameEnum.JournalEntry, {
      entryType: 'Journal Entry',
      date: parseCalendarDate(date),
      accounts: lines.map(([n, v, party]) => ({
        account: acc(n),
        debit: on.pesa(Math.max(v, 0)),
        credit: on.pesa(Math.max(-v, 0)),
        party,
      })),
    } as DocValueMap)
  );
const M = 1_000_000;
const num = (v: string) => Number(v);

/** What the year says of one document: placed, the rest, loans, capital. */
async function about(name: string) {
  const r = await read();
  const placed: [string, string, number, number][] = [];
  for (const x of r.rows.filter((y: Any) => !['II', '1'].includes(y.id)))
    for (const p of x.parties)
      for (const d of p.documents.filter((y: Any) => y.name === name))
        placed.push([p.party, x.id, num(d.sold), num(d.bought)]);
  for (const l of r.notPlaced.lines.filter((y: Any) => y.name === name))
    placed.push([l.party, l.why, num(l.sold), num(l.bought)]);
  const rest = r.severalParties.find((y: Any) => y.name === name);
  return {
    placed,
    rest: rest && {
      parties: rest.parties,
      interestPaid: num(rest.interestPaid),
      interestEarned: num(rest.interestEarned),
      bought: num(rest.bought),
      sold: num(rest.sold),
      loans: rest.loans.map((l: Any) => [l.kind, num(l.amount)]),
      capital: rest.capital.map((c: Any) => [
        c.account.slice(0, 4),
        num(c.debit),
        num(c.credit),
      ]),
    },
    loans: r.notOnForm.loans.flatMap((l: Any) =>
      l.documents
        .filter((y: Any) => y.name === name)
        .map((y: Any) => [l.party, y.kind, num(y.amount)])
    ),
    capital: r.notOnForm.capital.flatMap((c: Any) =>
      c.documents
        .filter((y: Any) => y.name === name)
        .map((y: Any) => [c.party, num(y.debit), num(y.credit)])
    ),
  };
}
const REST = {
  parties: [ME],
  interestPaid: 0,
  interestEarned: 0,
  bought: 0,
  sold: 0,
  loans: [] as Any[],
  capital: [] as Any[],
};

test('setup: two related parties, one in USD, and a supplier who isn’t', async () => {
  for (const [name, relatedParty, currency] of [
    [ME, 'a'],
    [SIS, 'b'],
    [USD, 'i', 'USD'],
    [SUP, ''],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name,
        role: 'Both',
        ...(relatedParty ? { relatedParty } : {}),
        ...(currency ? { currency } : {}),
      })
      .sync();
  for (const [name, itemType, income, expense] of [
    ['Goods', 'Product', '5111', '632'],
    ['Advice', 'Service', '5113-05', '64227'],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name,
        itemType,
        for: 'Both',
        rate: fyo.pesa(M),
        incomeAccount: accountName(income),
        expenseAccount: accountName(expense),
      })
      .sync();
});

test('several parties: interest no line of theirs shows is said, not counted (S2)', async (t) => {
  const name = await entry([
    ['635-05', M],
    ['3411', 5 * M, ME],
    ['331', 2 * M, SUP],
    ['1121-02', -8 * M],
  ]);
  t.deepEqual(
    await about(name),
    {
      placed: [],
      rest: { ...REST, interestPaid: M },
      loans: [[ME, 'repaid', 5 * M]],
      capital: [],
    },
    'the principal on its list, the 1m interest with its document'
  );
  // Paid by another party, with no bank line: still nobody's on its own line.
  const onBehalf = await entry([
    ['635-05', M],
    ['3411', 5 * M, ME],
    ['331', -6 * M, SUP],
  ]);
  t.deepEqual(
    (await about(onBehalf)).rest,
    { ...REST, interestPaid: M },
    'a loan in the entry: the supplier’s 6m doesn’t explain the interest'
  );
  // Money received in the same entry: the two ask for 6m of a 1m cost, so
  // whose the interest is isn't known, and none of it is counted.
  const received = await entry([
    ['635-05', M],
    ['1121-02', 5 * M],
    ['331', -5.6 * M, SUP],
    ['331', -0.4 * M, ME],
  ]);
  const c = await about(received);
  t.deepEqual(c.placed, []);
  t.deepEqual(c.rest, { ...REST, interestPaid: M });
  const earned = await entry([
    ['1121-02', 8 * M],
    ['1288', -5 * M, ME],
    ['131', -2 * M, SUP],
    ['515-05', -M],
  ]);
  t.deepEqual((await about(earned)).rest, { ...REST, interestEarned: M });
});

test('several parties: a loan or capital line that names nobody is said', async (t) => {
  const name = await entry([
    ['1121-02', 9 * M],
    ['3411', -7 * M],
    ['4111', -4 * M],
    ['331', M, ME],
    ['331', M, SUP],
  ]);
  t.deepEqual(await about(name), {
    placed: [],
    rest: {
      ...REST,
      loans: [['borrowed', 7 * M]],
      capital: [['4111', 0, 4 * M]],
    },
    loans: [],
    capital: [],
  });
});

test('several parties: each one’s own line is its amount; only what it can’t be is left', async (t) => {
  // Every line names a party or is the cost and its VAT: nothing is left.
  const shared = await entry([
    ['64227', 10 * M],
    ['1331', M],
    ['331', -5.5 * M, ME],
    ['331', -3.3 * M, SIS],
    ['331', -2.2 * M, SUP],
  ]);
  const a = await about(shared);
  t.deepEqual(a.placed.sort(), [
    [ME, 'severalParties', 0, 5.5 * M],
    [SIS, 'severalParties', 0, 3.3 * M],
  ]);
  t.equal(a.rest, undefined, 'the supplier’s is the supplier’s');
  // Paid in part from the bank, with interest: 10.5 − 5.5 + VAT, all said.
  const mixed = await entry([
    ['64227', 10 * M],
    ['1331', M],
    ['635-05', 0.5 * M],
    ['331', -11 * M, ME],
    ['331', 2 * M, SUP],
    ['1121-02', -2.5 * M],
  ]);
  const b = await about(mixed);
  t.deepEqual(b.placed, [[ME, 'severalParties', 0, 11 * M]]);
  t.deepEqual(b.rest, { ...REST, interestPaid: 0.5 * M });
  // An income beside the cost: both are said.
  const both = await entry([
    ['331', 4 * M, ME],
    ['131', 5 * M, SUP],
    ['635-05', M],
    ['5113-05', -10 * M],
  ]);
  t.deepEqual(await about(both), {
    placed: [[ME, 'severalParties', 4 * M, 0]],
    rest: { ...REST, interestPaid: M, sold: 6 * M },
    loans: [],
    capital: [],
  });
});

test('several parties: a line that only settles isn’t a sale; loans and capital aren’t in anybody’s amount', async (t) => {
  // Two suppliers paid, with the bank's fee.
  const paid = await entry([
    ['331', 5 * M, ME],
    ['331', 4 * M, SUP],
    ['64227', 0.01 * M],
    ['1121-02', -9.01 * M],
  ]);
  const a = await about(paid);
  t.deepEqual(a.placed, [], '5m paid is no sale');
  t.deepEqual(a.rest, { ...REST, bought: 0.01 * M }, 'the fee is said');
  // Refunds of 5m and 4m with a cost of 1m: the cost could be either's.
  const refund = await entry([
    ['1121-02', 8 * M],
    ['64227', M],
    ['331', -5 * M, ME],
    ['331', -4 * M, SUP],
  ]);
  const f = await about(refund);
  t.deepEqual([f.placed, f.rest], [[], { ...REST, bought: M }]);
  // One of them alone: never more than the entry's cost.
  const one = await entry([
    ['1121-02', 3 * M],
    ['64227', M],
    ['331', -5 * M, ME],
    ['331', M, SUP],
  ]);
  t.deepEqual((await about(one)).placed, [[ME, 'severalParties', 0, M]]);
  // 3m of advice from ME, its 20m loan and 10m invested in it, all in one.
  const mixed = await entry([
    ['64227', 3 * M],
    ['331', -3 * M, ME],
    ['1121-02', 12 * M],
    ['3411', -20 * M, ME],
    ['2281', 10 * M, ME],
    ['331', 2 * M, SUP],
    ['1121-02', -4 * M],
  ]);
  const b = await about(mixed);
  t.deepEqual(b.placed, [[ME, 'severalParties', 0, 3 * M]]);
  t.deepEqual(b.loans, [[ME, 'borrowed', 20 * M]]);
  t.deepEqual(b.capital, [[ME, 10 * M, 0]]);
  // 3m bought while 2m of its loan is repaid: 3m, not 1m.
  const netted = await entry([
    ['64227', 10 * M],
    ['3411', 2 * M, ME],
    ['331', -3 * M, ME],
    ['331', M, SUP],
    ['1121-02', -10 * M],
  ]);
  const c = await about(netted);
  t.deepEqual(c.placed, [[ME, 'severalParties', 0, 3 * M]]);
  t.deepEqual(c.rest, { ...REST, bought: 7 * M });
});

test('paid ahead: counted once, when booked, whoever the month’s entry names (S3)', async (t) => {
  for (const party of [ME, undefined]) {
    const who = party ? 'named' : 'not named';
    const ahead = await entry([
      ['1121-02', 12 * M],
      ['3387', -12 * M, ME],
    ]);
    t.deepEqual(
      (await about(ahead)).placed,
      [[ME, 'entry', 12 * M, 0]],
      '12m received ahead'
    );
    const month = await entry([
      ['3387', M, party],
      ['5113-05', -M],
    ]);
    t.deepEqual((await about(month)).placed, [], `3387, ${who}: nothing more`);
    const rent = await entry([
      ['242-05', 12 * M, party],
      ['331', -12 * M, ME],
    ]);
    t.deepEqual(
      (await about(rent)).placed,
      [[ME, 'entry', 0, 12 * M]],
      '12m of rent ahead'
    );
    const used = await entry([
      ['64227', M],
      ['242-05', -M, party],
    ]);
    t.deepEqual((await about(used)).placed, [], `242, ${who}: nothing more`);
  }
  // With two parties on the month's lines, nothing either.
  const two = await entry([
    ['3387', M, ME],
    ['3387', M, SUP],
    ['5113-05', -2 * M],
  ]);
  const a = await about(two);
  t.deepEqual([a.placed, a.rest], [[], undefined]);
  // Nor when the other one is invoiced in the same entry.
  const beside = await entry([
    ['3387', M, ME],
    ['131', 4 * M, SUP],
    ['5113-05', -5 * M],
  ]);
  t.deepEqual((await about(beside)).placed, [], 'its 1m was counted before');
});

test('an asset or a debt: works in progress that name the party are bought; what is owed only settles', async (t) => {
  const goods = await entry([
    ['2411', 4 * M, ME],
    ['1121-02', -4 * M],
  ]);
  t.deepEqual((await about(goods)).placed, [[ME, 'entry', 0, 4 * M]]);
  const moved = await entry([
    ['331', 2 * M, ME],
    ['3388-05', -2 * M, ME],
  ]);
  t.deepEqual((await about(moved)).placed, []);
  // Securities: an investment, not a purchase.
  const shares = await entry([
    ['121', 6 * M, ME],
    ['1121-02', -6 * M],
  ]);
  const a = await about(shares);
  t.deepEqual([a.placed, a.capital], [[], [[ME, 6 * M, 0]]]);
});

test('a cost given back is sold, not a purchase below zero', async (t) => {
  const name = await entry([
    ['131', 3 * M, ME],
    ['64227', -3 * M],
  ]);
  t.deepEqual((await about(name)).placed, [[ME, 'entry', 3 * M, 0]]);
});

test('several parties: what is owed both ways, or is on an asset’s line, is said (v18 S2)', async (t) => {
  const cases: [string, L[], Any][] = [
    [
      'another pays its bill in the same entry',
      [
        ['64227', 10 * M],
        ['331', -10 * M, ME],
        ['331', 10 * M, ME],
        ['3388-05', -10 * M, SUP],
      ],
      { bought: 10 * M },
    ],
    [
      'and only 4m of it',
      [
        ['64227', 10 * M],
        ['331', -10 * M, ME],
        ['331', 4 * M, ME],
        ['3388-05', -4 * M, SUP],
      ],
      { bought: 10 * M },
    ],
    [
      'another collects a sale to it',
      [
        ['5113-05', -10 * M],
        ['131', 10 * M, ME],
        ['131', -10 * M, ME],
        ['1388', 10 * M, SUP],
      ],
      { sold: 10 * M },
    ],
    [
      'works in progress name it, another is owed',
      [
        ['2411', 5 * M, ME],
        ['331', -5 * M, SUP],
      ],
      { bought: 5 * M },
    ],
    [
      'so does a cost paid ahead',
      [
        ['242-05', 12 * M, ME],
        ['331', -12 * M, SUP],
      ],
      { bought: 12 * M },
    ],
    [
      'or revenue received ahead',
      [
        ['3387', -12 * M, ME],
        ['131', 12 * M, SUP],
      ],
      { sold: 12 * M },
    ],
    [
      'it was paid 4m, another is owed 14m',
      [
        ['64227', 10 * M],
        ['331', 4 * M, ME],
        ['331', -14 * M, SUP],
      ],
      { bought: 10 * M },
    ],
  ];
  for (const [label, lines, rest] of cases) {
    const a = await about(await entry(lines));
    t.deepEqual([a.placed, a.rest], [[], { ...REST, ...rest }], label);
  }
});

test('several parties: one cost never counts twice; what is given back keeps its side (v18 S3)', async (t) => {
  const twice = await about(
    await entry([
      ['64227', 10 * M],
      ['1121-02', 10 * M],
      ['331', -10 * M, SIS],
      ['3388-05', -10 * M, ME],
    ])
  );
  t.deepEqual(
    [twice.placed, twice.rest.bought, twice.rest.parties.sort()],
    [[], 10 * M, [ME, SIS]],
    'a bill and a deposit, 10m each, for a cost of 10m: said once'
  );
  const credit = await about(
    await entry([
      ['5113-05', 5 * M],
      ['33311', 0.5 * M],
      ['131', -2.2 * M, ME],
      ['131', -3.3 * M, SIS],
    ])
  );
  t.deepEqual(
    [credit.placed.sort(), credit.rest],
    [
      [
        [ME, 'severalParties', -2.2 * M, 0],
        [SIS, 'severalParties', -3.3 * M, 0],
      ],
      undefined,
    ],
    'a credit note takes off what was sold'
  );
  const interest = await about(
    await entry([
      ['3388-05', 2 * M, ME],
      ['635-05', -2 * M],
      ['331', M, SUP],
      ['1121-02', -M],
    ])
  );
  t.deepEqual(
    [interest.placed, interest.rest],
    [[], { ...REST, interestPaid: -2 * M }],
    'interest taken back, with another payment: below zero, not earned'
  );
});

test('an invoice’s line on 335 is said: its accrual may have counted it (v18 S3)', async (t) => {
  const accrual = await entry([
    ['64227', 10 * M],
    ['335', -10 * M, ME],
  ]);
  t.deepEqual((await about(accrual)).placed, [[ME, 'entry', 0, 10 * M]]);
  t.deepEqual((await read()).onAccruals, [], 'the accrual alone needs no word');
  const invoice = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    party: ME,
    account: accountName('331'),
    date: parseCalendarDate('2026-06-01'),
    items: [
      {
        item: 'Advice',
        rate: fyo.pesa(10 * M),
        quantity: 1,
        account: accountName('335'),
      },
    ],
  } as DocValueMap) as Invoice;
  await invoice.runFormulas();
  const line = (invoice.items as Any)[0];
  await line.set('account', accountName('335'));
  const name = await post(invoice);
  const said = (await read()).onAccruals;
  t.deepEqual(
    said.map((l: Any) => [l.name, l.party, num(l.bought)]),
    [[name, ME, 10 * M]]
  );
});

async function sale(more: Record<string, unknown>, on = fyo) {
  const doc = on.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party: ME,
    account: accountName('131'),
    date: parseCalendarDate('2026-06-01'),
    items: [{ item: 'Goods', rate: on.pesa(10 * M), quantity: 1 }],
    ...more,
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  return await post(doc);
}

test('an invoice’s discount, and the points it took, are lines of their own', async (t) => {
  const settings = fyo.singles.AccountingSettings!;
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: accountName('6421'),
  } as DocValueMap);
  const off = await sale({
    setDiscountAmount: true,
    discountAmount: fyo.pesa(2 * M),
    discountAfterTax: true,
  });
  const a = await about(off);
  t.deepEqual(a.placed, [
    [ME, '1.2', 10 * M, 0],
    [ME, 'discount', -2 * M, 0],
  ]);

  await tool('create_loyalty_program', {
    name: 'Club',
    fromDate: '2020-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'M', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 300,
    expenseAccount: accountName('642290'),
  });
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, ME);
  await party.setAndSync('loyaltyProgram', 'Club');
  await sale({ loyaltyProgram: 'Club' });
  const points = await sale({
    loyaltyProgram: 'Club',
    redeemLoyaltyPoints: true,
    loyaltyPoints: 500_000,
    date: parseCalendarDate('2026-06-02'),
  });
  t.deepEqual((await about(points)).placed, [
    [ME, '1.2', 10 * M, 0],
    [ME, 'invoiceRest', -0.5 * M, 0],
  ]);
});

test('a revaluation of what they are owed isn’t interest', async (t) => {
  const pi = await tool('create_draft_purchase_invoice', {
    party: USD,
    date: '2026-09-01',
    payableAccount: accountName('331'),
    exchangeRate: '25000',
    items: [{ item: 'Advice', quantity: 1, rate: '100', tax: null }],
  });
  await (await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, pi.name)).submit();
  const out = await tool('create_draft_revaluation', {
    date: '2026-12-31',
    invoices: true,
    rates: [{ currency: 'USD', rate: '25600' }],
  });
  const je = await fyo.doc.getDoc(
    ModelNameEnum.JournalEntry,
    out.journalEntry.name
  );
  await je.submit();
  const lines = (je.get('accounts') as Doc[]).map((l) => [
    String(l.get('account')).slice(0, 3),
    l.get('party') || '',
  ]);
  t.ok(
    lines.some((l) => l[0] === '635'),
    'a loss of 60,000 on 635'
  );
  t.ok(
    lines.some((l) => l[1] === USD),
    'on a line that names them'
  );
  const r = await read();
  t.deepEqual((await about(je.name as string)).placed, []);
  t.notOk(
    r.interestNoParty.documents.some((d: Any) => d.name === je.name),
    'nor interest that names nobody'
  );
});

test('the year-end closing isn’t interest that names nobody', async (t) => {
  await entry([
    ['635-05', M],
    ['1121-02', -M],
  ]);
  const before = (await read()).interestNoParty;
  t.equal(num(before.paid), M);
  const out = await tool('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  t.ok(out.drafts.length, 'drafted');
  for (const d of out.drafts)
    await (await fyo.doc.getDoc(ModelNameEnum.JournalEntry, d.name)).submit();
  t.deepEqual((await read()).interestNoParty, before, 'the same after closing');
});

test('a Circular 99 company: financial revenue is B02-DN’s line 22; only sales give only "sold"', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(other, {
      companyName: 'Sample TT99',
      bankName: 'Sample bank',
      country: 'Vietnam',
      currency: 'VND',
      organizationType: 'tt99',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
    } as Any),
    other
  );
  const accounts = (await other.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup'],
  })) as Any[];
  const acc = (n: string) =>
    accounts.find((a) => !a.isGroup && String(a.accountNumber).startsWith(n))
      .name as string;
  for (const [name, relatedParty] of [
    [ME, 'a'],
    [SUP, ''],
  ])
    await other.doc
      .getNewDoc(ModelNameEnum.Party, {
        name,
        role: 'Both',
        ...(relatedParty ? { relatedParty } : {}),
      })
      .sync();
  const add = (lines: L[]) => entry(lines, '2026-05-10', other, acc);
  await add([
    ['131', 9 * M, ME],
    ['5111', -9 * M],
  ]);
  await add([
    ['1111', 2 * M],
    ['515', -2 * M],
  ]);
  await add([
    ['635', 0.4 * M],
    ['1111', -0.4 * M],
  ]);
  // Bonds it bought from the company: money borrowed, not a sale.
  await add([
    ['1111', 30 * M],
    ['343', -30 * M, ME],
  ]);
  const r = await read(other);
  t.deepEqual(
    ['net', 'financial', 'total', 'form'].map((k) => r.sectionII.revenue[k]),
    ['9000000.00', '2000000.00', '11000000.00', 'B02-DN']
  );
  t.deepEqual(
    [r.rows[0].sold, r.rows[0].bought, r.notPlaced.bought],
    ['9000000.00', '0.00', '0.00']
  );
  t.equal(r.notOnForm.loans[0].borrowed, '30000000.00');
});

closeTestFyo(fyo, __filename);
closeTestFyo(other, `${__filename}-tt99`);
