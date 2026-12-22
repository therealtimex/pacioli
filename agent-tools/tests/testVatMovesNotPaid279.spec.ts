/**
 * Issue 279 (task wo1): VAT held until payment that moves back when a
 * customer is refunded isn't tax paid. S1, S2a and S3b, output and input,
 * with and without a write-off, beside tax really paid, and wherever the VAT
 * is held. The figures only; the line for older copies is in
 * testVatShownBefore279. Synthetic companies (rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { dateIn } from 'models/companyTimeZone';
import test from 'tape';
import type { Any, Co } from './heldVatCompany';
import {
  closeAll,
  company,
  fixed,
  FROM,
  tied,
  TO,
  under,
  updatedNow,
} from './heldVatCompany';

const DEDUCTION: [string, string] = ['deduction', 'taxableIncome'];
const at = { way: 'new' as const, date: '2026-08-03', net: 100000, off: 0 };
/** (2) payable, (3) paid and the closing of S3b's output column. */
const out = (b: Any) => {
  const f = fixed(b, 'vatOutput');
  return [f.payable ?? '0.00', f.paid, f.closingPayable];
};
const due = async (c: Co) =>
  (
    (await c.fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: '33311-02' },
    })) as Any[]
  )[0].name as string;
const held = async (c: Co, number = '33311-01') =>
  (
    (await c.fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: number },
    })) as Any[]
  )[0].name as string;

test('S3b: a refund, all or half, with a write-off or not, in the period or later', async (t) => {
  const c = await company('micro', FROM, TO, DEDUCTION);
  const book = async (from = FROM, to = TO) => {
    const b = await c.book('VN-S3b-DNSN', from, to);
    t.ok(tied(b), 'ties to the trial balance');
    t.deepEqual(under(b), [], 'nothing older to say');
    return out(b);
  };
  const all = await c.pay({ ...at, held: true });
  t.deepEqual(await book(), ['10000.00', '0.00', '10000.00'], 'sold and paid');
  await c.refund({ of: all, date: '2026-08-10' });
  t.deepEqual(await book(), ['0.00', '0.00', '0.00'], 'all returned');

  const half = await c.pay({ ...at, date: '2026-09-03', held: true });
  await c.refund({ of: half, date: '2026-10-05', part: 1 });
  t.deepEqual(
    await book(),
    ['5000.00', '0.00', '5000.00'],
    'and half of another, a month later'
  );
  // The refund's own period: 5,000 less tax, none paid.
  const october = await c.book('VN-S3b-DNSN', '2026-10-01', '2026-10-31');
  t.ok(tied(october), 'October ties');
  t.equal(fixed(october, 'vatInput').payable, '5000.00', 'October (2)');
  t.deepEqual(
    [
      fixed(october, 'vatOutput').paid,
      fixed(october, 'vatOutput').openingPayable,
      fixed(october, 'vatOutput').closingPayable,
    ],
    ['0.00', '10000.00', '5000.00'],
    'October: paid, opening, closing'
  );

  const off = await c.pay({
    ...at,
    date: '2026-11-03',
    off: 10000,
    held: true,
  });
  await c.refund({ of: off, date: '2026-11-10', off: 10000 });
  t.deepEqual(
    await book(),
    ['5000.00', '0.00', '5000.00'],
    'a write-off on the payment and on the refund: nothing left of it'
  );
});

test('S3b: a refund at the till, the way it was met', async (t) => {
  // The till dates its refund today, so the year is today's (from July).
  const today = dateIn(new Date(), 'Asia/Ho_Chi_Minh');
  const year = Number(today.slice(0, 4)) - (today.slice(5) < '07-01' ? 1 : 0);
  const [from, to] = [`${year}-07-01`, `${year + 1}-06-30`];
  const c = await company('micro', from, to, DEDUCTION);
  const p = await c.pay({ ...at, date: from, held: true });
  const read = async () => {
    const b = await c.book('VN-S3b-DNSN', from, to);
    t.ok(tied(b), 'ties');
    return out(b);
  };
  t.deepEqual(await read(), ['10000.00', '0.00', '10000.00'], 'sold and paid');
  await c.tillRefund({ of: p, quantity: 2 });
  t.deepEqual(await read(), ['0.00', '0.00', '0.00'], 'refunded: none paid');
  // The refund's payment did post: it is what an older copy shows as paid.
  await updatedNow(c.fyo);
  t.deepEqual(
    under(await c.book('VN-S3b-DNSN', from, to)),
    [['paid', '10000.00']],
    'and it is the entry that showed 10,000 paid'
  );
});

test('S1 and S2a: a refund isn’t tax due or paid', async (t) => {
  for (const [id, group, before, after] of [
    [
      'VN-S1-DNSN',
      ['revenuePercent', 'revenuePercent'],
      { 'payable vat': '10000.00' },
      { 'payable vat': '0.00' },
    ],
    [
      'VN-S2a-DNSN',
      ['revenuePercent', 'taxableIncome'],
      { 'payable vat': '10000.00', paid: '0.00', closingPayable: '10000.00' },
      { 'payable vat': '0.00', paid: '0.00', closingPayable: '0.00' },
    ],
  ] as [
    string,
    [string, string],
    Record<string, string>,
    Record<string, string>
  ][]) {
    const c = await company('micro', FROM, TO, group);
    const p = await c.pay({ ...at, held: true });
    for (const [what, expected] of [
      ['sold and paid', before],
      ['refunded', after],
    ] as [string, Record<string, string>][]) {
      if (what === 'refunded') await c.refund({ of: p, date: '2026-08-10' });
      const b = await c.book(id, FROM, TO);
      t.ok(tied(b), `${id}, ${what}: ties`);
      const f = fixed(b, 'amount');
      t.deepEqual(
        Object.fromEntries(Object.keys(expected).map((k) => [k, f[k]])),
        expected,
        `${id}, ${what}`
      );
    }
  }
});

test('S3b: tax really paid is still paid, alone, beside a move, and on one account', async (t) => {
  const c = await company('micro', FROM, TO, DEDUCTION);
  const read = async () => {
    const b = await c.book('VN-S3b-DNSN', FROM, TO);
    t.ok(tied(b), 'ties');
    return out(b);
  };
  const [d, h] = [await due(c), await held(c)];
  await c.pay({ ...at, held: true });
  const second = await c.pay({ ...at, held: true });
  await c.journal('2026-09-20', [
    [d, 6000, 0],
    ['1111', 0, 6000],
  ]);
  t.deepEqual(await read(), ['20000.00', '6000.00', '14000.00'], 'paid 6,000');
  await c.refund({ of: second, date: '2026-09-25' });
  t.deepEqual(
    await read(),
    ['10000.00', '6000.00', '4000.00'],
    'a refund after it: still 6,000 paid'
  );
  // A typed entry: 3,000 paid, and 1,000 put back to held, in one entry.
  await c.journal('2026-09-28', [
    [d, 4000, 0],
    [h, 0, 1000],
    ['1111', 0, 3000],
  ]);
  t.deepEqual(
    await read(),
    ['10000.00', '9000.00', '1000.00'],
    'of 4,000 off the due account, 3,000 paid'
  );
  // One account on both sides isn't a move: a sale and tax paid together.
  await c.journal('2026-10-20', [
    [d, 1000, 0],
    ['1111', 0, 1000],
    ['1111', 22000, 0],
    ['5113', 0, 20000],
    [d, 0, 2000],
  ]);
  t.deepEqual(
    await read(),
    ['12000.00', '10000.00', '2000.00'],
    'one account: 1,000 paid, 2,000 due'
  );
  // Nor is a sale's own tax on another account.
  await c.journal('2026-10-21', [
    [d, 1000, 0],
    ['1111', 0, 1000],
    ['1111', 22000, 0],
    ['5113', 0, 20000],
    [h, 0, 2000],
  ]);
  t.deepEqual(
    await read(),
    ['14000.00', '11000.00', '3000.00'],
    'two accounts: the same'
  );
  // One account again, with no sale: 3,000 paid, 500 more found due.
  await c.journal('2026-10-22', [
    [d, 3000, 0],
    ['1111', 0, 3000],
    ['811', 500, 0],
    [d, 0, 500],
  ]);
  t.deepEqual(
    await read(),
    ['14500.00', '14000.00', '500.00'],
    'one account, no sale: 3,000 paid, 500 due'
  );
});

test('S3b: a typed refund that moves the held VAT back with the cash', async (t) => {
  const c = await company('micro', FROM, TO, DEDUCTION);
  await c.pay({ ...at, held: true });
  await c.journal('2026-08-10', [
    [await due(c), 10000, 0],
    [await held(c), 0, 10000],
    ['131', 110000, 0, 'Cust'],
    ['1111', 0, 110000],
  ]);
  const b = await c.book('VN-S3b-DNSN', FROM, TO);
  t.ok(tied(b), 'ties');
  t.deepEqual(out(b), ['10000.00', '0.00', '10000.00'], 'moved, not paid');
});

test('S3b, the input side: a supplier’s refund to us isn’t input tax refunded', async (t) => {
  const c = await company('micro', FROM, TO, DEDUCTION);
  const read = async () => {
    const b = await c.book('VN-S3b-DNSN', FROM, TO);
    t.ok(tied(b), 'ties');
    const f = fixed(b, 'vatInput');
    return [f.payable ?? '0.00', f.refunded, f.closingCarried];
  };
  const p = await c.pay({ ...at, out: true, held: true });
  t.deepEqual(await read(), ['10000.00', '0.00', '10000.00'], 'bought');
  await c.refund({ of: p, date: '2026-08-10', part: 1 });
  t.deepEqual(await read(), ['5000.00', '0.00', '5000.00'], 'half back');
  // Beside income the entry isn't a purchase return, so only the move says
  // the VAT wasn't refunded (as an older write-off to 711 posted it).
  const name = async (number: string) => held(c, number);
  await c.journal('2026-08-12', [
    ['1111', 1000, 0],
    ['711', 0, 1000],
    [await name('1331-02'), 0, 1000],
    [await name('1331-01'), 1000, 0],
  ]);
  t.deepEqual(await read(), ['5000.00', '0.00', '5000.00'], 'only moved');
  // A purchase of its own beside 1,000 really refunded: read as before, so
  // the purchase's VAT on the other account doesn't hide the refund.
  await c.journal('2026-08-14', [
    ['6422', 20000, 0],
    [await name('1331-01'), 2000, 0],
    ['1111', 0, 22000],
    ['1111', 1000, 0],
    [await name('1331-02'), 0, 1000],
  ]);
  t.deepEqual(
    await read(),
    ['7000.00', '1000.00', '6000.00'],
    'a purchase and a refund in one entry: 1,000 refunded'
  );
});

test('S2a: a move is taken once where one entry debits two accounts', async (t) => {
  const c = await company('micro', FROM, TO, [
    'revenuePercent',
    'taxableIncome',
  ]);
  await c.pay({ ...at, held: true });
  const other = await createSubAccount(c.fyo, {
    parent: '33311',
    code: '33311-03',
    name: 'Due too (synthetic)',
  });
  // 7,000 off two accounts: 2,000 put back to held, 5,000 paid.
  await c.journal('2026-08-20', [
    [await due(c), 3000, 0],
    [other.name, 4000, 0],
    [await held(c), 0, 2000],
    ['1111', 0, 5000],
  ]);
  const b = await c.book('VN-S2a-DNSN', FROM, TO);
  t.ok(tied(b), 'ties');
  const f = fixed(b, 'amount');
  t.deepEqual([f.paid, f.closingPayable], ['5000.00', '5000.00']);
});

test('VAT held outside the book’s accounts moves too', async (t) => {
  for (const [id, group, col, paid] of [
    ['VN-S3b-DNSN', DEDUCTION, 'vatOutput', 'paid'],
    ['VN-S2a-DNSN', ['revenuePercent', 'taxableIncome'], 'amount', 'paid'],
  ] as [string, [string, string], string, string][]) {
    const c = await company('micro', FROM, TO, group, '6422', ['3388', '1331']);
    const p = await c.pay({ ...at, held: true });
    const read = async () => {
      const b = await c.book(id, FROM, TO);
      t.ok(tied(b), `${id}: ties`);
      const f = fixed(b, col);
      return [f[paid], f.closingPayable];
    };
    t.deepEqual(await read(), ['0.00', '10000.00'], `${id}: due when paid`);
    await c.refund({ of: p, date: '2026-08-10' });
    t.deepEqual(await read(), ['0.00', '0.00'], `${id}: back, none paid`);
  }
});

test('teardown', closeAll);
