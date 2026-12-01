/**
 * Pacioli (#60, lead): a loyalty program's end is judged by the invoice's
 * date for redeeming, earning and validating; only the program's list
 * status (getLoyaltyProgramStatus) and the party's balance
 * (Party.loyaltyPoints) stay on today.
 *
 * Fixed dates, so every outcome below is the same whatever today is: the
 * spec is meant to run unpinned and with PACIOLI_TEST_NOW on both sides of
 * the program's end (e.g. 2026-06-20 and 2026-07-10). Only the two
 * today-judged values are computed from "now".
 *
 * Spring Program runs 2026-03-01 to 2026-06-30; points last a year. The
 * customer earns 400 on 1 April (an 800 sale at 0.5).
 *
 * All names are made up (shared rule 9).
 */
import { Doc } from 'fyo/model/doc';
import {
  getLoyaltyProgramStatus,
  isLoyaltyProgramExpiredAndMaxed,
  validateLoyaltyProgram,
} from 'models/helpers';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { parseCalendarDate, toCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const PROGRAM = 'Spring Program';
const PARTY = 'Expiry Customer';
const END = '2026-06-30';
const today = toCalendarDate(new Date()) as string;
const endedToday = today > END;

async function sale(date: string, opts: { redeem?: number; rate?: number } = {}) {
  const sinv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    party: PARTY,
    date: parseCalendarDate(date),
  });
  await sinv.set('party', PARTY);
  await sinv.set('date', parseCalendarDate(date));
  await sinv.append('items', { item: 'Expiry Lamp', rate: opts.rate ?? 2000, quantity: 1 });
  if (opts.redeem) {
    await sinv.set('redeemLoyaltyPoints', true);
    await sinv.set('loyaltyPoints', opts.redeem);
  }
  return sinv as Invoice;
}

async function outcome(fn: () => Promise<unknown>): Promise<string> {
  try {
    await fn();
    return 'ok';
  } catch (err) {
    return String((err as Error)?.message ?? err);
  }
}

const entries = async (invoice: string) =>
  (await fyo.db.getAllRaw(ModelNameEnum.LoyaltyPointEntry, {
    fields: ['loyaltyPoints'],
    filters: { invoice },
  })) as { loyaltyPoints: number }[];

test('expiry: masters, and 400 points earned on 1 April', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, { name: 'Expiry Lamp', rate: 800, for: 'Both' })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Spring Loyalty Expense',
      rootType: 'Expense',
      parentAccount: 'Indirect Expenses',
      isGroup: false,
    })
    .sync();
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name: PROGRAM,
    isEnabled: true,
    expenseAccount: 'Spring Loyalty Expense',
    fromDate: parseCalendarDate('2026-03-01'),
    toDate: parseCalendarDate(END),
    conversionFactor: 1,
    expiryDuration: 365,
  });
  await lp.append('collectionRules', { tierName: 'Base', collectionFactor: 0.5, minimumTotalSpent: 1 });
  await lp.sync();
  await fyo.doc.getNewDoc(ModelNameEnum.Party, { name: PARTY, role: 'Customer' }).sync();
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, PARTY);
  await party.setAndSync('loyaltyProgram', PROGRAM);

  const earn = await sale('2026-04-01', { rate: 800 });
  await earn.sync();
  await earn.submit();
  t.deepEqual(
    (await entries(earn.name as string)).map((e) => e.loyaltyPoints),
    [400],
    '400 points earned on 1 April'
  );
  t.comment(`today ${today}: the program ${endedToday ? 'has ended' : 'is running'}`);
});

test('the program has ended as at a date, not as at today', async (t) => {
  t.equal(await isLoyaltyProgramExpiredAndMaxed(fyo, PROGRAM, '2026-06-30'), false, 'not ended on its last day');
  t.equal(await isLoyaltyProgramExpiredAndMaxed(fyo, PROGRAM, '2026-07-01'), true, 'ended the day after');
  t.equal(await isLoyaltyProgramExpiredAndMaxed(fyo, PROGRAM), endedToday, 'without a date: as at today');
});

test('a back-dated invoice within the program redeems, whatever today is', async (t) => {
  const sinv = await sale('2026-06-15', { redeem: 100 });
  t.equal(sinv.availableLoyaltyPoints, 400, 'it shows the 400 points redeemable on 15 June');
  t.equal(await outcome(() => sinv.sync()), 'ok', 'saved');
  t.equal(await outcome(() => sinv.submit()), 'ok', 'posted');
  t.deepEqual(
    (await entries(sinv.name as string)).map((e) => e.loyaltyPoints),
    [-100],
    'the redemption recorded'
  );
  t.equal(sinv.grandTotal?.float, 1900, 'the 100 points lower the total');
});

test('an invoice dated after the end: nothing to redeem, a redemption refused', async (t) => {
  const plain = await sale('2026-07-05');
  t.equal(plain.availableLoyaltyPoints, 0, 'it shows no points to redeem');
  await plain.sync();
  t.equal(await outcome(() => plain.submit()), 'ok', 'a sale without a redemption posts');
  t.deepEqual(await entries(plain.name as string), [], 'and earns nothing (#16)');

  // Field validations run on set: the redemption is refused as it is entered.
  const saved = await outcome(async () => (await sale('2026-07-05', { redeem: 50 })).sync());
  t.ok(
    saved.includes(`ended on ${END}`) && saved.includes('2026-07-05'),
    `redeeming on it is refused: ${saved}`
  );

  // At posting too: a draft saved on 30 June, then moved to 1 July.
  const draft = await sale(END, { redeem: 50 });
  t.equal(await outcome(() => draft.sync()), 'ok', 'a redemption on the last day saves');
  draft.date = parseCalendarDate('2026-07-01');
  const posted = await outcome(() => validateLoyaltyProgram(draft, PROGRAM));
  t.ok(posted.includes(`ended on ${END}`), `and the submit check refuses it on 1 July: ${posted}`);
  draft.date = parseCalendarDate(END);
  t.equal(await outcome(() => validateLoyaltyProgram(draft, PROGRAM)), 'ok', 'on 30 June it passes');
});

test('the program list status and the party balance stay on today', async (t) => {
  const lp = (await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, PROGRAM)) as Doc;
  t.equal(getLoyaltyProgramStatus(lp), endedToday ? 'Expired' : 'Active', 'the list status is as at today');
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, PARTY);
  await party.load();
  t.equal(party.loyaltyPoints, endedToday ? 0 : 300, "the party's balance is as at today");
});

closeTestFyo(fyo, __filename);
