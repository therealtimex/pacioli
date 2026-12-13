/**
 * Pacioli (#16, lead s08 loyalty-backdate; verifier-2 agent-verify2 r34): a
 * back-dated redemption must not spend points that a later-dated redemption
 * already used.
 *
 * A redemption on date D is allowed only if, replaying every posted
 * redemption and the new one in date order, each taking the lots valid on
 * its own date (earliest expiry first), every one is covered
 * (models/helpers.ts assertLoyaltyRedemptionCovered). redeemableLoyaltyPoints
 * keeps its meaning: what can be spent on D, given everything posted.
 *
 * Dates are relative to today; a 30-day program. Lot A: 400 earned on day
 * −50, expiring on day −20. Lot B: 400 earned on day −26, expiring on day +4.
 * On days −15 and −5 only B is valid.
 *
 * All names are made up (shared rule 9).
 */
import {
  loyaltyProgramEarningStatus,
  loyaltyRedemptionShortfalls,
  redeemableLoyaltyPoints,
} from 'models/helpers';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo, withReturnReason } from 'tests/helpers';
import { Doc } from 'fyo/model/doc';
import { parseCalendarDate, toCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const daysFromToday = (d: number) => {
  const x = new Date();
  x.setDate(x.getDate() + d);
  return x;
};
const day = (d: number) => toCalendarDate(daysFromToday(d)) as string;

async function member(name: string) {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name, role: 'Customer' })
    .sync();
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, name);
  await party.setAndSync('loyaltyProgram', 'Thirty Day Program');
}

/** A posted sale on day `d` earning 0.5 × rate × quantity points. */
async function earn(party: string, d: number, rate = 800, quantity = 1): Promise<Doc> {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    party,
    date: daysFromToday(d),
  });
  await sinv.set('party', party);
  await sinv.set('date', daysFromToday(d));
  await sinv.append('items', { item: 'Backdate Pen', rate, quantity });
  await sinv.sync();
  await sinv.submit();
  return sinv;
}

/** A redeeming draft on day `d` (saved, not posted). */
async function redeemingDraft(party: string, d: number, points: number) {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    party,
    date: daysFromToday(d),
  });
  await sinv.set('party', party);
  await sinv.set('date', daysFromToday(d));
  await sinv.append('items', { item: 'Backdate Pen', rate: 2000, quantity: 1 });
  await sinv.set('redeemLoyaltyPoints', true);
  await sinv.set('loyaltyPoints', points);
  await sinv.sync();
  return sinv;
}

async function outcome(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'posted';
  } catch (err) {
    return String((err as Error)?.message ?? err);
  }
}

test('backdate: masters', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, { name: 'Backdate Pen', rate: 800, for: 'Both' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Loyalty Expense',
      rootType: 'Expense',
      parentAccount: 'Indirect Expenses',
      isGroup: false,
    })
    .sync();
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: 'Thirty Day Program',
    isEnabled: true,
    expenseAccount: 'Loyalty Expense',
    fromDate: daysFromToday(-120),
    toDate: daysFromToday(120),
    expiryDuration: 30,
  });
  await lp.append('collectionRules', {
    tierName: 'Silver',
    collectionFactor: 0.5,
    minimumTotalSpent: 1,
  });
  await lp.sync();
  t.pass('item, account, a 30-day program');
});

test('backdate: the reproduction: a back-dated redemption is refused, naming the later one', async (t) => {
  await member('Backdate');
  await earn('Backdate', -50); // lot A: 400, expires day −20
  await earn('Backdate', -26); // lot B: 400, expires day +4
  // R2 is drafted while B is still free.
  const r2 = await redeemingDraft('Backdate', -15, 400);
  const r1 = await redeemingDraft('Backdate', -5, 400);
  t.deepEqual(
    [await redeemableLoyaltyPoints(fyo, 'Backdate', day(-15)), await redeemableLoyaltyPoints(fyo, 'Backdate', day(-5))],
    [400, 400],
    'before R1 posts: 400 redeemable on day −15 and on day −5 (lot B; A expired on day −20)'
  );
  t.equal(await outcome(() => r1.submit()), 'posted', 'R1 (day −5, 400) posts, taking lot B');
  t.deepEqual(
    [await redeemableLoyaltyPoints(fyo, 'Backdate', day(-15)), await redeemableLoyaltyPoints(fyo, 'Backdate', day(-25))],
    [0, 400],
    'now 0 redeemable on day −15 (B is R1\'s); on day −25, when A was still valid, 400'
  );
  const refused = await outcome(() => r2.submit());
  t.ok(
    refused.includes(r1.name!) && /already used by the later redemption/.test(refused),
    `R2 (day −15, 400) refused at submit, naming ${r1.name}: ${refused.slice(0, 140)}`
  );
  t.equal(
    await fyo.getValue(ModelNameEnum.SalesInvoice, r2.name!, 'submitted'),
    false,
    'R2 stays a draft'
  );
  const late = await outcome(() => redeemingDraft('Backdate', -15, 400));
  t.ok(/cannot redeem 400 points/.test(late) && late.includes(r1.name!), 'a new back-dated draft is refused on save, naming R1 too');
  t.deepEqual(await loyaltyRedemptionShortfalls(fyo), [], 'the books: every posted redemption covered');
});

test('backdate: a back-dated draft that fits is allowed', async (t) => {
  await member('Fits Earlier');
  await earn('Fits Earlier', -50); // A: valid days −50..−21
  await earn('Fits Earlier', -26); // B: valid days −26..+3
  const later = await redeemingDraft('Fits Earlier', -5, 400);
  t.equal(await outcome(() => later.submit()), 'posted', 'day −5: 400 redeemed (lot B)');
  const earlier = await redeemingDraft('Fits Earlier', -30, 400);
  t.equal(await outcome(() => earlier.submit()), 'posted', 'back-dated to day −30, 400: lot A was valid then; allowed');
  t.deepEqual(
    [await redeemableLoyaltyPoints(fyo, 'Fits Earlier', day(-30)), await redeemableLoyaltyPoints(fyo, 'Fits Earlier', day(0))],
    [0, 0],
    'both lots used'
  );
});

test('backdate: the expiry day itself counts as expired (verifier-2 r34)', async (t) => {
  await member('Expiry Day');
  await earn('Expiry Day', -40); // 400, expires day −10
  t.ok(
    /only has 0 points/.test(await outcome(async () => (await redeemingDraft('Expiry Day', -10, 100)).submit())),
    'redeeming 100 on the expiry day: refused, only 0'
  );
  t.equal(
    await outcome(async () => (await redeemingDraft('Expiry Day', -11, 100)).submit()),
    'posted',
    'the day before: allowed'
  );
});

test('backdate: a cancelled later redemption frees its lot for an earlier draft', async (t) => {
  await member('Cancel Frees');
  await earn('Cancel Frees', -50);
  await earn('Cancel Frees', -26);
  const r1 = await redeemingDraft('Cancel Frees', -5, 400);
  await r1.submit();
  const r2 = await redeemingDraft('Cancel Frees', -15, 1).catch(() => null);
  t.equal(r2, null, 'while R1 is posted even 1 point on day −15 is refused');
  await r1.cancel();
  t.equal(await redeemableLoyaltyPoints(fyo, 'Cancel Frees', day(-15)), 400, 'R1 cancelled: 400 redeemable on day −15 again');
  t.equal(
    await outcome(async () => (await redeemingDraft('Cancel Frees', -15, 400)).submit()),
    'posted',
    'the back-dated redemption of 400 now posts'
  );
});

test("backdate: a return's take-back still nets into its lot", async (t) => {
  await member('Return Nets');
  const sale = await earn('Return Nets', -26, 800, 2); // 800 points, expiring day +4
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ret = (withReturnReason(await (sale as any).getReturnDoc())) as Doc;
  await ret.set('date', daysFromToday(-20));
  await (ret.items as Doc[])[0].set('quantity', -1);
  await ret.sync();
  await ret.submit();
  t.equal(await redeemableLoyaltyPoints(fyo, 'Return Nets', day(-5)), 400, 'one of two returned: 400 of the 800 taken back');
  t.ok(
    /only has 400 points/.test(await outcome(async () => (await redeemingDraft('Return Nets', -5, 500)).submit())),
    '500 refused'
  );
  t.equal(await outcome(async () => (await redeemingDraft('Return Nets', -5, 400)).submit()), 'posted', '400 posts');
});

test('backdate: earnings expiring the same day stay apart (verifier-2 r17)', async (t) => {
  for (const [name, days] of [['Sixty Day Program', 60], ['Twenty Day Program', 20]] as const) {
    const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
      name,
      isEnabled: true,
      expenseAccount: 'Loyalty Expense',
      fromDate: daysFromToday(-120),
      toDate: daysFromToday(120),
      expiryDuration: days,
    });
    await lp.append('collectionRules', { tierName: 'Silver', collectionFactor: 0.5, minimumTotalSpent: 1 });
    await lp.sync();
  }
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: 'Switcher', role: 'Customer' }).sync();
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, 'Switcher');
  await party.setAndSync('loyaltyProgram', 'Sixty Day Program');
  await earn('Switcher', -60); // 400, expires today
  await party.setAndSync('loyaltyProgram', 'Twenty Day Program');
  await earn('Switcher', -20); // 400, also expires today
  t.deepEqual(
    [await redeemableLoyaltyPoints(fyo, 'Switcher', day(-40)), await redeemableLoyaltyPoints(fyo, 'Switcher', day(-10))],
    [400, 800],
    'on day −40 only the first 400 were earned; on day −10, both'
  );
  t.ok(
    /only has 400 points/.test(await outcome(async () => (await redeemingDraft('Switcher', -40, 800)).submit())),
    '800 dated day −40 (before the second earning): refused'
  );
  t.equal(await outcome(async () => (await redeemingDraft('Switcher', -10, 800)).submit()), 'posted', '800 on day −10: posts');
});

test('backdate: the read-only check lists books posted before this rule', async (t) => {
  await member('Old Books');
  await earn('Old Books', -50);
  await earn('Old Books', -26);
  const r2 = await redeemingDraft('Old Books', -15, 400);
  const r1 = await redeemingDraft('Old Books', -5, 400);
  await r1.submit();
  // What the old rule let post: R2's redemption recorded as if it had
  // posted (written directly, as the old core would have).
  await fyo.db.insert(ModelNameEnum.LoyaltyPointEntry, {
    name: 'LPE-OLD-BOOKS-R2',
    loyaltyProgram: 'Thirty Day Program',
    customer: 'Old Books',
    invoice: r2.name,
    postingDate: daysFromToday(-15),
    expiryDate: daysFromToday(15),
    loyaltyPoints: -400,
    purchaseAmount: 2000,
    created: new Date(),
    createdBy: 'Administrator',
    modified: new Date(),
    modifiedBy: 'Administrator',
  });
  const before = await fyo.db.count(ModelNameEnum.LoyaltyPointEntry);
  const found = await loyaltyRedemptionShortfalls(fyo);
  t.deepEqual(
    found.map((f) => [f.party, f.short.map((s) => [s.invoice, s.short])]),
    [['Old Books', [[r1.name, 400]]]],
    'Old Books listed: replayed in date order, R2 (day −15) takes lot B and R1 (day −5) is 400 short; no one else'
  );
  t.equal(await fyo.db.count(ModelNameEnum.LoyaltyPointEntry), before, 'nothing changed');
});

test("core r88 (core r84 reading): one date rule for earning: an invoice earns exactly when loyaltyProgramEarningStatus says it may", async (t) => {
  // The invoice's own guard and loyaltyProgramEarningStatus both read
  // loyaltyProgramDateRefusal now. A program from day −20 to day −10;
  // invoices on the day before, the first day, the last day, the day after.
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: 'Edge Day Program',
    isEnabled: true,
    expenseAccount: 'Loyalty Expense',
    fromDate: parseCalendarDate(day(-20)),
    toDate: parseCalendarDate(day(-10)),
    expiryDuration: 30,
  });
  await lp.append('collectionRules', { tierName: 'Silver', collectionFactor: 0.5, minimumTotalSpent: 1 });
  await lp.sync();
  const got: [string, number[], boolean][] = [];
  for (const [label, d] of [
    ['the day before', day(-21)],
    ['the first day', day(-20)],
    ['the last day', day(-10)],
    ['the day after', day(-9)],
  ] as const) {
    const party = `Edge Day ${label}`;
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: party, role: 'Customer' }).sync();
    await (await fyo.doc.getDoc(ModelNameEnum.Party, party)).setAndSync('loyaltyProgram', 'Edge Day Program');
    const date = parseCalendarDate(d);
    const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, { account: 'Debtors', party, date });
    await sinv.set('party', party);
    await sinv.set('date', date);
    await sinv.append('items', { item: 'Backdate Pen', rate: 800, quantity: 1 });
    await sinv.sync();
    await sinv.submit();
    const points = (await fyo.db.getAllRaw(ModelNameEnum.LoyaltyPointEntry, {
      fields: ['loyaltyPoints'],
      filters: { invoice: sinv.name! },
    })) as { loyaltyPoints: number }[];
    const program = await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, 'Edge Day Program');
    got.push([label, points.map((p) => Number(p.loyaltyPoints)), loyaltyProgramEarningStatus(program, sinv.date as Date).eligible]);
  }
  t.deepEqual(
    got,
    [
      ['the day before', [], false],
      ['the first day', [400], true],
      ['the last day', [400], true],
      ['the day after', [], false],
    ],
    `earned exactly where the status says eligible: the first and last days earn 400, the days outside nothing (${process.env.TZ ?? 'local time'})`
  );
});

closeTestFyo(fyo, __filename);
